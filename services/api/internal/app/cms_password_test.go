package app

import (
	"strings"
	"testing"
)

func TestSanitizeRichTextHTML(t *testing.T) {
	t.Run("preserves plain text unchanged", func(t *testing.T) {
		plain := "Line 1\nLine 2 & details"
		if got := sanitizeRichTextHTML(plain); got != plain {
			t.Fatalf("got %q, want %q", got, plain)
		}
	})

	t.Run("keeps safe formatting, colors, lists, and https links", func(t *testing.T) {
		in := `<h3>Notice</h3><p><strong>Important</strong> <span style="color: rgb(0, 150, 199); background-color: #ffd166; position: fixed">Aqua</span> <font color="#06d6a0">Mint</font> <a href="https://dikwing.com.hk/" onclick="evil()">Dik Wing</a></p><ul><li>Item 1</li></ul>`
		got := sanitizeRichTextHTML(in)
		for _, want := range []string{
			`<h3>Notice</h3>`,
			`<strong>Important</strong>`,
			`<span style="color:#0096c7;background-color:#ffd166">Aqua</span>`,
			`<span style="color:#06d6a0">Mint</span>`,
			`<a href="https://dikwing.com.hk/" target="_blank" rel="noopener noreferrer">Dik Wing</a>`,
			`<ul><li>Item 1</li></ul>`,
		} {
			if !strings.Contains(got, want) {
				t.Fatalf("sanitized output %q missing expected %q", got, want)
			}
		}
		if strings.Contains(got, "position") || strings.Contains(got, "onclick") {
			t.Fatalf("unsafe attribute survived sanitization: %q", got)
		}
	})

	t.Run("strips scripts, event handlers, and javascript links", func(t *testing.T) {
		in := `<p>Hello</p><script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">Click</a><span style="color: expression(1)">Safe text</span>`
		got := sanitizeRichTextHTML(in)
		for _, forbidden := range []string{"script", "alert", "onerror", "javascript:", "expression", "<img"} {
			if strings.Contains(strings.ToLower(got), forbidden) {
				t.Fatalf("forbidden content %q survived sanitization: %q", forbidden, got)
			}
		}
		if !strings.Contains(got, "<p>Hello</p>") || !strings.Contains(got, "Click") || !strings.Contains(got, "<span>Safe text</span>") {
			t.Fatalf("safe text unexpectedly dropped: %q", got)
		}
	})
}
