package engine

// BuildFAQ returns structured assistant answers (Layer A; no Gemini).
func BuildFAQ(b StudyBrief) map[string]string {
	return map[string]string{
		"what_is_studyguard": "StudyGuard is a study launch gate. It scores your brief with fixed rules and returns SHIP, FIX, or ESCALATE — so self-serve research does not burn panels or dump chaos on ReOps.",
		"why_cooldown":       "Cool-down limits how often the same people get research invites. Skipping it tanks response rates and damages trust in the panel.",
		"why_consent":        "Consent is required before sessions, recordings, or PII collection. Launching without it is a Critical fail and usually ESCALATE.",
		"why_verdict_ship":   "SHIP means no Critical fails, low risk score, consent ready, and cool-down not violated. You can launch with normal care.",
		"why_verdict_fix":    "FIX means there are Medium/High issues (or elevated risk) you should correct before send. Re-run the check after changes.",
		"why_verdict_escalate": "ESCALATE means Critical blockers, very high risk, or a self-serve pattern that needs ReOps (e.g. unclear cool-down + weak pool, or PII without consent).",
		"why_incentive":      "Incentive guidance is a rule-of-thumb table by session length. It is not legal advice — it flags unfair or zero pay that kills show rates.",
		"how_risk_score":     "Risk is the sum of weights on failed checks (Critical 35, High 18, Medium 10, Low 4), capped at 100. Same inputs always produce the same score.",
		"ai_role":            "Optional Gemini only rewrites wording or helps explain. It never changes verdict, risk score, or pass/fail on checks.",
		"who_for":            "PMs and designers about to launch, and ReOps who want a clean packet instead of a vague Slack thread.",
	}
}
