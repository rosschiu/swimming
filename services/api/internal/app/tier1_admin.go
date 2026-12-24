package app

import (
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

type AdminCoachAssignment struct {
	AdminUserID string    `json:"adminUserId"`
	CoachUserID string    `json:"coachUserId"`
	AssignedAt  time.Time `json:"assignedAt"`
}

type ActiveSeatCounts struct {
	Admin      int `json:"admin"`
	Tier1Admin int `json:"tier1_admin"`
	Coach      int `json:"coach"`
	Parent     int `json:"parent"`
	Student    int `json:"student"`
	Total      int `json:"total"`
}

func isAdminRole(role string) bool {
	return role == "admin" || role == "tier1_admin"
}

func anyAdmin(w http.ResponseWriter, s Session) bool {
	if !isAdminRole(s.User.Role) {
		fail(w, 403, "forbidden", "Administrator access is required")
		return false
	}
	return true
}

func (a *API) currentAnyAdminAccess(w http.ResponseWriter, r *http.Request, s Session, tx pgx.Tx) bool {
	var active bool
	if err := tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM users WHERE id=$1 AND active AND role=$2 FOR SHARE)", s.User.ID, s.User.Role).Scan(&active); err != nil {
		internal(w, err)
		return false
	}
	if !active {
		fail(w, 401, "unauthenticated", "Sign in again")
		return false
	}
	return anyAdmin(w, s)
}

func (a *API) coachInAdminScope(w http.ResponseWriter, r *http.Request, s Session, tx pgx.Tx, coachID string) bool {
	if s.User.Role == "admin" {
		return true
	}
	if s.User.Role != "tier1_admin" {
		fail(w, 403, "forbidden", "Administrator access is required")
		return false
	}
	var assigned bool
	if err := tx.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM admin_coach_assignments WHERE admin_user_id=$1 AND coach_user_id=$2)", s.User.ID, coachID).Scan(&assigned); err != nil {
		internal(w, err)
		return false
	}
	if !assigned {
		fail(w, 403, "forbidden", "This coach is not assigned to your administrator account")
		return false
	}
	return true
}

// SQL fragments reused across handlers so Tier 1 Administrators only ever see assigned coaches and their students.
const tier1CoachStudentPredicate = `(
	EXISTS(SELECT 1 FROM student_access sa JOIN admin_coach_assignments aca ON aca.coach_user_id=sa.user_id WHERE sa.student_id=st.id AND sa.kind='coach' AND aca.admin_user_id=$2)
	OR EXISTS(SELECT 1 FROM bookings b JOIN class_sessions cs ON cs.id=b.class_id JOIN admin_coach_assignments aca ON aca.coach_user_id=cs.coach_id WHERE b.student_id=st.id AND aca.admin_user_id=$2)
)`

func (a *API) tier1AdminRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/admin-coach-assignments", a.auth(a.listAdminCoachAssignments))
	mux.HandleFunc("PUT /api/v1/admin-coach-assignments/{adminId}/{coachId}", a.auth(a.assignCoachToAdmin))
	mux.HandleFunc("DELETE /api/v1/admin-coach-assignments/{adminId}/{coachId}", a.auth(a.unassignCoachFromAdmin))
}

func (a *API) listAdminCoachAssignments(w http.ResponseWriter, r *http.Request, s Session) {
	if !admin(w, s) {
		return
	}
	ctx := r.Context()
	tx, err := a.beginIdentity(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAdminAccess(w, r, s, tx) {
		return
	}
	rows, err := tx.Query(ctx, "SELECT admin_user_id, coach_user_id, assigned_at FROM admin_coach_assignments ORDER BY admin_user_id, coach_user_id")
	if err != nil {
		internal(w, err)
		return
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (AdminCoachAssignment, error) {
		var item AdminCoachAssignment
		err := row.Scan(&item.AdminUserID, &item.CoachUserID, &item.AssignedAt)
		return item, err
	})
	if err != nil {
		internal(w, err)
		return
	}
	var seats ActiveSeatCounts
	err = tx.QueryRow(ctx, `SELECT
		count(*) FILTER (WHERE active AND role='admin')::int,
		count(*) FILTER (WHERE active AND role='tier1_admin')::int,
		count(*) FILTER (WHERE active AND role='coach')::int,
		count(*) FILTER (WHERE active AND role='parent')::int,
		count(*) FILTER (WHERE active AND role='student')::int,
		count(*) FILTER (WHERE active)::int
		FROM users`).Scan(&seats.Admin, &seats.Tier1Admin, &seats.Coach, &seats.Parent, &seats.Student, &seats.Total)
	if err != nil {
		internal(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, map[string]any{"items": items, "activeSeats": seats})
}

func (a *API) assignCoachToAdmin(w http.ResponseWriter, r *http.Request, s Session) {
	if !admin(w, s) {
		return
	}
	adminID := r.PathValue("adminId")
	coachID := r.PathValue("coachId")
	ctx := r.Context()
	tx, err := a.beginIdentity(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAdminAccess(w, r, s, tx) {
		return
	}
	var adminRole, coachRole string
	err = tx.QueryRow(ctx, "SELECT role FROM users WHERE id=$1", adminID).Scan(&adminRole)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "not_found", "Administrator account not found")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	if adminRole != "tier1_admin" {
		fail(w, 422, "validation_error", "Coaches can only be assigned to Tier 1 Administrator accounts")
		return
	}
	err = tx.QueryRow(ctx, "SELECT role FROM users WHERE id=$1", coachID).Scan(&coachRole)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "not_found", "Coach account not found")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	if coachRole != "coach" {
		fail(w, 422, "validation_error", "Only coach accounts can be assigned to a Tier 1 Administrator")
		return
	}
	var assignment AdminCoachAssignment
	err = tx.QueryRow(ctx, `INSERT INTO admin_coach_assignments(admin_user_id, coach_user_id)
		VALUES($1, $2)
		ON CONFLICT (admin_user_id, coach_user_id) DO UPDATE SET admin_user_id=EXCLUDED.admin_user_id
		RETURNING admin_user_id, coach_user_id, assigned_at`, adminID, coachID).
		Scan(&assignment.AdminUserID, &assignment.CoachUserID, &assignment.AssignedAt)
	if err == nil {
		err = audit(ctx, tx, s.User.ID, "admin.coach.assigned", adminID, map[string]string{"adminUserId": adminID, "coachUserId": coachID})
	}
	if err != nil {
		internal(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, assignment)
}

func (a *API) unassignCoachFromAdmin(w http.ResponseWriter, r *http.Request, s Session) {
	if !admin(w, s) {
		return
	}
	adminID := r.PathValue("adminId")
	coachID := r.PathValue("coachId")
	ctx := r.Context()
	tx, err := a.beginIdentity(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAdminAccess(w, r, s, tx) {
		return
	}
	tag, err := tx.Exec(ctx, "DELETE FROM admin_coach_assignments WHERE admin_user_id=$1 AND coach_user_id=$2", adminID, coachID)
	if err != nil {
		internal(w, err)
		return
	}
	if tag.RowsAffected() > 0 {
		if err = audit(ctx, tx, s.User.ID, "admin.coach.unassigned", adminID, map[string]string{"adminUserId": adminID, "coachUserId": coachID}); err != nil {
			internal(w, err)
			return
		}
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	w.WriteHeader(204)
}
