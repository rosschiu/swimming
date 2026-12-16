package app

import (
	"fmt"
	"maps"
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
	var in struct {
		poolClosure
		Until   string         `json:"until"`
		Classes map[string]int `json:"classes"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Until == "" {
		in.Until = in.Date
	}
	start, end, err := dateRange(in.Date, in.Until)
	if err != nil || in.VenueID == "" || (in.Reason != "maintenance" && in.Reason != "repair" && in.Reason != "cleaning" && in.Reason != "holiday" && in.Reason != "weather" && in.Reason != "event" && in.Reason != "open") {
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
	err = tx.QueryRow(ctx, "SELECT name FROM venues WHERE id=$1", in.VenueID).Scan(&in.VenueName)
	if err == pgx.ErrNoRows {
		fail(w, 404, "not_found", "Venue not found")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	if in.Reason == "open" {
		_, err = tx.Exec(ctx, "DELETE FROM pool_closures WHERE venue_id=$1 AND closed_on BETWEEN $2::date AND $3::date", in.VenueID, in.Date, in.Until)
	} else {
		if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(829417002)"); err != nil {
			internal(w, err)
			return
		}
		rows, e := tx.Query(ctx, "SELECT id,version FROM class_sessions WHERE venue_id=$1 AND cancelled_at IS NULL AND starts_at<$3 AND ends_at>$2", in.VenueID, start, end)
		if e != nil {
			internal(w, err)
			return
		}
		actual := map[string]int{}
		for rows.Next() {
			var id string
			var v int
			if rows.Scan(&id, &v) != nil {
				rows.Close()
				internal(w, rows.Err())
				return
			}
			actual[id] = v
		}
		if rows.Err() != nil {
			internal(w, rows.Err())
			return
		}
		if !maps.Equal(actual, in.Classes) {
			fail(w, 409, "scheduling_conflict", "Review overlapping classes before closing this pool")
			return
		}
		for id, v := range actual {
			key, e := RandomToken()
			if e != nil {
				internal(w, e)
				return
			}
			if !a.cancelInTx(w, r, s, tx, id, schoolCancellationInput{Reason: fmt.Sprintf("%s · %s – %s", in.Reason, in.Date, in.Until), Version: v, IdempotencyKey: key}) {
				return
			}
		}
		_, err = tx.Exec(ctx, `INSERT INTO pool_closures SELECT $1,$2::date+i,$4 FROM generate_series(0,$3::date-$2::date) i
 ON CONFLICT(venue_id,closed_on) DO UPDATE SET reason=excluded.reason`, in.VenueID, in.Date, in.Until, in.Reason)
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
	respond(w, 200, in.poolClosure)
}

func scanClosure(row pgx.CollectableRow) (poolClosure, error) {
	var x poolClosure
	err := row.Scan(&x.VenueName, &x.VenueID, &x.Date, &x.Reason)
	return x, err
}
