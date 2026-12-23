package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLocalEditor(t *testing.T) {
	handler := localHandler(&aiConfig{})
	for _, tc := range []struct {
		host, origin, path string
		status             int
	}{
		{"127.0.0.1:8789", "", "/", 200},
		{"localhost:8789", "", "/health", 200},
		{"example.org", "", "/", 403},
		{"localhost:8789", "https://example.org", "/api/ai/correct", 403},
		{"localhost:8789", "http://localhost:8789", "/api/ai/correct", 400},
		{"localhost:8789", "http://localhost:8789", "/publish", 404},
	} {
		method := http.MethodGet
		if tc.origin != "" {
			method = http.MethodPost
		}
		req := httptest.NewRequest(method, "http://"+tc.host+tc.path, strings.NewReader("{}"))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", tc.origin)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != tc.status {
			t.Errorf("%s %s: got %d, want %d", tc.host, tc.path, w.Code, tc.status)
		}
		if tc.path == "/" && tc.status == 200 && (!strings.Contains(w.Body.String(), "window.demoAI=true") || strings.Contains(w.Body.String(), "/chat-page.js")) {
			t.Error("local editor not initialized")
		}
	}
}
