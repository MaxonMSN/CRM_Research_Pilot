package engine

// Verdict thresholds (recom.md). Tune only here.
const (
	RiskShipMax     = 25 // SHIP requires risk ≤ 25
	RiskEscalateMin = 60 // ESCALATE if risk ≥ 60
	// SHIP allows at most one Low fail (and no Critical / no High / no Medium)
)

// DecideVerdict applies hard rules on top of scored checks.
// Order: ESCALATE triggers first, then SHIP, else FIX.
func DecideVerdict(b StudyBrief, checks []Check, risk int) string {
	var (
		crit, high, med, low int
		consentReady         = b.ConsentReady == "yes"
		cooldownNo           = b.CoolDown == "no"
	)
	for _, c := range checks {
		if c.Pass {
			continue
		}
		switch c.Severity {
		case SeverityCritical:
			crit++
		case SeverityHigh:
			high++
		case SeverityMedium:
			med++
		case SeverityLow:
			low++
		}
	}

	// --- ESCALATE ---
	if crit > 0 {
		return VerdictEscalate
	}
	if risk >= RiskEscalateMin {
		return VerdictEscalate
	}
	// non-researcher + cool-down no/not sure/no_policy + reachable unclear
	if isNonResearcher(b.RequesterRole) && cooldownUnclearOrNo(b.CoolDown) && reachableUnclear(b) {
		return VerdictEscalate
	}
	// PII/recording + no consent (also a critical check, but keep explicit)
	if b.PIIOrRecording && b.ConsentReady != "yes" {
		return VerdictEscalate
	}

	// --- SHIP ---
	// No Critical · risk ≤ 25 · ≤ 1 Low fail · no High/Medium · consent ready · cool-down not “no”
	if crit == 0 && high == 0 && med == 0 && low <= 1 &&
		risk <= RiskShipMax && consentReady && !cooldownNo {
		return VerdictShip
	}

	// --- FIX (default middle path) ---
	return VerdictFix
}

func cooldownUnclearOrNo(v string) bool {
	return v == "no" || v == "not_sure" || v == "no_policy"
}

func reachableUnclear(b StudyBrief) bool {
	return b.ReachableN == nil || *b.ReachableN <= 0
}

// SortFailed returns failed checks Critical → High → Medium → Low, then weight desc.
func SortFailed(checks []Check) []Check {
	var failed []Check
	for _, c := range checks {
		if !c.Pass {
			failed = append(failed, c)
		}
	}
	// simple stable-ish insertion by severity rank then weight
	rank := func(s string) int {
		switch s {
		case SeverityCritical:
			return 0
		case SeverityHigh:
			return 1
		case SeverityMedium:
			return 2
		case SeverityLow:
			return 3
		default:
			return 4
		}
	}
	for i := 1; i < len(failed); i++ {
		j := i
		for j > 0 {
			a, b := failed[j-1], failed[j]
			if rank(a.Severity) < rank(b.Severity) ||
				(rank(a.Severity) == rank(b.Severity) && a.Weight >= b.Weight) {
				break
			}
			failed[j-1], failed[j] = failed[j], failed[j-1]
			j--
		}
	}
	return failed
}

// TopReasons builds up to 3 short reason strings for the verdict card.
func TopReasons(failed []Check, verdict string) []string {
	if len(failed) == 0 {
		if verdict == VerdictShip {
			return []string{
				"No critical or high blockers on panel, consent, or sample.",
				"Cool-down and consent look ready for launch.",
				"Risk score is within the SHIP band.",
			}
		}
		return []string{"No failed checks — review risk score and policy thresholds."}
	}
	var out []string
	for _, c := range failed {
		if len(out) >= 3 {
			break
		}
		out = append(out, c.Title+": "+c.Reason)
	}
	return out
}
