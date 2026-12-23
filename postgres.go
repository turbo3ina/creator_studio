package main

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var errChannelWrite = errors.New("не удалось сохранить изменение канала в PostgreSQL")

// Writes are serialized by ChatStore.writeMu. IDs are discovery hints,
// never a substitute for checking current WB Chat permissions.
type channelDB struct {
	pool  *pgxpool.Pool
	botID int64
	saved map[int64]string // Known stored chat types.
}

// Call before starting the poller or HTTP server. Never log driver errors:
// connection strings and authentication details can appear in them.
func (s *ChatStore) connectChannels(ctx context.Context, dsn string, botID int64) error {
	if botID == 0 {
		return errors.New("WB Chat не вернул ID бота")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return errors.New("проверьте формат DATABASE_URL")
	}
	cfg.MaxConns = 2
	cfg.MinConns = 0
	cfg.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeExec
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return errors.New("ошибка настройки подключения PostgreSQL")
	}
	if err = pool.Ping(ctx); err != nil {
		pool.Close()
		return errors.New("нет подключения к PostgreSQL, проверьте DATABASE_URL и доступность базы")
	}
	_, err = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS studio_channels (
    bot_id bigint NOT NULL,
    channel_id bigint NOT NULL,
    PRIMARY KEY (bot_id, channel_id)
 )`)
	if err != nil {
		pool.Close()
		return errors.New("не удалось подготовить таблицу studio_channels")
	}
	_, err = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS studio_groups (
    bot_id bigint NOT NULL,
    channel_id bigint NOT NULL,
    PRIMARY KEY (bot_id, channel_id)
 )`)
	if err != nil {
		pool.Close()
		return errors.New("не удалось подготовить таблицу studio_groups")
	}
	saved := make(map[int64]string)
	for _, item := range []struct{ table, typ string }{{"studio_channels", "channel"}, {"studio_groups", "supergroup"}} {
		rows, err := pool.Query(ctx, "SELECT channel_id FROM "+item.table+" WHERE bot_id = $1", botID)
		if err != nil {
			pool.Close()
			return errors.New("не удалось загрузить чаты из PostgreSQL")
		}
		ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
		if err != nil {
			pool.Close()
			return errors.New("не удалось загрузить чаты из PostgreSQL")
		}
		for _, id := range ids {
			saved[id] = item.typ
			s.ActivateChat(id, "", item.typ)
		}
	}
	db := &channelDB{pool, botID, saved}
	if err := db.initLibrary(ctx); err != nil {
		pool.Close()
		return errors.New("не удалось подготовить таблицу studio_library")
	}
	if err := db.initUsers(ctx); err != nil {
		pool.Close()
		return errors.New("не удалось подготовить таблицу studio_users")
	}
	s.db = db
	return nil
}

// Save before changing visible state. Replaying a failed update is safe
// even if PostgreSQL committed the change just before a disconnection.
func (s *ChatStore) applyChat(ctx context.Context, chat wbChat, active bool) error {
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	typ := chat.Type
	if typ == "" {
		typ = s.activeType(chat.ID)
	}
	if typ == "" && s.db != nil {
		typ = s.db.saved[chat.ID]
	}
	if chat.ID == 0 || (typ != "channel" && typ != "supergroup") {
		return nil
	}
	if s.db != nil && ((active && s.db.saved[chat.ID] != typ) || (!active && s.db.saved[chat.ID] == typ)) {
		ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		table := "studio_channels"
		if typ == "supergroup" {
			table = "studio_groups"
		}
		query := "DELETE FROM " + table + " WHERE bot_id=$1 AND channel_id=$2"
		if active {
			query = "INSERT INTO " + table + " (bot_id,channel_id) VALUES ($1,$2) ON CONFLICT DO NOTHING"
		}
		if _, err := s.db.pool.Exec(ctx, query, s.db.botID, chat.ID); err != nil {
			return errChannelWrite
		}
		if active {
			s.db.saved[chat.ID] = typ
		} else {
			delete(s.db.saved, chat.ID)
		}
	}
	if active {
		s.ActivateChat(chat.ID, chat.Title, typ)
	} else {
		s.DeactivateChat(chat.ID)
	}
	return nil
}
