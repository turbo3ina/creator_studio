package main

import (
	"net/http"
)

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
	channel := req.ConnectType == "channel"
	requestID := 4101
	if channel {
		requestID = 4102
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
			"bot_is_member":             false, // Best-effort native filter; not an authorization decision.
			"user_administrator_rights": rights(true), "bot_administrator_rights": rights(false),
			"request_title": true,
		}},
	}, &prepared)
	if err != nil || prepared.ID == "" {
		writeJSON(w, http.StatusBadGateway, params{"reason": "Не удалось открыть выбор чата в WB Chat"})
		return
	}
	writeJSON(w, http.StatusOK, params{"id": prepared.ID})
}
