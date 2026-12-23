package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"
)

func localHandler(ai *aiConfig) http.Handler {
	script := fmt.Sprintf("<script>window.demo=true;window.demoAI=%t</script>", ai != nil)
	page := strings.Replace(indexHTML, `<script src="/chat-page.js"></script>`, script, 1)
	busy := make(chan struct{}, 1)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'none'; connect-src 'self'; base-uri 'none'")
		fmt.Fprint(w, page)
	})
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]bool{"demo": true, "ok": true, "ai": ai != nil})
	})
	mux.HandleFunc("POST /api/ai/correct", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fail := func(code int, msg string) {
			w.WriteHeader(code)
			json.NewEncoder(w).Encode(map[string]string{"reason": msg})
		}
		if r.Header.Get("Origin") != "http://"+r.Host || r.Header.Get("Content-Type") != "application/json" {
			fail(403, "Откройте локальную Студию.")
			return
		}
		if ai == nil {
			fail(503, "Проверьте настройки ИИ.")
			return
		}
		var input struct {
			Text string
			AssistantOptions
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&input) != nil || !validPostText(input.Text) {
			fail(400, "Введите до 4096 символов.")
			return
		}
		select {
		case busy <- struct{}{}:
			defer func() { <-busy }()
		default:
			fail(429, "Дождитесь окончания проверки.")
			return
		}
		text, err := ai.generate(r.Context(), aiHTTP, input.Text, input.AssistantOptions)
		if err != nil {
			fail(aiErrorStatus(err), err.Error())
			return
		}
		if !validPostText(text) {
			fail(422, "Ответ превышает лимит поста.")
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"text": text})
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "127.0.0.1:8789" && r.Host != "localhost:8789" {
			http.Error(w, "Forbidden", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		mux.ServeHTTP(w, r)
	})
}

func runLocalDemo() {
	ai := loadAI()
	server := http.Server{Addr: "127.0.0.1:8789", ReadTimeout: 10 * time.Second, WriteTimeout: 45 * time.Second, Handler: localHandler(ai)}
	fmt.Println("Локальная Студия http://127.0.0.1:8789 · остановка Ctrl+C")
	if ai == nil {
		fmt.Println("Настройки ИИ не найдены или неполны.")
	}
	log.Fatal(server.ListenAndServe())
}
