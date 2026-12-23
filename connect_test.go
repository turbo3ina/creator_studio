package main

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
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
	if !store.activeChannel(-199) || len(store.channelIDs()) != 1 {
		t.Fatal("channel not registered exactly once")
	}
}
