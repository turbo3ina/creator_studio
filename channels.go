package main

import (
	"context"
	"errors"
	"sort"
	"strconv"
	"sync"
)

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

// Never reuse old permissions when listing a target.
func (a *api) publishTarget(ctx context.Context, uid int64, target ChatInfo) (ChatInfo, bool) {
	id, typ := target.ID, target.Type
	if typ == "channel" {
		allowed, err := a.bot.channelAccess(ctx, id, uid)
		if err != nil {
			return ChatInfo{}, transientChatError(err)
		}
		if !allowed {
			return ChatInfo{}, false
		}
	}
	var c wbChat
	if err := a.bot.call(ctx, "getChat", params{"chat_id": id}, &c); err != nil {
		return ChatInfo{}, transientChatError(err)
	}
	if c.ID != id || c.Type != typ || a.store.activeType(id) != typ {
		return ChatInfo{}, false
	}
	if typ == "supergroup" {
		allowed, err := a.bot.groupAccess(ctx, c, uid)
		if err != nil {
			return ChatInfo{}, transientChatError(err)
		}
		if !allowed {
			return ChatInfo{}, false
		}
	}
	if c.Title == "" {
		prefix := "Канал "
		if typ == "supergroup" {
			prefix = "Группа "
		}
		c.Title = prefix + strconv.FormatInt(id, 10)
	}
	return ChatInfo{ID: id, Title: c.Title, Type: typ}, false
}

func (a *api) publishTargets(ctx context.Context, uid int64) ([]ChatInfo, bool) {
	var targets []ChatInfo
	for _, typ := range []string{"channel", "supergroup"} {
		for _, id := range a.store.chatIDs(typ) {
			targets = append(targets, ChatInfo{ID: id, Type: typ})
		}
	}
	jobs := make(chan ChatInfo, len(targets))
	for _, target := range targets {
		jobs <- target
	}
	close(jobs)
	chats := make([]ChatInfo, 0)
	partial := false
	var mu sync.Mutex
	var workers sync.WaitGroup
	// Limit simultaneous WB permission checks within one list request.
	for range min(4, len(targets)) {
		workers.Go(func() {
			for target := range jobs {
				if ctx.Err() != nil {
					mu.Lock()
					partial = true
					mu.Unlock()
					return
				}
				chat, incomplete := a.publishTarget(ctx, uid, target)
				mu.Lock()
				partial = partial || incomplete
				if chat.ID != 0 {
					chats = append(chats, chat)
				}
				mu.Unlock()
			}
		})
	}
	workers.Wait()
	// A bot may have been removed while other checks were in flight.
	verified := chats[:0]
	for _, c := range chats {
		if a.store.activeType(c.ID) == c.Type {
			verified = append(verified, c)
		}
	}
	sort.Slice(verified, func(i, j int) bool {
		if verified[i].Title == verified[j].Title {
			return verified[i].ID < verified[j].ID
		}
		return verified[i].Title < verified[j].Title
	})
	return verified, partial
}

func transientChatError(err error) bool {
	var e *wbError
	return !errors.As(err, &e) || (e.Code != 400 && e.Code != 403)
}
