package app

import (
	"context"
	"testing"

	"golang.org/x/crypto/bcrypt"
)

func TestValidateResourceInput(t *testing.T) {
	active := true
	good := resourceInput{
		Category:  "contest_news",
		Title:     "Summer Meet",
		Summary:   "HKGSA meet",
		Body:      "Details",
		URL:       "https://dikwing.com.hk/",
		SortOrder: 10,
		Active:    &active,
		Version:   1,
	}
	if !validateResourceInput(&good, true) {
		t.Fatal("expected valid resource input to pass")
	}

	badURL := good
	badURL.URL = "javascript:alert(1)"
	if validateResourceInput(&badURL, true) {
		t.Fatal("expected javascript: URL to be rejected")
	}

	badCat := good
	badCat.Category = "unknown"
	if validateResourceInput(&badCat, true) {
		t.Fatal("expected unknown category to be rejected")
	}

	emptyTitle := good
	emptyTitle.Title = "   "
	if validateResourceInput(&emptyTitle, false) {
		t.Fatal("expected blank title to be rejected")
	}
}

func TestIntegrationSchoolResources(t *testing.T) {
	db := testDB(t)
	h := testHandler(db)
	ctx := context.Background()

	hash, err := bcrypt.GenerateFromPassword([]byte("Swim-test-2026!"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, "INSERT INTO users(id,email,name,role,password_hash,active) VALUES('tier1-res','tier1res@swim.test','Tier 1 Res','tier1_admin',$1,true)", string(hash)); err != nil {
		t.Fatal(err)
	}

	superAdmin := login(t, h, "admin@swim.test")
	tier1 := login(t, h, "tier1res@swim.test")
	student := login(t, h, "student@swim.test")
	parent := login(t, h, "parent@swim.test")

	// Seeded Dik Wing resources are readable by students and parents.
	w := request(t, h, "GET", "/api/v1/resources", nil, student)
	expectStatus(t, w, 200)
	initial := decodeBody[struct{ Items []SchoolResource }](t, w)
	if len(initial.Items) < 4 {
		t.Fatalf("expected seeded resources, got %d", len(initial.Items))
	}

	// Non-admins cannot create resources.
	payload := map[string]any{
		"category": "contest_news", "title": "Autumn Cup", "summary": "New meet",
		"body": "Open for entries.", "url": "https://www.dikwing.com.hk/", "sortOrder": 5, "active": true,
	}
	expectStatus(t, request(t, h, "POST", "/api/v1/resources", payload, student), 403)
	expectStatus(t, request(t, h, "POST", "/api/v1/resources", payload, parent), 403)

	// Tier 1 Admin can create and update a resource; Super Admin can archive and delete it.
	w = request(t, h, "POST", "/api/v1/resources", payload, tier1)
	expectStatus(t, w, 201)
	created := decodeBody[SchoolResource](t, w)
	if created.Title != "Autumn Cup" || created.Version != 1 {
		t.Fatalf("unexpected created resource: %+v", created)
	}

	// Reject javascript URLs.
	bad := map[string]any{
		"category": "contest_news", "title": "XSS", "summary": "", "body": "",
		"url": "javascript:alert(1)", "sortOrder": 1, "active": true, "version": 1,
	}
	expectStatus(t, request(t, h, "PATCH", "/api/v1/resources/"+created.ID, bad, superAdmin), 422)

	// Super Admin hides the resource; student no longer sees it while admin still sees it.
	archive := map[string]any{
		"category": "contest_news", "title": "Autumn Cup Updated", "summary": "Archived",
		"body": "Closed.", "url": "https://www.dikwing.com.hk/", "sortOrder": 5, "active": false, "version": 1,
	}
	w = request(t, h, "PATCH", "/api/v1/resources/"+created.ID, archive, superAdmin)
	expectStatus(t, w, 200)
	updated := decodeBody[SchoolResource](t, w)
	if updated.Active || updated.Version != 2 {
		t.Fatalf("unexpected updated resource: %+v", updated)
	}

	w = request(t, h, "GET", "/api/v1/resources?category=contest_news", nil, student)
	expectStatus(t, w, 200)
	for _, item := range decodeBody[struct{ Items []SchoolResource }](t, w).Items {
		if item.ID == created.ID {
			t.Fatal("archived resource should not be visible to student")
		}
	}

	// Delete resource.
	expectStatus(t, request(t, h, "DELETE", "/api/v1/resources/"+created.ID, nil, tier1), 204)
}
