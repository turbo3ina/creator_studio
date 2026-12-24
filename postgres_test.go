package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
	"time"
)

func TestPostgresConfigError(t *testing.T) {
	err := NewChatStore().connectChannels(context.Background(), "postgresql://private-secret@%zz", 1)
	if err == nil || strings.Contains(err.Error(), "private-secret") {
		t.Fatal("expected sanitized error")
	}
}

func TestPostgresChannelRestart(t *testing.T) {
	dsn := os.Getenv("STUDIO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set STUDIO_TEST_DATABASE_URL to a disposable PostgreSQL database")
	}
	ctx := context.Background()
	botID := time.Now().UnixNano()
	open := func(id int64) *ChatStore {
		t.Helper()
		s := NewChatStore()
		if err := s.connectChannels(ctx, dsn, id); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(s.db.pool.Close)
		return s
	}
	svc, b := fakeChat(t)
	b.id = botID
	event := func(s *ChatStore, raw string) error {
		t.Helper()
		var u update
		if err := json.Unmarshal([]byte(raw), &u); err != nil {
			t.Fatal(err)
		}
		return b.handle(ctx, s, "", u)
	}
	const added = `{"my_chat_member":{"chat":{"id":-700,"type":"channel","title":"Test"},"new_chat_member":{"status":"administrator","can_post_messages":true}}}`
	const post = `{"channel_post":{"chat":{"id":-700,"type":"channel","title":"Test"}}}`
	const removed = `{"my_chat_member":{"chat":{"id":-700,"type":"channel"},"new_chat_member":{"status":"kicked"}}}`
	s := open(botID)
	for _, raw := range []string{added, added, post, `{"message":{"chat":{"id":-701,"type":"supergroup"}}}`} {
		if err := event(s, raw); err != nil {
			t.Fatal(err)
		}
	}
	s.db.pool.Close()
	if err := event(s, post); err != nil {
		t.Fatal("duplicate discovery accessed database")
	}
	if err := event(s, removed); !errors.Is(err, errChannelWrite) || !s.activeChannel(-700) {
		t.Fatal("failed write changed local state")
	}
	other := open(botID + 1)
	if len(other.chatIDs("channel")) != 0 || len(other.chatIDs("supergroup")) != 0 {
		t.Fatal("unexpected chat for other bot")
	}
	s = open(botID)
	if len(s.chatIDs("channel")) != 1 || !s.activeChannel(-700) || !s.activeGroup(-701) {
		t.Fatal("missing persisted channel or group")
	}
	a := api{store: s, bot: b}
	svc.ScriptOK("getChatMember:-700", params{"user": params{"id": 42}, "status": "member"})
	svc.ScriptError("getChat:-701", 400, "not in group")
	if list, _ := a.publishTargets(ctx, 42); len(list) != 0 {
		t.Fatal("restored ID bypassed permission check")
	}
	svc.ScriptOK("getChatMember:-700", params{"user": params{"id": 42}, "status": "creator"})
	svc.ScriptOK("getChatMember:-700", params{"user": params{"id": botID, "is_bot": true}, "status": "administrator", "can_post_messages": true})
	svc.ScriptOK("getChat:-700", params{"id": -700, "type": "channel", "title": "New title"})
	svc.ScriptOK("getChat:-701", params{"id": -701, "type": "supergroup", "title": "Restored group", "permissions": params{"can_send_messages": true}})
	svc.ScriptOK("getChatMember:-701", params{"user": params{"id": 42}, "status": "member"})
	svc.ScriptOK("getChatMember:-701", params{"user": params{"id": botID, "is_bot": true}, "status": "member"})
	if list, partial := a.publishTargets(ctx, 42); partial || len(list) != 2 ||
		list[0].ID != -700 || list[0].Title != "New title" ||
		list[1].ID != -701 || list[1].Title != "Restored group" {
		t.Fatalf("restored chats not available: %+v partial=%v", list, partial)
	}
	for _, raw := range []string{removed, removed} {
		if err := event(s, raw); err != nil {
			t.Fatal(err)
		}
	}
	s.db.pool.Close()
	s = open(botID)
	if s.activeChannel(-700) {
		t.Fatal("removed bot restored")
	}
	if err := event(s, post); err != nil {
		t.Fatal(err)
	}
	s.db.pool.Close()
	s = open(botID)
	if !s.activeChannel(-700) {
		t.Fatal("channel_post was not saved")
	}
	if err := event(s, removed); err != nil {
		t.Fatal(err)
	}
	if err := event(s, `{"my_chat_member":{"chat":{"id":-701,"type":"supergroup"},"new_chat_member":{"status":"kicked"}}}`); err != nil {
		t.Fatal(err)
	}
	if open(botID).activeGroup(-701) {
		t.Fatal("removed group restored")
	}
}
