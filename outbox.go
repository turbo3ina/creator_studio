package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"
)

// The bot runs as a single polling instance. Only metadata lives in memory.
// Store no launch credentials. Recheck access when the post becomes due.
type job struct {
	Key      string `json:"key"`
	User     int64  `json:"user"`
	Chat     int64  `json:"chat"`
	Channel  bool   `json:"channel"`
	Due      int64  `json:"due"`
	Text     string `json:"text"`
	Photos   int    `json:"photos"`
	State    string `json:"state"`
	Reason   string `json:"reason,omitempty"`
	Message  int64  `json:"message,omitempty"`
	Finished int64  `json:"finished,omitempty"`
}
type outbox struct {
	sync.Mutex
	jobs map[string]job
	db   *channelDB
	dir  string
}

func openOutbox(ctx context.Context, a *api) (*outbox, error) {
	q := &outbox{jobs: map[string]job{}, db: a.store.db}
	if q.db != nil {
		_, err := q.db.pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS studio_outbox(bot_id bigint NOT NULL, id text NOT NULL, meta bytea NOT NULL, payload bytea, PRIMARY KEY(bot_id,id))`)
		if err != nil {
			return nil, err
		}
		rows, err := q.db.pool.Query(ctx, "SELECT meta FROM studio_outbox WHERE bot_id=$1", q.db.botID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var raw []byte
			if err := rows.Scan(&raw); err != nil {
				return nil, err
			}
			var j job
			if err := json.Unmarshal(raw, &j); err != nil {
				return nil, err
			}
			q.jobs[j.Key] = j
		}
		return q, rows.Err()
	}
	base := os.Getenv("STUDIO_OUTBOX_DIR")
	if base == "" {
		base = ".studio-outbox"
	}
	q.dir = filepath.Join(base, fmt.Sprint(a.bot.id))
	entries, err := os.ReadDir(q.dir)
	if os.IsNotExist(err) {
		return q, nil
	}
	if err != nil {
		return nil, err
	}
	for _, f := range entries {
		if filepath.Ext(f.Name()) != ".json" {
			continue
		}
		raw, err := os.ReadFile(filepath.Join(q.dir, f.Name()))
		if err != nil {
			return nil, err
		}
		var item struct{ Meta job }
		if err = json.Unmarshal(raw, &item); err != nil {
			return nil, err
		}
		if !requestKeyPattern.MatchString(item.Meta.Key) || item.Meta.Key+".json" != f.Name() {
			return nil, errors.New("invalid job key")
		}
		q.jobs[item.Meta.Key] = item.Meta
	}
	return q, nil
}

func (q *outbox) save(ctx context.Context, j job, p *publication) error {
	if q.db != nil {
		meta, _ := json.Marshal(j)
		var body []byte
		if p != nil {
			body, _ = json.Marshal(p)
		}
		_, err := q.db.pool.Exec(ctx, `INSERT INTO studio_outbox(bot_id,id,meta,payload) VALUES ($1,$2,$3,$4)
 ON CONFLICT(bot_id,id) DO UPDATE SET meta=excluded.meta,payload=excluded.payload`, q.db.botID, j.Key, meta, body)
		return err
	}
	if err := os.MkdirAll(q.dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(q.dir, "pending-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(struct {
		Meta job
		Post *publication
	}{j, p})
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), filepath.Join(q.dir, j.Key+".json"))
}

var errPostPayloadMissing = errors.New("Нет сохранённого содержимого поста")

func (q *outbox) load(ctx context.Context, key string) (*publication, error) {
	var p publication
	if q.db != nil {
		var raw []byte
		err := q.db.pool.QueryRow(ctx, "SELECT payload FROM studio_outbox WHERE bot_id=$1 AND id=$2", q.db.botID, key).Scan(&raw)
		if err != nil {
			return nil, err
		}
		if len(raw) == 0 {
			return nil, errPostPayloadMissing
		}
		return &p, json.Unmarshal(raw, &p)
	}
	f, err := os.Open(filepath.Join(q.dir, key+".json"))
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var row struct{ Post *publication }
	err = json.NewDecoder(f).Decode(&row)
	if row.Post == nil {
		return nil, errPostPayloadMissing
	}
	return row.Post, err
}

func (q *outbox) remove(ctx context.Context, key string) error {
	if q.db != nil {
		_, err := q.db.pool.Exec(ctx, "DELETE FROM studio_outbox WHERE bot_id=$1 AND id=$2", q.db.botID, key)
		return err
	}
	return os.Remove(filepath.Join(q.dir, key+".json"))
}

func (q *outbox) add(ctx context.Context, uid int64, ch bool, p publication) error {
	q.Lock()
	defer q.Unlock()
	if _, ok := q.jobs[p.RequestKey]; ok {
		return errors.New("duplicate")
	}
	j := job{Key: p.RequestKey, User: uid, Channel: ch, Chat: p.ChatID, Text: p.Text, Photos: len(p.Images), Due: p.Due, State: "pending"}
	if err := q.save(ctx, j, &p); err != nil {
		return err
	}
	q.jobs[j.Key] = j
	return nil
}

func (a *api) scheduled(w http.ResponseWriter, r *http.Request) {
	_, user, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	list := []job{}
	q := a.queue
	if q != nil {
		q.Lock()
		for _, j := range q.jobs {
			if j.User == user.User.ID && j.State != "history" {
				list = append(list, j)
			}
		}
		q.Unlock()
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Due < list[j].Due })
	writeJSON(w, 200, params{"items": list})
}

func (a *api) cancelScheduled(w http.ResponseWriter, r *http.Request) {
	req, user, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	q := a.queue
	if q == nil {
		writeJSON(w, 503, params{})
		return
	}
	q.Lock()
	defer q.Unlock()
	j, found := q.jobs[req.JobKey]
	if !found || j.User != user.User.ID || j.State != "pending" {
		writeJSON(w, 409, params{"reason": "Задание недоступно или уже выполняется"})
		return
	}
	if q.remove(r.Context(), j.Key) != nil {
		writeJSON(w, 503, params{})
		return
	}
	delete(q.jobs, j.Key)
	writeJSON(w, 200, params{"ok": true})
}

func (a *api) runOutbox(ctx context.Context) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		a.sendDue(ctx, time.Now())
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (a *api) sendDue(ctx context.Context, now time.Time) {
	q := a.queue
	q.Lock()
	var ready []job
	for _, j := range q.jobs {
		if j.Finished > 0 && j.Finished < now.Add(-30*24*time.Hour).UnixMilli() {
			if q.remove(ctx, j.Key) == nil {
				delete(q.jobs, j.Key)
			}
		} else if j.State == "pending" && j.Due <= now.UnixMilli() {
			ready = append(ready, j)
		}
	}
	q.Unlock()
	sort.Slice(ready, func(i, j int) bool { return ready[i].Due < ready[j].Due })
	for _, j := range ready {
		if ctx.Err() != nil {
			return
		}
		q.Lock()
		if q.jobs[j.Key] != j {
			q.Unlock()
			continue
		}
		j.State = "sending"
		q.jobs[j.Key] = j
		q.Unlock()
		p, err := q.load(ctx, j.Key)
		if err != nil {
			slog.Error("Не удалось прочитать отложенный пост")
			j.State = "pending"
			q.Lock()
			q.jobs[j.Key] = j
			q.Unlock()
			continue
		}
		err = a.checkPost(ctx, j.User, j.Chat, j.Channel)
		if err == nil {
			j.Message, err = a.bot.deliver(ctx, p)
		}
		if ctx.Err() != nil {
			return
		}
		j.State = "sent"
		if err != nil {
			j.State = "failed"
			j.Reason = err.Error()
		}
		j.Finished = time.Now().UnixMilli()
		q.Lock()
		if q.save(ctx, j, p) != nil {
			slog.Error("Не удалось сохранить статус отложенного поста")
		}
		q.jobs[j.Key] = j
		q.Unlock()
	}
}

// Preserve the payload for reopening media posts within the same 30-day
// window as scheduled results. History archive entries never become scheduled jobs.
func (q *outbox) archiveHistory(ctx context.Context, uid int64, ch bool, p publication, messageID int64) {
	q.Lock()
	defer q.Unlock()
	if _, exists := q.jobs[p.RequestKey]; exists {
		return
	}
	j := job{Key: p.RequestKey, User: uid, Chat: p.ChatID, Channel: ch, Text: p.Text, Photos: len(p.Images), State: "history", Message: messageID, Finished: time.Now().UnixMilli()}
	if err := q.save(ctx, j, &p); err != nil {
		slog.Warn("Не удалось сохранить вложения повторной публикации")
		return
	}
	q.jobs[j.Key] = j
}

// Fetch one saved post after verifying its owner. No images are returned in
// list responses, and reading a post cannot cancel or send it.
func (a *api) reopenPost(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	req, user, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	q := a.queue
	if q == nil || !requestKeyPattern.MatchString(req.JobKey) {
		writeJSON(w, 404, params{"reason": "Сохранённый пост недоступен"})
		return
	}
	q.Lock()
	j, found := q.jobs[req.JobKey]
	if !found || j.User != user.User.ID || (j.Finished > 0 && j.Finished < time.Now().Add(-30*24*time.Hour).UnixMilli()) {
		q.Unlock()
		writeJSON(w, 404, params{"reason": "Сохранённый пост недоступен"})
		return
	}
	p, err := q.load(r.Context(), j.Key)
	q.Unlock()
	if err != nil && !errors.Is(err, errPostPayloadMissing) {
		writeJSON(w, 503, params{"reason": "Не удалось загрузить содержимое поста"})
		return
	}
	if p == nil {
		p = &publication{ChatID: j.Chat, Text: j.Text}
	}
	images := []params{}
	for _, im := range p.Images {
		images = append(images, params{"base64": im.Base64, "mimeType": http.DetectContentType(im.Base64), "size": len(im.Base64), "spoiler": im.Spoiler})
	}
	writeJSON(w, 200, params{"channelId": j.Chat, "text": p.Text, "entities": p.Entities, "button": p.Button, "options": p.Options, "images": images, "mediaCount": j.Photos, "state": j.State, "due": j.Due})
}
