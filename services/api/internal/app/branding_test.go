package app

import (
	"bytes"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestValidateLogoImage(t *testing.T) {
	png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0x01}, 32)...)
	jpeg := append([]byte{0xff, 0xd8, 0xff, 0xe0}, bytes.Repeat([]byte{0x02}, 32)...)
	webp := append([]byte("RIFF\x24\x00\x00\x00WEBP"), bytes.Repeat([]byte{0x03}, 32)...)

	if status, _, _ := validateLogoImage("image/png", png); status != 0 {
		t.Fatalf("expected png to pass, got status %d", status)
	}
	if status, _, _ := validateLogoImage("image/jpeg", jpeg); status != 0 {
		t.Fatalf("expected jpeg to pass, got status %d", status)
	}
	if status, _, _ := validateLogoImage("image/webp", webp); status != 0 {
		t.Fatalf("expected webp to pass, got status %d", status)
	}
	if status, code, _ := validateLogoImage("image/svg+xml", []byte("<svg/>")); status != 415 || code != "unsupported_media_type" {
		t.Fatalf("expected svg to be rejected with 415, got %d %s", status, code)
	}
	if status, code, _ := validateLogoImage("image/png", jpeg); status != 422 || code != "validation_error" {
		t.Fatalf("expected mismatched magic to fail with 422, got %d %s", status, code)
	}
	if status, code, _ := validateLogoImage("image/png", nil); status != 422 || code != "validation_error" {
		t.Fatalf("expected empty payload to fail with 422, got %d %s", status, code)
	}
}

func TestIntegrationSchoolLogo(t *testing.T) {
	db := testDB(t)
	h := testHandler(db)
	admin := login(t, h, "admin@swim.test")
	coach := login(t, h, "coach@swim.test")

	putLogo := func(payload []byte, contentType string, auth authState) *httptest.ResponseRecorder {
		r := httptest.NewRequest("PUT", "/api/v1/branding/logo", bytes.NewReader(payload))
		r.Header.Set("Origin", testOrigin)
		r.Header.Set("Content-Type", contentType)
		r.Header.Set("X-CSRF-Token", auth.csrf)
		r.AddCookie(auth.cookie)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}

	// Default state before upload serves the built-in water-drop SVG.
	w := request(t, h, "GET", "/api/v1/branding", nil, authState{})
	expectStatus(t, w, 200)
	initial := decodeBody[SchoolBranding](t, w)
	if initial.HasLogo || initial.Version != "default" {
		t.Fatalf("unexpected initial branding: %+v", initial)
	}
	w = request(t, h, "GET", "/api/v1/branding/logo", nil, authState{})
	expectStatus(t, w, 200)
	if !strings.HasPrefix(w.Header().Get("Content-Type"), "image/svg+xml") {
		t.Fatalf("expected default svg, got %s", w.Header().Get("Content-Type"))
	}

	png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte("a"), 128)...)

	// Non-admin cannot upload or delete the school logo.
	expectBookingError(t, putLogo(png, "image/png", coach), 403, "forbidden")
	expectBookingError(t, request(t, h, "DELETE", "/api/v1/branding/logo", nil, coach), 403, "forbidden")

	// Reject unsupported media types, mismatched bytes, and oversized files.
	expectBookingError(t, putLogo([]byte("<svg/>"), "image/svg+xml", admin), 415, "unsupported_media_type")
	expectBookingError(t, putLogo([]byte("not-a-png"), "image/png", admin), 422, "validation_error")
	oversized := append([]byte("\x89PNG\r\n\x1a\n"), make([]byte, maxLogoBytes+16)...)
	expectBookingError(t, putLogo(oversized, "image/png", admin), 413, "too_large")

	// Admin uploads a valid PNG logo and everyone can fetch it.
	w = putLogo(png, "image/png", admin)
	expectStatus(t, w, 200)
	uploaded := decodeBody[SchoolBranding](t, w)
	if !uploaded.HasLogo || uploaded.Version == "default" || !strings.Contains(uploaded.LogoURL, uploaded.Version) {
		t.Fatalf("unexpected uploaded branding: %+v", uploaded)
	}

	w = request(t, h, "GET", "/api/v1/branding/logo", nil, authState{})
	expectStatus(t, w, 200)
	if w.Header().Get("Content-Type") != "image/png" || !bytes.Equal(w.Body.Bytes(), png) {
		t.Fatalf("unexpected logo response: %s len=%d", w.Header().Get("Content-Type"), w.Body.Len())
	}

	// Admin resets to default icon.
	w = request(t, h, "DELETE", "/api/v1/branding/logo", nil, admin)
	expectStatus(t, w, 200)
	reset := decodeBody[SchoolBranding](t, w)
	if reset.HasLogo || reset.Version != "default" {
		t.Fatalf("unexpected reset branding: %+v", reset)
	}
	w = request(t, h, "GET", "/api/v1/branding/logo", nil, authState{})
	expectStatus(t, w, 200)
	if !strings.HasPrefix(w.Header().Get("Content-Type"), "image/svg+xml") {
		t.Fatalf("expected default svg after reset, got %s", w.Header().Get("Content-Type"))
	}
}
