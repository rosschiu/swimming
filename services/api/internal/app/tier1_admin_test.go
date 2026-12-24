package app

import (
	"context"
	"net/http"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
)

func TestTier1AdminRoleHelpers(t *testing.T) {
	if !isAdminRole("admin") || !isAdminRole("tier1_admin") {
		t.Fatal("expected admin and tier1_admin to satisfy isAdminRole")
	}
	for _, role := range []string{"coach", "parent", "student", ""} {
		if isAdminRole(role) {
			t.Fatalf("unexpected isAdminRole(%q) = true", role)
		}
	}
	if !validRole("tier1_admin") {
		t.Fatal("expected tier1_admin to be a valid role")
	}
	if relationshipFor("tier1_admin") != "" {
		t.Fatal("tier1_admin should not have a student_access relationship kind")
	}
}

func TestIntegrationTier1AdminIsolation(t *testing.T) {
	db := testDB(t)
	h := testHandler(db)
	ctx := context.Background()

	hash, err := bcrypt.GenerateFromPassword([]byte("Swim-test-2026!"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	for _, seed := range []struct{ id, email, name, role string }{
		{"tier1-a", "tier1a@swim.test", "Tier 1 Admin A", "tier1_admin"},
		{"tier1-b", "tier1b@swim.test", "Tier 1 Admin B", "tier1_admin"},
		{"coach-b", "coachb@swim.test", "Coach B", "coach"},
	} {
		if _, err := db.Exec(ctx, "INSERT INTO users(id,email,name,role,password_hash,active) VALUES($1,$2,$3,$4,$5,true)", seed.id, seed.email, seed.name, seed.role, string(hash)); err != nil {
			t.Fatal(err)
		}
	}
	// Link Ben exclusively to Coach B (Amy is already linked to default coach).
	if _, err := db.Exec(ctx, "INSERT INTO student_access(student_id,user_id,kind) VALUES('ben','coach-b','coach') ON CONFLICT DO NOTHING"); err != nil {
		t.Fatal(err)
	}

	superAdmin := login(t, h, "admin@swim.test")
	tier1A := login(t, h, "tier1a@swim.test")
	tier1B := login(t, h, "tier1b@swim.test")

	// Super Admin assigns default coach to Tier 1 A and Coach B to Tier 1 B.
	expectStatus(t, request(t, h, "PUT", "/api/v1/admin-coach-assignments/tier1-a/coach", nil, superAdmin), 200)
	expectStatus(t, request(t, h, "PUT", "/api/v1/admin-coach-assignments/tier1-b/coach-b", nil, superAdmin), 200)
	// Tier 1 Admins cannot modify coach assignments or read Super Admin endpoints.
	expectStatus(t, request(t, h, "GET", "/api/v1/admin-coach-assignments", nil, tier1A), 403)
	expectStatus(t, request(t, h, "PUT", "/api/v1/admin-coach-assignments/tier1-a/coach-b", nil, tier1A), 403)

	// Super Admin sees active seat breakdown and assignments.
	w := request(t, h, "GET", "/api/v1/admin-coach-assignments", nil, superAdmin)
	expectStatus(t, w, 200)
	assignList := decodeBody[struct {
		Items       []AdminCoachAssignment `json:"items"`
		ActiveSeats ActiveSeatCounts       `json:"activeSeats"`
	}](t, w)
	if len(assignList.Items) != 2 || assignList.ActiveSeats.Tier1Admin != 2 || assignList.ActiveSeats.Coach < 2 {
		t.Fatalf("unexpected assignments/seats: %+v", assignList)
	}

	// Tier 1 A can only list assigned coach via /users?role=coach and cannot list all users.
	w = request(t, h, "GET", "/api/v1/users?role=coach", nil, tier1A)
	expectStatus(t, w, 200)
	coachesA := decodeBody[struct{ Items []AdminUser }](t, w)
	if len(coachesA.Items) != 1 || coachesA.Items[0].ID != "coach" {
		t.Fatalf("expected only coach for tier1A, got %+v", coachesA.Items)
	}
	expectStatus(t, request(t, h, "GET", "/api/v1/users", nil, tier1A), 403)

	// Setup venue & class type via Super Admin.
	w = request(t, h, "POST", "/api/v1/venues", map[string]any{"name": "Team Pool", "address": "1 Pool Rd", "region": "hk-island"}, superAdmin)
	expectStatus(t, w, 201)
	venue := decodeBody[Venue](t, w)
	w = request(t, h, "POST", "/api/v1/class-types", map[string]any{"name": "Team Class", "level": "Beginner"}, superAdmin)
	expectStatus(t, w, 201)
	classType := decodeBody[ClassType](t, w)

	startA := time.Now().UTC().Add(48 * time.Hour).Truncate(time.Hour)
	endA := startA.Add(time.Hour)
	startB := startA.Add(2 * time.Hour)
	endB := startB.Add(time.Hour)

	// Tier 1 A can create a class for assigned coach, but NOT for Coach B.
	w = request(t, h, "POST", "/api/v1/classes", map[string]any{
		"venueId": venue.ID, "classTypeId": classType.ID, "coachId": "coach",
		"startsAt": startA.Format(time.RFC3339), "endsAt": endA.Format(time.RFC3339), "capacity": 6,
	}, tier1A)
	expectStatus(t, w, 201)
	classA := decodeBody[ClassSession](t, w)

	expectStatus(t, request(t, h, "POST", "/api/v1/classes", map[string]any{
		"venueId": venue.ID, "classTypeId": classType.ID, "coachId": "coach-b",
		"startsAt": startB.Format(time.RFC3339), "endsAt": endB.Format(time.RFC3339), "capacity": 6,
	}, tier1A), 403)

	// Tier 1 B creates a class for Coach B.
	w = request(t, h, "POST", "/api/v1/classes", map[string]any{
		"venueId": venue.ID, "classTypeId": classType.ID, "coachId": "coach-b",
		"startsAt": startB.Format(time.RFC3339), "endsAt": endB.Format(time.RFC3339), "capacity": 6,
	}, tier1B)
	expectStatus(t, w, 201)
	classB := decodeBody[ClassSession](t, w)

	from := startA.In(hongKong).AddDate(0, 0, -1).Format("2006-01-02")
	to := startB.In(hongKong).AddDate(0, 0, 2).Format("2006-01-02")

	// Before sharing: Tier 1 A only sees classA; Tier 1 B only sees classB; Super Admin sees both.
	w = request(t, h, "GET", "/api/v1/classes?from="+from+"&to="+to, nil, tier1A)
	expectStatus(t, w, 200)
	listA := decodeBody[struct{ Items []ClassSession }](t, w)
	if len(listA.Items) != 1 || listA.Items[0].ID != classA.ID {
		t.Fatalf("tier1A should only see classA, got %+v", listA.Items)
	}
	expectStatus(t, request(t, h, "GET", "/api/v1/classes/"+classB.ID, nil, tier1A), 404)

	w = request(t, h, "GET", "/api/v1/classes?from="+from+"&to="+to, nil, superAdmin)
	expectStatus(t, w, 200)
	listSuper := decodeBody[struct{ Items []ClassSession }](t, w)
	if len(listSuper.Items) < 2 {
		t.Fatalf("superAdmin should see both classes, got %d", len(listSuper.Items))
	}

	// Sharing Coach B with Tier 1 A now grants Tier 1 A visibility to classB as well.
	expectStatus(t, request(t, h, "PUT", "/api/v1/admin-coach-assignments/tier1-a/coach-b", nil, superAdmin), 200)
	w = request(t, h, "GET", "/api/v1/classes/"+classB.ID, nil, tier1A)
	expectStatus(t, w, http.StatusOK)

	// Unassign Coach B again and verify student + purchase scoping: Tier 1 A can assign package & confirm payment for Amy, not Ben.
	expectStatus(t, request(t, h, "DELETE", "/api/v1/admin-coach-assignments/tier1-a/coach-b", nil, superAdmin), 204)
	w = request(t, h, "GET", "/api/v1/students", nil, tier1A)
	expectStatus(t, w, 200)
	studentsA := decodeBody[struct{ Items []Student }](t, w)
	for _, st := range studentsA.Items {
		if st.ID == "ben" {
			t.Fatal("tier1A must not see Ben when Coach B is unassigned")
		}
	}

	offer := financeOffer(t, h, superAdmin, nil)
	w = request(t, h, "POST", "/api/v1/students/amy/purchases", map[string]any{"offerId": offer.ID, "offerVersion": offer.Version, "idempotencyKey": "t1-amy-1"}, tier1A)
	expectStatus(t, w, 201)
	pAmy := decodeBody[Purchase](t, w)
	expectStatus(t, request(t, h, "POST", "/api/v1/students/ben/purchases", map[string]any{"offerId": offer.ID, "offerVersion": offer.Version, "idempotencyKey": "t1-ben-1"}, tier1A), 404)

	expiry := time.Now().In(hongKong).AddDate(0, 1, 0).Format("2006-01-02")
	expectStatus(t, request(t, h, "POST", "/api/v1/purchases/"+pAmy.ID+"/expiry", map[string]any{"expiresOn": expiry, "version": pAmy.Version}, tier1A), 200)
	expectStatus(t, request(t, h, "POST", "/api/v1/purchases/"+pAmy.ID+"/confirm", map[string]any{"version": pAmy.Version + 1}, tier1A), 200)

	// Tier 1 A can cancel Coach A's class, but cannot cancel Coach B's class.
	expectStatus(t, request(t, h, "POST", "/api/v1/classes/"+classB.ID+"/cancellation", map[string]any{"reason": "Storm", "version": classB.Version, "idempotencyKey": "cancel-b"}, tier1A), 403)
	expectStatus(t, request(t, h, "POST", "/api/v1/classes/"+classA.ID+"/cancellation", map[string]any{"reason": "Storm", "version": classA.Version, "idempotencyKey": "cancel-a"}, tier1A), 200)
}
