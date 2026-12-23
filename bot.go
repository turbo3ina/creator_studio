package main

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"time"
)

const welcomeText = "Откройте Студию автора, чтобы подготовить и опубликовать пост."

type change struct {
	Chat wbChat
	From wbUser
	New  member `json:"new_chat_member"`
}
type update struct {
	ID          int64                  `json:"update_id"`
	ChannelPost *struct{ Chat wbChat } `json:"channel_post"`
	Message     *struct {
		Chat   wbChat
		From   *wbUser
		Text   string
		Shared *struct {
			RequestID int   `json:"request_id"`
			ChatID    int64 `json:"chat_id"`
		} `json:"chat_shared"`
	}
	BotChange  *change `json:"my_chat_member"`
	UserChange *change `json:"chat_member"`
}

func verifyBotConfig(ctx context.Context, b *botClient) error {
	var me struct {
		ID           int64
		Username     string
		FirstName    string `json:"first_name"`
		LastName     string `json:"last_name"`
		PagesGranted bool   `json:"pages_granted"`
		PagesKey     string `json:"pages_key"`
	}
	if err := b.call(ctx, "getMe", nil, &me); err != nil {
		return err
	}
	b.id = me.ID
	b.username = me.Username
	b.name = strings.TrimSpace(me.FirstName + " " + me.LastName)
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
		return s.applyChat(ctx, p.Chat, true)
	}
	if m := u.Message; m != nil {
		if m.Chat.Type != "private" {
			return s.applyChat(ctx, m.Chat, true)
		}
		if m.Shared != nil && m.From != nil && !m.From.IsBot && m.From.ID != 0 &&
			(m.Shared.RequestID == 4101 || m.Shared.RequestID == 4102) && m.Shared.ChatID != 0 {
			// A platform-authenticated chat_shared identifies a chat, including an
			// already connected bot. Record that hint even during a transient API outage.
			// Listing and publishing always check current chat type and both identities.
			typ := "supergroup"
			if m.Shared.RequestID == 4102 {
				typ = "channel"
			}
			return s.applyChat(ctx, wbChat{ID: m.Shared.ChatID, Type: typ}, true)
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
			return s.applyChat(ctx, chat, false)
		}
		return nil
	case "restricted":
		if !c.New.IsMember {
			if own {
				return s.applyChat(ctx, chat, false)
			}
			return nil
		}
	case "creator", "administrator", "member":
	default:
		return nil
	}
	return s.applyChat(ctx, chat, true)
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
			// Do not acknowledge a channel update until the database has accepted it.
			for retry := time.Second; ; retry = min(retry*2, 30*time.Second) {
				err := b.handle(ctx, s, studioURL, u)
				if err == nil {
					break
				}
				slog.Warn("обработка события WB Chat", "err", err)
				if !errors.Is(err, errChannelWrite) {
					break
				}
				select {
				case <-ctx.Done():
					return nil
				case <-time.After(retry):
				}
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
