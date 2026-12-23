package main

import (
	"embed"
	"io"
	"net/http"
	"strings"
	"time"
)

//go:embed static/assets/* static/favicon.svg
var frontend embed.FS

// indexHTML is the mini app page, served at /.
//
//go:embed static/index.html
var indexHTML string

// chatPageURL is the bridge script the page loads in a browser; the iOS and
// Android apps bring their own.
const chatPageURL = "https://chat.wb.ru/web/chat-page.js"

// maxBodyBytes caps every mini app request body, like the prototype.
const maxBodyBytes = 32 << 10 // 32 КиБ

// chatPageClient bounds the bridge-script proxy wait.
var chatPageClient = &http.Client{Timeout: 15 * time.Second}

// newMux assembles the HTTP surface of the service.
func newMux(a *api) *http.ServeMux {
	mux := http.NewServeMux()
	mux.Handle("GET /static/assets/", http.FileServerFS(frontend))
	mux.Handle("GET /static/favicon.svg", http.FileServerFS(frontend))
	mux.HandleFunc("POST /api/posts", a.post)
	mux.HandleFunc("POST /api/library", a.library)
	mux.HandleFunc("POST /api/onboarding", a.onboarding)
	mux.HandleFunc("POST /api/scheduled", a.scheduled)
	mux.HandleFunc("POST /api/reopen", a.reopenPost)
	mux.HandleFunc("POST /api/cancel", a.cancelScheduled)

	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write([]byte(indexHTML))
	})
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "polling": a.polling.Load()})
	})
	mux.HandleFunc("GET /chat-page.js", func(w http.ResponseWriter, r *http.Request) {
		req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, chatPageURL, nil)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"reason": "Ошибка сети"})
			return
		}
		resp, err := chatPageClient.Do(req)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"reason": "Ошибка сети"})
			return
		}
		defer resp.Body.Close()
		contentType := resp.Header.Get("Content-Type")
		if contentType == "" {
			contentType = "text/javascript; charset=utf-8"
		}
		w.Header().Set("Content-Type", contentType)
		w.WriteHeader(resp.StatusCode)
		_, _ = io.Copy(w, resp.Body)
	})
	mux.HandleFunc("POST /session", a.session)
	mux.HandleFunc("POST /api/ai/correct", a.correctText)
	mux.HandleFunc("POST /chats", a.chats)
	mux.HandleFunc("POST /api/connect-chat", a.prepareChatConnection)
	mux.HandleFunc("POST /send", a.send)
	mux.HandleFunc("POST /publish", a.publish)
	return mux
}

func (a *api) correctText(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	req, ok := a.decode(w, r)
	if !ok {
		return
	}
	if a.ai == nil {
		writeJSON(w, 503, map[string]string{"reason": "Корректор не настроен."})
		return
	}
	if !validPostText(req.Text) && !(req.Agent == "custom" && strings.TrimSpace(req.Text) == "" && utf16Len(req.Text) <= 4096) {
		writeJSON(w, 400, map[string]string{"reason": "Введите текст до 4096 символов."})
		return
	}
	if _, ok := a.verifyLaunch(r.Context(), w, req.Launch); !ok {
		return
	}
	result, err := a.ai.generate(r.Context(), aiHTTP, req.Text, req.AssistantOptions)
	if err != nil {
		writeJSON(w, aiErrorStatus(err), map[string]string{"reason": err.Error()})
		return
	}
	if !validPostText(result) {
		writeJSON(w, 422, map[string]string{"reason": "Исправленный текст превышает лимит поста."})
		return
	}
	writeJSON(w, 200, map[string]string{"text": result})
}
