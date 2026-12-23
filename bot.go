package main

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"time"
)

const welcomeText = "Напишите пробный пост в Студии."

type change struct {
	Chat wbChat
	From wbUser
	New  member `json:"new_chat_member"`
}
type update struct {
	ID          int64                  `json:"update_id"`
	ChannelPost *struct{ Chat wbChat } `json:"channel_post"`
	Message     *struct {
		Chat wbChat
		From *wbUser
		Text string
	}
	BotChange  *change `json:"my_chat_member"`
	UserChange *change `json:"chat_member"`
}

func verifyBotConfig(ctx context.Context, b *botClient) error {
	var me struct {
		ID           int64
		PagesGranted bool   `json:"pages_granted"`
		PagesKey     string `json:"pages_key"`
	}
	if err := b.call(ctx, "getMe", nil, &me); err != nil {
		return err
	}
	b.id = me.ID
	if !me.PagesGranted || me.PagesKey == "" {
		slog.Warn("Проверьте доступ бота к мини-приложениям WB Chat")
	}
	var hook struct{ URL string }
	if err := b.call(ctx, "getWebhookInfo", nil, &hook); err != nil {
		return err
	}
	if hook.URL != "" {
		return errors.New("у бота активен webhook, одновременный опрос обновлений невозможен")
	}
	return nil
}

func (b *botClient) handle(ctx context.Context, s *ChatStore, studioURL string, u update) error {
	if p := u.ChannelPost; p != nil && p.Chat.Type == "channel" {
		s.ActivateChat(p.Chat.ID, p.Chat.Title, p.Chat.Type)
		return nil
	}
	if m := u.Message; m != nil {
		if m.Chat.Type != "private" {
			s.ActivateChat(m.Chat.ID, m.Chat.Title, m.Chat.Type)
			if m.From != nil && !m.From.IsBot {
				s.AddMember(m.Chat.ID, m.From.ID)
			}
			return nil
		}
		fields := strings.Fields(m.Text)
		if len(fields) == 0 || fields[0] != "/start" {
			return nil
		}
		p := params{"chat_id": m.Chat.ID, "text": welcomeText}
		if studioURL != "" {
			p["reply_markup"] = params{"inline_keyboard": [][]params{{{"text": "Открыть Студию", "web_app": params{"url": studioURL}}}}}
		}
		return b.call(ctx, "sendMessage", p, nil)
	}
	c := u.BotChange
	own := c != nil
	if !own {
		c = u.UserChange
	}
	if c == nil || c.Chat.Type == "private" || (!own && c.New.User.IsBot) {
		return nil
	}
	chat := c.Chat
	switch c.New.Status {
	case "left", "kicked":
		if own {
			s.DeactivateChat(chat.ID)
		} else {
			s.RemoveMember(chat.ID, c.New.User.ID)
		}
		return nil
	case "restricted":
		if !c.New.IsMember {
			if own {
				s.DeactivateChat(chat.ID)
			} else {
				s.RemoveMember(chat.ID, c.New.User.ID)
			}
			return nil
		}
	case "creator", "administrator", "member":
	default:
		return nil
	}
	if own && chat.Title == "" {
		var full wbChat
		if err := b.call(ctx, "getChat", params{"chat_id": chat.ID}, &full); err == nil && full.ID == chat.ID {
			chat = full
		}
	}
	s.ActivateChat(chat.ID, chat.Title, chat.Type)
	user := c.New.User
	if own {
		user = c.From
	}
	if !user.IsBot {
		s.AddMember(chat.ID, user.ID)
	}
	return nil
}

func (b *botClient) poll(ctx context.Context, s *ChatStore, studioURL string) error {
	var offset int64
	delay := time.Second
	for ctx.Err() == nil {
		var batch []update
		err := b.call(ctx, "getUpdates", params{"offset": offset, "timeout": 30, "limit": 50, "allowed_updates": []string{"message", "channel_post", "chat_member", "my_chat_member"}}, &batch)
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			var apiErr *wbError
			if errors.As(err, &apiErr) {
				if apiErr.Code == 401 || apiErr.Code == 403 || apiErr.Code == 409 || apiErr.Code == 400 {
					return err
				}
				if apiErr.RetryAfter > 0 {
					delay = time.Duration(apiErr.RetryAfter) * time.Second
				}
			}
			slog.Warn("getUpdates", "err", err, "retry", delay)
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(delay):
			}
			delay = min(delay*2, 30*time.Second)
			continue
		}
		delay = time.Second
		for _, u := range batch {
			if u.ID < offset {
				continue
			}
			if err := b.handle(ctx, s, studioURL, u); err != nil {
				slog.Warn("обработка события WB Chat", "err", err)
			}
			offset = u.ID + 1
		}
	}
	return nil
}

// A failed event poller must not take down the authenticated HTTP mini app.
// In particular, do not automatically compete for updates after a 409.
func (a *api) runBotPolling(ctx context.Context, studioURL string) {
	defer a.polling.Store(false)
	if err := a.bot.poll(ctx, a.store, studioURL); err != nil && ctx.Err() == nil {
		var apiErr *wbError
		if errors.As(err, &apiErr) && apiErr.Code == 409 {
			slog.Warn("WB Chat: конфликт опроса обновлений. HTTP-сервер продолжает работу. Остановите другой экземпляр бота и перезапустите сервис.", "err", err)
			return
		}
		slog.Error("Опрос обновлений остановлен; HTTP-сервер продолжает работу.", "err", err)
	}
}
