package app

import (
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5"
)

type AdminActionQueue struct {
	PurchasesAwaitingExpiry  int `json:"purchasesAwaitingExpiry"`
	FailedEmailDeliveries    int `json:"failedEmailDeliveries"`
	PendingLessonChanges     int `json:"pendingLessonChanges"`
	ClassesMissingAttendance int `json:"classesMissingAttendance"`
}

// actionQueueCounts takes the administrator ID as $1, the current time as $2, and the role as $3.
const actionQueueCounts = `SELECT
	(SELECT count(*) FROM purchases p JOIN students st ON st.id=p.student_id WHERE p.status='awaiting_expiry' AND ($3='admin' OR ($3='tier1_admin' AND (
		EXISTS(SELECT 1 FROM student_access sa JOIN admin_coach_assignments aca ON aca.coach_user_id=sa.user_id WHERE sa.student_id=st.id AND sa.kind='coach' AND aca.admin_user_id=$1)
		OR EXISTS(SELECT 1 FROM bookings b JOIN class_sessions cs ON cs.id=b.class_id JOIN admin_coach_assignments aca ON aca.coach_user_id=cs.coach_id WHERE b.student_id=st.id AND aca.admin_user_id=$1)
	)))),
	(SELECT CASE WHEN $3='admin' THEN (SELECT count(*) FROM notification_deliveries WHERE status='failed') ELSE 0 END),
	(SELECT count(*) FROM lesson_change_requests r JOIN class_sessions original ON original.id=r.original_class_id WHERE r.status='pending' AND ($3='admin' OR EXISTS(SELECT 1 FROM admin_coach_assignments aca WHERE aca.admin_user_id=$1 AND aca.coach_user_id=original.coach_id))),
	(SELECT count(*) FROM class_sessions c WHERE c.ends_at<=$2 AND ($3='admin' OR EXISTS(SELECT 1 FROM admin_coach_assignments aca WHERE aca.admin_user_id=$1 AND aca.coach_user_id=c.coach_id)) AND EXISTS (SELECT 1 ` + unmarkedReservations + `))`

func (q *AdminActionQueue) fields() []any {
	return []any{&q.PurchasesAwaitingExpiry, &q.FailedEmailDeliveries, &q.PendingLessonChanges, &q.ClassesMissingAttendance}
}

func (a *API) getAdminActionQueue(w http.ResponseWriter, r *http.Request, s Session) {
	if !anyAdmin(w, s) {
		return
	}
	var queue AdminActionQueue
	err := a.db.QueryRow(r.Context(), actionQueueCounts+" FROM users WHERE id=$1 AND active AND role=$3", s.User.ID, a.now(), s.User.Role).
		Scan(queue.fields()...)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 401, "unauthenticated", "Sign in again")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, queue)
}
