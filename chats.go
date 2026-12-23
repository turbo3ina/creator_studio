package main

import (
	"fmt"
	"sort"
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

// ChatStore remembers which chats the bot was added to and which users it
// has seen there: {user_id: [chat_id, ...]}. In memory only, as the task
// requires; the method set is deliberately narrow, so a durable
// implementation (UpdateStore, sqlite) can replace it without touching the
// handlers.
type ChatStore struct {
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

// UserChats lists the active chats the user takes part in, sorted by title.
// A chat without a remembered title is shown as «Группа <id>». The result is
// never nil, so the JSON answer carries [] rather than null.
func (s *ChatStore) UserChats(userID int64) []ChatInfo {
	s.mu.RLock()
	ids := make([]int64, 0, len(s.users[userID]))
	for id := range s.users[userID] {
		if st := s.chats[id]; st != nil && st.active {
			ids = append(ids, id)
		}
	}
	infos := make([]ChatInfo, 0, len(ids))
	for _, id := range ids {
		st := s.chats[id]
		title := st.title
		if title == "" {
			title = fmt.Sprintf("Группа %d", id)
		}
		infos = append(infos, ChatInfo{ID: id, Title: title, Type: st.typ})
	}
	s.mu.RUnlock()
	sort.Slice(infos, func(i, j int) bool { return infos[i].Title < infos[j].Title })
	return infos
}
