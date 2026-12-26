package app

import (
	"testing"
)

func TestSelfManagedHelpers(t *testing.T) {
	child := User{ID: "s1", Role: "student", SelfManaged: false}
	adult := User{ID: "s2", Role: "student", SelfManaged: true}
	parent := User{ID: "p1", Role: "parent", SelfManaged: false}
	coach := User{ID: "c1", Role: "coach", SelfManaged: true}

	if isSelfManagedStudent(child) || canActAsGuardian(child) {
		t.Fatal("standard student must not act as guardian")
	}
	if !isSelfManagedStudent(adult) || !canActAsGuardian(adult) {
		t.Fatal("self-managed student must be allowed to act as own guardian")
	}
	if isSelfManagedStudent(parent) || !canActAsGuardian(parent) {
		t.Fatal("parent must satisfy canActAsGuardian")
	}
	if isSelfManagedStudent(coach) || canActAsGuardian(coach) {
		t.Fatal("non-student must not satisfy self-managed student helper")
	}
}

func TestIntegrationSelfManagedStudent(t *testing.T) {
	db := testDB(t)
	h := testHandler(db)
	admin := login(t, h, "admin@swim.test")
	student := login(t, h, "student@swim.test")

	offer := financeOffer(t, h, admin, nil)
	purchasePayload := map[string]any{"offerId": offer.ID, "offerVersion": offer.Version, "idempotencyKey": "self-managed-1"}

	// Standard student (self_managed = false) cannot create purchases, view credit history, or list lesson changes.
	expectStatus(t, request(t, h, "POST", "/api/v1/students/amy/purchases", purchasePayload, student), 403)
	expectStatus(t, request(t, h, "GET", "/api/v1/students/amy/credit-history", nil, student), 403)
	expectStatus(t, request(t, h, "GET", "/api/v1/lesson-changes", nil, student), 403)

	// Admin cannot set selfManaged=true on non-student accounts.
	w := request(t, h, "GET", "/api/v1/users", nil, admin)
	expectStatus(t, w, 200)
	users := decodeBody[struct{ Items []AdminUser }](t, w).Items
	var studentUser, coachUser AdminUser
	for _, u := range users {
		if u.ID == "student" {
			studentUser = u
		}
		if u.ID == "coach" {
			coachUser = u
		}
	}
	expectStatus(t, request(t, h, "PATCH", "/api/v1/users/coach", map[string]any{
		"name": coachUser.Name, "active": coachUser.Active, "selfManaged": true, "version": coachUser.Version,
	}, admin), 422)

	// Admin enables self_managed for the student account.
	w = request(t, h, "PATCH", "/api/v1/users/student", map[string]any{
		"name": studentUser.Name, "active": studentUser.Active, "selfManaged": true, "version": studentUser.Version,
	}, admin)
	expectStatus(t, w, 200)
	updated := decodeBody[AdminUser](t, w)
	if !updated.SelfManaged {
		t.Fatalf("expected selfManaged=true, got %+v", updated)
	}

	// Self-managed student now has selfManaged=true in /auth/me and can manage own packages, credits, and lesson changes.
	w = request(t, h, "GET", "/api/v1/auth/me", nil, student)
	expectStatus(t, w, 200)
	me := decodeBody[Session](t, w)
	if !me.User.SelfManaged {
		t.Fatalf("expected session selfManaged=true, got %+v", me.User)
	}

	w = request(t, h, "POST", "/api/v1/students/amy/purchases", purchasePayload, student)
	expectStatus(t, w, 201)
	expectStatus(t, request(t, h, "GET", "/api/v1/students/amy/credit-history", nil, student), 200)
	expectStatus(t, request(t, h, "GET", "/api/v1/lesson-changes", nil, student), 200)

	// Still strictly scoped: cannot access another student (ben).
	expectStatus(t, request(t, h, "POST", "/api/v1/students/ben/purchases", map[string]any{
		"offerId": offer.ID, "offerVersion": offer.Version, "idempotencyKey": "self-managed-ben",
	}, student), 404)

	// Admin disables self_managed again -> access is immediately revoked.
	w = request(t, h, "PATCH", "/api/v1/users/student", map[string]any{
		"name": updated.Name, "active": updated.Active, "selfManaged": false, "version": updated.Version,
	}, admin)
	expectStatus(t, w, 200)
	expectStatus(t, request(t, h, "GET", "/api/v1/students/amy/credit-history", nil, student), 403)
	expectStatus(t, request(t, h, "GET", "/api/v1/lesson-changes", nil, student), 403)
}
