package main

import (
	"context"
	"errors"
	"sort"
	"strconv"
	"strings"
)

// Configured IDs are discovery hints, never authorization.
func (s *ChatStore) configureChannels(raw string) error {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	for _, part := range strings.Split(raw, ",") {
		id, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64)
		if err != nil || id == 0 {
			return errors.New("ожидаются ненулевые числовые ID через запятую")
		}
		s.ActivateChat(id, "", "channel")
	}
	return nil
}

func (s *ChatStore) activeChannel(id int64) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch := s.chats[id]
	return ch != nil && ch.active && ch.typ == "channel"
}

func (s *ChatStore) channelIDs() []int64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var ids []int64
	for id, ch := range s.chats {
		if ch.active && ch.typ == "channel" {
			ids = append(ids, id)
		}
	}
	return ids
}

func (s *ChatStore) userGroups(uid int64) []ChatInfo {
	groups := []ChatInfo{}
	for _, chat := range s.UserChats(uid) {
		if chat.Type == "supergroup" {
			groups = append(groups, chat)
		}
	}
	return groups
}

// A channel post may have no personal author. Check both identities live.
func (b *botClient) channelAccess(ctx context.Context, id, uid int64) (bool, error) {
	if b.id == 0 || uid == b.id {
		return false, nil
	}
	for _, who := range []int64{uid, b.id} {
		var m member
		err := b.call(ctx, "getChatMember", params{"chat_id": id, "user_id": who}, &m)
		if err != nil {
			return false, err
		}
		if m.User.ID != who || (who == uid && m.User.IsBot) {
			return false, nil
		}
		if m.Status != "creator" && !(m.Status == "administrator" && m.Post) {
			return false, nil
		}
	}
	return true, nil
}

func (a *api) publishTargets(ctx context.Context, uid int64) ([]ChatInfo, bool) {
	chats := a.store.userGroups(uid)
	partial := false
	for _, id := range a.store.channelIDs() {
		if ctx.Err() != nil {
			partial = true
			break
		}
		allowed, err := a.bot.channelAccess(ctx, id, uid)
		if err != nil {
			var e *wbError
			if !errors.As(err, &e) || (e.Code != 400 && e.Code != 403) {
				partial = true
			}
			continue
		}
		if !allowed {
			continue
		}
		var c wbChat
		if err := a.bot.call(ctx, "getChat", params{"chat_id": id}, &c); err != nil {
			partial = true
			continue
		}
		if c.ID != id || c.Type != "channel" || !a.store.activeChannel(id) {
			continue
		}
		if c.Title == "" {
			c.Title = "Канал " + strconv.FormatInt(id, 10)
		}
		chats = append(chats, ChatInfo{ID: id, Title: c.Title, Type: c.Type})
	}
	sort.Slice(chats, func(i, j int) bool { return chats[i].Title < chats[j].Title })
	return chats, partial
}
