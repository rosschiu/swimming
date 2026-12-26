package app

import (
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type SchoolResource struct {
	ID        string    `json:"id"`
	Category  string    `json:"category"`
	Title     string    `json:"title"`
	Summary   string    `json:"summary"`
	Body      string    `json:"body"`
	URL       string    `json:"url"`
	SortOrder int       `json:"sortOrder"`
	Active    bool      `json:"active"`
	Version   int       `json:"version"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type resourceInput struct {
	Category  string `json:"category"`
	Title     string `json:"title"`
	Summary   string `json:"summary"`
	Body      string `json:"body"`
	URL       string `json:"url"`
	SortOrder int    `json:"sortOrder"`
	Active    *bool  `json:"active"`
	Version   int    `json:"version"`
}

const resourceColumns = "id,category,title,summary,body,url,sort_order,active,version,updated_at"

func validResourceCategory(category string) bool {
	switch category {
	case "contest_news", "pools_districts", "coach_team", "forum_articles", "lcsd_hours":
		return true
	default:
		return false
	}
}

func validResourceURL(raw string) bool {
	if raw == "" {
		return true
	}
	if len(raw) > 500 || strings.ContainsAny(raw, "\r\n\x00") {
		return false
	}
	u, err := url.Parse(raw)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

func validateResourceInput(in *resourceInput, requireVersion bool) bool {
	in.Category = strings.TrimSpace(in.Category)
	in.Title = strings.TrimSpace(in.Title)
	in.Summary = strings.TrimSpace(in.Summary)
	in.Body = strings.TrimSpace(in.Body)
	in.URL = strings.TrimSpace(in.URL)
	if !validResourceCategory(in.Category) {
		return false
	}
	if !utf8.ValidString(in.Title) || utf8.RuneCountInString(in.Title) < 1 || utf8.RuneCountInString(in.Title) > 160 || strings.ContainsRune(in.Title, 0) {
		return false
	}
	if !utf8.ValidString(in.Summary) || utf8.RuneCountInString(in.Summary) > 500 || strings.ContainsRune(in.Summary, 0) {
		return false
	}
	if !utf8.ValidString(in.Body) || utf8.RuneCountInString(in.Body) > 4000 || strings.ContainsRune(in.Body, 0) {
		return false
	}
	if !validResourceURL(in.URL) || in.SortOrder < 0 || in.SortOrder > 9999 {
		return false
	}
	if requireVersion && in.Version < 1 {
		return false
	}
	return true
}

func scanResource(row pgx.Row) (SchoolResource, error) {
	var x SchoolResource
	err := row.Scan(&x.ID, &x.Category, &x.Title, &x.Summary, &x.Body, &x.URL, &x.SortOrder, &x.Active, &x.Version, &x.UpdatedAt)
	return x, err
}

func (a *API) resourceRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/resources", a.auth(a.listResources))
	mux.HandleFunc("POST /api/v1/resources", a.auth(a.createResource))
	mux.HandleFunc("PATCH /api/v1/resources/{id}", a.auth(a.updateResource))
	mux.HandleFunc("DELETE /api/v1/resources/{id}", a.auth(a.deleteResource))
}

func (a *API) listResources(w http.ResponseWriter, r *http.Request, s Session) {
	category := strings.TrimSpace(r.URL.Query().Get("category"))
	if category != "" && !validResourceCategory(category) {
		fail(w, 422, "validation_error", "Unknown resource category")
		return
	}
	includeInactive := isAdminRole(s.User.Role)
	rows, err := a.db.Query(r.Context(), "SELECT "+resourceColumns+" FROM school_resources WHERE ($1='' OR category=$1) AND ($2 OR active) ORDER BY category, sort_order, created_at, id", category, includeInactive)
	if err != nil {
		internal(w, err)
		return
	}
	defer rows.Close()
	items := []SchoolResource{}
	for rows.Next() {
		item, err := scanResource(rows)
		if err != nil {
			internal(w, err)
			return
		}
		items = append(items, item)
	}
	if err = rows.Err(); err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, map[string]any{"items": items})
}

func (a *API) createResource(w http.ResponseWriter, r *http.Request, s Session) {
	if !anyAdmin(w, s) {
		return
	}
	var in resourceInput
	if !decode(w, r, &in) {
		return
	}
	if !validateResourceInput(&in, false) {
		fail(w, 422, "validation_error", "Provide a valid category, title, optional https:// URL, and sort order")
		return
	}
	active := true
	if in.Active != nil {
		active = *in.Active
	}
	id, err := RandomToken()
	if err != nil {
		internal(w, err)
		return
	}
	ctx := r.Context()
	tx, err := a.beginIdentity(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAnyAdminAccess(w, r, s, tx) {
		return
	}
	item, err := scanResource(tx.QueryRow(ctx, `INSERT INTO school_resources(id,category,title,summary,body,url,sort_order,active,updated_by)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING `+resourceColumns,
		id, in.Category, in.Title, in.Summary, in.Body, in.URL, in.SortOrder, active, s.User.ID))
	if err == nil {
		err = audit(ctx, tx, s.User.ID, "resource.created", item.ID, item)
	}
	if err != nil {
		internal(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	respond(w, 201, item)
}

func (a *API) updateResource(w http.ResponseWriter, r *http.Request, s Session) {
	if !anyAdmin(w, s) {
		return
	}
	var in resourceInput
	if !decode(w, r, &in) {
		return
	}
	if !validateResourceInput(&in, true) || in.Active == nil {
		fail(w, 422, "validation_error", "Provide a valid category, title, active status, optional https:// URL, and version")
		return
	}
	ctx := r.Context()
	tx, err := a.beginIdentity(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAnyAdminAccess(w, r, s, tx) {
		return
	}
	before, err := scanResource(tx.QueryRow(ctx, "SELECT "+resourceColumns+" FROM school_resources WHERE id=$1 FOR UPDATE", r.PathValue("id")))
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "not_found", "Resource not found")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	if before.Version != in.Version {
		fail(w, 409, "version_conflict", "This resource changed; reload before saving")
		return
	}
	after, err := scanResource(tx.QueryRow(ctx, `UPDATE school_resources
		SET category=$2,title=$3,summary=$4,body=$5,url=$6,sort_order=$7,active=$8,version=version+1,updated_by=$9,updated_at=now()
		WHERE id=$1 RETURNING `+resourceColumns,
		before.ID, in.Category, in.Title, in.Summary, in.Body, in.URL, in.SortOrder, *in.Active, s.User.ID))
	if err == nil {
		err = audit(ctx, tx, s.User.ID, "resource.updated", after.ID, map[string]any{"before": before, "after": after})
	}
	if err != nil {
		internal(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, after)
}

func (a *API) deleteResource(w http.ResponseWriter, r *http.Request, s Session) {
	if !anyAdmin(w, s) {
		return
	}
	ctx := r.Context()
	tx, err := a.beginIdentity(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAnyAdminAccess(w, r, s, tx) {
		return
	}
	before, err := scanResource(tx.QueryRow(ctx, "SELECT "+resourceColumns+" FROM school_resources WHERE id=$1 FOR UPDATE", r.PathValue("id")))
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "not_found", "Resource not found")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	if _, err = tx.Exec(ctx, "DELETE FROM school_resources WHERE id=$1", before.ID); err != nil {
		internal(w, err)
		return
	}
	if err = audit(ctx, tx, s.User.ID, "resource.deleted", before.ID, before); err != nil {
		internal(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	w.WriteHeader(204)
}
