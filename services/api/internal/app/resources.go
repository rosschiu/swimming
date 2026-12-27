package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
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

func decodeResource(w http.ResponseWriter, r *http.Request, dst any) bool {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		fail(w, 415, "unsupported_media_type", "Use application/json")
		return false
	}
	r.Body = http.MaxBytesReader(w, r.Body, 48*1024)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if err = d.Decode(dst); err != nil {
		fail(w, 400, "invalid_json", "Provide a valid JSON object")
		return false
	}
	if err = d.Decode(new(any)); err != io.EOF {
		fail(w, 400, "invalid_json", "Provide one JSON object")
		return false
	}
	return true
}

func normalizeCSSColor(raw string) string {
	v := strings.TrimSpace(strings.ToLower(raw))
	if strings.HasPrefix(v, "#") {
		hex := v[1:]
		if len(hex) == 3 || len(hex) == 6 {
			for i := 0; i < len(hex); i++ {
				c := hex[i]
				if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
					return ""
				}
			}
			if len(hex) == 3 {
				return fmt.Sprintf("#%c%c%c%c%c%c", hex[0], hex[0], hex[1], hex[1], hex[2], hex[2])
			}
			return "#" + hex
		}
		return ""
	}
	if strings.HasPrefix(v, "rgb(") && strings.HasSuffix(v, ")") {
		parts := strings.Split(v[4:len(v)-1], ",")
		if len(parts) != 3 {
			return ""
		}
		var rgb [3]int
		for i, part := range parts {
			n, err := strconv.Atoi(strings.TrimSpace(part))
			if err != nil || n < 0 || n > 255 {
				return ""
			}
			rgb[i] = n
		}
		return fmt.Sprintf("#%02x%02x%02x", rgb[0], rgb[1], rgb[2])
	}
	return ""
}

func sanitizeStyleAttr(raw string) string {
	var kept []string
	for _, decl := range strings.Split(raw, ";") {
		colon := strings.IndexByte(decl, ':')
		if colon < 0 {
			continue
		}
		prop := strings.TrimSpace(strings.ToLower(decl[:colon]))
		val := strings.TrimSpace(decl[colon+1:])
		if prop != "color" && prop != "background-color" {
			continue
		}
		if safeColor := normalizeCSSColor(val); safeColor != "" {
			kept = append(kept, prop+":"+safeColor)
		}
	}
	return strings.Join(kept, ";")
}

func parseTagAttributes(raw string) map[string]string {
	attrs := map[string]string{}
	i := 0
	n := len(raw)
	for i < n {
		for i < n && (raw[i] == ' ' || raw[i] == '\t' || raw[i] == '\n' || raw[i] == '\r' || raw[i] == '/') {
			i++
		}
		if i >= n {
			break
		}
		nameStart := i
		for i < n && raw[i] != '=' && raw[i] != ' ' && raw[i] != '\t' && raw[i] != '\n' && raw[i] != '\r' && raw[i] != '/' {
			i++
		}
		name := strings.ToLower(raw[nameStart:i])
		for i < n && (raw[i] == ' ' || raw[i] == '\t' || raw[i] == '\n' || raw[i] == '\r') {
			i++
		}
		val := ""
		if i < n && raw[i] == '=' {
			i++
			for i < n && (raw[i] == ' ' || raw[i] == '\t' || raw[i] == '\n' || raw[i] == '\r') {
				i++
			}
			if i < n && (raw[i] == '"' || raw[i] == '\'') {
				quote := raw[i]
				i++
				valStart := i
				for i < n && raw[i] != quote {
					i++
				}
				val = raw[valStart:i]
				if i < n && raw[i] == quote {
					i++
				}
			} else {
				valStart := i
				for i < n && raw[i] != ' ' && raw[i] != '\t' && raw[i] != '\n' && raw[i] != '\r' {
					i++
				}
				val = raw[valStart:i]
			}
		}
		if name != "" {
			attrs[name] = html.UnescapeString(val)
		}
	}
	return attrs
}

// sanitizeRichTextHTML strips unsafe tags/attributes while keeping safe CMS formatting
// (bold, italic, underline, headings, lists, text/highlight hex colors, and http/https links).
func sanitizeRichTextHTML(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if !strings.ContainsRune(trimmed, '<') {
		return trimmed
	}
	allowedContainer := map[string]bool{
		"p": true, "div": true, "strong": true, "b": true, "em": true, "i": true,
		"u": true, "s": true, "h3": true, "h4": true, "ul": true, "ol": true,
		"li": true, "blockquote": true, "span": true, "a": true,
	}
	allowedStyleTag := map[string]bool{
		"p": true, "div": true, "strong": true, "b": true, "em": true, "i": true,
		"u": true, "s": true, "h3": true, "h4": true, "li": true, "span": true, "blockquote": true,
	}
	var out strings.Builder
	var stack []string
	skipUntil := ""
	i := 0
	n := len(trimmed)
	for i < n {
		lt := strings.IndexByte(trimmed[i:], '<')
		if lt < 0 {
			if skipUntil == "" {
				out.WriteString(trimmed[i:])
			}
			break
		}
		if lt > 0 && skipUntil == "" {
			out.WriteString(trimmed[i : i+lt])
		}
		i += lt
		if strings.HasPrefix(trimmed[i:], "<!--") {
			end := strings.Index(trimmed[i+4:], "-->")
			if end < 0 {
				break
			}
			i += 4 + end + 3
			continue
		}
		gt := -1
		var quote byte
		for j := i + 1; j < n; j++ {
			ch := trimmed[j]
			if quote != 0 {
				if ch == quote {
					quote = 0
				}
				continue
			}
			if ch == '"' || ch == '\'' {
				quote = ch
			} else if ch == '>' {
				gt = j
				break
			}
		}
		if gt < 0 {
			if skipUntil == "" {
				out.WriteString(html.EscapeString(trimmed[i:]))
			}
			break
		}
		inner := strings.TrimSpace(trimmed[i+1 : gt])
		i = gt + 1
		if inner == "" {
			continue
		}
		closing := strings.HasPrefix(inner, "/")
		if closing {
			inner = strings.TrimSpace(inner[1:])
		}
		selfClosing := strings.HasSuffix(inner, "/")
		if selfClosing {
			inner = strings.TrimSpace(inner[:len(inner)-1])
		}
		nameEnd := 0
		for nameEnd < len(inner) && inner[nameEnd] != ' ' && inner[nameEnd] != '\t' && inner[nameEnd] != '\n' && inner[nameEnd] != '\r' {
			nameEnd++
		}
		tag := strings.ToLower(inner[:nameEnd])
		attrStr := ""
		if nameEnd < len(inner) {
			attrStr = inner[nameEnd:]
		}
		if skipUntil != "" {
			if closing && tag == skipUntil {
				skipUntil = ""
			}
			continue
		}
		if !closing && (tag == "script" || tag == "style" || tag == "iframe" || tag == "object") {
			if !selfClosing {
				skipUntil = tag
			}
			continue
		}
		if tag == "font" {
			tag = "span"
		}
		if tag == "br" || tag == "hr" {
			if !closing {
				out.WriteString("<" + tag + ">")
			}
			continue
		}
		if !allowedContainer[tag] {
			continue
		}
		if closing {
			idx := -1
			for k := len(stack) - 1; k >= 0; k-- {
				if stack[k] == tag {
					idx = k
					break
				}
			}
			if idx >= 0 {
				for k := len(stack) - 1; k >= idx; k-- {
					out.WriteString("</" + stack[k] + ">")
				}
				stack = stack[:idx]
			}
			continue
		}
		attrs := parseTagAttributes(attrStr)
		if tag == "a" {
			href := strings.TrimSpace(attrs["href"])
			if href == "" || !validResourceURL(href) {
				continue
			}
			out.WriteString(`<a href="` + html.EscapeString(href) + `" target="_blank" rel="noopener noreferrer">`)
			if !selfClosing {
				stack = append(stack, "a")
			} else {
				out.WriteString("</a>")
			}
			continue
		}
		style := ""
		if allowedStyleTag[tag] {
			style = sanitizeStyleAttr(attrs["style"])
			if style == "" && attrs["color"] != "" {
				if c := normalizeCSSColor(attrs["color"]); c != "" {
					style = "color:" + c
				}
			}
		}
		out.WriteString("<" + tag)
		if style != "" {
			out.WriteString(` style="` + style + `"`)
		}
		out.WriteString(">")
		if !selfClosing {
			stack = append(stack, tag)
		} else {
			out.WriteString("</" + tag + ">")
		}
	}
	for k := len(stack) - 1; k >= 0; k-- {
		out.WriteString("</" + stack[k] + ">")
	}
	return strings.TrimSpace(out.String())
}

func validateResourceInput(in *resourceInput, requireVersion bool) bool {
	in.Category = strings.TrimSpace(in.Category)
	in.Title = strings.TrimSpace(in.Title)
	in.Summary = strings.TrimSpace(in.Summary)
	in.Body = sanitizeRichTextHTML(in.Body)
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
	if !utf8.ValidString(in.Body) || utf8.RuneCountInString(in.Body) > 12000 || strings.ContainsRune(in.Body, 0) {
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
	if !decodeResource(w, r, &in) {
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
	if !decodeResource(w, r, &in) {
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
