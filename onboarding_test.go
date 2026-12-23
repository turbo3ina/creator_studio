package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"testing"
	"time"
)

func TestOnboardingRequiresVerifiedLaunch(t *testing.T) {
	url, svc, _ := newTestAPI(t)
	if code, _ := postJSON(t, url+"/api/onboarding", `{"status":"completed","step":"library","userId":42}`); code != 401 {
		t.Fatal(code)
	}
	scriptLaunch(svc, 42, "Автор", false, "")
	if code, _ := postJSON(t, url+"/api/onboarding", `{"launch":"data","status":"completed","step":"editor"}`); code != 400 {
		t.Fatal(code)
	}
	scriptLaunch(svc, 42, "Автор", false, "")
	if code, _ := postJSON(t, url+"/api/onboarding", `{"launch":"data","status":"completed","step":"library"}`); code != 503 {
		t.Fatal(code)
	}
}
func TestOnboardingPostgres(t *testing.T) {
	dsn := os.Getenv("STUDIO_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	ctx := context.Background()
	id := time.Now().UnixNano()
	open := func(botID int64) *ChatStore {
		t.Helper()
		s := NewChatStore()
		if err := s.connectChannels(ctx, dsn, botID); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(s.db.pool.Close)
		return s
	}
	s := open(id)
	svc, bot := fakeChat(t)
	bot.id = id
	a := &api{store: s, bot: bot}
	ts := httptest.NewServer(newMux(a))
	defer ts.Close()
	session := func(uid int64, name string) onboardingState {
		t.Helper()
		scriptLaunch(svc, uid, name, false, "")
		code, body := postJSON(t, ts.URL+"/session", `{"launch":"data"}`)
		var got struct{ Onboarding onboardingState }
		if code != 200 || json.Unmarshal([]byte(body), &got) != nil {
			t.Fatalf("%d: %s", code, body)
		}
		return got.Onboarding
	}
	change := func(uid int64, body string, want onboardingState) {
		t.Helper()
		scriptLaunch(svc, uid, "Автор", false, "")
		code, res := postJSON(t, ts.URL+"/api/onboarding", body)
		var got onboardingState
		if code != 200 || json.Unmarshal([]byte(res), &got) != nil || got != want {
			t.Fatalf("%d: %s want %+v", code, res, want)
		}
	}
	if got := session(42, "Первый автор"); got != (onboardingState{"new", "connect"}) {
		t.Fatal(got)
	}
	if got := session(99, "Второй автор"); got != (onboardingState{"new", "connect"}) {
		t.Fatal(got)
	}
	change(42, `{"launch":"data","status":"in_progress","step":"preview","userId":99,"botId":777}`, onboardingState{"in_progress", "preview"})
	if got := session(42, "Новое имя"); got != (onboardingState{"in_progress", "preview"}) {
		t.Fatal(got)
	}
	change(42, `{"launch":"data","status":"completed","step":"library"}`, onboardingState{"completed", "library"})
	var finished time.Time
	if err := s.db.pool.QueryRow(ctx, "SELECT onboarding_finished_at FROM studio_users WHERE bot_id=$1 AND user_id=42", id).Scan(&finished); err != nil {
		t.Fatal(err)
	}
	change(42, `{"launch":"data","status":"in_progress","step":"connect"}`, onboardingState{"completed", "library"})
	change(42, `{"launch":"data","status":"skipped","step":"connect"}`, onboardingState{"completed", "library"})
	change(99, `{"launch":"data","status":"legacy","step":"connect"}`, onboardingState{"legacy", "connect"})
	change(99, `{"launch":"data","status":"completed","step":"library"}`, onboardingState{"completed", "library"})
	change(100, `{"launch":"data","status":"skipped","step":"editor"}`, onboardingState{"skipped", "editor"})
	change(101, `{"launch":"data","status":"in_progress","step":"assistant"}`, onboardingState{"in_progress", "assistant"})
	// Reopen a new connection (as after a restart) and read each independent user.
	s.db.pool.Close()
	a.store = open(id)
	if got := session(42, "Обновлённое имя"); got != (onboardingState{"completed", "library"}) {
		t.Fatal(got)
	}
	if got := session(100, "Автор"); got != (onboardingState{"skipped", "editor"}) {
		t.Fatal(got)
	}
	if got := session(101, "Автор"); got != (onboardingState{"in_progress", "assistant"}) {
		t.Fatal(got)
	}
	var name string
	var finishedAgain time.Time
	var timeOK bool
	if err := a.store.db.pool.QueryRow(ctx, "SELECT first_name,onboarding_finished_at,last_seen_at>=first_seen_at FROM studio_users WHERE bot_id=$1 AND user_id=42", id).Scan(&name, &finishedAgain, &timeOK); err != nil || name != "Обновлённое имя" || !finished.Equal(finishedAgain) || !timeOK {
		t.Fatal(err, name, finished, finishedAgain, timeOK)
	}
	a.store = open(id + 1)
	bot.id = id + 1
	if got := session(42, "Автор"); got != (onboardingState{"new", "connect"}) {
		t.Fatal("bot isolation", got)
	}
	defer a.store.db.pool.Exec(ctx, "DELETE FROM studio_users WHERE bot_id IN ($1,$2)", id, id+1)
}
