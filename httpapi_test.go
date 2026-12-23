package main

import (
	"encoding/json"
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

func TestHealthReportsPolling(t *testing.T) {
	a := &api{}
	ts := httptest.NewServer(newMux(a))
	defer ts.Close()
	for _, enabled := range []bool{true, false} {
		a.polling.Store(enabled)
		status, body := get(t, ts.URL+"/health")
		var health struct {
			OK      bool
			Polling *bool
		}
		if status != 200 || json.Unmarshal([]byte(body), &health) != nil || !health.OK || health.Polling == nil || *health.Polling != enabled {
			t.Fatal(status, body)
		}
	}
}

func TestIndexLoadsBridgeAndPicker(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{}))
	defer ts.Close()
	status, body := get(t, ts.URL+"/")
	if status != 200 || !strings.Contains(body, `src="/chat-page.js"`) || !strings.Contains(body, `aria-controls="destinations"`) {
		t.Fatal("missing bridge or destination picker")
	}
}

// TestUnknownPathIs404.
func TestUnknownPathIs404(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{store: NewChatStore()}))
	defer ts.Close()
	if status, _ := get(t, ts.URL+"/nope"); status != http.StatusNotFound {
		t.Errorf("status = %d, want 404", status)
	}
}

// TestOversizedBodyIs413: past the 32 КиБ limit the body is not read.
func TestOversizedBodyIs413(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{store: NewChatStore()}))
	defer ts.Close()
	big := `{"launch":"` + strings.Repeat("a", maxBodyBytes) + `"}`
	if status, _ := postJSON(t, ts.URL+"/session", big); status != http.StatusRequestEntityTooLarge {
		t.Errorf("status = %d, want 413", status)
	}
}

// TestBrokenJSONIs400.
func TestBrokenJSONIs400(t *testing.T) {
	ts := httptest.NewServer(newMux(&api{store: NewChatStore()}))
	defer ts.Close()
	if status, _ := postJSON(t, ts.URL+"/session", `{launch`); status != http.StatusBadRequest {
		t.Errorf("status = %d, want 400", status)
	}
}
