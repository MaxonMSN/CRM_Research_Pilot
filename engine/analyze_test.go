package engine

import (
	"encoding/json"
	"testing"
)

func intPtr(n int) *int { return &n }

// cleanShipBrief is a researcher-ready study that should SHIP.
func cleanShipBrief() StudyBrief {
	return StudyBrief{
		StudyName:          "Checkout friction interviews",
		Goal:               "Understand why mobile checkout drops at payment step for active buyers.",
		StudyType:          "interview",
		DeadlinePressure:   "none",
		AudienceDefinition: "Active buyers last 90 days, mobile checkout, not enterprise admins.",
		SegmentSource:      "existing_panel",
		ReachableN:         intPtr(200),
		CriteriaCount:      3,
		CoolDown:           "yes",
		RecentContact:      "no",
		OptOutClear:        true,
		ConsentReady:       "yes",
		PIIOrRecording:     true,
		IncentiveType:      "gift_card",
		IncentiveAmount:    50,
		SessionMinutes:     45,
		RequesterRole:      "researcher",
		ReOpsNotified:      true,
		HasTraining:        "yes",
		AIOnPIIData:        "no",
		TargetCompletes:    12,
		ScreenerPlanned:    true,
		NoShowBuffer:       true,
	}
}

func TestAnalyze_Ship(t *testing.T) {
	r := Analyze(cleanShipBrief())
	if r.Verdict != VerdictShip {
		t.Fatalf("verdict=%s risk=%d fails=%v", r.Verdict, r.RiskScore, failIDs(r))
	}
	if r.RiskScore > RiskShipMax {
		t.Fatalf("risk %d > ship max", r.RiskScore)
	}
	if r.ReopsBrief.Slack == "" || r.ReopsBrief.MD == "" {
		t.Fatal("expected reops brief text")
	}
	if len(r.Checks) < 16 {
		t.Fatalf("expected full check catalog, got %d", len(r.Checks))
	}
}

func TestAnalyze_EscalateCooldown(t *testing.T) {
	b := cleanShipBrief()
	b.CoolDown = "no"
	r := Analyze(b)
	if r.Verdict != VerdictEscalate {
		t.Fatalf("want ESCALATE, got %s risk=%d fails=%v", r.Verdict, r.RiskScore, failIDs(r))
	}
	found := false
	for _, c := range r.FailedChecks {
		if c.ID == "cooldown" && c.Severity == SeverityCritical {
			found = true
		}
	}
	if !found {
		t.Fatal("expected critical cooldown fail")
	}
}

func TestAnalyze_FixPMVague(t *testing.T) {
	b := cleanShipBrief()
	b.RequesterRole = "pm"
	b.HasTraining = "no"
	b.ReOpsNotified = false
	b.AudienceDefinition = "TBD"
	b.Goal = "Something"
	// keep cooldown yes, consent yes so not forced escalate via critical alone
	r := Analyze(b)
	if r.Verdict == VerdictShip {
		t.Fatalf("PM vague study should not SHIP; got %s fails=%v", r.Verdict, failIDs(r))
	}
	// should be FIX or ESCALATE depending on high stack
	if r.Verdict != VerdictFix && r.Verdict != VerdictEscalate {
		t.Fatalf("unexpected verdict %s", r.Verdict)
	}
	ids := map[string]bool{}
	for _, c := range r.FailedChecks {
		ids[c.ID] = true
	}
	if !ids["audience_defined"] {
		t.Fatal("expected audience_defined fail")
	}
	if !ids["training"] {
		t.Fatal("expected training fail")
	}
}

func TestAnalyze_Deterministic(t *testing.T) {
	b := cleanShipBrief()
	r1 := Analyze(b)
	r2 := Analyze(b)
	// strip timestamps
	r1.AnalyzedAt, r2.AnalyzedAt = "", ""
	j1, _ := json.Marshal(r1)
	j2, _ := json.Marshal(r2)
	if string(j1) != string(j2) {
		t.Fatal("same input produced different reports")
	}
}

func TestAnalyze_ConsentCritical(t *testing.T) {
	b := cleanShipBrief()
	b.ConsentReady = "no"
	r := Analyze(b)
	if r.Verdict != VerdictEscalate {
		t.Fatalf("want ESCALATE for no consent, got %s", r.Verdict)
	}
}

func TestCheckCatalogIDs(t *testing.T) {
	want := []string{
		"audience_defined", "not_anyone", "reachable_vs_target", "screener",
		"cooldown", "cooldown_unknown", "recent_contact", "opt_out",
		"consent", "pii_consent", "incentive_fair", "incentive_zero_long",
		"buffer", "training", "reops_blind", "deadline_rush", "ai_data",
	}
	r := Analyze(cleanShipBrief())
	got := map[string]bool{}
	for _, c := range r.Checks {
		got[c.ID] = true
	}
	for _, id := range want {
		if !got[id] {
			t.Errorf("missing check id %s", id)
		}
	}
}

func failIDs(r Report) []string {
	var ids []string
	for _, c := range r.FailedChecks {
		ids = append(ids, c.ID)
	}
	return ids
}
