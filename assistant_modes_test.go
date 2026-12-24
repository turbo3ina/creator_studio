package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAuthorModes(t *testing.T) {
	entries, err := prompts.ReadDir("static")
	if err != nil {
		t.Fatal(err)
	}
	expected := map[string]bool{"writer.md": true, "ideas.md": true, "expand.md": true, "headline.md": true, "editor.md": true, "corrector.md": true, "shortener.md": true, "hook.md": true, "style.md": true, "custom.md": true}
	if len(entries) != len(expected) {
		t.Fatalf("embedded prompts: got %d, want %d", len(entries), len(expected))
	}
	for _, entry := range entries {
		if !expected[entry.Name()] {
			t.Errorf("unexpected prompt: %s", entry.Name())
		}
	}
	for _, tc := range []struct{ agent, keyword, extra string }{
		{"writer", "описанию", ""}, {"expand", "мысль", ""}, {"ideas", "пять", ""}, {"hook", "призыв", ""},
		{"editor", "структуру", ""}, {"shortener", "повторы", ""}, {"corrector", "орфографию", ""}, {"headline", "заголовок", ""}, {"style", "тоне", "Деловой"}, {"custom", "инструкцию", "Разбей на абзацы"},
	} {
		t.Run(tc.agent, func(t *testing.T) {
			o := AssistantOptions{Agent: tc.agent}
			if tc.agent == "style" {
				o.Style = tc.extra
			}
			if tc.agent == "custom" {
				o.Instruction = tc.extra
			}
			const draft = "Встреча 7 мая\n\nНачало в 12:00."
			s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var req struct {
					Messages []struct{ Role, Content string }
				}
				if json.NewDecoder(r.Body).Decode(&req) != nil || len(req.Messages) != 2 || !strings.Contains(req.Messages[0].Content, tc.keyword) || !strings.Contains(req.Messages[1].Content, tc.extra) || !strings.Contains(req.Messages[1].Content, draft) {
					t.Error("wrong messages")
				}
				w.Write([]byte(`{"choices":[{"message":{"content":"Вариант"}}]}`))
			}))
			defer s.Close()
			c := aiConfig{s.URL, "test", "model"}
			got, err := c.generate(context.Background(), s.Client(), draft, o)
			want := "Вариант"
			if tc.agent == "headline" {
				want += "\n\n" + draft
			}
			if got != want || err != nil {
				t.Fatalf("%q %v", got, err)
			}
		})
	}
	for _, o := range []AssistantOptions{{Agent: ""}, {Agent: "other"}, {Agent: "custom", Instruction: " "}, {Agent: "custom", Instruction: strings.Repeat("😀", 1001)}, {Agent: "style", Style: "unknown"}} {
		if _, err := o.prompt(); err == nil {
			t.Errorf("invalid %s accepted", o.Agent)
		}
	}
}

func TestCustomTaskWithoutDraft(t *testing.T) {
	svc, bot := fakeChat(t)
	calls := 0
	ai := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		var request struct {
			Messages []struct{ Role, Content string }
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil || len(request.Messages) != 2 {
			t.Errorf("wrong AI request: %v", err)
		} else if !strings.Contains(request.Messages[0].Content, "Исходного текста нет") ||
			!strings.Contains(request.Messages[1].Content, "Напиши анонс") ||
			strings.Contains(request.Messages[1].Content, "Текст поста:") {
			t.Errorf("custom task must be sent as an instruction without draft: %+v", request.Messages)
		}
		w.Write([]byte(`{"choices":[{"message":{"content":"Готовый анонс"}}]}`))
	}))
	defer ai.Close()
	a := &api{bot: bot, store: NewChatStore(), ai: &aiConfig{URL: ai.URL, Token: "test", Model: "test"}}
	server := httptest.NewServer(newMux(a))
	defer server.Close()
	scriptLaunch(svc, 42, "Автор", false, "")
	if status, body := postJSON(t, server.URL+"/api/ai/correct", `{"launch":"data","agent":"custom","text":"","instruction":"Напиши анонс"}`); status != 200 || !strings.Contains(body, "Готовый анонс") {
		t.Fatalf("valid custom task: %d %s", status, body)
	}
	scriptLaunch(svc, 42, "Автор", false, "")
	if status, _ := postJSON(t, server.URL+"/api/ai/correct", `{"launch":"data","agent":"custom","text":"","instruction":" "}`); status != 400 {
		t.Fatalf("blank instruction: %d", status)
	}
	if status, _ := postJSON(t, server.URL+"/api/ai/correct", `{"launch":"data","agent":"editor","text":""}`); status != 400 {
		t.Fatalf("blank editor action: %d", status)
	}
	if status, _ := postJSON(t, server.URL+"/api/ai/correct", `{"agent":"custom","text":"","instruction":"Напиши анонс"}`); status != 401 {
		t.Fatalf("unauthorized task: %d", status)
	}
	if calls != 1 {
		t.Fatalf("AI was called %d times, want 1", calls)
	}
}
