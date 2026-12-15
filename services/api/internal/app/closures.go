package app

import (
	"net/http"

	"github.com/jackc/pgx/v5"
)

type poolClosure struct {
	VenueName string `json:"venueName,omitempty"`
	VenueID   string `json:"venueId"`
	Date      string `json:"date"`
	Reason    string `json:"reason"`
}

func (a *API) setPoolClosure(w http.ResponseWriter, r *http.Request, s Session) {
	if !admin(w, s) {
		return
	}
	var in poolClosure
	if !decode(w, r, &in) {
		return
	}
	start, end, err := dateRange(in.Date, in.Date)
	if err != nil || in.VenueID == "" || (in.Reason != "maintenance" && in.Reason != "repair" && in.Reason != "cleaning" && in.Reason != "open") {
		fail(w, 422, "validation_error", "Choose a venue, date and closure reason")
		return
	}
	ctx := r.Context()
	// Use the same lock as class creation so an open class cannot overlap a closure.
	tx, err := a.beginScheduling(ctx)
	if err != nil {
		internal(w, err)
		return
	}
	defer tx.Rollback(ctx)
	if !a.currentAdminAccess(w, r, s, tx) {
		return
	}
	var conflict bool
	err = tx.QueryRow(ctx, `SELECT name,
 EXISTS(SELECT FROM class_sessions WHERE venue_id=$1 AND cancelled_at IS NULL AND starts_at<$3 AND ends_at>$2) FROM venues WHERE id=$1`, in.VenueID, start, end).Scan(&in.VenueName, &conflict)
	if err == pgx.ErrNoRows {
		fail(w, 404, "not_found", "Venue not found")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	if in.Reason == "open" {
		_, err = tx.Exec(ctx, "DELETE FROM pool_closures WHERE venue_id=$1 AND closed_on=$2::date", in.VenueID, in.Date)
	} else {
		if conflict {
			fail(w, 409, "scheduling_conflict", "Move or cancel all overlapping classes before closing this pool")
			return
		}
		_, err = tx.Exec(ctx, `INSERT INTO pool_closures VALUES($1,$2::date,$3)
 ON CONFLICT (venue_id,closed_on) DO UPDATE SET reason=excluded.reason`, in.VenueID, in.Date, in.Reason)
	}
	if err == nil {
		err = audit(ctx, tx, s.User.ID, "venue.closure", in.VenueID, map[string]any{"date": in.Date, "reason": in.Reason})
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		internal(w, err)
		return
	}
	respond(w, 200, in)
}

func scanClosure(row pgx.CollectableRow) (poolClosure, error) {
	var x poolClosure
	err := row.Scan(&x.VenueName, &x.VenueID, &x.Date, &x.Reason)
	return x, err
}
