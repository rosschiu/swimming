package app

import (
	"net/http"

	"github.com/jackc/pgx/v5"
)

type LessonSettings struct {
	AdminApprovalOnly       bool  `json:"adminApprovalOnly"`
	MakeupLimit             int32 `json:"makeupLimit"`
	ParentChangeCutoffHours int32 `json:"parentChangeCutoffHours"`
	AttendanceOpenMinutes   int32 `json:"attendanceOpenMinutes"`
	CorrectionWindowDays    int32 `json:"correctionWindowDays"`
	// CancellationEmail adds a generic family email to in-app cancellation notices.
	CancellationEmail bool `json:"cancellationEmail"`
	// ReminderHours is how long before a lesson families are reminded; 0 turns reminders off.
	ReminderHours int32 `json:"reminderHours"`
	// ReminderEmail adds a generic family email to in-app reminders.
	ReminderEmail bool  `json:"reminderEmail"`
	Version       int32 `json:"version"`
}

func (a *API) lessonSettingsRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/settings/lessons", a.auth(a.getLessonSettings))
	mux.HandleFunc("PATCH /api/v1/settings/lessons", a.auth(a.updateLessonSettings))
}

const (
	lessonSettingsColumns      = "parent_change_cutoff_hours,attendance_open_minutes,correction_window_days,cancellation_email,reminder_hours,reminder_email,version,makeup_limit,admin_approval_only"
	maxParentChangeCutoffHours = 8760
	maxAttendanceOpenMinutes   = 1440
	maxCorrectionWindowDays    = 365
	maxReminderHours           = 168
)

func scanLessonSettings(row pgx.Row) (LessonSettings, error) {
	var x LessonSettings
	err := row.Scan(&x.ParentChangeCutoffHours, &x.AttendanceOpenMinutes, &x.CorrectionWindowDays, &x.CancellationEmail, &x.ReminderHours, &x.ReminderEmail, &x.Version, &x.MakeupLimit, &x.AdminApprovalOnly)
	return x, err
}

func (a *API) getLessonSettings(w http.ResponseWriter, r *http.Request, s Session) {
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
	x, err := scanLessonSettings(tx.QueryRow(ctx, "SELECT "+lessonSettingsColumns+" FROM lesson_settings WHERE id"))
	if err != nil {
		internal(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, x)
}

func (a *API) updateLessonSettings(w http.ResponseWriter, r *http.Request, s Session) {
	if !admin(w, s) {
		return
	}
	var in struct {
		AdminApprovalOnly       *bool  `json:"adminApprovalOnly"`
		MakeupLimit             *int32 `json:"makeupLimit"`
		ParentChangeCutoffHours *int32 `json:"parentChangeCutoffHours"`
		AttendanceOpenMinutes   *int32 `json:"attendanceOpenMinutes"`
		CorrectionWindowDays    *int32 `json:"correctionWindowDays"`
		CancellationEmail       *bool  `json:"cancellationEmail"`
		ReminderHours           *int32 `json:"reminderHours"`
		ReminderEmail           *bool  `json:"reminderEmail"`
		Version                 int32  `json:"version"`
	}
	if !decode(w, r, &in) {
		return
	}
	if (in.MakeupLimit != nil && (*in.MakeupLimit < 0 || *in.MakeupLimit > 100)) || in.Version < 1 || in.ParentChangeCutoffHours == nil || *in.ParentChangeCutoffHours < 0 || *in.ParentChangeCutoffHours > maxParentChangeCutoffHours ||
		in.AttendanceOpenMinutes == nil || *in.AttendanceOpenMinutes < 0 || *in.AttendanceOpenMinutes > maxAttendanceOpenMinutes ||
		in.CorrectionWindowDays == nil || *in.CorrectionWindowDays < 0 || *in.CorrectionWindowDays > maxCorrectionWindowDays ||
		(in.ReminderHours != nil && (*in.ReminderHours < 0 || *in.ReminderHours > maxReminderHours)) {
		fail(w, 422, "validation_error", "Provide 0–8760 cutoff hours, 0–1440 attendance minutes, 0–365 correction days, 0–168 reminder hours and a valid version")
		return
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	before, err := scanLessonSettings(tx.QueryRow(ctx, "SELECT "+lessonSettingsColumns+" FROM lesson_settings WHERE id FOR UPDATE"))
	if err != nil {
		internal(w, err)
		return
	}
	if !a.currentAdminAccess(w, r, s, tx) {
		return
	}
	if before.Version != in.Version {
		fail(w, 409, "version_conflict", "Lesson settings changed; reload before saving")
		return
	}
	x, err := scanLessonSettings(tx.QueryRow(ctx, `UPDATE lesson_settings
		SET parent_change_cutoff_hours=$1,attendance_open_minutes=$2,correction_window_days=$3,cancellation_email=COALESCE($4,cancellation_email),reminder_hours=COALESCE($5,reminder_hours),reminder_email=COALESCE($6,reminder_email),makeup_limit=COALESCE($7,makeup_limit), admin_approval_only=COALESCE($8,admin_approval_only),version=version+1
		WHERE id RETURNING `+lessonSettingsColumns, *in.ParentChangeCutoffHours, *in.AttendanceOpenMinutes, *in.CorrectionWindowDays, in.CancellationEmail, in.ReminderHours, in.ReminderEmail, in.MakeupLimit, in.AdminApprovalOnly))
	if err == nil {
		err = audit(ctx, tx, s.User.ID, "lesson.settings.updated", "lessons", map[string]any{"before": before, "after": x})
	}
	if err != nil {
		internal(w, err)
		return
	}
	if err = tx.Commit(ctx); err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, x)
}
