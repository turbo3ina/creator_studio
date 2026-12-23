package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// get fetches a path and returns the status and the response text.
func get(t *testing.T, url string) (int, string) {
	t.Helper()
	resp, err := http.Get(url)
	if err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read response: %v", err)
	}
	return resp.StatusCode, string(data)
}

// TestHealthReportsMode: /health names the mode the service runs in.
func TestHealthReportsMode(t *testing.T) {
	for _, demo := range []bool{true, false} {
		ts := httptest.NewServer(newMux(&api{demo: demo, store: NewChatStore()}))
		status, body := get(t, ts.URL+"/health")
		ts.Close()
		if status != http.StatusOK {
			t.Fatalf("status = %d, body = %s", status, body)
		}
		want := `"demo":true`
		if !demo {
			want = `"demo":false`
		}
		if !strings.Contains(body, `"ok":true`) || !strings.Contains(body, want) {
			t.Errorf("body = %s, want ok:true and %s", body, want)
		}
	}
}

// TestIndexDemoInjectsFlag: the demo page carries the demo flag the page
// scripts read.
func TestIndexDemoInjectsFlag(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{demo: true, store: NewChatStore()}))
	defer ts.Close()
	status, body := get(t, ts.URL+"/")
	if status != http.StatusOK {
		t.Fatalf("status = %d", status)
	}
	if !strings.Contains(body, "window.demo=true") {
		t.Error("the demo page does not carry the demo flag")
	}
	if strings.Contains(body, `src="/chat-page.js"`) {
		t.Fatal("public demo loads WB bridge")
	}
	if !strings.Contains(body, `id="chatid"`) {
		t.Error("the page lost the chat selector")
	}
}

// TestIndexLiveKeepsBridge: the live page loads the bridge script.
func TestIndexLiveKeepsBridge(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{demo: false, store: NewChatStore()}))
	defer ts.Close()
	_, body := get(t, ts.URL+"/")
	if !strings.Contains(body, `src="/chat-page.js"`) {
		t.Error("the live page does not load the bridge script")
	}
	if strings.Contains(body, "window.demo=true") {
		t.Error("the live page must not carry the demo flag")
	}
}

// TestUnknownPathIs404.
func TestUnknownPathIs404(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{demo: true, store: NewChatStore()}))
	defer ts.Close()
	if status, _ := get(t, ts.URL+"/nope"); status != http.StatusNotFound {
		t.Errorf("status = %d, want 404", status)
	}
}

// TestDemoAPIIsForbidden: without a token every mini app API request is
// refused, whatever the body carries.
func TestDemoAPIIsForbidden(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{demo: true, store: NewChatStore()}))
	defer ts.Close()
	for _, path := range []string{"/session", "/chats", "/send", "/publish", "/api/ai/correct"} {
		if status, _ := postJSON(t, ts.URL+path, `{"launch":"data"}`); status != http.StatusForbidden {
			t.Errorf("POST %s in demo: status = %d, want 403", path, status)
		}
	}
}

// TestOversizedBodyIs413: past the 32 КиБ limit the body is not read.
func TestOversizedBodyIs413(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{demo: true, store: NewChatStore()}))
	defer ts.Close()
	big := `{"launch":"` + strings.Repeat("a", maxBodyBytes) + `"}`
	if status, _ := postJSON(t, ts.URL+"/session", big); status != http.StatusRequestEntityTooLarge {
		t.Errorf("status = %d, want 413", status)
	}
}

// TestBrokenJSONIs400.
func TestBrokenJSONIs400(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{demo: true, store: NewChatStore()}))
	defer ts.Close()
	if status, _ := postJSON(t, ts.URL+"/session", `{launch`); status != http.StatusBadRequest {
		t.Errorf("status = %d, want 400", status)
	}
}
