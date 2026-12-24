package main

import (
	"context"
	"encoding/json"
	"testing"
)

func TestChannelDiscoveryAndPublication(t *testing.T) {
	url, svc, store := newTestAPI(t)
	_, bot := fakeChat(t)
	var event update
	if err := json.Unmarshal([]byte(`{"my_chat_member":{"chat":{"id":-700,"type":"channel","title":"Анонсы"},"new_chat_member":{"status":"administrator","can_post_messages":true}}}`), &event); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := bot.handle(context.Background(), store, "", event); err != nil {
			t.Fatal(err)
		}
	}
	if len(store.chatIDs("channel")) != 1 {
		t.Fatal("channel not registered exactly once")
	}
	rights := func(post bool) {
		svc.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": "creator"})
		svc.ScriptOK("getChatMember", params{"user": params{"id": 123, "is_bot": true}, "status": "administrator", "can_post_messages": post})
	}
	chat := params{"id": -700, "type": "channel", "title": "Анонсы"}
	scriptLaunch(svc, 42, "Автор", false, "")
	rights(true)
	svc.ScriptOK("getChat", chat)
	status, body := postJSON(t, url+"/chats", `{"launch":"data"}`)
	var list struct{ Chats []ChatInfo }
	if status != 200 || json.Unmarshal([]byte(body), &list) != nil || len(list.Chats) != 1 || list.Chats[0].Title != "Анонсы" {
		t.Fatal(status, body)
	}
	const post = `{"launch":"data","chatId":-700,"requestKey":"0123456789abcdef0123456789abcdef","text":"Сегодня встреча"}`
	for _, allowed := range []bool{false, true} {
		scriptLaunch(svc, 42, "Автор", false, "")
		svc.ScriptOK("getChat", chat)
		rights(allowed)
		want := 403
		if allowed {
			svc.ScriptOK("sendMessage", params{"message_id": 1})
			want = 200
		}
		if code, msg := postJSON(t, url+"/api/posts", post); code != want {
			t.Fatal(code, msg)
		}
	}
	sent := svc.requests("sendMessage")
	if len(sent) != 1 || sent[0]["chat_id"] != float64(-700) || sent[0]["text"] != "Сегодня встреча" {
		t.Fatal(sent)
	}
}

func TestChannelHiddenWithoutRights(t *testing.T) {
	url, svc, store := newTestAPI(t)
	store.ActivateChat(-33, "Закрытый", "channel")
	for _, path := range []string{"/session", "/chats"} {
		scriptLaunch(svc, 42, "Автор", false, "")
		if path == "/chats" {
			svc.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": "member"})
		}
		code, body := postJSON(t, url+path, `{"launch":"data"}`)
		var result struct{ Chats []ChatInfo }
		if code != 200 || json.Unmarshal([]byte(body), &result) != nil || len(result.Chats) != 0 {
			t.Fatal(code, body)
		}
	}
}
