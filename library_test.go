package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"
)

func TestLibraryRequiresVerifiedLaunch(t *testing.T) {
	url, svc, _ := newTestAPI(t)
	if code, _ := postJSON(t, url+"/api/library", `{"action":"list","userId":42}`); code != 401 {
		t.Fatal(code)
	}
	scriptLaunch(svc, 42, "Автор", false, "")
	if code, _ := postJSON(t, url+"/api/library", `{"launch":"data","action":"list"}`); code != 503 {
		t.Fatal(code)
	}
}
func TestLibraryPostgres(t *testing.T) {
	dsn := os.Getenv("STUDIO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	id := time.Now().UnixNano()
	store := NewChatStore()
	if err := store.connectChannels(ctx, dsn, id); err != nil {
		t.Fatal(err)
	}
	defer store.db.pool.Close()
	defer store.db.pool.Exec(ctx, "DELETE FROM studio_library WHERE bot_id=$1", id)
	svc, bot := fakeChat(t)
	bot.id = id
	a := &api{store: store, bot: bot}
	ts := httptest.NewServer(newMux(a))
	defer ts.Close()
	call := func(uid int64, body string, want int) string {
		t.Helper()
		scriptLaunch(svc, uid, "Test", false, "")
		code, res := postJSON(t, ts.URL+"/api/library", body)
		if code != want {
			t.Fatalf("%d: %s", code, res)
		}
		return res
	}
	call(42, `{"launch":"data","action":"import","kind":"draft","id":"draft_1","item":{"id":"draft_1","userId":99,"text":"old"}}`, 200)
	call(42, `{"launch":"data","action":"save","kind":"draft","id":"draft_1","item":{"id":"draft_1","text":"new"}}`, 200)
	call(42, `{"launch":"data","action":"import","kind":"draft","id":"draft_1","item":{"id":"draft_1","text":"old"}}`, 200)
	call(42, `{"launch":"data","action":"save","kind":"template","id":"tpl_u_1","item":{"id":"tpl_u_1","name":"Template","contentJson":{}}}`, 200)
	a.recordHistory(ctx, 42, "Author", publication{ChatID: -1, Text: "Post", RequestKey: "0123456789abcdef0123456789abcdef"}, 123, "Chat")
	list := func(uid int64) map[string][]map[string]any {
		t.Helper()
		var rows map[string][]map[string]any
		if err := json.Unmarshal([]byte(call(uid, `{"launch":"data","action":"list"}`, http.StatusOK)), &rows); err != nil {
			t.Fatal(err)
		}
		return rows
	}
	r := list(42)
	if len(r["draft"]) != 1 || r["draft"][0]["text"] != "new" || r["draft"][0]["userId"] != float64(42) || len(r["template"]) != 4 || len(r["post"]) != 1 {
		t.Fatal(r)
	}
	other := list(99)
	if len(other["draft"])+len(other["post"]) != 0 || len(other["template"]) != 3 {
		t.Fatal(other)
	}
	call(42, `{"launch":"data","action":"delete","kind":"draft","id":"draft_1"}`, 200)
	call(42, `{"launch":"data","action":"import","kind":"draft","id":"draft_1","item":{"id":"draft_1","text":"old"}}`, 200)
	call(42, `{"launch":"data","action":"save","kind":"draft","id":"draft_1","item":{"id":"draft_1","text":"stale"}}`, 409)
	if len(list(42)["draft"]) != 0 {
		t.Fatal("deleted draft resurrected")
	}
	// Removing a seeded default must never affect another user or be re-seeded.
	call(42, `{"launch":"data","action":"delete","kind":"template","id":"tpl_wb_picks"}`, 200)
	for _, item := range list(42)["template"] {
		if item["id"] == "tpl_wb_picks" {
			t.Fatal("deleted default restored")
		}
	}
	if len(list(42)["template"]) != 3 || len(list(99)["template"]) != 3 {
		t.Fatal("default templates not scoped")
	}
	call(99, `{"launch":"data","action":"delete","kind":"template","id":"tpl_announcement"}`, 200)
	if len(list(99)["template"]) != 2 {
		t.Fatal("second user's delete failed")
	}
	// Reload from separate connection, verify persistence and bot isolation.
	restarted := NewChatStore()
	if err := restarted.connectChannels(ctx, dsn, id); err != nil {
		t.Fatal(err)
	}
	defer restarted.db.pool.Close()
	rows, err := restarted.db.listLibrary(ctx, 42)
	if err != nil || len(rows["template"]) != 3 || len(rows["post"]) != 1 {
		t.Fatal(err, rows)
	}
	otherBot := &channelDB{pool: restarted.db.pool, botID: id + 1}
	defer restarted.db.pool.Exec(ctx, "DELETE FROM studio_library WHERE bot_id=$1", id+1)
	rows, err = otherBot.listLibrary(ctx, 42)
	if err != nil || len(rows["template"]) != 3 || len(rows["post"]) != 0 {
		t.Fatal(err, rows)
	}
}
