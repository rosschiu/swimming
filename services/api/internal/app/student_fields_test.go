package app

import "testing"

func TestStudentContactAndBirthMonthValidation(t *testing.T) {
	s := Student{
		Name:           " Amy Chan ",
		Level:          " Beginner ",
		Mobile:         " +852 9123-4567 ",
		Email:          " AMY@Example.COM ",
		BirthYearMonth: "2018/5",
		Gender:         "女",
	}
	if !validateStudent(&s) {
		t.Fatalf("expected valid student, got rejected: %+v", s)
	}
	if s.Name != "Amy Chan" || s.Level != "Beginner" || s.Mobile != "+852 9123-4567" || s.Email != "amy@example.com" || s.BirthYearMonth != "2018-05" || s.Gender != "female" {
		t.Fatalf("unexpected normalized student: %+v", s)
	}

	if g, ok := normalizeStudentGender("Male"); !ok || g != "male" {
		t.Fatalf("expected Male -> male, got %q %v", g, ok)
	}
	if _, ok := normalizeStudentGender("unknown"); ok {
		t.Fatal("expected unknown gender to fail")
	}

	// Empty optional fields remain valid.
	minimal := Student{Name: "Ben", Level: "Intermediate"}
	if !validateStudent(&minimal) {
		t.Fatalf("expected minimal student to be valid")
	}

	// Invalid optional fields are rejected.
	if _, ok := normalizeStudentMobile("123"); ok {
		t.Fatal("expected short mobile to fail")
	}
	if _, ok := normalizeStudentMobile("abc-123456"); ok {
		t.Fatal("expected letters in mobile to fail")
	}
	if _, ok := normalizeStudentEmail("not-an-email"); ok {
		t.Fatal("expected invalid email to fail")
	}
	if _, ok := normalizeBirthYearMonth("2018-13"); ok {
		t.Fatal("expected month 13 to fail")
	}
	if _, ok := normalizeBirthYearMonth("18-05"); ok {
		t.Fatal("expected 2-digit year to fail")
	}

	// Excel serial date converts to YYYY-MM cleanly.
	if ym, ok := importBirthYearMonth("43221"); !ok || ym != "2018-05" {
		t.Fatalf("expected Excel serial 43221 -> 2018-05, got %q %v", ym, ok)
	}
}
