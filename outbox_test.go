package main

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"time"
)

func TestOutboxDurableClaims(t *testing.T) {
	t.Run("disk", func(t *testing.T) { checkDurableClaims(t, "") })
	if dsn := os.Getenv("STUDIO_TEST_DATABASE_URL"); dsn != "" {
		t.Run("postgres", func(t *testing.T) { checkDurableClaims(t, dsn) })
	}
}

func checkDurableClaims(t *testing.T, dsn string) {
	t.Setenv("STUDIO_OUTBOX_DIR", t.TempDir())
	ctx := t.Context()
	svc, bot := fakeChat(t)
	bot.id = time.Now().UnixNano()
	svc.botID = bot.id
	a := &api{store: NewChatStore(), bot: bot}
	if dsn != "" {
		if err := a.store.connectChannels(ctx, dsn, bot.id); err != nil {
			t.Fatal(err)
		}
		defer a.store.db.pool.Close()
		defer a.store.db.pool.Exec(context.Background(), "DELETE FROM studio_outbox WHERE bot_id=$1", bot.id)
	}
	open := func() *outbox {
		t.Helper()
		q, err := openOutbox(ctx, a)
		if err != nil {
			t.Fatal(err)
		}
		return q
	}
	q := open()
	p := publication{RequestKey: strings.Repeat("a", 32), ChatID: -500, Text: "Scheduled", Due: time.Now().Add(-time.Minute).UnixMilli(), Images: []photo{{Base64: []byte("fake image")}}}
	if err := q.add(ctx, 42, false, p); err != nil {
		t.Fatal(err)
	}
	other := open()
	old := q.jobs[p.RequestKey]
	claim := old
	claim.State, claim.Started = "sending", time.Now().Add(-6*time.Minute).UnixMilli()
	if ok, err := q.transition(ctx, old, claim, &p, false); !ok || err != nil {
		t.Fatal("claim not durable", ok, err)
	}
	if q.db != nil {
		// Two instances read the same pending row. Only one may claim it, and a stale cancellation cannot win.
		if ok, err := other.transition(ctx, old, claim, &p, false); ok || err != nil {
			t.Fatal("second worker claimed", ok, err)
		}
		cancelled := old
		cancelled.State = "cancelled"
		if ok, err := other.transition(ctx, old, cancelled, nil, true); ok || err != nil {
			t.Fatal("stale cancellation won", ok, err)
		}
		// Simulate a failed final write after WB Chat may have accepted the post.
		stopped, cancel := context.WithCancel(ctx)
		cancel()
		sent := claim
		sent.State, sent.Message = "sent", 77
		if ok, err := q.transition(stopped, claim, sent, &p, false); ok || err == nil {
			t.Fatal("cancelled final write succeeded", ok, err)
		}
	}
	// A restarted process never sends an incomplete durable claim; it marks the result unknown.
	a.queue = open()
	a.sendDue(ctx, time.Now())
	a.queue = open()
	if j := a.queue.jobs[p.RequestKey]; j.State != "uncertain" || j.Finished == 0 || svc.Served("sendMessage") != 0 {
		t.Fatal("crashed claim was resent or lost", j)
	}
	a.sendDue(ctx, time.Now().Add(31*24*time.Hour))
	a.queue = open()
	if j := a.queue.jobs[p.RequestKey]; !j.MediaExpired || j.Text != "Scheduled" || j.State != "uncertain" {
		t.Fatal("old claim lost", j)
	}
	saved, err := a.queue.load(ctx, p.RequestKey)
	if err != nil || len(saved.Images) != 0 {
		t.Fatal("old attachments retained", err)
	}

	// The same cleanup is applied to successful scheduled media, retaining format and button.
	p.RequestKey = strings.Repeat("b", 32)
	p.Entities = []entity{{Type: "bold", Offset: 0, Length: 4}}
	p.Button = &linkButton{Text: "Open", URL: "https://example.org"}
	if err := a.queue.add(ctx, 42, false, p); err != nil {
		t.Fatal(err)
	}
	j := a.queue.jobs[p.RequestKey]
	sent := j
	sent.State, sent.Message, sent.Finished = "sent", 99, time.Now().Add(-31*24*time.Hour).UnixMilli()
	if ok, err := a.queue.transition(ctx, j, sent, &p, false); !ok || err != nil {
		t.Fatal(ok, err)
	}
	a.sendDue(ctx, time.Now())
	a.queue = open()
	retained := a.queue.jobs[p.RequestKey]
	saved, err = a.queue.load(ctx, p.RequestKey)
	if err != nil || !retained.MediaExpired || retained.State != "sent" || retained.Message != 99 || retained.Finished != sent.Finished || saved.Text != p.Text || len(saved.Images) != 0 || len(saved.Entities) != 1 || saved.Button == nil {
		t.Fatal("scheduled history/payload lost", retained, saved, err)
	}

	immediate := publication{RequestKey: strings.Repeat("c", 32), ChatID: -500, Text: "Uncertain immediate"}
	if id, err := a.queue.beginImmediate(ctx, 42, false, immediate); id != 0 || err != nil {
		t.Fatal(id, err)
	}
	if err := a.queue.finishImmediate(ctx, immediate.RequestKey, 0, errors.New("response lost")); err != nil {
		t.Fatal(err)
	}
	a.queue = open()
	if _, err := a.queue.beginImmediate(ctx, 42, false, immediate); err == nil {
		t.Fatal("uncertain immediate was allowed again")
	}
	if a.queue.jobs[immediate.RequestKey].State != "uncertain" {
		t.Fatal(a.queue.jobs[immediate.RequestKey])
	}
	// A definitive rejection permits an explicit retry of that exact payload.
	immediate.RequestKey = strings.Repeat("d", 32)
	if id, err := a.queue.beginImmediate(ctx, 42, false, immediate); id != 0 || err != nil {
		t.Fatal(id, err)
	}
	if err := a.queue.finishImmediate(ctx, immediate.RequestKey, 0, &wbError{Code: 429}); err != nil {
		t.Fatal(err)
	}
	if id, err := a.queue.beginImmediate(ctx, 42, false, immediate); id != 0 || err != nil {
		t.Fatal("explicit rejected retry blocked", id, err)
	}
	if err := a.queue.finishImmediate(ctx, immediate.RequestKey, 515, nil); err != nil {
		t.Fatal(err)
	}
	if id, err := a.queue.beginImmediate(ctx, 42, false, immediate); id != 515 || err != nil {
		t.Fatal("confirmed retry not idempotent", id, err)
	}
}
