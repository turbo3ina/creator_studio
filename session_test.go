package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// newTestAPI builds the HTTP surface over the service model. The dispatcher
// is not running: the endpoints talk to the model directly.
func newTestAPI(t *testing.T) (string, *testService, *ChatStore) {
	t.Helper()
	svc, bot := fakeChat(t)
	a := &api{bot: bot, store: NewChatStore()}
	ts := httptest.NewServer(newMux(a))
	t.Cleanup(ts.Close)
	return ts.URL, svc, a.store
}

// postJSON posts a body and returns the status and the response text.
func postJSON(t *testing.T, url, body string) (int, string) {
	t.Helper()
	resp, err := http.Post(url, "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatalf("POST %s: %v", url, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read response: %v", err)
	}
	return resp.StatusCode, string(data)
}

// scriptLaunch queues one getLaunchUser answer: the user id and first name,
// optionally the private chat and the query_id, dated now.
func scriptLaunch(svc *testService, userID int64, firstName string, privateChat bool, queryID string) {
	result := map[string]any{
		"user":      map[string]any{"id": userID, "is_bot": false, "first_name": firstName},
		"auth_date": time.Now().Unix(),
	}
	if privateChat {
		result["chat"] = map[string]any{"id": userID, "type": "private"}
	}
	if queryID != "" {
		result["query_id"] = queryID
	}
	svc.ScriptOK("getLaunchUser", result)
}

// TestLaunchFresh walks the freshness window: an hour forward, a minute of
// clock skew back, and the refusals around them.
func TestLaunchFresh(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	me := &wbUser{ID: 1, FirstName: "Алиса"}
	cases := []struct {
		name string
		data *launchInfo
		want bool
	}{
		{"fresh", &launchInfo{User: me, AuthDate: now.Unix() - 100}, true},
		{"hour edge", &launchInfo{User: me, AuthDate: now.Unix() - maxLaunchAge}, true},
		{"stale", &launchInfo{User: me, AuthDate: now.Unix() - maxLaunchAge - 1}, false},
		{"skew edge", &launchInfo{User: me, AuthDate: now.Unix() + launchFutureSkew}, true},
		{"from the future", &launchInfo{User: me, AuthDate: now.Unix() + launchFutureSkew + 1}, false},
		{"no user", &launchInfo{AuthDate: now.Unix()}, false},
		{"no id", &launchInfo{User: &wbUser{FirstName: "Аноним"}, AuthDate: now.Unix()}, false},
		{"nil", nil, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := launchFresh(tc.data, now); got != tc.want {
				t.Errorf("launchFresh = %v, want %v", got, tc.want)
			}
		})
	}
}

// TestUtf16Len counts the way the platform does: astral runes are two units.
func TestUtf16Len(t *testing.T) {
	if got := utf16Len("a😀я"); got != 4 {
		t.Errorf("utf16Len(\"a😀я\") = %d, want 4", got)
	}
}

func TestSessionEndpoint(t *testing.T) {
	url, svc, _ := newTestAPI(t)
	scriptLaunch(svc, 42, "Алиса", true, "8125")
	status, body := postJSON(t, url+"/session", `{"launch":"data"}`)
	if status != http.StatusOK {
		t.Fatalf("status = %d, body = %s", status, body)
	}
	var got struct {
		Name    string          `json:"name"`
		CanSend bool            `json:"canSend"`
		Chats   json.RawMessage `json:"chats"`
	}
	if err := json.Unmarshal([]byte(body), &got); err != nil {
		t.Fatalf("decode %s: %v", body, err)
	}
	if got.Name != "Алиса" || !got.CanSend {
		t.Errorf("name = %q canSend = %v, want Алиса/true", got.Name, got.CanSend)
	}
	if got.Chats != nil {
		t.Fatal("destinations should come from /chats only")
	}
}

// TestSessionWithoutQueryID: opened by a link — no one-time answer.
func TestSessionWithoutQueryID(t *testing.T) {
	url, svc, _ := newTestAPI(t)
	scriptLaunch(svc, 42, "Алиса", false, "")
	status, body := postJSON(t, url+"/session", `{"launch":"data"}`)
	if status != http.StatusOK {
		t.Fatalf("status = %d, body = %s", status, body)
	}
	var got struct {
		CanSend bool `json:"canSend"`
	}
	if err := json.Unmarshal([]byte(body), &got); err != nil {
		t.Fatalf("decode %s: %v", body, err)
	}
	if got.CanSend {
		t.Error("canSend = true without query_id")
	}
}

// TestChatsEndpoint lists the chats of the verified user.
func TestChatsEndpoint(t *testing.T) {
	url, svc, store := newTestAPI(t)
	store.ActivateChat(-500, "Клуб", "supergroup")
	store.ActivateChat(-600, "Анонсы", "supergroup")
	store.DeactivateChat(-600)

	scriptLaunch(svc, 42, "Алиса", false, "")
	svc.ScriptOK("getChat", params{"id": -500, "type": "supergroup", "title": "Клуб"})
	svc.ScriptOK("getChatMember", params{"user": params{"id": 42}, "status": "administrator"})
	svc.ScriptOK("getChatMember", params{"user": params{"id": 123, "is_bot": true}, "status": "administrator"})
	status, body := postJSON(t, url+"/chats", `{"launch":"data"}`)
	if status != http.StatusOK {
		t.Fatalf("status = %d, body = %s", status, body)
	}
	var got struct {
		Chats []ChatInfo `json:"chats"`
	}
	if err := json.Unmarshal([]byte(body), &got); err != nil {
		t.Fatalf("decode %s: %v", body, err)
	}
	if len(got.Chats) != 1 || got.Chats[0].ID != -500 || got.Chats[0].Title != "Клуб" {
		t.Errorf("chats = %+v, want only the active Клуб chat", got.Chats)
	}
}

// TestMissingLaunchIsUnauthorized: no launch data — no service.
func TestMissingLaunchIsUnauthorized(t *testing.T) {
	url, _, _ := newTestAPI(t)
	for _, path := range []string{"/session", "/chats", "/send", "/publish"} {
		if status, body := postJSON(t, url+path, `{}`); status != http.StatusUnauthorized {
			t.Errorf("POST %s without launch: status = %d, want 401 (body %s)", path, status, body)
		}
	}
}

// TestStaleLaunchIsRejected: start data older than the window do not pass.
func TestStaleLaunchIsRejected(t *testing.T) {
	url, svc, _ := newTestAPI(t)
	svc.ScriptOK("getLaunchUser", map[string]any{
		"user":      map[string]any{"id": 42, "first_name": "Алиса"},
		"auth_date": time.Now().Unix() - maxLaunchAge - 60,
	})
	if status, _ := postJSON(t, url+"/chats", `{"launch":"data"}`); status != http.StatusUnauthorized {
		t.Errorf("stale launch: status = %d, want 401", status)
	}
}

// TestSendAnswersWebAppQuery: the one-time answer path answers exactly once.
func TestSendAnswersWebAppQuery(t *testing.T) {
	url, svc, _ := newTestAPI(t)
	scriptLaunch(svc, 42, "Алиса", true, "8125")
	svc.ScriptOK("answerWebAppQuery", map[string]any{"inline_message_id": "x"})

	status, body := postJSON(t, url+"/send", `{"launch":"data","text":"Пост"}`)
	if status != http.StatusOK {
		t.Fatalf("status = %d, body = %s", status, body)
	}
	if n := svc.Served("answerWebAppQuery"); n != 1 {
		t.Errorf("answerWebAppQuery served %d times, want 1", n)
	}
}

// TestSendForbiddenWithoutQueryID: no query_id — the one-time answer is not
// available, whatever the text.
func TestSendForbiddenWithoutQueryID(t *testing.T) {
	url, svc, _ := newTestAPI(t)
	scriptLaunch(svc, 42, "Алиса", false, "")
	if status, _ := postJSON(t, url+"/send", `{"launch":"data","text":"Пост"}`); status != http.StatusForbidden {
		t.Errorf("status = %d, want 403", status)
	}
}

// TestPublishSendsToChat: the post lands in the chosen chat as markdown.
func TestPublishSendsToChat(t *testing.T) {
	url, svc, store := newTestAPI(t)
	allowChat(svc, store)
	svc.ScriptOK("sendMessage", params{"message_id": 1})
	scriptLaunch(svc, 42, "Алиса", false, "")

	status, body := postJSON(t, url+"/publish", `{"launch":"data","text":"Привет","chat_id":-500}`)
	if status != http.StatusOK {
		t.Fatalf("status = %d, body = %s", status, body)
	}
	messages := svc.requests("sendMessage")
	if len(messages) != 1 || messages[0]["text"] != "Привет" || messages[0]["chat_id"] != float64(-500) || messages[0]["parse_mode"] != "Markdown" {
		t.Errorf("messages = %+v, want one «Привет»", messages)
	}
}

// TestPublishValidation: empty and oversize texts, and a missing chat id,
// are refused before any API traffic.
func TestPublishValidation(t *testing.T) {
	url, svc, _ := newTestAPI(t)
	cases := []struct {
		name string
		body string
	}{
		{"empty text", `{"launch":"data","text":"   ","chat_id":-500}`},
		{"oversize text", fmt.Sprintf(`{"launch":"data","text":%q,"chat_id":-500}`, strings.Repeat("ы", 4096+1))},
		{"no chat id", `{"launch":"data","text":"Привет"}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			scriptLaunch(svc, 42, "Алиса", false, "")
			if status, _ := postJSON(t, url+"/publish", tc.body); status != http.StatusUnprocessableEntity {
				t.Errorf("status = %d, want 422", status)
			}
		})
	}
	if n := svc.Served("sendMessage"); n != 0 {
		t.Errorf("sendMessage served %d times, want 0 — validation must stop before the API", n)
	}
}

// TestWBErrorBecomesReason: a service failure surfaces as «WB <code>».
func TestWBErrorBecomesReason(t *testing.T) {
	url, svc, store := newTestAPI(t)
	allowChat(svc, store)
	scriptLaunch(svc, 42, "Алиса", false, "")
	svc.ScriptError("sendMessage", http.StatusBadRequest, "bot has no access to the chat")

	status, body := postJSON(t, url+"/publish", `{"launch":"data","text":"Привет","chat_id":-500}`)
	if status != http.StatusBadGateway {
		t.Fatalf("status = %d, body = %s", status, body)
	}
	if !strings.Contains(body, `"WB 400"`) {
		t.Errorf("body = %s, want the WB 400 reason", body)
	}
}

// TestContextCanceledDuringVerifyIsNetworkReason — a canceled request is a
// network-class failure, not a platform error code.
func TestContextCanceledDuringVerifyIsNetworkReason(t *testing.T) {
	if got := wbReason(context.Canceled); got != "Ошибка сети" {
		t.Errorf("wbReason(context.Canceled) = %q", got)
	}
}

func TestSessionReturnsCurrentBotName(t *testing.T) {
	svc, bot := fakeChat(t)
	svc.ScriptOK("getMe", params{"id": 123, "username": "studio_test", "first_name": "Студия автора", "pages_granted": true, "pages_key": "test"})
	svc.ScriptOK("getWebhookInfo", params{"url": ""})
	if err := verifyBotConfig(context.Background(), bot); err != nil {
		t.Fatal(err)
	}
	a := &api{bot: bot, store: NewChatStore()}
	server := httptest.NewServer(newMux(a))
	defer server.Close()
	scriptLaunch(svc, 42, "Автор", true, "8125")
	status, body := postJSON(t, server.URL+"/session", `{"launch":"data"}`)
	var got struct {
		BotName, BotUsername string
		CanSend              bool
	}
	if status != 200 || json.Unmarshal([]byte(body), &got) != nil || got.BotName != "Студия автора" || got.BotUsername != "studio_test" || !got.CanSend {
		t.Fatalf("%d %s", status, body)
	}
}
