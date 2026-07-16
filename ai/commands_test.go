package ai

import "testing"

func TestParseRejectsForbidden(t *testing.T) {
	raw := `{
	  "schema":"studyguard.commands.v1",
	  "ok":true,
	  "commands":[
	    {"type":"set_verdict","text":"SHIP"},
	    {"type":"set_ui_text","target":"verdict_blurb","text":"Looks good."},
	    {"type":"set_risk_score"}
	  ]
	}`
	env := ParseAndValidateCommands(raw, "test", "A1", nil)
	if !env.OK {
		t.Fatal("expected ok true with filtered commands")
	}
	if len(env.Rejected) < 2 {
		t.Fatalf("expected forbidden rejections, got %v", env.Rejected)
	}
	for _, c := range env.Commands {
		if c.Type == "set_verdict" || c.Type == "set_risk_score" {
			t.Fatal("forbidden command leaked through")
		}
	}
	found := false
	for _, c := range env.Commands {
		if c.Type == "set_ui_text" {
			found = true
		}
	}
	if !found {
		t.Fatal("expected set_ui_text kept")
	}
}

func TestDefaultModelForJob(t *testing.T) {
	if DefaultModelForJob("A1") != "gemini-3.1-flash-lite" {
		t.Fatal(DefaultModelForJob("A1"))
	}
	if DefaultModelForJob("A3") != "gemini-3.1-flash-lite" {
		t.Fatal(DefaultModelForJob("A3"))
	}
	if DefaultModelForJob("A6") != "gemini-2.5-flash" {
		t.Fatal(DefaultModelForJob("A6"))
	}
}
