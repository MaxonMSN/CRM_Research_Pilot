package engine

import (
	"strings"
	"time"
)

// Analyze runs the full Layer A StudyGuard pipeline.
// Same brief → same verdict, risk, and check outcomes (deterministic).
func Analyze(b StudyBrief) Report {
	b = normalizeBrief(b)

	checks := EvaluateChecks(b)
	risk := ScoreRisk(checks)
	conf := ScoreConfidence(b, checks)
	verdict := DecideVerdict(b, checks, risk)
	failed := SortFailed(checks)
	reasons := TopReasons(failed, verdict)
	thinking := BuildThinking(b)
	reops := BuildReopsBrief(b, verdict, risk, failed)
	impact := BuildImpact(b, checks, risk, verdict)
	faq := BuildFAQ(b)

	return Report{
		Brief:        b,
		Checks:       checks,
		FailedChecks: failed,
		Verdict:      verdict,
		RiskScore:    risk,
		Confidence:   conf,
		TopReasons:   reasons,
		Thinking:     thinking,
		ReopsBrief:   reops,
		Impact:       impact,
		AssistantFAQ: faq,
		AnalyzedAt:   time.Now().UTC().Format(time.RFC3339),
	}
}

func normalizeBrief(b StudyBrief) StudyBrief {
	if strings.TrimSpace(b.StudyName) == "" {
		b.StudyName = "Untitled study"
	}
	b.StudyType = strings.ToLower(strings.TrimSpace(b.StudyType))
	b.DeadlinePressure = strings.ToLower(strings.TrimSpace(b.DeadlinePressure))
	b.SegmentSource = strings.ToLower(strings.TrimSpace(b.SegmentSource))
	b.CoolDown = strings.ToLower(strings.TrimSpace(b.CoolDown))
	b.RecentContact = strings.ToLower(strings.TrimSpace(b.RecentContact))
	b.ConsentReady = strings.ToLower(strings.TrimSpace(b.ConsentReady))
	b.IncentiveType = strings.ToLower(strings.TrimSpace(b.IncentiveType))
	b.RequesterRole = strings.ToLower(strings.TrimSpace(b.RequesterRole))
	b.HasTraining = strings.ToLower(strings.TrimSpace(b.HasTraining))
	b.AIOnPIIData = strings.ToLower(strings.TrimSpace(b.AIOnPIIData))

	// defaults so empty enums don't panic rules
	if b.StudyType == "" {
		b.StudyType = "other"
	}
	if b.DeadlinePressure == "" {
		b.DeadlinePressure = "none"
	}
	if b.SegmentSource == "" {
		b.SegmentSource = "existing_panel"
	}
	if b.CoolDown == "" {
		b.CoolDown = "not_sure"
	}
	if b.RecentContact == "" {
		b.RecentContact = "unknown"
	}
	if b.ConsentReady == "" {
		b.ConsentReady = "not_sure"
	}
	if b.IncentiveType == "" {
		b.IncentiveType = "none"
	}
	if b.RequesterRole == "" {
		b.RequesterRole = "other"
	}
	if b.HasTraining == "" {
		b.HasTraining = "not_sure"
	}
	if b.AIOnPIIData == "" {
		b.AIOnPIIData = "no"
	}
	if b.CriteriaCount < 0 {
		b.CriteriaCount = 0
	}
	if b.CriteriaCount > 10 {
		b.CriteriaCount = 10
	}
	return b
}
