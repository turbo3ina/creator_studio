package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

type unreadBody struct{ reads int }

func (b *unreadBody) Read(p []byte) (int, error) {
	b.reads++
	return 0, io.EOF
}

func TestPublicationLimitsBeforeBodyRead(t *testing.T) {
	for _, tc := range []struct {
		name   string
		header string
		length int64
		busy   bool
		want   int
	}{
		{"busy", "valid", 0, true, 429},
		{"legacy large", "", maxBodyBytes + 1, false, 413},
		{"bad header", "%zz", 0, false, 401},
		{"oversize header", strings.Repeat("a", 3*maxBodyBytes+1), 0, false, 401},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if tc.busy {
				if !acquirePublicationSlot() {
					t.Fatal("slot unavailable")
				}
				defer releasePublicationSlot()
			}
			body := new(unreadBody)
			r := httptest.NewRequest(http.MethodPost, "/api/posts", body)
			r.ContentLength = tc.length
			r.Header.Set("X-Studio-Launch", tc.header)
			w := httptest.NewRecorder()
			a := &api{}
			if tc.busy {
				svc, bot := fakeChat(t)
				a.bot = bot
				scriptLaunch(svc, 42, "Автор", false, "")
			}
			a.post(w, r)
			if w.Code != tc.want || body.reads != 0 {
				t.Fatalf("status=%d body reads=%d: %s", w.Code, body.reads, w.Body.String())
			}
		})
	}
	r := httptest.NewRequest(http.MethodPost, "/api/posts", strings.NewReader("{\"launch\":\""+strings.Repeat("x", maxBodyBytes)+"\"}"))
	r.ContentLength = -1
	w := httptest.NewRecorder()
	(&api{}).post(w, r)
	if w.Code != 413 || !strings.Contains(w.Body.String(), "Откройте Студию заново") {
		t.Fatalf("legacy chunked %d: %s", w.Code, w.Body.String())
	}
}

func TestPublicationHeaderAuthBeforeBody(t *testing.T) {
	svc, bot := fakeChat(t)
	a := &api{bot: bot, store: NewChatStore()}
	svc.ScriptOK("getLaunchUser", params{"user": params{"id": 42}, "auth_date": time.Now().Unix() - maxLaunchAge - 100})
	body := new(unreadBody)
	r := httptest.NewRequest(http.MethodPost, "/api/posts", body)
	r.Header.Set("X-Studio-Launch", "stale")
	w := httptest.NewRecorder()
	a.post(w, r)
	if w.Code != 401 || body.reads != 0 {
		t.Fatalf("status=%d body reads=%d: %s", w.Code, body.reads, w.Body.String())
	}
	launch := "query+auth% данные"
	scriptLaunch(svc, 42, "Автор", false, "")
	allowChat(svc, a.store)
	svc.ScriptOK("sendMessage", params{"message_id": 123})
	data := map[string]any{
		"launch":     launch,
		"chatId":     -500,
		"requestKey": strings.Repeat("a", 32),
		"text":       "Фото",
		"padding":    strings.Repeat("x", maxBodyBytes+1),
	}
	raw, err := json.Marshal(data)
	if err != nil || len(raw) <= maxBodyBytes {
		t.Fatal("fixture too small", err)
	}
	r = httptest.NewRequest(http.MethodPost, "/api/posts", strings.NewReader(string(raw)))
	r.Header.Set("X-Studio-Launch", url.PathEscape(launch))
	w = httptest.NewRecorder()
	a.post(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "123") || svc.requests("getLaunchUser")[1]["launch_data"] != launch {
		t.Fatalf("status=%d: %s", w.Code, w.Body.String())
	}
}

func TestImmediatePostRetryReceipt(t *testing.T) {
	t.Setenv("STUDIO_OUTBOX_DIR", t.TempDir())
	svc, bot := fakeChat(t)
	a := &api{bot: bot, store: NewChatStore()}
	reopen := func() {
		t.Helper()
		q, err := openOutbox(t.Context(), a)
		if err != nil {
			t.Fatal(err)
		}
		a.queue = q
	}
	reopen()
	submit := func(body string, want int, contains string) {
		t.Helper()
		scriptLaunch(svc, 42, "Автор", false, "")
		allowChat(svc, a.store)
		r := httptest.NewRequest(http.MethodPost, "/api/posts", strings.NewReader(body))
		w := httptest.NewRecorder()
		a.post(w, r)
		if w.Code != want || !strings.Contains(w.Body.String(), contains) {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
	}
	svc.ScriptOK("sendMessage", params{"message_id": 701})
	submit(samplePost, 200, "701")
	reopen()
	submit(samplePost, 200, "701")
	submit(strings.Replace(samplePost, "Пост", "Другой пост", 1), 409, "Проверьте чат")
	if svc.Served("sendMessage") != 1 {
		t.Fatal("duplicate immediate delivery")
	}
	other := strings.Replace(samplePost, "0123456789abcdef0123456789abcdef", strings.Repeat("d", 32), 1)
	svc.ScriptError("sendMessage", 500, "no receipt")
	submit(other, 502, "Проверьте чат")
	reopen()
	submit(other, 409, "Проверьте чат")
	if svc.Served("sendMessage") != 2 {
		t.Fatal("uncertain immediate delivery retried")
	}
}
