// The editor and WB Chat poller share one process. Without a bot token
// only the editor is available, even if AI credentials are present.
package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	local := flag.Bool("local", false, "Запустить локальный редактор с ИИ без бота на 127.0.0.1:8789")
	flag.Parse()
	if *local {
		runLocalDemo()
		return
	}

	token := os.Getenv("WBCHAT_BOT_TOKEN")
	studioURL := os.Getenv("STUDIO_URL")
	port := os.Getenv("PORT")
	if port == "" {
		port = "8787"
	}
	demo := token == ""
	if !demo && studioURL == "" {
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
		if demo {
			slog.Error("Для STUDIO_URL нужен WBCHAT_BOT_TOKEN")
			os.Exit(1)
		}
	} else if !demo {
		slog.Warn("STUDIO_URL не задан: /start отвечает текстом без кнопки «Открыть Студию»")
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	a := &api{demo: demo, store: NewChatStore()}

	if !demo {
		bot, err := newBot(token)
		if err != nil {
			slog.Error("сборка бота", "err", err)
			os.Exit(1)
		}
		if err := verifyBotConfig(ctx, bot); err != nil {
			slog.Error("конфигурация бота", "err", err)
			os.Exit(1)
		}
		a.bot = bot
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
		a.polling.Store(true)
		go a.runBotPolling(ctx, studioURL)
	}

	host := "0.0.0.0"
	if demo && os.Getenv("RAILWAY_SERVICE_ID") == "" {
		host = "127.0.0.1"
	}
	srv := &http.Server{Addr: host + ":" + port, Handler: newMux(a),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdownCtx)
	}()

	slog.Info("WB Studio allinone · " + map[bool]string{true: "demo", false: "wb chat"}[demo] + " · http " + port)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		slog.Error("http-сервер остановлен", "err", err)
		os.Exit(1)
	}
}
