package main

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var errChannelWrite = errors.New("не удалось сохранить изменение канала в PostgreSQL")

// Only the polling goroutine writes after startup. IDs are discovery hints,
// never a substitute for checking current WB Chat permissions.
type channelDB struct {
	pool  *pgxpool.Pool
	botID int64
	saved map[int64]bool // Owned by the single poller. Configured IDs may not be saved yet.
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
	rows, err := pool.Query(ctx, "SELECT channel_id FROM studio_channels WHERE bot_id = $1", botID)
	if err == nil {
		var ids []int64
		ids, err = pgx.CollectRows(rows, pgx.RowTo[int64])
		if err == nil {
			saved := make(map[int64]bool, len(ids))
			for _, id := range ids {
				saved[id] = true
				s.ActivateChat(id, "", "channel")
			}
			s.db = &channelDB{pool, botID, saved}
			return nil
		}
	}
	pool.Close()
	return errors.New("не удалось загрузить каналы из PostgreSQL")
}

// Save before changing visible state. Replaying a failed update is safe
// even if PostgreSQL committed the change just before a disconnection.
func (s *ChatStore) applyChat(ctx context.Context, chat wbChat, active bool) error {
	if s.db != nil && (!active || !s.db.saved[chat.ID]) && (chat.Type == "channel" || (chat.Type == "" && s.activeChannel(chat.ID))) {
		ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		query := "DELETE FROM studio_channels WHERE bot_id=$1 AND channel_id=$2"
		if active {
			query = "INSERT INTO studio_channels (bot_id,channel_id) VALUES ($1,$2) ON CONFLICT DO NOTHING"
		}
		if _, err := s.db.pool.Exec(ctx, query, s.db.botID, chat.ID); err != nil {
			return errChannelWrite
		}
		if active {
			s.db.saved[chat.ID] = true
		} else {
			delete(s.db.saved, chat.ID)
		}
	}
	if active {
		s.ActivateChat(chat.ID, chat.Title, chat.Type)
	} else {
		s.DeactivateChat(chat.ID)
	}
	return nil
}
