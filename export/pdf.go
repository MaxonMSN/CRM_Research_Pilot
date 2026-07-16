package export

import (
	"bytes"
	"fmt"
	"strings"
)

// PDF builds a simple multi-page text PDF (stdlib only).
func PDF(title, body string) []byte {
	lines := wrapLines(title, body, 90)
	const lineH = 14
	const top = 770
	const bottom = 50
	const left = 50
	pageH := 792
	pageW := 612

	var pages [][]string
	var cur []string
	yBudget := top - bottom
	used := 0
	for _, ln := range lines {
		if used+lineH > yBudget {
			pages = append(pages, cur)
			cur = nil
			used = 0
		}
		cur = append(cur, ln)
		used += lineH
	}
	if len(cur) > 0 {
		pages = append(pages, cur)
	}
	if len(pages) == 0 {
		pages = [][]string{{"(empty packet)"}}
	}

	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n")
	offsets := []int{0} // 1-based object offsets

	writeObj := func(s string) {
		offsets = append(offsets, buf.Len())
		buf.WriteString(s)
		if !strings.HasSuffix(s, "\n") {
			buf.WriteByte('\n')
		}
	}

	// 1: catalog
	writeObj("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")

	// We'll fill pages object later — reserve and rewrite? Easier: build kids first
	// 2: pages tree — placeholder length, write after page objects
	// Structure: 1 catalog, 2 pages, 3 font, then page content pairs

	// 3: font
	// Actually write order: catalog, pages, font, then for each page: page obj + content obj

	// Rebuild cleanly
	buf.Reset()
	offsets = []int{0}

	nPages := len(pages)
	// object map:
	// 1 catalog
	// 2 pages
	// 3 font
	// for i: pageObj = 4+i*2, contentObj = 5+i*2

	type objWrite struct {
		id  int
		raw string
	}
	var objs []objWrite

	objs = append(objs, objWrite{1, "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"})

	var kids []string
	for i := 0; i < nPages; i++ {
		pageID := 4 + i*2
		kids = append(kids, fmt.Sprintf("%d 0 R", pageID))
	}
	objs = append(objs, objWrite{2, fmt.Sprintf(
		"2 0 obj\n<< /Type /Pages /Kids [%s] /Count %d >>\nendobj\n",
		strings.Join(kids, " "), nPages,
	)})
	objs = append(objs, objWrite{3, "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"})

	for i, pageLines := range pages {
		pageID := 4 + i*2
		contentID := 5 + i*2
		var content bytes.Buffer
		content.WriteString("BT\n/F1 11 Tf\n")
		y := top
		for _, ln := range pageLines {
			content.WriteString(fmt.Sprintf("1 0 0 1 %d %d Tm (%s) Tj\n", left, y, pdfEscape(ln)))
			y -= lineH
		}
		content.WriteString("ET\n")
		stream := content.Bytes()
		objs = append(objs, objWrite{pageID, fmt.Sprintf(
			"%d 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Contents %d 0 R /Resources << /Font << /F1 3 0 R >> >> >>\nendobj\n",
			pageID, pageW, pageH, contentID,
		)})
		objs = append(objs, objWrite{contentID, fmt.Sprintf(
			"%d 0 obj\n<< /Length %d >>\nstream\n%s\nendstream\nendobj\n",
			contentID, len(stream), stream,
		)})
	}

	// sort by id and write
	maxID := 3 + nPages*2
	byID := map[int]string{}
	for _, o := range objs {
		byID[o.id] = o.raw
	}
	buf.WriteString("%PDF-1.4\n")
	offs := make([]int, maxID+1)
	for id := 1; id <= maxID; id++ {
		offs[id] = buf.Len()
		buf.WriteString(byID[id])
	}
	xrefPos := buf.Len()
	buf.WriteString(fmt.Sprintf("xref\n0 %d\n", maxID+1))
	buf.WriteString("0000000000 65535 f \n")
	for id := 1; id <= maxID; id++ {
		buf.WriteString(fmt.Sprintf("%010d 00000 n \n", offs[id]))
	}
	buf.WriteString(fmt.Sprintf("trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", maxID+1, xrefPos))
	return buf.Bytes()
}

func pdfEscape(s string) string {
	s = strings.ReplaceAll(s, "\\", "\\\\")
	s = strings.ReplaceAll(s, "(", "\\(")
	s = strings.ReplaceAll(s, ")", "\\)")
	// PDF Helvetica is WinAnsi-ish; strip non-ASCII for safety
	var b strings.Builder
	for _, r := range s {
		if r < 32 || r > 126 {
			b.WriteByte('?')
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func wrapLines(title, body string, width int) []string {
	var out []string
	if strings.TrimSpace(title) != "" {
		out = append(out, wrapParagraph(title, width)...)
		out = append(out, "")
	}
	for _, para := range strings.Split(body, "\n") {
		if strings.TrimSpace(para) == "" {
			out = append(out, "")
			continue
		}
		out = append(out, wrapParagraph(para, width)...)
	}
	return out
}

func wrapParagraph(s string, width int) []string {
	words := strings.Fields(s)
	if len(words) == 0 {
		return []string{""}
	}
	var lines []string
	var cur string
	for _, w := range words {
		if cur == "" {
			cur = w
			continue
		}
		if len(cur)+1+len(w) <= width {
			cur += " " + w
		} else {
			lines = append(lines, cur)
			cur = w
		}
	}
	if cur != "" {
		lines = append(lines, cur)
	}
	return lines
}
