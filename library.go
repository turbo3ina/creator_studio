package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"time"
)

// Each item belongs to the verified bot and author. Tombstones keep legacy
// device imports from resurrecting records deleted on another device.
func (db *channelDB) initLibrary(ctx context.Context) error {
	_, err := db.pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS studio_library (
 bot_id bigint NOT NULL, user_id bigint NOT NULL, kind text NOT NULL,
 id text NOT NULL, item jsonb, updated_at bigint NOT NULL,
 PRIMARY KEY (bot_id,user_id,kind,id)
 )`)
	return err
}

//go:embed web/src/features/templates/defaults.json
var defaultTemplatesJSON string

func (db *channelDB) seedDefaultTemplates(ctx context.Context, uid int64) error {
	_, err := db.pool.Exec(ctx, `INSERT INTO studio_library(bot_id,user_id,kind,id,item,updated_at)
 SELECT $1,$2,'template',value->>'id',value,$4 FROM jsonb_array_elements($3::jsonb)
 ON CONFLICT(bot_id,user_id,kind,id) DO NOTHING`, db.botID, uid, defaultTemplatesJSON, time.Now().UnixMilli())
	return err
}

var errLibraryDeleted = errors.New("Запись удалена на другом устройстве")

var libraryID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,128}$`)

type libraryRequest struct {
	Launch string
	Kind   string
	Action string
	ID     string
	Item   json.RawMessage
}

func (db *channelDB) changeLibrary(ctx context.Context, uid int64, req libraryRequest) error {
	var item any
	if req.Action != "delete" {
		item = string(req.Item)
	}
	sql := `INSERT INTO studio_library(bot_id,user_id,kind,id,item,updated_at)
 VALUES ($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT(bot_id,user_id,kind,id) `
	switch req.Action {
	case "import":
		sql += "DO NOTHING"
	case "delete":
		sql += "DO UPDATE SET item=NULL, updated_at=excluded.updated_at"
	default:
		sql += "DO UPDATE SET item=excluded.item, updated_at=excluded.updated_at WHERE studio_library.item IS NOT NULL"
	}
	result, err := db.pool.Exec(ctx, sql, db.botID, uid, req.Kind, req.ID, item, time.Now().UnixMilli())
	if err == nil && req.Action == "save" && result.RowsAffected() == 0 {
		return errLibraryDeleted
	}
	return err
}

func (db *channelDB) listLibrary(ctx context.Context, uid int64) (map[string][]json.RawMessage, error) {
	list := map[string][]json.RawMessage{"draft": {}, "template": {}, "post": {}}
	if err := db.seedDefaultTemplates(ctx, uid); err != nil {
		return nil, err
	}
	rows, err := db.pool.Query(ctx, `SELECT kind,item FROM studio_library
 WHERE bot_id=$1 AND user_id=$2 AND item IS NOT NULL
 ORDER BY updated_at DESC,id`, db.botID, uid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var kind string
		var raw []byte
		if err := rows.Scan(&kind, &raw); err != nil {
			return nil, err
		}
		list[kind] = append(list[kind], json.RawMessage(raw))
	}
	return list, rows.Err()
}

func (a *api) library(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var in libraryRequest
	r.Body = http.MaxBytesReader(w, r.Body, 512<<10)
	if json.NewDecoder(r.Body).Decode(&in) != nil {
		writeJSON(w, 400, params{"reason": "Некорректные данные библиотеки"})
		return
	}
	if in.Launch == "" {
		writeJSON(w, 401, params{})
		return
	}
	user, ok := a.verifyLaunch(r.Context(), w, in.Launch)
	if !ok {
		return
	}
	db := a.store.db
	if db == nil {
		writeJSON(w, 503, params{"reason": "PostgreSQL не подключён"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	if in.Action == "list" {
		items, err := db.listLibrary(ctx, user.User.ID)
		if err != nil {
			writeJSON(w, 503, params{"reason": "Библиотека временно недоступна"})
			return
		}
		writeJSON(w, 200, items)
		return
	}
	if (in.Kind != "draft" && in.Kind != "template" && in.Kind != "post") || !libraryID.MatchString(in.ID) ||
		(in.Action != "save" && in.Action != "delete" && in.Action != "import") ||
		(in.Kind == "post" && in.Action != "import") {
		writeJSON(w, 400, params{"reason": "Некорректная операция библиотеки"})
		return
	}
	if in.Action != "delete" {
		if in.Kind == "template" && (in.ID == "tpl_wb_picks" || in.ID == "tpl_announcement" || in.ID == "tpl_digest") {
			writeJSON(w, 400, params{"reason": "Стандартные шаблоны создаются сервером"})
			return
		}
		var item map[string]json.RawMessage
		if len(in.Item) > 256<<10 || json.Unmarshal(in.Item, &item) != nil || item == nil {
			writeJSON(w, 400, params{})
			return
		}
		var id string
		if json.Unmarshal(item["id"], &id) != nil || id != in.ID {
			writeJSON(w, 400, params{})
			return
		}
		// Never trust the client to choose the owner of the record.
		if in.Kind != "template" {
			item["userId"], _ = json.Marshal(user.User.ID)
		} else {
			item["builtin"] = json.RawMessage("false")
			if len(item["name"]) == 0 || len(item["contentJson"]) == 0 {
				writeJSON(w, 400, params{})
				return
			}
		}
		in.Item, _ = json.Marshal(item)
	}
	if err := db.changeLibrary(ctx, user.User.ID, in); err != nil {
		if errors.Is(err, errLibraryDeleted) {
			writeJSON(w, 409, params{"reason": err.Error()})
			return
		}
		writeJSON(w, 503, params{"reason": "Не удалось сохранить данные в PostgreSQL"})
		return
	}
	writeJSON(w, 200, params{"ok": true})
}

func (a *api) recordHistory(ctx context.Context, uid int64, author string, p publication, messageID int64, channelTitle string) {
	if a.store.db == nil || !requestKeyPattern.MatchString(p.RequestKey) {
		return
	}
	if channelTitle == "" {
		channelTitle = fmt.Sprintf("Чат %d", p.ChatID)
	}
	method := "sendMessage"
	switch {
	case len(p.Images) > 1:
		method = "sendMediaGroup"
	case len(p.Images) == 1:
		method = "sendPhoto"
	}
	id := "go_p_" + p.RequestKey
	rows := p.effectiveButtonRows()
	flat := flattenButtonRows(rows)
	item, _ := json.Marshal(params{"id": id, "userId": uid, "channelId": p.ChatID, "channelTitle": channelTitle, "authorName": author, "messageId": messageID, "method": method, "mediaCount": len(p.Images), "text": p.Text, "entities": p.Entities, "button": firstButton(flat), "buttons": flat, "buttonRows": rows, "options": p.Options, "requestKey": p.RequestKey, "publishedAt": time.Now().UnixMilli()})
	// The platform has already confirmed delivery; record the receipt even
	// when the browser closes. Do not retry WB delivery on a database error.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if err := a.store.db.changeLibrary(ctx, uid, libraryRequest{Kind: "post", Action: "import", ID: id, Item: item}); err != nil {
		slog.Warn("Не удалось сохранить подтверждение публикации в библиотеку")
	}
}
