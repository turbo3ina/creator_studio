package main

import (
	"fmt"
	"sync"
)

// ChatInfo is one chat offered to the mini app for publishing.
type ChatInfo struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
	Type  string `json:"type"`
}

// chatState is the remembered state of one chat the bot serves.
type chatState struct {
	title  string
	typ    string
	active bool // false once the bot was removed from the chat
}

// Channel IDs can be restored from PostgreSQL. Membership and titles are transient.
type ChatStore struct {
	db    *channelDB
	mu    sync.RWMutex
	users map[int64]map[int64]struct{} // user id -> chat ids
	chats map[int64]*chatState         // chat id -> state
}

// NewChatStore returns an empty in-memory store.
func NewChatStore() *ChatStore {
	return &ChatStore{
		users: map[int64]map[int64]struct{}{},
		chats: map[int64]*chatState{},
	}
}

// ActivateChat marks the chat as served by the bot and remembers its title
// and type. Empty title or type keeps the previous value: updates and
// messages do not always carry the title.
func (s *ChatStore) ActivateChat(chatID int64, title, typ string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st, ok := s.chats[chatID]
	if !ok {
		st = &chatState{}
		s.chats[chatID] = st
	}
	if title != "" {
		st.title = title
	}
	if typ != "" {
		st.typ = typ
	}
	st.active = true
}

// DeactivateChat marks the chat as no longer served: the bot was removed
// from it. The chat leaves the list of every user at once; a later
// ActivateChat (the bot was added back) returns it.
func (s *ChatStore) DeactivateChat(chatID int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if st, ok := s.chats[chatID]; ok {
		st.active = false
	}
}

// AddMember remembers that the user takes part in the chat.
func (s *ChatStore) AddMember(chatID, userID int64) {
	if userID == 0 {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if ch := s.chats[chatID]; ch == nil || ch.typ != "supergroup" {
		return
	}
	if s.users[userID] == nil {
		s.users[userID] = map[int64]struct{}{}
	}
	s.users[userID][chatID] = struct{}{}
}

// RemoveMember forgets that the user took part in the chat.
func (s *ChatStore) RemoveMember(chatID, userID int64) {
	if userID == 0 {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.users[userID], chatID)
}

func (s *ChatStore) hasGroup(userID, id int64) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	ch := s.chats[id]
	_, member := s.users[userID][id]
	return member && ch != nil && ch.active && ch.typ == "supergroup"
}

func (s *ChatStore) userGroups(userID int64) []ChatInfo {
	s.mu.RLock()
	defer s.mu.RUnlock()
	groups := make([]ChatInfo, 0, len(s.users[userID]))
	for id := range s.users[userID] {
		st := s.chats[id]
		if st == nil || !st.active || st.typ != "supergroup" {
			continue
		}
		title := st.title
		if title == "" {
			title = fmt.Sprintf("Группа %d", id)
		}
		groups = append(groups, ChatInfo{ID: id, Title: title, Type: st.typ})
	}
	return groups
}
