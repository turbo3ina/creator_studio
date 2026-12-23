package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	token := os.Getenv("WBCHAT_BOT_TOKEN")
	studioURL := os.Getenv("STUDIO_URL")
	port := os.Getenv("PORT")
	if port == "" {
		port = "8787"
	}
	if token == "" {
		slog.Error("Задайте WBCHAT_BOT_TOKEN для запуска Студии")
		os.Exit(1)
	}
	if studioURL == "" {
		if domain := os.Getenv("RAILWAY_PUBLIC_DOMAIN"); domain != "" {
			studioURL = "https://" + domain
		}
	}

	if studioURL != "" {
		u, err := url.Parse(studioURL)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil {
			slog.Error("STUDIO_URL должен быть полным https-адресом миниаппа")
			os.Exit(1)
		}
	} else {
		slog.Warn("STUDIO_URL не задан: /start отвечает текстом без кнопки «Открыть Студию»")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	bot, err := newBot(token)
	if err != nil {
		slog.Error("сборка бота", "err", err)
		os.Exit(1)
	}
	if err := verifyBotConfig(ctx, bot); err != nil {
		slog.Error("конфигурация бота", "err", err)
		os.Exit(1)
	}
	a := &api{bot: bot, store: NewChatStore(), ai: loadAI()}
	if err := a.store.configureChannels(os.Getenv("WBCHAT_CHANNEL_IDS")); err != nil {
		slog.Error("Проверьте WBCHAT_CHANNEL_IDS", "err", err)
		os.Exit(1)
	}

	if dsn := os.Getenv("DATABASE_URL"); dsn != "" {
		if err := a.store.connectChannels(ctx, dsn, bot.id); err != nil {
			slog.Error("Хранилище каналов недоступно", "err", err)
			os.Exit(1)
		}
		defer a.store.db.pool.Close()
		slog.Info("Хранилище каналов PostgreSQL подключено")
	} else {
		slog.Warn("DATABASE_URL не задан, каналы хранятся в памяти")
	}
	a.queue, err = openOutbox(ctx, a)
	if err != nil {
		slog.Error("Не удалось открыть очередь отложенных публикаций")
		os.Exit(1)
	}
	go a.runOutbox(ctx)
	a.polling.Store(true)
	go a.runBotPolling(ctx, studioURL)

	host := "0.0.0.0"
	srv := &http.Server{Addr: host + ":" + port, Handler: newMux(a),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()

	slog.Info("WB Studio · WB Chat", "port", port)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		slog.Error("http-сервер остановлен", "err", err)
		os.Exit(1)
	}
}
