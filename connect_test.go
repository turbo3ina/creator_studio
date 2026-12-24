package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

func TestPrepareChatConnection(t *testing.T) {
	url, svc, _ := newTestAPI(t)
	if code, _ := postJSON(t, url+"/api/connect-chat", `{}`); code != 401 {
		t.Fatal(code)
	}
	scriptLaunch(svc, 42, "Автор", false, "")
	if code, _ := postJSON(t, url+"/api/connect-chat", `{"launch":"data","connectType":"private"}`); code != 400 {
		t.Fatal(code)
	}
	for _, kind := range []string{"channel", "supergroup"} {
		scriptLaunch(svc, 42, "Автор", false, "")
		svc.ScriptOK("savePreparedKeyboardButton", params{"id": "prepared"})
		code, body := postJSON(t, url+"/api/connect-chat", `{"launch":"data","connectType":"`+kind+`","user_id":999}`)
		if code != http.StatusOK || !strings.Contains(body, `"id":"prepared"`) {
			t.Fatal(code, body)
		}
		calls := svc.requests("savePreparedKeyboardButton")
		req := calls[len(calls)-1]
		if req["user_id"] != float64(42) {
			t.Fatal("wrong user")
		}
		button := req["button"].(map[string]any)["request_chat"].(map[string]any)
		rights := button["bot_administrator_rights"].(map[string]any)
		if button["bot_is_member"] != false || button["chat_is_channel"] != (kind == "channel") || rights["can_post_messages"] != (kind == "channel") || rights["can_promote_members"] != false || rights["can_delete_messages"] != false {
			t.Fatal(button)
		}
	}
	scriptLaunch(svc, 42, "Автор", false, "")
	svc.ScriptError("savePreparedKeyboardButton", 400, "unavailable")
	if code, _ := postJSON(t, url+"/api/connect-chat", `{"launch":"data","connectType":"channel"}`); code != 502 {
		t.Fatal(code)
	}
}
func TestChatSharedConnectsExistingGroup(t *testing.T) {
	_, bot := fakeChat(t)
	store := NewChatStore()
	var u update
	if err := json.Unmarshal([]byte(`{"message":{"chat":{"id":42,"type":"private"},"from":{"id":42},"chat_shared":{"request_id":4101,"chat_id":-99}}}`), &u); err != nil {
		t.Fatal(err)
	}
	if err := bot.handle(context.Background(), store, "", u); err != nil {
		t.Fatal(err)
	}
	if !store.activeGroup(-99) {
		t.Fatal("group not registered")
	}
	if err := bot.handle(context.Background(), store, "", u); err != nil {
		t.Fatal(err)
	}
	if len(store.chatIDs("supergroup")) != 1 {
		t.Fatal("duplicate group")
	}
	u.Message.Shared.RequestID = 4102
	u.Message.Shared.ChatID = -199
	for i := 0; i < 2; i++ {
		if err := bot.handle(context.Background(), store, "", u); err != nil {
			t.Fatal(err)
		}
	}
	if !store.activeChannel(-199) || len(store.chatIDs("channel")) != 1 {
		t.Fatal("channel not registered exactly once")
	}
}

// Native selection can return an already connected chat. Replayed service
// events must remain idempotent even after a PostgreSQL-backed restart.
func TestPostgresChatSharedReplay(t *testing.T) {
	dsn := os.Getenv("STUDIO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set STUDIO_TEST_DATABASE_URL to a disposable PostgreSQL database")
	}
	ctx := context.Background()
	_, bot := fakeChat(t)
	bot.id = time.Now().UnixNano()
	open := func() *ChatStore {
		t.Helper()
		s := NewChatStore()
		if err := s.connectChannels(ctx, dsn, bot.id); err != nil {
			t.Fatal(err)
		}
		return s
	}
	var group, channel update
	for _, tc := range []struct {
		raw string
		u   *update
	}{
		{`{"message":{"chat":{"id":42,"type":"private"},"from":{"id":42},"chat_shared":{"request_id":4101,"chat_id":-99}}}`, &group},
		{`{"message":{"chat":{"id":42,"type":"private"},"from":{"id":42},"chat_shared":{"request_id":4102,"chat_id":-199}}}`, &channel},
	} {
		if err := json.Unmarshal([]byte(tc.raw), tc.u); err != nil {
			t.Fatal(err)
		}
	}
	for range 2 {
		s := open()
		for range 2 {
			for _, u := range []update{group, channel} {
				if err := bot.handle(ctx, s, "", u); err != nil {
					s.db.pool.Close()
					t.Fatal(err)
				}
			}
		}
		if len(s.chatIDs("supergroup")) != 1 || !s.activeGroup(-99) ||
			len(s.chatIDs("channel")) != 1 || !s.activeChannel(-199) {
			s.db.pool.Close()
			t.Fatal("duplicate or missing chat")
		}
		for _, table := range []string{"studio_channels", "studio_groups"} {
			var count int
			if err := s.db.pool.QueryRow(ctx, "SELECT count(*) FROM "+table+" WHERE bot_id=$1", bot.id).Scan(&count); err != nil || count != 1 {
				s.db.pool.Close()
				t.Fatalf("duplicate or missing rows in %s: %d, %v", table, count, err)
			}
		}
		s.db.pool.Close()
	}
}

func TestConnectStatusCorrelatesTrustedSelection(t *testing.T) {
	url, svc, store := newTestAPI(t)
	_, bot := fakeChat(t)
	ctx := context.Background()
	store.ActivateChat(-700, "", "channel")
	if code, _ := postJSON(t, url+"/api/connect-status", `{"requestId":1}`); code != 401 {
		t.Fatal("status requires verified launch", code)
	}
	prepare := func(kind string) int {
		t.Helper()
		scriptLaunch(svc, 42, "Автор", false, "")
		svc.ScriptOK("savePreparedKeyboardButton", params{"id": "prepared"})
		code, body := postJSON(t, url+"/api/connect-chat", fmt.Sprintf(`{"launch":"data","connectType":%q}`, kind))
		var resp struct {
			ID        string
			RequestID int
		}
		if code != 200 || json.Unmarshal([]byte(body), &resp) != nil || resp.ID != "prepared" || connectionKind(resp.RequestID) != kind || resp.RequestID < connectIDStart {
			t.Fatal(code, body)
		}
		calls := svc.requests("savePreparedKeyboardButton")
		button := calls[len(calls)-1]["button"].(map[string]any)["request_chat"].(map[string]any)
		if button["request_id"] != float64(resp.RequestID) {
			t.Fatal("response and native request must correlate", button, resp)
		}
		return resp.RequestID
	}
	type result struct {
		Pending          bool
		ChatID           int64
		AlreadyConnected bool
	}
	status := func(id int, user int64, wantCode int) result {
		t.Helper()
		scriptLaunch(svc, user, "Автор", false, "")
		code, body := postJSON(t, url+"/api/connect-status", fmt.Sprintf(`{"launch":"data","requestId":%d}`, id))
		var resp result
		if code != wantCode || json.Unmarshal([]byte(body), &resp) != nil {
			t.Fatal(code, body)
		}
		return resp
	}
	share := func(id int, user, chatID int64) {
		t.Helper()
		var u update
		raw := fmt.Sprintf(`{"message":{"chat":{"id":%d,"type":"private"},"from":{"id":%d},"chat_shared":{"request_id":%d,"chat_id":%d}}}`, user, user, id, chatID)
		if err := json.Unmarshal([]byte(raw), &u); err != nil {
			t.Fatal(err)
		}
		if err := bot.handle(ctx, store, "", u); err != nil {
			t.Fatal(err)
		}
	}
	first, second := prepare("channel"), prepare("supergroup")
	if first == second {
		t.Fatal("request IDs must be unique")
	}
	if r := status(first, 42, 200); !r.Pending || r.ChatID != 0 {
		t.Fatal(r)
	}
	if r := status(first, 43, 404); r.ChatID != 0 {
		t.Fatal("leaked another user's receipt", r)
	}
	share(first, 43, -701) // Valid platform event but from the wrong author.
	if r := status(first, 42, 200); !r.Pending || store.activeChannel(-701) {
		t.Fatal("wrong author fulfilled request", r)
	}
	share(first, 42, -700)
	if r := status(first, 42, 200); r.Pending || r.ChatID != -700 || !r.AlreadyConnected {
		t.Fatal("known chat not detected", r)
	}
	if r := status(second, 42, 200); !r.Pending {
		t.Fatal("different request was fulfilled", r)
	}
	share(first, 42, -702) // Replaying even a changed selection cannot overwrite the first receipt.
	if r := status(first, 42, 200); r.ChatID != -700 || store.activeChannel(-702) {
		t.Fatal("receipt overwritten", r)
	}
	// Membership can be observed before chat_shared for a NEW selection.
	store.ActivateChat(-999, "", "supergroup")
	share(second, 42, -999)
	if r := status(second, 42, 200); r.Pending || r.ChatID != -999 || r.AlreadyConnected {
		t.Fatal("new recipient mistaken for duplicate", r)
	}
	if r := status(first, 43, 404); r.ChatID != 0 {
		t.Fatal("leaked completed receipt", r)
	}
	store.mu.Lock()
	receipt := store.connections[first]
	receipt.expires = time.Now().Add(-time.Second)
	store.connections[first] = receipt
	store.mu.Unlock()
	if r := status(first, 42, 404); r.ChatID != 0 {
		t.Fatal("expired receipt exposed", r)
	}
}

func TestConnectReceiptRegistryBoundedAndExpires(t *testing.T) {
	store := NewChatStore()
	for range maxConnectReceipts {
		if _, ok := store.newConnection(42, true); !ok {
			t.Fatal("unexpected limit")
		}
	}
	if _, ok := store.newConnection(42, true); ok {
		t.Fatal("unbounded receipt registry")
	}
	store.mu.Lock()
	for id, r := range store.connections {
		r.expires = time.Now().Add(-time.Second)
		store.connections[id] = r
	}
	store.mu.Unlock()
	if _, ok := store.newConnection(42, false); !ok || len(store.connections) != 1 {
		t.Fatal("expired receipts not removed")
	}
}
