package main

import (
	_ "embed"
	"io"
	"net/http"
	"strings"
	"time"
)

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

// newIndex renders the page for the mode: demo injects the flag the page
// scripts read; the live page keeps its bridge script tag.
func newIndex(demo bool) string {
	if demo {
		return strings.Replace(indexHTML, `<script src="/chat-page.js"></script>`, "<script>window.demo=true</script>", 1)
	}
	return indexHTML
}

// newMux assembles the HTTP surface of the service.
func newMux(a *api) *http.ServeMux {
	index := newIndex(a.demo)
	if !a.demo {
		a.ai = loadAI()
	}
	mux := http.NewServeMux()

	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write([]byte(index))
	})
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "demo": a.demo, "polling": a.polling.Load()})
	})
	mux.HandleFunc("GET /chat-page.js", func(w http.ResponseWriter, r *http.Request) {
		if a.demo {
			http.NotFound(w, r)
			return
		}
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
	if !validPostText(req.Text) {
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
