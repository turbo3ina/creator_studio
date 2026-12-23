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
	for _, tc := range []struct{ agent, keyword, extra string }{
		{"writer", "описанию", ""}, {"expand", "мысль", ""}, {"ideas", "пять", ""}, {"structure", "порядке", ""},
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
	for _, o := range []AssistantOptions{{Agent: "other"}, {Agent: "custom", Instruction: " "}, {Agent: "custom", Instruction: strings.Repeat("😀", 1001)}, {Agent: "style", Style: "unknown"}} {
		if _, err := o.prompt(); err == nil {
			t.Errorf("invalid %s accepted", o.Agent)
		}
	}
}
