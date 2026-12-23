package main

import (
	"context"
	"net/http"
	"time"
)

// A user is identified only by the verified WB Chat account and current bot.
// No launch data or private chat contents are stored here.
type onboardingState struct {
	Status string `json:"status"`
	Step   string `json:"step"`
}

func (db *channelDB) initUsers(ctx context.Context) error {
	_, err := db.pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS studio_users (
  bot_id bigint NOT NULL,
  user_id bigint NOT NULL,
  first_name text NOT NULL DEFAULT '',
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  onboarding_status text NOT NULL DEFAULT 'new' CHECK (onboarding_status IN ('new','in_progress','completed','skipped','legacy')),
  onboarding_step text NOT NULL DEFAULT 'connect' CHECK (onboarding_step IN ('connect','editor','assistant','preview','publish','library')),
  onboarding_updated_at timestamptz,
  onboarding_finished_at timestamptz,
  PRIMARY KEY (bot_id,user_id)
 )`)
	return err
}
func (db *channelDB) visitUser(ctx context.Context, user *wbUser) (onboardingState, error) {
	var state onboardingState
	err := db.pool.QueryRow(ctx, `INSERT INTO studio_users(bot_id,user_id,first_name)
 VALUES ($1,$2,$3)
 ON CONFLICT(bot_id,user_id) DO UPDATE SET first_name=excluded.first_name,last_seen_at=now()
 RETURNING onboarding_status,onboarding_step`, db.botID, user.ID, user.FirstName).Scan(&state.Status, &state.Step)
	return state, err
}
func validOnboarding(state onboardingState) bool {
	switch state.Status {
	case "in_progress", "completed", "skipped", "legacy":
	default:
		return false
	}
	switch state.Step {
	case "connect", "editor", "assistant", "preview", "publish", "library":
	default:
		return false
	}
	return state.Status != "completed" || state.Step == "library"
}

// A finished user cannot be made new again by an older device. Completing
// a manually reopened tour may upgrade an earlier skipped/legacy state.
func (db *channelDB) saveOnboarding(ctx context.Context, user *wbUser, state onboardingState) (onboardingState, error) {
	var result onboardingState
	err := db.pool.QueryRow(ctx, `INSERT INTO studio_users
 (bot_id,user_id,first_name,onboarding_status,onboarding_step,onboarding_updated_at,onboarding_finished_at)
 VALUES ($1,$2,$3,$4,$5,now(),CASE WHEN $4 IN ('completed','skipped','legacy') THEN now() END)
 ON CONFLICT(bot_id,user_id) DO UPDATE SET
 first_name=excluded.first_name,last_seen_at=now(),
 onboarding_status=CASE WHEN studio_users.onboarding_status='completed' OR
   (studio_users.onboarding_status IN ('skipped','legacy') AND excluded.onboarding_status<>'completed')
   THEN studio_users.onboarding_status ELSE excluded.onboarding_status END,
 onboarding_step=CASE WHEN studio_users.onboarding_status='completed' OR
   (studio_users.onboarding_status IN ('skipped','legacy') AND excluded.onboarding_status<>'completed')
   THEN studio_users.onboarding_step ELSE excluded.onboarding_step END,
 onboarding_updated_at=CASE WHEN studio_users.onboarding_status='completed' OR
   (studio_users.onboarding_status IN ('skipped','legacy') AND excluded.onboarding_status<>'completed')
   THEN studio_users.onboarding_updated_at ELSE now() END,
 onboarding_finished_at=CASE WHEN studio_users.onboarding_status='completed' OR
   (studio_users.onboarding_status IN ('skipped','legacy') AND excluded.onboarding_status<>'completed')
   THEN studio_users.onboarding_finished_at ELSE excluded.onboarding_finished_at END
 RETURNING onboarding_status,onboarding_step`, db.botID, user.ID, user.FirstName, state.Status, state.Step).Scan(&result.Status, &result.Step)
	return result, err
}
func (a *api) onboarding(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	req, data, ok := a.authorizedRequest(w, r)
	if !ok {
		return
	}
	state := onboardingState{Status: req.OnboardingStatus, Step: req.OnboardingStep}
	if !validOnboarding(state) {
		writeJSON(w, 400, params{"reason": "Некорректный этап знакомства"})
		return
	}
	if a.store.db == nil {
		writeJSON(w, 503, params{"reason": "PostgreSQL не подключён"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	result, err := a.store.db.saveOnboarding(ctx, data.User, state)
	if err != nil {
		writeJSON(w, 503, params{"reason": "Не удалось сохранить прохождение знакомства"})
		return
	}
	writeJSON(w, 200, result)
}
