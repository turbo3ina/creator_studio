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
	"reflect"
	"sort"
	"sync"
	"time"
)

// The bot runs as a single polling instance. The durable claim prevents overlapping deploys from sending twice.
// Store no launch credentials. Recheck access when the post becomes due.
type job struct {
	Key          string `json:"key"`
	User         int64  `json:"user"`
	Chat         int64  `json:"chat"`
	Channel      bool   `json:"channel"`
	Due          int64  `json:"due"`
	Text         string `json:"text"`
	Photos       int    `json:"photos"`
	State        string `json:"state"`
	Reason       string `json:"reason,omitempty"`
	Message      int64  `json:"message,omitempty"`
	Finished     int64  `json:"finished,omitempty"`
	Started      int64  `json:"started,omitempty"`
	MediaExpired bool   `json:"mediaExpired,omitempty"`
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
		q.jobs, err = q.readJobs(ctx, "")
		return q, err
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

// The database is authoritative when a deploy temporarily overlaps instances.
func (q *outbox) readJobs(ctx context.Context, where string, args ...any) (map[string]job, error) {
	if q.db == nil {
		return q.jobs, nil
	}
	rows, err := q.db.pool.Query(ctx, "SELECT meta FROM studio_outbox WHERE bot_id=$1"+where, append([]any{q.db.botID}, args...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	jobs := make(map[string]job)
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var j job
		if err := json.Unmarshal(raw, &j); err != nil {
			return nil, err
		}
		jobs[j.Key] = j
	}
	return jobs, rows.Err()
}

func (q *outbox) find(ctx context.Context, key string) (job, bool, error) {
	jobs, err := q.readJobs(ctx, " AND id=$2", key)
	if err != nil {
		return job{}, false, err
	}
	j, found := jobs[key]
	if found {
		q.jobs[key] = j
	} else {
		delete(q.jobs, key)
	}
	return j, found, nil
}

var errDuplicatePost = errors.New("Запрос уже сохранён. Проверьте историю и расписание.")

func (q *outbox) save(ctx context.Context, j job, p *publication) error {
	if q.db != nil {
		meta, _ := json.Marshal(j)
		var body []byte
		if p != nil {
			body, _ = json.Marshal(p)
		}
		tag, err := q.db.pool.Exec(ctx, "INSERT INTO studio_outbox(bot_id,id,meta,payload) VALUES ($1,$2,$3,$4) ON CONFLICT(bot_id,id) DO NOTHING", q.db.botID, j.Key, meta, body)
		if err == nil && tag.RowsAffected() == 0 {
			return errDuplicatePost
		}
		return err
	}
	if _, err := os.Stat(filepath.Join(q.dir, j.Key+".json")); err == nil {
		return errDuplicatePost
	} else if !os.IsNotExist(err) {
		return err
	}
	return q.writeDisk(j, p, true)
}

// Compare the entire old metadata; a stale instance cannot claim or cancel a Job.
func (q *outbox) transition(ctx context.Context, old, next job, p *publication, replacePayload bool) (bool, error) {
	if q.db != nil {
		before, _ := json.Marshal(old)
		after, _ := json.Marshal(next)
		sql := "UPDATE studio_outbox SET meta=$4 WHERE bot_id=$1 AND id=$2 AND meta=$3"
		args := []any{q.db.botID, old.Key, before, after}
		if replacePayload {
			var body []byte
			if p != nil {
				body, _ = json.Marshal(p)
			}
			sql = "UPDATE studio_outbox SET meta=$4,payload=$5 WHERE bot_id=$1 AND id=$2 AND meta=$3"
			args = append(args, body)
		}
		tag, err := q.db.pool.Exec(ctx, sql, args...)
		if err != nil || tag.RowsAffected() == 0 {
			return false, err
		}
	} else {
		if q.jobs[old.Key] != old {
			return false, nil
		}
		if err := q.writeDisk(next, p, false); err != nil {
			return false, err
		}
	}
	q.jobs[next.Key] = next
	return true, nil
}

func (q *outbox) writeDisk(j job, p *publication, insert bool) error {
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
	target := filepath.Join(q.dir, j.Key+".json")
	if insert {
		if err := os.Link(f.Name(), target); err != nil {
			if os.IsExist(err) {
				return errDuplicatePost
			}
			return err
		}
	} else if err := os.Rename(f.Name(), target); err != nil {
		return err
	}
	// The synced file and atomic rename prevent a partial claim; directory sync is best effort.
	if dir, err := os.Open(q.dir); err == nil {
		defer dir.Close()
		_ = dir.Sync()
	}
	return nil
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

func (q *outbox) add(ctx context.Context, uid int64, ch bool, p publication) error {
	q.Lock()
	defer q.Unlock()
	j := job{Key: p.RequestKey, User: uid, Channel: ch, Chat: p.ChatID, Text: p.Text, Photos: len(p.Images), Due: p.Due, State: "pending"}
	if err := q.save(ctx, j, &p); err != nil {
		if !errors.Is(err, errDuplicatePost) {
			return err
		}
		old, found, err := q.find(ctx, j.Key)
		if err != nil {
			return err
		}
		if !found || old.User != uid || old.Chat != p.ChatID || old.Due != p.Due || old.State == "cancelled" {
			return errDuplicatePost
		}
		saved, err := q.load(ctx, old.Key)
		if err != nil || !reflect.DeepEqual(saved, &p) {
			return errDuplicatePost
		}
		return nil
	}
	q.jobs[j.Key] = j
	return nil
}

func (j job) visibleState(now time.Time) job {
	// A dead worker's claim is never retried; after the bounded delivery window it is unknown.
	if j.State == "sending" && (j.Started == 0 || now.UnixMilli()-j.Started >= (5*time.Minute).Milliseconds()) {
		j.State, j.Reason = "uncertain", "Отправка не подтверждена. Проверьте чат перед повторной публикацией."
	}
	if j.Photos > 0 && j.Finished > 0 && j.Finished < now.Add(-30*24*time.Hour).UnixMilli() {
		j.MediaExpired = true
	}
	return j
}

func (q *outbox) beginImmediate(ctx context.Context, uid int64, ch bool, p publication) (int64, error) {
	q.Lock()
	defer q.Unlock()
	j := job{Key: p.RequestKey, User: uid, Channel: ch, Chat: p.ChatID, Text: p.Text, Photos: len(p.Images), State: "sending", Started: time.Now().UnixMilli()}
	if err := q.save(ctx, j, &p); err != nil {
		if !errors.Is(err, errDuplicatePost) {
			return 0, err
		}
		old, found, err := q.find(ctx, j.Key)
		if err != nil {
			return 0, err
		}
		if !found || old.User != uid || old.Chat != p.ChatID || old.Due != 0 {
			return 0, errDuplicatePost
		}
		if (old.State == "history" && old.Message != 0) || old.State == "failed" {
			saved, err := q.load(ctx, old.Key)
			if err != nil || !reflect.DeepEqual(saved, &p) {
				return 0, errDuplicatePost
			}
			if old.State == "history" {
				return old.Message, nil
			}
			// Only a definitive 4xx rejection may be retried by the author; unknown outcomes remain blocked.
			ok, err := q.transition(ctx, old, j, &p, false)
			if err != nil {
				return 0, err
			}
			if ok {
				return 0, nil
			}
			return 0, errDuplicatePost
		}
		return 0, errors.New("Повторная отправка заблокирована. Проверьте чат и состояние предыдущего запроса.")
	}
	q.jobs[j.Key] = j
	return 0, nil
}

// An explicit rejection before delivery is failed; transport/5xx errors may have delivered.
func deliveryOutcome(j job, id int64, deliveryErr error, successState string) job {
	j.Message = id
	j.State, j.Reason = successState, ""
	if deliveryErr != nil {
		var wb *wbError
		j.State, j.Reason = "uncertain", "Отправка не подтверждена. Проверьте чат перед повторной публикацией."
		if errors.As(deliveryErr, &wb) && wb.Code >= 400 && wb.Code < 500 && wb.Code != 408 && wb.Code != 409 {
			j.State, j.Reason = "failed", deliveryErr.Error()
		}
	}
	j.Finished = time.Now().UnixMilli()
	return j
}

func (q *outbox) finishImmediate(ctx context.Context, key string, id int64, deliveryErr error) error {
	q.Lock()
	defer q.Unlock()
	j, found, err := q.find(ctx, key)
	if err != nil {
		return err
	}
	if !found || (j.State != "sending" && j.State != "uncertain") || j.Due != 0 {
		return errDuplicatePost
	}
	var p *publication
	if q.db == nil {
		p, err = q.load(ctx, key)
		if err != nil {
			return err
		}
	}
	next := deliveryOutcome(j, id, deliveryErr, "history")
	ok, err := q.transition(ctx, j, next, p, false)
	if err != nil {
		return err
	}
	if !ok {
		return errDuplicatePost
	}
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
		jobs, err := q.readJobs(r.Context(), " AND (convert_from(meta,'UTF8')::jsonb->>'user')::bigint=$2 AND NOT (convert_from(meta,'UTF8')::jsonb->>'state' IN ('history','cancelled'))", user.User.ID)
		if err != nil {
			q.Unlock()
			writeJSON(w, 503, params{"reason": "Не удалось загрузить расписание"})
			return
		}
		for _, j := range jobs {
			if j.User == user.User.ID && j.State != "history" && j.State != "cancelled" && (j.Due != 0 || j.State == "sent") {
				list = append(list, j.visibleState(time.Now()))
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
	if q == nil || !requestKeyPattern.MatchString(req.JobKey) {
		writeJSON(w, 409, params{"reason": "Задание недоступно"})
		return
	}
	q.Lock()
	defer q.Unlock()
	j, found, err := q.find(r.Context(), req.JobKey)
	if err != nil {
		writeJSON(w, 503, params{})
		return
	}
	if !found || j.User != user.User.ID || j.State != "pending" {
		writeJSON(w, 409, params{"reason": "Задание недоступно или уже выполняется"})
		return
	}
	next := j
	next.State, next.Text, next.Photos, next.Finished = "cancelled", "", 0, time.Now().UnixMilli()
	ok, err = q.transition(r.Context(), j, next, nil, true)
	if err != nil {
		writeJSON(w, 503, params{})
		return
	}
	if !ok {
		writeJSON(w, 409, params{"reason": "Задание уже выполняется или отменено"})
		return
	}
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
	// shortcut: JSON metadata scan is adequate for the pilot; index due/state columns if the queue grows substantially.
	refreshCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	const meta = "convert_from(meta,'UTF8')::jsonb"
	jobs, err := q.readJobs(refreshCtx, " AND (("+meta+"->>'state'='pending' AND ("+meta+"->>'due')::bigint<=$4) OR ("+meta+"->>'state'='sending' AND COALESCE(("+meta+"->>'started')::bigint,0)<=$3) OR (COALESCE(("+meta+"->>'finished')::bigint,0)>0 AND ("+meta+"->>'finished')::bigint<$2 AND COALESCE(("+meta+"->>'photos')::int,0)>0 AND NOT COALESCE(("+meta+"->>'mediaExpired')::boolean,false)))",
		now.Add(-30*24*time.Hour).UnixMilli(), now.Add(-5*time.Minute).UnixMilli(), now.UnixMilli())
	cancel()
	if err != nil {
		q.Unlock()
		slog.Error("Не удалось загрузить очередь")
		return
	}
	var ready, expired, stale []job
	for _, j := range jobs {
		q.jobs[j.Key] = j
		if j.State == "sending" && j.visibleState(now).State == "uncertain" {
			stale = append(stale, j)
		} else if j.Finished > 0 && j.Finished < now.Add(-30*24*time.Hour).UnixMilli() && j.Photos > 0 && !j.MediaExpired {
			expired = append(expired, j)
		} else if j.State == "pending" && j.Due <= now.UnixMilli() {
			ready = append(ready, j)
		}
	}
	q.Unlock()
	sort.Slice(ready, func(i, j int) bool { return ready[i].Due < ready[j].Due })
	for _, j := range ready {
		if ctx.Err() != nil || !acquirePublicationSlot() {
			return
		}
		a.sendScheduled(ctx, j)
		releasePublicationSlot()
	}
	for _, j := range stale {
		if ctx.Err() != nil || !acquirePublicationSlot() {
			break
		}
		q.markUncertain(ctx, j, now)
		releasePublicationSlot()
	}
	for _, j := range expired {
		if ctx.Err() != nil || !acquirePublicationSlot() {
			break
		}
		q.expireMedia(ctx, j)
		releasePublicationSlot()
	}
}

func (q *outbox) markUncertain(ctx context.Context, j job, now time.Time) {
	q.Lock()
	defer q.Unlock()
	if q.jobs[j.Key] != j {
		return
	}
	var p *publication
	if q.db == nil {
		var err error
		p, err = q.load(ctx, j.Key)
		if err != nil && !errors.Is(err, errPostPayloadMissing) {
			return
		}
	}
	next := j.visibleState(now)
	next.Finished = now.UnixMilli()
	if j.Started > 0 {
		next.Finished = j.Started + (5 * time.Minute).Milliseconds()
	}
	if _, err := q.transition(ctx, j, next, p, false); err != nil {
		slog.Error("Не удалось отметить неподтверждённую отправку")
	}
}

func (q *outbox) expireMedia(ctx context.Context, j job) {
	q.Lock()
	defer q.Unlock()
	if q.jobs[j.Key] != j {
		return
	}
	p, err := q.load(ctx, j.Key)
	if err != nil && !errors.Is(err, errPostPayloadMissing) {
		slog.Error("Не удалось очистить старые вложения")
		return
	}
	if p != nil {
		p.Images = nil
	}
	next := j
	next.MediaExpired = true
	if ok, err := q.transition(ctx, j, next, p, true); err != nil {
		slog.Error("Не удалось очистить старые вложения")
	} else if !ok {
		// Another instance may already have cleared these images.
		_, _, _ = q.find(ctx, j.Key)
	}
}

func (a *api) sendScheduled(ctx context.Context, j job) {
	q := a.queue
	q.Lock()
	if q.jobs[j.Key] != j {
		q.Unlock()
		return
	}
	p, err := q.load(ctx, j.Key)
	if err != nil {
		q.Unlock()
		slog.Error("Не удалось прочитать отложенный пост")
		return
	}
	claim := j
	claim.State, claim.Started = "sending", time.Now().UnixMilli()
	ok, err := q.transition(ctx, j, claim, p, false)
	q.Unlock()
	if err != nil {
		slog.Error("Не удалось зафиксировать начало отправки")
		return
	}
	if !ok {
		return
	}

	result := claim
	err = a.checkPost(ctx, j.User, j.Chat, j.Channel)
	if err != nil {
		result.State, result.Reason, result.Finished = "failed", err.Error(), time.Now().UnixMilli()
	} else {
		id, err := a.bot.deliver(ctx, p)
		result = deliveryOutcome(claim, id, err, "sent")
	}
	saveCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	q.Lock()
	defer q.Unlock()
	// A failed final write leaves the durable claim and cannot trigger another send.
	ok, err = q.transition(saveCtx, claim, result, p, false)
	if err == nil && !ok {
		// Another instance may have marked this same claim uncertain after the timeout.
		if current, found, readErr := q.find(saveCtx, claim.Key); readErr == nil && found && current.State == "uncertain" && current.Started == claim.Started {
			ok, err = q.transition(saveCtx, current, result, p, false)
		}
	}
	if err != nil || !ok {
		slog.Error("Не удалось сохранить статус отложенного поста; отправка не будет повторена")
	}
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
	if !tryPublicationSlot(w) {
		return
	}
	defer releasePublicationSlot()
	q.Lock()
	j, found, err := q.find(r.Context(), req.JobKey)
	if err != nil {
		q.Unlock()
		writeJSON(w, 503, params{"reason": "Не удалось загрузить расписание"})
		return
	}
	if !found || j.User != user.User.ID || j.State == "cancelled" {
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
	j = j.visibleState(time.Now())
	images := []params{}
	for _, im := range p.Images {
		if j.MediaExpired || (j.Finished > 0 && j.Finished < time.Now().Add(-30*24*time.Hour).UnixMilli()) {
			break
		}
		images = append(images, params{"base64": im.Base64, "mimeType": http.DetectContentType(im.Base64), "size": len(im.Base64), "spoiler": im.Spoiler})
	}
	rows := p.effectiveButtonRows()
	flat := flattenButtonRows(rows)
	writeJSON(w, 200, params{"channelId": j.Chat, "text": p.Text, "entities": p.Entities, "button": firstButton(flat), "buttons": flat, "buttonRows": rows, "options": p.Options, "images": images, "mediaCount": j.Photos, "state": j.State, "due": j.Due})
}
