package export

import (
	"bytes"
	"testing"
)

func TestPDF(t *testing.T) {
	b := PDF("StudyGuard packet", "Verdict: ESCALATE\nRisk 100\n\nCool-down failed.")
	if len(b) < 100 {
		t.Fatalf("pdf too small: %d", len(b))
	}
	if !bytes.HasPrefix(b, []byte("%PDF")) {
		t.Fatal("missing PDF header")
	}
	if !bytes.Contains(b, []byte("%%EOF")) {
		t.Fatal("missing EOF")
	}
}

func TestDOCX(t *testing.T) {
	b, err := DOCX("StudyGuard packet", "Line one\nLine two")
	if err != nil {
		t.Fatal(err)
	}
	// zip magic
	if len(b) < 4 || b[0] != 'P' || b[1] != 'K' {
		t.Fatal("not a zip/docx")
	}
}
