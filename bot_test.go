package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type testService struct {
	botID   int64
	mu      sync.Mutex
	replies map[string][]params
	calls   map[string][]params
}

func fakeChat(t *testing.T) (*testService, *botClient) {
	t.Helper()
	s := &testService{botID: 123, replies: map[string][]params{}, calls: map[string][]params{}}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		method := strings.TrimPrefix(r.URL.Path, "/bot123:test/")
		var p params
		if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" || json.NewDecoder(r.Body).Decode(&p) != nil {
			t.Error("invalid bot request")
			w.WriteHeader(400)
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		s.calls[method] = append(s.calls[method], p)
		key := fmt.Sprintf("%s:%v", method, p["chat_id"])
		q := s.replies[key]
		if len(q) == 0 {
			key = method
			q = s.replies[key]
		}
		if len(q) == 0 {
			t.Errorf("unexpected %s", method)
			w.WriteHeader(400)
			return
		}
		s.replies[key] = q[1:]
		if code, ok := q[0]["error_code"].(int); ok {
			w.WriteHeader(code)
		}
		json.NewEncoder(w).Encode(q[0])
	}))
	t.Cleanup(ts.Close)
	return s, &botClient{id: 123, endpoint: ts.URL + "/bot123:test/", http: ts.Client()}
}
func (s *testService) queue(k string, p params) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.replies[k] = append(s.replies[k], p)
}
func (s *testService) ScriptOK(k string, v any) { s.queue(k, params{"ok": true, "result": v}) }
func (s *testService) ScriptError(k string, n int, d string) {
	s.queue(k, params{"ok": false, "error_code": n, "description": d})
}
func (s *testService) requests(k string) []params {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.calls[k]
}
func (s *testService) Served(k string) int { return len(s.requests(k)) }

func allowChat(s *testService, store *ChatStore) {
	store.ActivateChat(-500, "Клуб", "supergroup")
	s.ScriptOK("getChat", params{"id": -500, "type": "supergroup", "permissions": params{"can_send_messages": true}})
	s.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": "member"})
	s.ScriptOK("getChatMember", params{"user": params{"id": s.botID, "is_bot": true}, "status": "administrator"})
}

func TestPublishDenied(t *testing.T) {
	url, s, store := newTestAPI(t)
	const body = `{"launch":"data","chatId":-500,"requestKey":"0123456789abcdef0123456789abcdef","text":"Тест"}`
	for _, status := range []string{"unknown", "left", "member", "administrator"} {
		scriptLaunch(s, 42, "Автор", false, "")
		if status != "unknown" {
			store.ActivateChat(-500, "Канал", "channel")
			s.ScriptOK("getChat", params{"id": -500, "type": "channel"})
			s.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": status})
		}
		if code, _ := postJSON(t, url+"/api/posts", body); code != 403 {
			t.Fatal(status, code)
		}
	}
	if s.Served("sendMessage") != 0 {
		t.Fatal("unauthorized send")
	}
}

func TestBotEvents(t *testing.T) {
	s, b := fakeChat(t)
	s.ScriptOK("getMe", params{"pages_granted": true, "pages_key": "test"})
	s.ScriptOK("getWebhookInfo", params{"url": ""})
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := verifyBotConfig(ctx, b); err != nil {
		t.Fatal(err)
	}
	store := NewChatStore()
	s.ScriptOK("getUpdates", []params{
		{"update_id": 1, "message": params{"chat": params{"id": 42, "type": "private"}, "text": "/start"}},
		{"update_id": 2, "message": params{"chat": params{"id": -1, "type": "supergroup", "title": "Клуб"}, "from": params{"id": 42}}},
		{"update_id": 3, "my_chat_member": params{"chat": params{"id": -2, "type": "channel"}, "from": params{"id": 42}, "new_chat_member": params{"status": "administrator"}}},
		{"update_id": 4, "chat_member": params{"chat": params{"id": -1, "type": "supergroup"}, "new_chat_member": params{"status": "member", "user": params{"id": 7}}}},
	})
	s.ScriptOK("sendMessage", params{"message_id": 5})
	s.ScriptError("getUpdates", 409, "conflict")
	if err := b.poll(ctx, store, "https://example.org"); err == nil {
		t.Fatal("expected conflict")
	}
	if s.Served("getUpdates") != 2 || s.requests("getUpdates")[1]["offset"] != float64(5) {
		t.Fatal("offset")
	}
	if s.Served("sendMessage") != 1 {
		t.Fatal("start")
	}
	msg := s.requests("sendMessage")[0]
	markup, _ := json.Marshal(msg["reply_markup"])
	if msg["text"] != welcomeText || !strings.Contains(string(markup), "https://example.org") {
		t.Fatal("button")
	}
	if !store.activeChannel(-2) || !store.activeGroup(-1) {
		t.Fatal("membership")
	}
	b.handle(ctx, store, "", update{UserChange: &change{Chat: wbChat{ID: -1}, New: member{Status: "left", User: wbUser{ID: 7}}}})
	b.handle(ctx, store, "", update{BotChange: &change{Chat: wbChat{ID: -2}, New: member{Status: "kicked"}}})
	b.handle(ctx, store, "", update{UserChange: &change{Chat: wbChat{ID: -1}, New: member{Status: "member", User: wbUser{ID: 9, IsBot: true}}}})
	if store.activeChannel(-2) || !store.activeGroup(-1) {
		t.Fatal("removal or bot membership")
	}
}

func TestChannelPermission(t *testing.T) {
	s, b := fakeChat(t)
	s.ScriptOK("getChat", params{"id": -500, "type": "channel"})
	s.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": "administrator", "can_post_messages": true})
	s.ScriptOK("getChatMember", params{"user": params{"id": 123, "is_bot": true}, "status": "administrator", "can_post_messages": true})
	if ok, err := b.mayPublish(context.Background(), -500, 42, true); err != nil || !ok {
		t.Fatal(err)
	}
	if s.requests("getChatMember")[0]["user_id"] != float64(42) {
		t.Fatal("wrong user")
	}
}

func TestPollConflictKeepsHTTP(t *testing.T) {
	s, b := fakeChat(t)
	a := &api{bot: b, store: NewChatStore()}
	a.polling.Store(true)
	ts := httptest.NewServer(newMux(a))
	defer ts.Close()

	if code, body := get(t, ts.URL+"/health"); code != 200 || !strings.Contains(body, `"polling":true`) {
		t.Fatal(code, body)
	}
	s.ScriptError("getUpdates", 409, "conflict")
	a.runBotPolling(context.Background(), "https://example.org")
	if code, body := get(t, ts.URL+"/health"); code != 200 || !strings.Contains(body, `"polling":false`) {
		t.Fatal(code, body)
	}
	if code, _ := postJSON(t, ts.URL+"/session", `{}`); code != 401 {
		t.Fatal("authentication weakened:", code)
	}
	scriptLaunch(s, 42, "Автор", true, "8125")
	if code, body := postJSON(t, ts.URL+"/session", `{"launch":"data"}`); code != 200 {
		t.Fatal(code, body)
	}
	if s.Served("getUpdates") != 1 {
		t.Fatal("polling conflict must not retry automatically")
	}
}
