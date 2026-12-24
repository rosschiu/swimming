package app

import (
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

type StudentBooking struct {
	ID                    string             `json:"id"`
	StudentID             string             `json:"studentId"`
	Status                string             `json:"status"`
	CreatedAt             time.Time          `json:"createdAt"`
	IsMakeup              bool               `json:"isMakeup"`
	MakeupSessionStudents []ClassStudent     `json:"makeupSessionStudents,omitempty"`
	Attendance            *BookingAttendance `json:"attendance,omitempty"`
	// Cancellation keeps the lesson as reviewed when the guardian cancelled, even if the class is later edited.
	Cancellation *BookingCancellation `json:"cancellation,omitempty"`
	Class        ClassSession         `json:"class"`
}

type StudentBookingDetail struct {
	StudentBooking
	StudentName string `json:"studentName"`
}

type makeupLesson struct {
	ClassID  string    `json:"classId"`
	StartsAt time.Time `json:"startsAt"`
	Venue    string    `json:"venue"`
}
type rosterLesson struct {
	ClassID  string    `json:"classId"`
	StartsAt time.Time `json:"startsAt"`
	Status   string    `json:"status"`
}
type RosterEntry struct {
	Lessons     []*rosterLesson    `json:"lessons"`
	Remaining   int                `json:"remaining"`
	MakeupLeft  int                `json:"makeupLeft"`
	Credits     int                `json:"credits"`
	Enrolled    int                `json:"enrolled"`
	Attended    int                `json:"attended"`
	Makeups     []makeupLesson     `json:"makeups"`
	BookingID   string             `json:"bookingId"`
	StudentID   string             `json:"studentId"`
	StudentName string             `json:"studentName"`
	Level       string             `json:"level"`
	Status      string             `json:"status"`
	IsMakeup    bool               `json:"isMakeup"`
	Attendance  *BookingAttendance `json:"attendance,omitempty"`
}

type ClassRoster struct {
	AttendanceOpensAt  time.Time     `json:"attendanceOpensAt"`
	AbsenceOpensAt     time.Time     `json:"absenceOpensAt"`
	CorrectionClosesAt time.Time     `json:"correctionClosesAt"`
	ClassID            string        `json:"classId"`
	Capacity           int           `json:"capacity"`
	Items              []RosterEntry `json:"items"`
}

func (a *API) bookingRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/settings/booking-validity", a.auth(a.bookingValiditySettings))
	mux.HandleFunc("PATCH /api/v1/settings/booking-validity", a.auth(a.bookingValiditySettings))
	mux.HandleFunc("POST /api/v1/students/{id}/enrolments", a.auth(a.createEnrolment))
	mux.HandleFunc("GET /api/v1/students/{id}/enrolments", a.auth(a.listStudentEnrolments))
	mux.HandleFunc("POST /api/v1/students/{id}/enrolments/{enrolmentId}/renewals", a.auth(a.createEnrolment))
	mux.HandleFunc("GET /api/v1/students/{id}/bookings", a.auth(a.listStudentBookings))
	mux.HandleFunc("POST /api/v1/students/{id}/bookings", a.auth(a.createBooking))
	mux.HandleFunc("GET /api/v1/students/{id}/bookings/{bookingId}", a.auth(a.getStudentBooking))
	mux.HandleFunc("GET /api/v1/classes/{id}/cancellation-impact", a.auth(a.getCancellationImpact))
	mux.HandleFunc("GET /api/v1/home", a.auth(a.getHome))
	mux.HandleFunc("GET /api/v1/classes/{id}/roster", a.auth(a.getClassRoster))
	mux.HandleFunc("PUT /api/v1/classes/{id}/roster/{bookingId}/attendance", a.auth(a.markAttendance))
	mux.HandleFunc("POST /api/v1/classes/{id}/roster/{bookingId}/attendance/corrections", a.auth(a.correctAttendance))
}

func (a *API) beginBookingRead(w http.ResponseWriter, r *http.Request, s Session) (pgx.Tx, bool) {
	ctx := r.Context()
	// Scope and records must come from the same snapshot during a reassignment or revocation.
	tx, err := a.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		internal(w, err)
		return nil, false
	}
	var active bool
	err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE id=$1 AND role=$2 AND active)", s.User.ID, s.User.Role).Scan(&active)
	if err != nil {
		tx.Rollback(ctx)
		internal(w, err)
		return nil, false
	}
	if !active {
		tx.Rollback(ctx)
		fail(w, 401, "unauthenticated", "Sign in again")
		return nil, false
	}
	return tx, true
}

func (a *API) listStudentBookings(w http.ResponseWriter, r *http.Request, s Session) {
	switch s.User.Role {
	case "admin", "tier1_admin", "parent", "student":
	default:
		fail(w, 403, "forbidden", "Guardian, student or administrator access is required")
		return
	}
	start, end, err := dateRange(r.URL.Query().Get("from"), r.URL.Query().Get("to"))
	if err != nil {
		fail(w, 422, "validation_error", "Provide valid Hong Kong dates spanning 1–93 days")
		return
	}
	ctx := r.Context()
	tx, ok := a.beginBookingRead(w, r, s)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	var scoped bool
	err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM students st WHERE "+studentScope+" AND st.id=$3)", s.User.Role, s.User.ID, r.PathValue("id")).Scan(&scoped)
	if err != nil {
		internal(w, err)
		return
	}
	if !scoped {
		fail(w, 404, "not_found", "Student not found")
		return
	}
	rows, err := tx.Query(ctx, "SELECT "+studentBookingColumns+studentBookingJoin+
		"WHERE b.student_id=$1 AND c.starts_at>=$2 AND c.starts_at<$3 ORDER BY c.starts_at,c.id,b.id", r.PathValue("id"), start, end)
	if err != nil {
		internal(w, err)
		return
	}
	defer rows.Close()
	items := []StudentBooking{}
	for rows.Next() {
		booking, err := scanStudentBooking(rows)
		if err != nil {
			internal(w, err)
			return
		}
		items = append(items, booking)
	}
	if err = rows.Err(); err != nil {
		internal(w, err)
		return
	}
	rows.Close()
	var makeupClassIDs []string
	seenMakeup := map[string]bool{}
	for i := range items {
		if items[i].Status == "cancelled" {
			if items[i].Cancellation, err = loadBookingCancellation(ctx, tx, items[i].ID); err != nil {
				internal(w, err)
				return
			}
		} else if items[i].IsMakeup && !seenMakeup[items[i].Class.ID] {
			seenMakeup[items[i].Class.ID] = true
			makeupClassIDs = append(makeupClassIDs, items[i].Class.ID)
		}
	}
	if len(makeupClassIDs) > 0 {
		byClass, err := loadClassStudents(ctx, tx, makeupClassIDs, false)
		if err != nil {
			internal(w, err)
			return
		}
		for i := range items {
			if items[i].Status == "reserved" && items[i].IsMakeup {
				if students := byClass[items[i].Class.ID]; len(students) > 0 {
					items[i].MakeupSessionStudents = students
				}
			}
		}
	}
	respond(w, 200, map[string]any{"items": items})
}

const studentBookingColumns = "b.id,b.student_id,b.status,b.created_at," + bookingIsMakeupExpr + "," + attendanceColumns + "," + classColumns + ",(SELECT count(*) FROM bookings bk WHERE bk.class_id=c.id AND bk.status='reserved')"
const studentBookingJoin = classJoin + "JOIN bookings b ON b.class_id=c.id LEFT JOIN booking_attendance ba ON ba.booking_id=b.id "

func (a *API) getStudentBooking(w http.ResponseWriter, r *http.Request, s Session) {
	switch s.User.Role {
	case "admin", "tier1_admin", "parent", "student":
	default:
		fail(w, 403, "forbidden", "Guardian, student or administrator access is required")
		return
	}
	ctx := r.Context()
	tx, ok := a.beginBookingRead(w, r, s)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	var detail StudentBookingDetail
	booking, err := scanStudentBooking(tx.QueryRow(ctx, "SELECT "+studentBookingColumns+",st.name"+studentBookingJoin+
		"JOIN students st ON st.id=b.student_id WHERE "+studentScope+" AND st.id=$3 AND b.id=$4",
		s.User.Role, s.User.ID, r.PathValue("id"), r.PathValue("bookingId")), &detail.StudentName)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "not_found", "Booking not found")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	if booking.Status == "cancelled" {
		if booking.Cancellation, err = loadBookingCancellation(ctx, tx, booking.ID); err != nil {
			internal(w, err)
			return
		}
	} else if booking.Status == "reserved" && booking.IsMakeup {
		byClass, err := loadClassStudents(ctx, tx, []string{booking.Class.ID}, false)
		if err != nil {
			internal(w, err)
			return
		}
		if students := byClass[booking.Class.ID]; len(students) > 0 {
			booking.MakeupSessionStudents = students
		}
	}
	detail.StudentBooking = booking
	respond(w, 200, detail)
}

func scanStudentBooking(row pgx.Row, extra ...any) (StudentBooking, error) {
	var booking StudentBooking
	c := &booking.Class
	var attendance attendanceScan
	fields := append([]any{&booking.ID, &booking.StudentID, &booking.Status, &booking.CreatedAt, &booking.IsMakeup}, attendance.fields()...)
	fields = append(fields, c.fields()...)
	fields = append(fields, &c.Reserved)
	err := row.Scan(append(fields, extra...)...)
	booking.Attendance = attendance.value()
	return booking, err
}

func (a *API) getClassRoster(w http.ResponseWriter, r *http.Request, s Session) {
	if !isAdminRole(s.User.Role) && s.User.Role != "coach" {
		fail(w, 403, "forbidden", "Class coach or administrator access is required")
		return
	}
	ctx := r.Context()
	tx, ok := a.beginBookingRead(w, r, s)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	id := r.PathValue("id")
	roster := ClassRoster{ClassID: id, Items: []RosterEntry{}}
	err := tx.QueryRow(ctx, "SELECT "+attendanceOpening+",c.ends_at,c.ends_at + ls.correction_window_days * interval '1 day',c.capacity FROM class_sessions c CROSS JOIN lesson_settings ls WHERE c.id=$1 AND ($2='admin' OR ($2='tier1_admin' AND EXISTS(SELECT 1 FROM admin_coach_assignments aca WHERE aca.admin_user_id=$3 AND aca.coach_user_id=c.coach_id)) OR c.coach_id=$3)",
		id, s.User.Role, s.User.ID).Scan(&roster.AttendanceOpensAt, &roster.AbsenceOpensAt, &roster.CorrectionClosesAt, &roster.Capacity)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 404, "not_found", "Class not found")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	rows, err := tx.Query(ctx, `SELECT b.id,b.student_id,st.name,st.level,b.status,`+bookingIsMakeupExpr+`,`+attendanceColumns+`,marker.name,
		CASE WHEN marker.id IS NOT NULL THEN `+attendanceAuditExists+` ELSE false END,
        cp.credits,(SELECT coalesce(sum(available+reserved),0) FROM credit_movements WHERE package_id=cp.id),
 greatest(0,(SELECT makeup_limit FROM lesson_settings WHERE id)-(SELECT count(*) FROM lesson_change_requests r JOIN bookings x ON x.id=r.booking_id WHERE x.credit_package_id=cp.id AND r.status='approved')),summary.enrolled,summary.attended,summary.makeups,summary.lessons
		FROM bookings b JOIN students st ON st.id=b.student_id
		LEFT JOIN booking_attendance ba ON ba.booking_id=b.id
		LEFT JOIN users marker ON ($2 IN ('admin','tier1_admin')) AND marker.id=ba.actor_id
        JOIN credit_packages cp ON cp.id=b.credit_package_id
        CROSS JOIN LATERAL (
          SELECT count(*) AS enrolled,count(*) FILTER (WHERE a.status='present') AS attended,
            coalesce(jsonb_agg(jsonb_build_object('classId',c.id,'startsAt',c.starts_at,'venue',v.name) ORDER BY c.starts_at)
              FILTER (WHERE ($2='admin' OR ($2='tier1_admin' AND EXISTS(SELECT 1 FROM admin_coach_assignments aca WHERE aca.admin_user_id=$3 AND aca.coach_user_id=c.coach_id)) OR c.coach_id=$3) AND EXISTS (
                SELECT FROM lesson_change_requests l WHERE l.booking_id=p.id AND l.status='approved' AND l.target_class_id=c.id
              )), '[]') AS makeups,
            jsonb_agg(CASE WHEN $2='admin' OR ($2='tier1_admin' AND EXISTS(SELECT 1 FROM admin_coach_assignments aca WHERE aca.admin_user_id=$3 AND aca.coach_user_id=c.coach_id)) OR c.coach_id=$3 THEN
              jsonb_build_object('classId',c.id,'startsAt',c.starts_at,'status',coalesce(a.status,'unmarked'))
              ELSE 'null'::jsonb END ORDER BY c.starts_at,c.id) AS lessons
          FROM bookings p JOIN class_sessions c ON c.id=p.class_id JOIN venues v ON v.id=c.venue_id
          LEFT JOIN booking_attendance a ON a.booking_id=p.id
          WHERE p.credit_package_id=b.credit_package_id AND p.status='reserved'
        ) summary
		WHERE b.class_id=$1 AND b.status='reserved' ORDER BY st.name,st.id,b.id`, id, s.User.Role, s.User.ID)
	if err != nil {
		internal(w, err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var entry RosterEntry
		var attendance attendanceScan
		var recordedBy *string
		var hasAudit bool
		fields := append([]any{&entry.BookingID, &entry.StudentID, &entry.StudentName, &entry.Level, &entry.Status, &entry.IsMakeup}, attendance.fields()...)
		if err = rows.Scan(append(fields, &recordedBy, &hasAudit, &entry.Credits, &entry.Remaining, &entry.MakeupLeft, &entry.Enrolled, &entry.Attended, &entry.Makeups, &entry.Lessons)...); err != nil {
			internal(w, err)
			return
		}
		entry.Attendance = attendance.value()
		if recordedBy != nil {
			entry.Attendance.Evidence = &AttendanceEvidence{RecordedBy: *recordedBy, HasAudit: hasAudit}
		}
		roster.Items = append(roster.Items, entry)
	}
	if err = rows.Err(); err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, roster)
}
