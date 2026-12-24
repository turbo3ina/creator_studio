package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCorrector(t *testing.T) {
	for _, tc := range []struct {
		status     int
		body, want string
	}{
		{200, `{"choices":[{"message":{"content":"Привет!"},"finish_reason":"stop"}]}`, "Привет!"},
		{200, `{"choices":[{"message":{"content":"Прив"},"finish_reason":"length"}]}`, ""},
		{200, `{"choices":[]}`, ""},
		{401, "test-secret", ""},
		{429, "", ""},
	} {
		s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			var body struct {
				Model    string
				Messages []struct{ Role, Content string }
			}
			if r.Header.Get("Authorization") != "Bearer test-secret" || json.NewDecoder(r.Body).Decode(&body) != nil || body.Model != "test" || len(body.Messages) != 2 || body.Messages[0].Role != "system" || !strings.Contains(body.Messages[0].Content, "орфографию") || body.Messages[1].Content != "Превет!" {
				t.Error("bad request")
			}
			w.WriteHeader(tc.status)
			w.Write([]byte(tc.body))
		}))
		c := aiConfig{s.URL, "test-secret", "test"}
		got, err := c.generate(context.Background(), s.Client(), "Превет!", AssistantOptions{Agent: "corrector"})
		s.Close()
		if got != tc.want || (err == nil) != (tc.want != "") || (err != nil && strings.Contains(err.Error(), c.Token)) {
			t.Fatalf("unexpected response %q %v", got, err)
		}
	}
}
func TestAISettings(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", dir)
	for _, key := range []string{"STUDIO_AI_URL", "STUDIO_AI_MODEL", "STUDIO_AI_TOKEN"} {
		t.Setenv(key, "")
	}
	if loadAI() != nil {
		t.Fatal("empty config")
	}
	dir = filepath.Join(dir, "studio-wsl")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "ai.json"), []byte(`{"STUDIO_AI_URL":"https://example.invalid/chat/completions","STUDIO_AI_MODEL":"model","STUDIO_AI_TOKEN":"test"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if loadAI() == nil {
		t.Fatal("valid config")
	}
	t.Setenv("STUDIO_AI_URL", "http://example.invalid")
	if loadAI() != nil {
		t.Fatal("partial config")
	}
}

func TestChadEndpoint(t *testing.T) {
	const endpoint = "https://ask.chadgpt.ru/api/v1/chat/completions"
	t.Setenv("STUDIO_AI_MODEL", "gpt-6-luna")
	t.Setenv("STUDIO_AI_TOKEN", "test")
	for _, raw := range []string{"https://chadgpt.ru", "https://ask.chadgpt.ru/api/v1", "https://ask.chadgpt.ru/api/v1/", endpoint} {
		t.Setenv("STUDIO_AI_URL", raw)
		if c := loadAI(); c == nil || c.URL != endpoint {
			t.Errorf("bad URL for %s", raw)
		}
	}
}
