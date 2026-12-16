package app

import (
	"github.com/jackc/pgx/v5"
	"net/http"
	"strings"
	"time"
)

type announcement struct {
	ID          string    `json:"id"`
	Audience    string    `json:"audience"`
	Message     string    `json:"message"`
	PublishedAt time.Time `json:"publishedAt"`
}

func (a *API) announcements(w http.ResponseWriter, r *http.Request, s Session) {
	ctx := r.Context()
	if r.Method == "GET" {
		rows, err := a.db.Query(ctx, "SELECT id,audience,message,published_at FROM announcements WHERE audience IN ('all',$1) OR $1='admin' ORDER BY published_at DESC LIMIT 20", s.User.Role)
		if err != nil {
			internal(w, err)
			return
		}
		items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[announcement])
		if err != nil {
			internal(w, err)
			return
		}
		respond(w, 200, map[string]any{"items": items})
		return
	}
	if !admin(w, s) {
		return
	}
	var in struct {
		Audience string `json:"audience"`
		Message  string `json:"message"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Message = strings.TrimSpace(in.Message)
	if in.Message == "" || len([]rune(in.Message)) > 500 || (in.Audience != "all" && in.Audience != "coach" && in.Audience != "parent" && in.Audience != "student") {
		fail(w, 422, "validation_error", "Choose recipients and enter up to 500 characters")
		return
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAdminAccess(w, r, s, tx) {
		return
	}
	x := announcement{Audience: in.Audience, Message: in.Message}
	err = tx.QueryRow(ctx, "INSERT INTO announcements(id,author,audience,message) VALUES(gen_random_uuid()::text,$1,$2,$3) RETURNING id,published_at", s.User.ID, x.Audience, x.Message).Scan(&x.ID, &x.PublishedAt)
	if err == nil {
		err = audit(ctx, tx, s.User.ID, "announcement.published", x.ID, map[string]any{"audience": x.Audience})
	}
	if err != nil {
		internal(w, err)
		return
	}
	financeCommit(w, r, tx, 201, x)
}
