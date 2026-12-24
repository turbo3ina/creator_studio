package main

import (
	"context"
	"math/rand/v2"
	"net/http"
	"time"
)

const (
	connectIDStart     = 1 << 30
	connectTTL         = 5 * time.Minute
	maxConnectReceipts = 1024
)

type connectReceipt struct {
	user             int64
	generation       uint64
	expires          time.Time
	chatID           int64
	alreadyConnected bool
}

// Random positive int32 IDs carry the kind in their low bit, so a late
// selection still discovers the chat after the short-lived receipt expires.
func connectionKind(id int) string {
	switch {
	case id == 4101:
		return "supergroup"
	case id == 4102:
		return "channel"
	case id >= connectIDStart && id <= (1<<31)-1:
		if id%2 == 1 {
			return "channel"
		}
		return "supergroup"
	default:
		return ""
	}
}

func (s *ChatStore) newConnection(user int64, channel bool) (int, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	for id, receipt := range s.connections {
		if !now.Before(receipt.expires) {
			delete(s.connections, id)
		}
	}
	if len(s.connections) >= maxConnectReceipts {
		return 0, false
	}
	for {
		id := connectIDStart + 2*rand.IntN(connectIDStart/2)
		if channel {
			id++
		}
		if _, exists := s.connections[id]; !exists {
			s.connections[id] = connectReceipt{user: user, generation: s.generation, expires: now.Add(connectTTL)}
			return id, true
		}
	}
}

func (s *ChatStore) dropConnection(id int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.connections, id)
}

func (s *ChatStore) connectionStatus(id int, user int64) (connectReceipt, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	receipt, ok := s.connections[id]
	return receipt, ok && receipt.user == user && time.Now().Before(receipt.expires)
}

func (s *ChatStore) sharedConnection(ctx context.Context, id int, user, chatID int64) error {
	typ := connectionKind(id)
	if typ == "" {
		return nil
	}
	s.mu.RLock()
	receipt, exists := s.connections[id]
	s.mu.RUnlock()
	if exists && time.Now().Before(receipt.expires) && (receipt.user != user || receipt.chatID != 0) {
		return nil
	}
	// Service events persist discovery first; a failed write will be retried.
	if err := s.applyChat(ctx, wbChat{ID: chatID, Type: typ}, true); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	receipt, exists = s.connections[id]
	if exists && receipt.user == user && receipt.chatID == 0 && time.Now().Before(receipt.expires) {
		receipt.chatID = chatID
		// A membership update for a new selection can precede chat_shared.
		// Only a chat known before preparation counts as an existing one.
		if ch := s.chats[chatID]; ch != nil && ch.active && ch.typ == typ {
			receipt.alreadyConnected = ch.generation <= receipt.generation
		}
		s.connections[id] = receipt
	}
	return nil
}

// prepareChatConnection creates a platform-owned chat picker for the verified
// user. The actual addition and granting of rights requires user confirmation.
func (a *api) prepareChatConnection(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	req, data, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	if req.ConnectType != "channel" && req.ConnectType != "supergroup" {
		writeJSON(w, http.StatusBadRequest, params{"reason": "Выберите канал или группу"})
		return
	}
	if data.User.IsBot {
		writeJSON(w, http.StatusForbidden, struct{}{})
		return
	}
	channel := req.ConnectType == "channel"
	requestID, created := a.store.newConnection(data.User.ID, channel)
	if !created {
		writeJSON(w, http.StatusTooManyRequests, params{"reason": "Слишком много запросов выбора чата. Повторите чуть позже."})
		return
	}
	rights := func(user bool) params {
		return params{
			"is_anonymous": false, "can_manage_chat": true,
			"can_delete_messages": false, "can_manage_video_chats": false,
			"can_restrict_members": false, "can_promote_members": user,
			"can_change_info": false, "can_invite_users": false,
			"can_post_stories": false, "can_edit_stories": false, "can_delete_stories": false,
			"can_post_messages": channel, "can_edit_messages": false,
			"can_pin_messages": false, "can_manage_topics": false,
		}
	}
	var prepared struct {
		ID string `json:"id"`
	}
	err := a.bot.call(r.Context(), "savePreparedKeyboardButton", params{
		"user_id": data.User.ID,
		"button": params{"text": "Выберите канал или группу", "request_chat": params{
			"request_id": requestID, "chat_is_channel": channel,
			"bot_is_member":             false, // Best-effort hint; false is not a documented exclusion guarantee.
			"user_administrator_rights": rights(true), "bot_administrator_rights": rights(false),
			"request_title": true,
		}},
	}, &prepared)
	if err != nil || prepared.ID == "" {
		a.store.dropConnection(requestID)
		writeJSON(w, http.StatusBadGateway, params{"reason": "Не удалось открыть выбор чата в WB Chat"})
		return
	}
	writeJSON(w, http.StatusOK, params{"id": prepared.ID, "requestId": requestID})
}

// A receipt answers only the author whose verified launch prepared this exact
// request. It is not a substitute for the live publication permission check.
func (a *api) connectStatus(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	req, data, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	if data.User.IsBot {
		writeJSON(w, http.StatusForbidden, struct{}{})
		return
	}
	receipt, found := a.store.connectionStatus(req.ConnectRequestID, data.User.ID)
	if !found {
		writeJSON(w, http.StatusNotFound, params{"reason": "Запрос выбора чата не найден."})
		return
	}
	if receipt.chatID == 0 {
		writeJSON(w, http.StatusOK, params{"pending": true})
		return
	}
	writeJSON(w, http.StatusOK, params{"pending": false, "chatId": receipt.chatID, "alreadyConnected": receipt.alreadyConnected})
}
