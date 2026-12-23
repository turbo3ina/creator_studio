package main

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestGroupVisibleWithoutPriorUserMessage(t *testing.T) {
	url, svc, store := newTestAPI(t)
	_, bot := fakeChat(t)
	var event update
	if err := json.Unmarshal([]byte(`{"my_chat_member":{"chat":{"id":-500,"type":"supergroup"},"from":{"id":7},"new_chat_member":{"user":{"id":123,"is_bot":true},"status":"member"}}}`), &event); err != nil {
		t.Fatal(err)
	}
	if err := bot.handle(context.Background(), store, "", event); err != nil {
		t.Fatal(err)
	}
	if !store.activeGroup(-500) {
		t.Fatal("group not discovered")
	}
	for _, tc := range []struct {
		userStatus, botStatus string
		want                  bool
	}{
		{"member", "member", true},
		{"administrator", "administrator", true},
		{"left", "administrator", false},
		{"member", "kicked", false},
	} {
		scriptLaunch(svc, 42, "Автор", false, "")
		svc.ScriptOK("getChat", params{"id": -500, "type": "supergroup", "title": "Новая группа", "permissions": params{"can_send_messages": true}})
		svc.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": tc.userStatus})
		if tc.userStatus != "left" {
			svc.ScriptOK("getChatMember", params{"user": params{"id": 123, "is_bot": true}, "status": tc.botStatus})
		}
		code, body := postJSON(t, url+"/chats", `{"launch":"data"}`)
		if code != 200 || strings.Contains(body, "Новая группа") != tc.want {
			t.Fatal(tc, code, body)
		}
	}
	// The author has never sent a message in this group; current rights suffice.
	scriptLaunch(svc, 42, "Автор", false, "")
	svc.ScriptOK("getChat", params{"id": -500, "type": "supergroup", "permissions": params{"can_send_messages": true}})
	svc.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": "member"})
	svc.ScriptOK("getChatMember", params{"user": params{"id": 123, "is_bot": true}, "status": "member"})
	svc.ScriptOK("sendMessage", params{"message_id": 900})
	if code, body := postJSON(t, url+"/api/posts", samplePost); code != 200 || !strings.Contains(body, "900") {
		t.Fatal(code, body)
	}
	// Removed bot disappears from every user's list, without another WB request.
	event.BotChange.New.Status = "kicked"
	if err := bot.handle(context.Background(), store, "", event); err != nil {
		t.Fatal(err)
	}
	scriptLaunch(svc, 42, "Автор", false, "")
	if code, body := postJSON(t, url+"/chats", `{"launch":"data"}`); code != 200 || strings.Contains(body, "-500") {
		t.Fatal(code, body)
	}
	scriptLaunch(svc, 42, "Автор", false, "")
	if code, _ := postJSON(t, url+"/api/posts", samplePost); code != 403 {
		t.Fatal(code)
	}
	if svc.Served("sendMessage") != 1 {
		t.Fatal("unauthorized publication")
	}
}

func TestGroupRecoveryFromVerifiedLaunch(t *testing.T) {
	url, svc, store := newTestAPI(t)
	svc.ScriptOK("getLaunchUser", params{"user": params{"id": 42}, "auth_date": time.Now().Unix(), "chat": params{"id": -500, "type": "supergroup"}})
	for i := 0; i < 2; i++ {
		svc.ScriptOK("getChat", params{"id": -500, "type": "supergroup", "title": "Ранее добавленная"})
		svc.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": "creator"})
		svc.ScriptOK("getChatMember", params{"user": params{"id": 123, "is_bot": true}, "status": "administrator"})
	}
	code, body := postJSON(t, url+"/chats", `{"launch":"data","chat_id":999}`)
	if code != 200 || !strings.Contains(body, "Ранее добавленная") || !store.activeGroup(-500) || store.activeGroup(999) {
		t.Fatal(code, body)
	}
}
