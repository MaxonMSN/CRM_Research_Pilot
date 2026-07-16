package engine

import "unicode/utf8"

// StatsPacket is a compact, token-cheap view of a Report for Gemini agents.
// Schema: studyguard.stats.v1
type StatsPacket struct {
	Schema    string `json:"schema"`
	StudyID   string `json:"study_id"`
	Verdict   string `json:"verdict"`
	RiskScore int    `json:"risk_score"`
	RiskBand  string `json:"risk_band"`
	Checks    struct {
		Total       int            `json:"total"`
		Passed      int            `json:"passed"`
		Failed      int            `json:"failed"`
		BySeverity  map[string]int `json:"by_severity"`
	} `json:"checks"`
	FailedIDs []string          `json:"failed_ids"`
	TopFails  []StatsFail       `json:"top_fails"`
	Audience  StatsAudience     `json:"audience"`
	Session   StatsSession      `json:"session"`
	Ops       StatsOps          `json:"ops"`
	Bands     map[string]any    `json:"averages_and_bands"`
	Snippets  map[string]string `json:"text_snippets"`
	TokenHint map[string]any    `json:"token_budget_hint"`
}

// StatsFail is one failed check summary for agents.
type StatsFail struct {
	ID        string `json:"id"`
	Severity  string `json:"severity"`
	Category  string `json:"category"`
	Title     string `json:"title"`
	OwnerHint string `json:"owner_hint"`
}

type StatsAudience struct {
	Source         string  `json:"source"`
	ReachableN     *int    `json:"reachable_n"`
	TargetN        int     `json:"target_n"`
	FillRatio      float64 `json:"fill_ratio"`
	CriteriaCount  int     `json:"criteria_count"`
	DefinitionLen  int     `json:"definition_chars"`
}

type StatsSession struct {
	Type          string  `json:"type"`
	Minutes       int     `json:"minutes"`
	IncentiveUSD  float64 `json:"incentive_usd"`
	IncentiveType string  `json:"incentive_type"`
}

type StatsOps struct {
	RequesterRole string `json:"requester_role"`
	ReopsNotified bool   `json:"reops_notified"`
	Training      string `json:"training"`
	Deadline      string `json:"deadline"`
	ConsentReady  string `json:"consent_ready"`
	PIIRecording  bool   `json:"pii_or_recording"`
}

// BuildStatsPacket compresses a Report for agent prompts.
func BuildStatsPacket(r Report, studyID string) StatsPacket {
	if studyID == "" {
		studyID = "local"
	}
	p := StatsPacket{
		Schema:    "studyguard.stats.v1",
		StudyID:   studyID,
		Verdict:   r.Verdict,
		RiskScore: r.RiskScore,
		RiskBand:  riskBand(r.RiskScore),
	}
	p.Checks.BySeverity = map[string]int{
		"critical": 0, "high": 0, "medium": 0, "low": 0,
	}
	p.Checks.Total = len(r.Checks)
	for _, c := range r.Checks {
		if c.Pass {
			p.Checks.Passed++
			continue
		}
		p.Checks.Failed++
		p.FailedIDs = append(p.FailedIDs, c.ID)
		switch c.Severity {
		case SeverityCritical:
			p.Checks.BySeverity["critical"]++
		case SeverityHigh:
			p.Checks.BySeverity["high"]++
		case SeverityMedium:
			p.Checks.BySeverity["medium"]++
		case SeverityLow:
			p.Checks.BySeverity["low"]++
		}
	}
	for i, c := range r.FailedChecks {
		if i >= 5 {
			break
		}
		p.TopFails = append(p.TopFails, StatsFail{
			ID: c.ID, Severity: c.Severity, Category: c.Category,
			Title: c.Title, OwnerHint: c.OwnerHint,
		})
	}

	b := r.Brief
	var fill float64
	if b.ReachableN != nil && *b.ReachableN > 0 {
		fill = float64(b.TargetCompletes) / float64(*b.ReachableN)
	}
	p.Audience = StatsAudience{
		Source: b.SegmentSource, ReachableN: b.ReachableN,
		TargetN: b.TargetCompletes, FillRatio: fill,
		CriteriaCount: b.CriteriaCount,
		DefinitionLen: utf8.RuneCountInString(b.AudienceDefinition),
	}
	p.Session = StatsSession{
		Type: b.StudyType, Minutes: b.SessionMinutes,
		IncentiveUSD: b.IncentiveAmount, IncentiveType: b.IncentiveType,
	}
	p.Ops = StatsOps{
		RequesterRole: b.RequesterRole, ReopsNotified: b.ReOpsNotified,
		Training: b.HasTraining, Deadline: b.DeadlinePressure,
		ConsentReady: b.ConsentReady, PIIRecording: b.PIIOrRecording,
	}
	p.Bands = map[string]any{
		"risk_ship_max":       RiskShipMax,
		"risk_escalate_min":   RiskEscalateMin,
		"incentive_rule_note": "rule_of_thumb_by_session_minutes",
		"confidence":          r.Confidence,
	}
	p.Snippets = map[string]string{
		"study_name":         truncateRunes(b.StudyName, 80),
		"goal_truncated":     truncateRunes(b.Goal, 120),
		"audience_truncated": truncateRunes(b.AudienceDefinition, 120),
	}
	p.TokenHint = map[string]any{
		"max_output_tokens": 512,
		"style":             "enterprise_calm",
	}
	return p
}

func riskBand(score int) string {
	switch {
	case score <= RiskShipMax:
		return "low"
	case score < RiskEscalateMin:
		return "medium"
	default:
		return "high"
	}
}

func truncateRunes(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max]) + "…"
}
