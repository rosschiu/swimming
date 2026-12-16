package app

import (
	"context"
	"testing"
	"time"
)

func TestIntegrationOfflineRenewal(t *testing.T) {
	db := testDB(t)
	h := testHandler(db)
	admin := login(t, h, "admin@swim.test")
	parent := login(t, h, "parent@swim.test")
	p := financePurchase(t, h, parent, financeOffer(t, h, admin, nil), "manual")
	path := "/api/v1/purchases/" + p.ID
	w := request(t, h, "POST", path+"/expiry", map[string]any{"expiresOn": "2035-12-31", "version": p.Version}, admin)
	expectStatus(t, w, 200)
	in := map[string]any{"version": decodeBody[Purchase](t, w).Version}
	expectStatus(t, request(t, h, "POST", path+"/confirm", in, parent), 403)
	w = request(t, h, "POST", path+"/confirm", in, admin)
	expectStatus(t, w, 200)
	paid := decodeBody[Purchase](t, w)
	if paid.Status != "paid" || paid.ReceiptID == nil {
		t.Fatal(paid)
	}
	expectStatus(t, request(t, h, "POST", path+"/confirm", in, admin), 409)
	var amount int
	if err := db.QueryRow(context.Background(), "SELECT sum(available) FROM credit_movements m JOIN credit_packages p ON p.id=m.package_id WHERE p.purchase_id=$1", p.ID).Scan(&amount); err != nil || amount != 10 {
		t.Fatal(amount, err)
	}
}

func TestIntegrationSchoolOperations(t *testing.T) {
	db := testDB(t)
	h := testHandler(db)
	f := prepareScheduling(t, h)
	parent := login(t, h, "parent@swim.test")
	ctx := context.Background()
	c := createBookingClass(t, f, "2030-01-07", "10:00", "11:00", 3)
	d := createBookingClass(t, f, "2030-01-08", "10:00", "11:00", 3)
	seedBookingCredit(t, db, "last", "amy", "parent", 1, nil)
	expectStatus(t, request(t, h, "POST", "/api/v1/students/amy/bookings", bookingBody(c, "last", "last"), parent), 201)
	a := &API{db: db, now: time.Now}
	for range 2 {
		if _, err := a.scheduleReminders(ctx); err != nil {
			t.Fatal(err)
		}
	}
	var n int
	if err := db.QueryRow(ctx, "SELECT count(*) FROM notifications WHERE recipient_id='parent' AND kind='tuition.renew' AND length(id)=64").Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	versions := map[string]int{c.ID: c.Version}
	body := map[string]any{"venueId": f.venue.ID, "date": "2030-01-07", "until": "2030-01-08", "reason": "holiday", "classes": versions}
	expectStatus(t, request(t, h, "PUT", "/api/v1/pool-closures", body, f.admin), 409)
	versions[d.ID] = d.Version
	expectStatus(t, request(t, h, "PUT", "/api/v1/pool-closures", body, f.admin), 200)
	if err := db.QueryRow(ctx, "SELECT sum(available) FROM credit_movements WHERE package_id='last'").Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	msg := map[string]string{"audience": "coach", "message": "Training day"}
	const path = "/api/v1/announcements"
	expectStatus(t, request(t, h, "POST", path, msg, parent), 403)
	expectStatus(t, request(t, h, "POST", path, msg, f.admin), 201)
	for _, role := range []string{"parent", "coach"} {
		w := request(t, h, "GET", path, nil, login(t, h, role+"@swim.test"))
		expectStatus(t, w, 200)
		items := decodeBody[struct{ Items []announcement }](t, w)
		if (len(items.Items) == 1) != (role == "coach") {
			t.Fatal(items)
		}
	}
}
