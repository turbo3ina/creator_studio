package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"time"
)

type botClient struct {
	id       int64
	username string
	name     string
	endpoint string
	http     *http.Client
}

func newBot(token string) (*botClient, error) {
	if !regexp.MustCompile(`^[0-9]+:[A-Za-z0-9_-]+$`).MatchString(token) {
		return nil, errors.New("неверный формат WBCHAT_BOT_TOKEN")
	}
	return &botClient{endpoint: "https://chat.wb.ru/v3/api/bot" + token + "/", http: &http.Client{
		Timeout:       40 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}, nil
}

type wbError struct {
	Code       int
	RetryAfter int
}

func (e *wbError) Error() string { return fmt.Sprintf("WB %d", e.Code) }

type params map[string]any

// The token is part of the URL. Never log raw transport errors or response bodies.
func (b *botClient) call(ctx context.Context, method string, input params, result any) error {
	if input == nil {
		input = params{}
	}
	payload, err := json.Marshal(input)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, b.endpoint+method, bytes.NewReader(payload))
	if err != nil {
		return errors.New("ошибка адреса WB Chat")
	}
	req.Header.Set("Content-Type", "application/json")
	return b.execute(req, result)
}

func (b *botClient) execute(req *http.Request, result any) error {
	ctx := req.Context()
	res, err := b.http.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return errors.New("нет ответа WB Chat")
	}
	defer res.Body.Close()
	var data struct {
		OK         bool
		Result     json.RawMessage
		Code       int `json:"error_code"`
		Parameters struct {
			Retry int `json:"retry_after"`
		}
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	if err != nil {
		return errors.New("ошибка чтения ответа WB Chat")
	}
	err = json.Unmarshal(raw, &data)
	if res.StatusCode != http.StatusOK || data.Code != 0 {
		if data.Code == 0 {
			data.Code = res.StatusCode
		}
		return &wbError{data.Code, data.Parameters.Retry}
	}
	if err != nil || !data.OK || len(data.Result) == 0 || bytes.Equal(data.Result, []byte("null")) {
		return errors.New("неверный ответ WB Chat")
	}
	if result != nil && json.Unmarshal(data.Result, result) != nil {
		return errors.New("неверный формат результата WB Chat")
	}
	return nil
}

type wbUser struct {
	ID        int64
	FirstName string `json:"first_name"`
	IsBot     bool   `json:"is_bot"`
}
type wbChat struct {
	ID          int64
	Type, Title string
	Permissions struct {
		Send bool `json:"can_send_messages"`
	}
}
type launchInfo struct {
	AuthDate int64  `json:"auth_date"`
	QueryID  string `json:"query_id"`
	User     *wbUser
	Chat     *wbChat
}
type member struct {
	User     wbUser
	Status   string
	Post     bool `json:"can_post_messages"`
	Send     bool `json:"can_send_messages"`
	IsMember bool `json:"is_member"`
}

// Discovery comes from events. Authorize again against WB before sending.
func (b *botClient) mayPublish(ctx context.Context, chatID, userID int64, channel bool) (bool, error) {
	var chat wbChat
	if err := b.call(ctx, "getChat", params{"chat_id": chatID}, &chat); err != nil {
		return false, err
	}
	if chat.ID != chatID || (channel && chat.Type != "channel") || (!channel && chat.Type != "supergroup") {
		return false, nil
	}
	if chat.Type == "channel" {
		return b.channelAccess(ctx, chatID, userID)
	}
	return b.groupAccess(ctx, chat, userID)
}

// Both the author and the bot must be able to write to the group right now.
func (b *botClient) groupAccess(ctx context.Context, chat wbChat, uid int64) (bool, error) {
	if uid == 0 || b.id == 0 || uid == b.id || chat.Type != "supergroup" {
		return false, nil
	}
	for _, who := range []int64{uid, b.id} {
		var m member
		if err := b.call(ctx, "getChatMember", params{"chat_id": chat.ID, "user_id": who}, &m); err != nil {
			return false, err
		}
		if m.User.ID != who || (who == uid && m.User.IsBot) {
			return false, nil
		}
		switch m.Status {
		case "creator", "administrator":
		case "member":
			if !chat.Permissions.Send {
				return false, nil
			}
		case "restricted":
			if !m.IsMember || !m.Send {
				return false, nil
			}
		default:
			return false, nil
		}
	}
	return true, nil
}
