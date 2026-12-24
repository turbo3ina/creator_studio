package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

const samplePost = `{"launch":"demo","chatId":-500,"text":"Пост","requestKey":"0123456789abcdef0123456789abcdef","entities":[{"type":"bold","offset":0,"length":4}],"options":{"disable_notification":true,"disable_web_page_preview":true,"protect_content":true},"button":{"text":"Читать","url":"https://example.org","style":"success"}}`

func TestFormattedPublication(t *testing.T) {
	base, s, store := newTestAPI(t)
	scriptLaunch(s, 42, "Автор", false, "")
	allowChat(s, store)
	s.ScriptOK("sendMessage", params{"message_id": 713})
	code, body := postJSON(t, base+"/api/posts", samplePost)
	if code != 200 || !strings.Contains(body, "713") {
		t.Fatal(code, body)
	}
	m := s.requests("sendMessage")[0]
	if m["entities"] == nil || m["reply_markup"] == nil || m["parse_mode"] != nil || m["protect_content"] != true || m["disable_notification"] != true || m["disable_web_page_preview"] != true {
		t.Fatal(m)
	}
	for _, bad := range []string{strings.Replace(samplePost, "https:", "javascript:", 1), strings.Replace(samplePost, "length\":4", "length\":5", 1)} {
		scriptLaunch(s, 42, "Автор", false, "")
		if c, _ := postJSON(t, base+"/api/posts", bad); c != 422 {
			t.Fatal(c)
		}
	}
}

func TestMultipleButtonsAndCopyText(t *testing.T) {
	base, s, store := newTestAPI(t)
	scriptLaunch(s, 42, "Автор", false, "")
	allowChat(s, store)
	s.ScriptOK("sendMessage", params{"message_id": 812})
	multiPost := `{"launch":"demo","chatId":-500,"text":"Акция","requestKey":"1123456789abcdef0123456789abcdef","buttons":[{"text":"Открыть","url":"https://example.org","style":"primary"},{"text":"Промокод","copy_text":{"text":"PROMO2026"},"style":"success"},{"text":"Обычная","url":"https://wb.ru","style":""}]}`
	code, body := postJSON(t, base+"/api/posts", multiPost)
	if code != 200 || !strings.Contains(body, "812") {
		t.Fatal(code, body)
	}
	m := s.requests("sendMessage")[0]
	rm, ok := m["reply_markup"].(map[string]any)
	if !ok {
		t.Fatal("missing reply_markup", m)
	}
	kb, ok := rm["inline_keyboard"].([]any)
	if !ok || len(kb) != 3 {
		t.Fatalf("expected 3 keyboard rows, got %#v", rm["inline_keyboard"])
	}
	row1 := kb[1].([]any)[0].(map[string]any)
	ct := row1["copy_text"].(map[string]any)
	if row1["text"] != "Промокод" || ct["text"] != "PROMO2026" || row1["style"] != "success" {
		t.Fatalf("unexpected copy_text button: %#v", row1)
	}

	// 2D buttonRows: two buttons side-by-side in row 0, one button in row 1
	scriptLaunch(s, 42, "Автор", false, "")
	allowChat(s, store)
	s.ScriptOK("sendMessage", params{"message_id": 813})
	rowsPost := `{"launch":"demo","chatId":-500,"text":"Сетка","requestKey":"2123456789abcdef0123456789abcdef","buttonRows":[[{"text":"Слева","url":"https://wb.ru","style":"primary"},{"text":"Справа","copy_text":{"text":"CODE"},"style":"success"}],[{"text":"Нижняя","url":"https://example.org"}]]}`
	code, body = postJSON(t, base+"/api/posts", rowsPost)
	if code != 200 || !strings.Contains(body, "813") {
		t.Fatal(code, body)
	}
	m2 := s.requests("sendMessage")[1]
	kb2 := m2["reply_markup"].(map[string]any)["inline_keyboard"].([]any)
	if len(kb2) != 2 || len(kb2[0].([]any)) != 2 || len(kb2[1].([]any)) != 1 {
		t.Fatalf("expected 2x[2,1] inline_keyboard, got %#v", kb2)
	}

	// Reject invalid button definitions
	tooLongCopy := strings.Repeat("A", 257)
	for _, bad := range []string{
		`{"launch":"demo","chatId":-500,"text":"Акция","requestKey":"1123456789abcdef0123456789abcdef","buttons":[{"text":"Оба","url":"https://wb.ru","copy_text":{"text":"X"}}]}`,
		`{"launch":"demo","chatId":-500,"text":"Акция","requestKey":"1123456789abcdef0123456789abcdef","buttons":[{"text":"Пусто"}]}`,
		`{"launch":"demo","chatId":-500,"text":"Акция","requestKey":"1123456789abcdef0123456789abcdef","buttons":[{"text":"Промо","copy_text":{"text":"   "}}]}`,
		`{"launch":"demo","chatId":-500,"text":"Акция","requestKey":"1123456789abcdef0123456789abcdef","buttons":[{"text":"Длинно","copy_text":{"text":"` + tooLongCopy + `"}}]}`,
	} {
		scriptLaunch(s, 42, "Автор", false, "")
		if c, _ := postJSON(t, base+"/api/posts", bad); c != 422 {
			t.Fatalf("expected 422, got %d for %s", c, bad)
		}
	}
}

func TestStudioMedia(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			t.Error(err)
			return
		}
		if r.FormValue("request_key") == "" {
			t.Error("missing key")
		}
		switch r.URL.Path {
		case "/sendPhoto":
			if len(r.MultipartForm.File["photo"]) != 1 || r.FormValue("has_spoiler") != "true" || r.FormValue("caption_entities") == "" || r.FormValue("reply_markup") == "" {
				t.Error(r.MultipartForm)
			}
			w.Write([]byte(`{"ok":true,"result":{"message_id":1}}`))
		case "/sendMediaGroup":
			var media []params
			if len(r.MultipartForm.File) != 2 || json.Unmarshal([]byte(r.FormValue("media")), &media) != nil || len(media) != 2 || media[0]["caption"] != "Пост" || media[1]["caption"] != nil || media[1]["media"] != "attach://image1" {
				t.Error(r.MultipartForm)
			}
			w.Write([]byte(`{"ok":true,"result":[{"message_id":2},{"message_id":3}]}`))
		default:
			t.Error(r.URL.Path)
		}
	}))
	defer server.Close()
	b := botClient{endpoint: server.URL + "/", http: server.Client()}
	var p publication
	if err := json.Unmarshal([]byte(samplePost), &p); err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 2; i++ {
		p.Images = append(p.Images, photo{[]byte("\x89PNG\r\n\x1a\n"), true})
		if i == 2 {
			p.Button = nil
		}
		if id, err := b.deliver(t.Context(), &p); err != nil || id != int64(i) {
			t.Fatal(id, err)
		}
	}
}

func TestOutboxRestart(t *testing.T) {
	t.Run("disk", func(t *testing.T) { checkQueue(t, "") })
	if dsn := os.Getenv("STUDIO_TEST_DATABASE_URL"); dsn != "" {
		t.Run("postgres", func(t *testing.T) { checkQueue(t, dsn) })
	}
}

func checkQueue(t *testing.T, dsn string) {
	t.Setenv("STUDIO_OUTBOX_DIR", t.TempDir())
	s, b := fakeChat(t)
	b.id = time.Now().UnixNano()
	s.botID = b.id
	a := &api{store: NewChatStore(), bot: b}
	ctx := context.Background()
	if dsn != "" {
		if err := a.store.connectChannels(ctx, dsn, b.id); err != nil {
			t.Fatal(err)
		}
		defer a.store.db.pool.Close()
		defer a.store.db.pool.Exec(ctx, "DELETE FROM studio_outbox WHERE bot_id=$1", b.id)
	}
	reopen := func() {
		q, err := openOutbox(ctx, a)
		if err != nil {
			t.Fatal(err)
		}
		a.queue = q
	}
	reopen()
	srv := httptest.NewServer(newMux(a))
	defer srv.Close()
	now := time.Now()
	var data params
	json.Unmarshal([]byte(samplePost), &data)
	data["due"] = now.Add(time.Hour).UnixMilli()
	submit := func(key string) {
		data["requestKey"] = key
		raw, _ := json.Marshal(data)
		scriptLaunch(s, 42, "Автор", false, "")
		allowChat(s, a.store)
		if c, msg := postJSON(t, srv.URL+"/api/posts", string(raw)); c != 200 {
			t.Fatal(c, msg)
		}
	}
	key := strings.Repeat("a", 32)
	submit(key)
	reopen()
	reopenPost := func(uid int64, key string, want int) string {
		t.Helper()
		scriptLaunch(s, uid, "Автор", false, "")
		c, body := postJSON(t, srv.URL+"/api/reopen", `{"launch":"x","jobKey":"`+key+`"}`)
		if c != want {
			t.Fatalf("reopen %d: %s", c, body)
		}
		return body
	}
	reopenPost(55, key, 404)
	if body := reopenPost(42, key, 200); !strings.Contains(body, "Читать") || !strings.Contains(body, "bold") || !strings.Contains(body, "pending") {
		t.Fatal(body)
	}
	a.sendDue(ctx, now)
	if s.Served("sendMessage") != 0 {
		t.Fatal("too early")
	}
	scriptLaunch(s, 55, "Другой", false, "")
	if c, msg := postJSON(t, srv.URL+"/api/scheduled", `{"launch":"x"}`); c != 200 || strings.Contains(msg, key) {
		t.Fatal(c, msg)
	}
	cancel := func(user int64, want int) {
		scriptLaunch(s, user, "Автор", false, "")
		if c, _ := postJSON(t, srv.URL+"/api/cancel", `{"launch":"x","jobKey":"`+key+`"}`); c != want {
			t.Fatal(c)
		}
	}
	cancel(55, 409)
	cancel(42, 200)
	reopen()
	a.sendDue(ctx, now.Add(2*time.Hour))
	if s.Served("sendMessage") != 0 {
		t.Fatal("cancelled post was sent")
	}

	reopen()
	if a.queue.jobs[key].State != "cancelled" {
		t.Fatal("cancel failed")
	}
	// A retry with the cancelled key must not resurrect the post.
	scriptLaunch(s, 42, "Автор", false, "")
	allowChat(s, a.store)
	raw, _ := json.Marshal(data)
	if c, _ := postJSON(t, srv.URL+"/api/posts", string(raw)); c != 503 {
		t.Fatal("cancelled key retried", c)
	}
	reopenPost(42, key, 404)
	key = strings.Repeat("e", 32)
	submit(key)
	submit(key) // an accepted schedule is idempotent before its due time
	reopen()
	allowChat(s, a.store)
	s.ScriptOK("sendMessage", params{"message_id": 500})
	a.sendDue(ctx, now.Add(2*time.Hour))
	reopen()
	a.sendDue(ctx, now.Add(3*time.Hour))
	if s.Served("sendMessage") != 1 || a.queue.jobs[key].Message != 500 {
		t.Fatal(a.queue.jobs)
	}
	if body := reopenPost(42, key, 200); !strings.Contains(body, "Читать") || !strings.Contains(body, "bold") || !strings.Contains(body, "sent") {
		t.Fatal(body)
	}
	// Media history is available only to its owner and never enters scheduled jobs.
	archiveKey := strings.Repeat("c", 32)
	image := []byte("\x89PNG\r\n\x1a\n")
	archived := publication{ChatID: -500, Text: "Archive", RequestKey: archiveKey, Images: []photo{{Base64: image, Spoiler: true}}}
	if id, err := a.queue.beginImmediate(ctx, 42, false, archived); id != 0 || err != nil {
		t.Fatal(id, err)
	}
	if err := a.queue.finishImmediate(ctx, archiveKey, 501, nil); err != nil {
		t.Fatal(err)
	}
	if id, err := a.queue.beginImmediate(ctx, 42, false, archived); id != 501 || err != nil {
		t.Fatal("lost response retry", id, err)
	}
	if _, err := a.queue.beginImmediate(ctx, 55, false, archived); err == nil {
		t.Fatal("other user reused key")
	}
	altered := archived
	altered.Text = "Different"
	if _, err := a.queue.beginImmediate(ctx, 42, false, altered); err == nil {
		t.Fatal("different payload reused key")
	}
	reopen()
	if body := reopenPost(42, archiveKey, 200); !strings.Contains(body, "image/png") || !strings.Contains(body, "iVBORw0KGgo=") || !strings.Contains(body, "spoiler") {
		t.Fatal(body)
	}
	reopenPost(55, archiveKey, 404)
	scriptLaunch(s, 42, "Автор", false, "")
	if c, body := postJSON(t, srv.URL+"/api/scheduled", `{"launch":"x"}`); c != 200 || strings.Contains(body, archiveKey) {
		t.Fatal(c, body)
	}
	// Legacy completed records may have no payload; text must still be readable.
	legacyKey := strings.Repeat("d", 32)
	legacy := job{Key: legacyKey, User: 42, Chat: -500, Text: "Legacy", Photos: 1, State: "sent", Finished: time.Now().UnixMilli()}
	if err := a.queue.save(ctx, legacy, nil); err != nil {
		t.Fatal(err)
	}
	reopen()
	if body := reopenPost(42, legacyKey, 200); !strings.Contains(body, "Legacy") || !strings.Contains(body, `"mediaCount":1`) {
		t.Fatal(body)
	}
	a.sendDue(ctx, now.Add(31*24*time.Hour))
	reopen()
	if body := reopenPost(42, archiveKey, 200); !strings.Contains(body, "Archive") || !strings.Contains(body, "\"mediaCount\":1") || strings.Contains(body, "iVBORw0KGgo=") {
		t.Fatal("expired archive", body)
	}
	if body := reopenPost(42, key, 200); !strings.Contains(body, "sent") || !strings.Contains(body, "Читать") || !strings.Contains(body, "bold") {
		t.Fatal("scheduled history lost", body)
	}
	if body := reopenPost(42, legacyKey, 200); !strings.Contains(body, "Legacy") {
		t.Fatal(body)
	}
	// Check the actual persisted media bytes, not just the response filtering.
	if p, err := a.queue.load(ctx, archiveKey); err != nil || len(p.Images) != 0 {
		t.Fatal("archive attachments still persisted", err)
	}
	key = strings.Repeat("b", 32)
	submit(key)
	s.ScriptOK("getChat", params{"id": -500, "type": "supergroup"})
	s.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": "left"})
	a.sendDue(ctx, now.Add(2*time.Hour))
	if s.Served("sendMessage") != 1 || a.queue.jobs[key].State != "failed" {
		t.Fatal("permissions not rechecked")
	}
	if body := reopenPost(42, key, 200); !strings.Contains(body, "failed") || !strings.Contains(body, "Читать") {
		t.Fatal(body)
	}

}
