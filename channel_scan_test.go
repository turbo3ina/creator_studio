package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

func TestPublishTargetsConcurrentAndPartial(t *testing.T) {
	store := NewChatStore()
	for n := int64(1); n <= 12; n++ {
		typ := "channel"
		if n > 6 {
			typ = "supergroup"
		}
		store.ActivateChat(-n, "", typ)
	}
	var active, peak atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var p struct {
			ChatID int64 `json:"chat_id"`
			UserID int64 `json:"user_id"`
		}
		if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
			t.Error(err)
			w.WriteHeader(400)
			return
		}
		n := active.Add(1)
		defer active.Add(-1)
		for old := peak.Load(); n > old && !peak.CompareAndSwap(old, n); old = peak.Load() {
		}
		time.Sleep(15 * time.Millisecond)
		if p.ChatID == -3 {
			w.WriteHeader(503)
			return
		}
		if p.ChatID == -8 {
			w.WriteHeader(403)
			return
		}
		var result params
		switch r.URL.Path {
		case "/getChat":
			typ := "channel"
			if p.ChatID < -6 {
				typ = "supergroup"
			}
			result = params{"id": p.ChatID, "type": typ, "title": fmt.Sprintf("Chat %02d", -p.ChatID)}
		case "/getChatMember":
			status := "creator"
			if p.UserID == 42 && p.ChatID == -2 {
				status = "member" // Cannot post in a channel.
			}
			if p.UserID == 123 && p.ChatID == -9 {
				status = "kicked"
			}
			result = params{"user": params{"id": p.UserID, "is_bot": p.UserID == 123}, "status": status}
		default:
			t.Error("unexpected request", r.URL.Path)
			w.WriteHeader(400)
			return
		}
		writeJSON(w, 200, params{"ok": true, "result": result})
	}))
	defer ts.Close()
	a := api{store: store, bot: &botClient{id: 123, endpoint: ts.URL + "/", http: ts.Client()}}
	list, partial := a.publishTargets(context.Background(), 42)
	want := []int64{-1, -4, -5, -6, -7, -10, -11, -12}
	if !partial || len(list) != len(want) {
		t.Fatalf("list=%+v, partial=%v", list, partial)
	}
	for i, id := range want {
		if list[i].ID != id {
			t.Fatalf("unexpected or unsorted targets: %+v", list)
		}
	}
	if n := peak.Load(); n < 2 || n > 4 {
		t.Fatalf("peak concurrent checks=%d, want 2..4", n)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	list, partial = a.publishTargets(ctx, 42)
	if !partial || len(list) != 0 {
		t.Fatalf("cancelled scan returned %+v, partial=%v", list, partial)
	}
}

func TestChatsReportsVerifiedSubsetAfterTransientFailure(t *testing.T) {
	url, svc, store := newTestAPI(t)
	store.ActivateChat(-31, "", "channel")
	store.ActivateChat(-32, "", "supergroup")
	scriptLaunch(svc, 42, "Автор", false, "")
	svc.ScriptOK("getChatMember:-31", params{"user": params{"id": 42}, "status": "creator"})
	svc.ScriptOK("getChatMember:-31", params{"user": params{"id": 123, "is_bot": true}, "status": "creator"})
	svc.ScriptOK("getChat:-31", params{"id": -31, "type": "channel", "title": "Разрешён"})
	svc.ScriptError("getChat:-32", 503, "temporarily unavailable")
	code, body := postJSON(t, url+"/chats", `{"launch":"data"}`)
	var resp struct {
		Chats   []ChatInfo
		Partial bool
	}
	if code != 200 || json.Unmarshal([]byte(body), &resp) != nil || !resp.Partial || len(resp.Chats) != 1 || resp.Chats[0].ID != -31 {
		t.Fatal(code, body)
	}
	if !store.activeGroup(-32) {
		t.Fatal("transient failure removed stored recipient")
	}
}
