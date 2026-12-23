package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"sync/atomic"
	"time"
)

// maxLaunchAge and launchFutureSkew bound the freshness of the page start
// data, mirroring the prototype and the guide: older than an hour or dated
// in the future beyond the clock-skew allowance — the launch is refused.
const (
	maxLaunchAge     = 3600 // seconds
	launchFutureSkew = 60   // seconds
)

// webRequest is the body of every mini app API request.
type webRequest struct {
	JobKey     string
	RequestKey string
	Entities   []entity
	AssistantOptions
	Launch           string `json:"launch"`
	Text             string `json:"text"`
	ChatID           int64  `json:"chat_id"`
	ConnectType      string `json:"connectType"`
	OnboardingStatus string `json:"status"`
	OnboardingStep   string `json:"step"`
}

// api serves the mini app endpoints over one bot and the chat store.
type api struct {
	queue *outbox
	ai    *aiConfig
	// polling distinguishes the live HTTP server from the event poller.
	polling atomic.Bool
	bot     *botClient
	store   *ChatStore
}

// decode requires launch data before any WB Chat operation.
func (a *api) decode(w http.ResponseWriter, r *http.Request) (webRequest, bool) {
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBodyBytes+1))
	if err != nil || len(body) > maxBodyBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, struct{}{})
		return webRequest{}, false
	}
	var req webRequest
	if err := json.Unmarshal(body, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, struct{}{})
		return webRequest{}, false
	}
	if req.Launch == "" {
		writeJSON(w, http.StatusUnauthorized, struct{}{})
		return webRequest{}, false
	}
	return req, true
}

func (a *api) authorizedRequest(w http.ResponseWriter, r *http.Request) (webRequest, *launchInfo, bool) {
	req, ok := a.decode(w, r)
	if !ok {
		return webRequest{}, nil, false
	}
	data, ok := a.verifyLaunch(r.Context(), w, req.Launch)
	return req, data, ok
}

// verifyLaunch checks the start data the page handed over: getLaunchUser
// verifies the signature against the service, then the age decides.
func (a *api) verifyLaunch(ctx context.Context, w http.ResponseWriter, launchData string) (*launchInfo, bool) {
	data := new(launchInfo)
	err := a.bot.call(ctx, "getLaunchUser", params{"launch_data": launchData}, data)
	if err != nil {
		slog.Error("getLaunchUser", "err", err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"reason": wbReason(err)})
		return nil, false
	}
	if !launchFresh(data, time.Now()) {
		writeJSON(w, http.StatusUnauthorized, struct{}{})
		return nil, false
	}
	return data, true
}

// launchFresh reports whether the verified start data carry a user and are
// fresh enough to trust.
func launchFresh(data *launchInfo, now time.Time) bool {
	if data == nil || data.User == nil || data.User.ID == 0 {
		return false
	}
	age := now.Unix() - data.AuthDate
	return age >= -launchFutureSkew && age <= maxLaunchAge
}

// wbReason turns a WB API error into the short reason string the page shows:
// the platform error code or a generic network failure.
func wbReason(err error) string {
	var apiErr *wbError
	if errors.As(err, &apiErr) {
		return "WB " + strconv.Itoa(apiErr.Code)
	}
	return "Ошибка сети"
}

// session reports the verified identity and available editor actions.
func (a *api) session(w http.ResponseWriter, r *http.Request) {
	_, data, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	state := onboardingState{Status: "new", Step: "connect"}
	if a.store.db != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		var err error
		state, err = a.store.db.visitUser(ctx, data.User)
		if err != nil {
			writeJSON(w, 503, params{"reason": "Не удалось загрузить данные пользователя. Повторите вход."})
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"onboarding": state,
		"userId":     data.User.ID, "botId": a.bot.id, "name": data.User.FirstName,
		"botUsername": a.bot.username,
		"botName":     a.bot.name,
		"canSend":     canSendOnce(data),
		"canCorrect":  a.ai != nil,
		"libraryDB":   a.store.db != nil,
	})
}

// chats lists the chats the user may publish to.
func (a *api) chats(w http.ResponseWriter, r *http.Request) {
	_, data, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancel()
	// If the bot was added while the service was offline, a launch from
	// that group provides a trusted discovery hint. Confirm current access first.
	if data.Chat != nil && (data.Chat.Type == "supergroup" || data.Chat.Type == "group") &&
		data.Chat.ID != 0 && !a.store.activeGroup(data.Chat.ID) {
		id := data.Chat.ID
		if allowed, err := a.bot.mayPublish(ctx, id, data.User.ID, false); err == nil && allowed {
			if err := a.store.applyChat(ctx, wbChat{ID: id, Type: "supergroup"}, true); err != nil {
				slog.Warn("Не удалось сохранить группу из мини-приложения")
			}
		}
	}
	chats, partial := a.publishTargets(ctx, data.User.ID)
	writeJSON(w, http.StatusOK, params{"chats": chats, "partial": partial})
}

// send answers the web app query once per launch: the post lands in the
// chat the page was opened from.
func (a *api) send(w http.ResponseWriter, r *http.Request) {
	req, data, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	if !canSendOnce(data) {
		writeJSON(w, http.StatusForbidden, struct{}{})
		return
	}
	if !validPostText(req.Text) {
		writeJSON(w, http.StatusUnprocessableEntity, struct{}{})
		return
	}
	content := params{"message_text": req.Text}
	if len(req.Entities) > 0 {
		p := publication{ChatID: data.Chat.ID, Text: req.Text, Entities: req.Entities}
		if reason := p.validateContent(); reason != "" {
			writeJSON(w, 422, params{"reason": reason})
			return
		}
		content["entities"] = req.Entities
	}
	if err := a.bot.call(r.Context(), "answerWebAppQuery", params{"web_app_query_id": data.QueryID, "result": params{"type": "article", "id": "studio", "title": "Публикация", "input_message_content": content}}, nil); err != nil {
		slog.Error("answerWebAppQuery", "err", err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"reason": wbReason(err)})
		return
	}
	a.recordHistory(r.Context(), data.User.ID, data.User.FirstName, publication{ChatID: 0, Text: req.Text, Entities: req.Entities, RequestKey: req.RequestKey}, 0, "Личный чат с ботом")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// publish checks current membership before sending as the bot.
func (a *api) publish(w http.ResponseWriter, r *http.Request) {
	req, data, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	if !validPostText(req.Text) {
		writeJSON(w, http.StatusUnprocessableEntity, struct{}{})
		return
	}
	if req.ChatID == 0 {
		writeJSON(w, http.StatusUnprocessableEntity, struct{}{})
		return
	}
	channel := a.store.activeChannel(req.ChatID)
	if !channel && !a.store.activeGroup(req.ChatID) {
		writeJSON(w, 403, params{"reason": "Чат недоступен для публикации"})
		return
	}
	allowed, err := a.bot.mayPublish(r.Context(), req.ChatID, data.User.ID, channel)
	if err != nil {
		writeJSON(w, 502, params{"reason": "Не удалось подтвердить права в WB Chat"})
		return
	}
	if !allowed {
		writeJSON(w, 403, params{"reason": "У вас или бота нет права на публикацию в этом чате"})
		return
	}
	if err := a.bot.call(r.Context(), "sendMessage", params{"chat_id": req.ChatID, "text": req.Text, "parse_mode": "Markdown"}, nil); err != nil {
		slog.Error("sendMessage", "chat_id", req.ChatID, "err", err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"reason": wbReason(err)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// canSendOnce reports whether the page was opened where a one-time answer
// is possible: the private chat with the bot, with a query_id at hand.
func canSendOnce(data *launchInfo) bool {
	return data.Chat != nil && data.Chat.Type == "private" && data.QueryID != ""
}

// writeJSON answers one JSON document.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
