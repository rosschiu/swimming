package app

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"mime"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	maxLogoBytes      = 2 << 20
	defaultLogoETag   = `"default-droplet-v1"`
	defaultLogoMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="36" height="36" fill="none"><path d="M18 3.5C18 3.5 7.5 15.2 7.5 22.3C7.5 28.2 12.2 32.5 18 32.5C23.8 32.5 28.5 28.2 28.5 22.3C28.5 15.2 18 3.5 18 3.5Z" fill="#0096C7" stroke="#0077A8" stroke-width="1.8" stroke-linejoin="round"/><path d="M13 18.5C12 20.4 11.7 22.7 12.6 24.8" stroke="#90E0EF" stroke-width="2.2" stroke-linecap="round"/><circle cx="14.7" cy="22.4" r="1.35" fill="#2B2D42"/><circle cx="21.3" cy="22.4" r="1.35" fill="#2B2D42"/><path d="M15.4 25.6C16.2 26.8 19.8 26.8 20.6 25.6" stroke="#2B2D42" stroke-width="1.7" stroke-linecap="round"/></svg>`
)

type SchoolBranding struct {
	HasLogo   bool       `json:"hasLogo"`
	LogoURL   string     `json:"logoUrl"`
	Version   string     `json:"version"`
	UpdatedAt *time.Time `json:"updatedAt,omitempty"`
}

func (a *API) brandingRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/branding", a.getBranding)
	mux.HandleFunc("GET /api/v1/branding/logo", a.serveBrandingLogo)
	mux.HandleFunc("PUT /api/v1/branding/logo", a.auth(a.uploadBrandingLogo))
	mux.HandleFunc("DELETE /api/v1/branding/logo", a.auth(a.deleteBrandingLogo))
}

func brandingVersion(digest string) string {
	if len(digest) >= 16 {
		return digest[:16]
	}
	if digest != "" {
		return digest
	}
	return "default"
}

func validateLogoImage(contentType string, data []byte) (int, string, string) {
	format, ok := mediaFormats[contentType]
	if !ok || format.kind != "image" {
		return 415, "unsupported_media_type", "Upload a PNG, JPEG or WebP logo image"
	}
	if len(data) == 0 || !format.magic(data) {
		return 422, "validation_error", "The file does not match its image type; choose a PNG, JPEG or WebP logo"
	}
	return 0, "", ""
}

func (a *API) getBranding(w http.ResponseWriter, r *http.Request) {
	var digest string
	var updatedAt time.Time
	err := a.db.QueryRow(r.Context(), "SELECT sha256, updated_at FROM school_branding WHERE id").Scan(&digest, &updatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		respond(w, 200, SchoolBranding{
			HasLogo: false,
			LogoURL: "/api/v1/branding/logo?v=default",
			Version: "default",
		})
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	version := brandingVersion(digest)
	respond(w, 200, SchoolBranding{
		HasLogo:   true,
		LogoURL:   "/api/v1/branding/logo?v=" + version,
		Version:   version,
		UpdatedAt: &updatedAt,
	})
}

func (a *API) serveBrandingLogo(w http.ResponseWriter, r *http.Request) {
	var contentType, digest string
	var data []byte
	err := a.db.QueryRow(r.Context(), "SELECT content_type, data, sha256 FROM school_branding WHERE id").Scan(&contentType, &data, &digest)
	if errors.Is(err, pgx.ErrNoRows) {
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("ETag", defaultLogoETag)
		if r.Header.Get("If-None-Match") == defaultLogoETag {
			w.WriteHeader(304)
			return
		}
		w.Header().Set("Content-Type", "image/svg+xml; charset=utf-8")
		w.WriteHeader(200)
		_, _ = w.Write([]byte(defaultLogoMarkup))
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	etag := `"` + digest + `"`
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("ETag", etag)
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(304)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.WriteHeader(200)
	_, _ = w.Write(data)
}

func (a *API) uploadBrandingLogo(w http.ResponseWriter, r *http.Request, s Session) {
	if !admin(w, s) {
		return
	}
	contentType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if format, ok := mediaFormats[contentType]; !ok || format.kind != "image" {
		fail(w, 415, "unsupported_media_type", "Upload a PNG, JPEG or WebP logo image")
		return
	}
	body := http.MaxBytesReader(w, r.Body, maxLogoBytes)
	data, err := io.ReadAll(body)
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			fail(w, 413, "too_large", "Logo image must be 2 MB or smaller")
			return
		}
		fail(w, 400, "upload_interrupted", "The upload did not finish; try again")
		return
	}
	if status, code, msg := validateLogoImage(contentType, data); status != 0 {
		fail(w, status, code, msg)
		return
	}
	sum := sha256.Sum256(data)
	digest := hex.EncodeToString(sum[:])

	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAdminAccess(w, r, s, tx) {
		return
	}
	var updatedAt time.Time
	err = tx.QueryRow(ctx, `INSERT INTO school_branding(id, content_type, data, sha256, updated_at)
		VALUES(true, $1, $2, $3, now())
		ON CONFLICT (id) DO UPDATE
		SET content_type = EXCLUDED.content_type, data = EXCLUDED.data, sha256 = EXCLUDED.sha256, updated_at = now()
		RETURNING updated_at`, contentType, data, digest).Scan(&updatedAt)
	if err == nil {
		err = audit(ctx, tx, s.User.ID, "school.logo.updated", "branding", map[string]any{
			"contentType": contentType,
			"sizeBytes":   len(data),
			"sha256":      digest,
		})
	}
	if err != nil {
		internal(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	version := brandingVersion(digest)
	respond(w, 200, SchoolBranding{
		HasLogo:   true,
		LogoURL:   "/api/v1/branding/logo?v=" + version,
		Version:   version,
		UpdatedAt: &updatedAt,
	})
}

func (a *API) deleteBrandingLogo(w http.ResponseWriter, r *http.Request, s Session) {
	if !admin(w, s) {
		return
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAdminAccess(w, r, s, tx) {
		return
	}
	if _, err = tx.Exec(ctx, "DELETE FROM school_branding WHERE id"); err != nil {
		internal(w, err)
		return
	}
	if err = audit(ctx, tx, s.User.ID, "school.logo.reset", "branding", map[string]any{}); err != nil {
		internal(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, SchoolBranding{
		HasLogo: false,
		LogoURL: "/api/v1/branding/logo?v=default",
		Version: "default",
	})
}
