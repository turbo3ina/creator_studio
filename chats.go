package main

import "sync"

// ChatInfo is one chat offered to the mini app for publishing.
type ChatInfo struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
	Type  string `json:"type"`
}

// IDs are discovery hints scoped to the bot, not records of user permission.
// Any current participant with the right to post can use a known group.
type ChatStore struct {
	db          *channelDB
	writeMu     sync.Mutex
	mu          sync.RWMutex
	chats       map[int64]*chatState
	generation  uint64
	connections map[int]connectReceipt
}
type chatState struct {
	typ        string
	active     bool
	generation uint64
}

func NewChatStore() *ChatStore {
	return &ChatStore{chats: map[int64]*chatState{}, connections: map[int]connectReceipt{}}
}

func (s *ChatStore) ActivateChat(id int64, _ string, typ string) {
	if id == 0 || (typ != "channel" && typ != "supergroup") {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if ch := s.chats[id]; ch != nil && ch.active && ch.typ == typ {
		return
	}
	s.generation++
	s.chats[id] = &chatState{typ: typ, active: true, generation: s.generation}
}
func (s *ChatStore) DeactivateChat(id int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if ch := s.chats[id]; ch != nil {
		ch.active = false
	}
}
func (s *ChatStore) activeType(id int64) string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if ch := s.chats[id]; ch != nil && ch.active {
		return ch.typ
	}
	return ""
}
func (s *ChatStore) activeGroup(id int64) bool {
	return s.activeType(id) == "supergroup"
}
func (s *ChatStore) activeChannel(id int64) bool {
	return s.activeType(id) == "channel"
}
func (s *ChatStore) chatIDs(typ string) []int64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var ids []int64
	for id, ch := range s.chats {
		if ch.active && ch.typ == typ {
			ids = append(ids, id)
		}
	}
	return ids
}
