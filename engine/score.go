package engine

import (
	"strings"
	"unicode/utf8"
)

// ScoreRisk = min(100, sum of severity weights for failed checks).
// Critical=35, High=18, Medium=10, Low=4 (see severityWeight).
func ScoreRisk(checks []Check) int {
	sum := 0.0
	for _, c := range checks {
		if c.Pass {
			continue
		}
		sum += c.Weight
	}
	if sum > 100 {
		return 100
	}
	if sum < 0 {
		return 0
	}
	return int(sum + 0.5)
}

// ScoreConfidence is never random: completeness of brief × share of checks with solid data.
// Returns 0–1.
func ScoreConfidence(b StudyBrief, checks []Check) float64 {
	comp := briefCompleteness(b)
	eval := evaluableShare(b, checks)
	c := 0.55*comp + 0.45*eval
	if c > 1 {
		c = 1
	}
	if c < 0 {
		c = 0
	}
	// round to 2 decimals via caller display; keep precision here
	return float64(int(c*100+0.5)) / 100
}

func briefCompleteness(b StudyBrief) float64 {
	fields := 0
	ok := 0
	check := func(cond bool) {
		fields++
		if cond {
			ok++
		}
	}
	check(strings.TrimSpace(b.StudyName) != "")
	check(strings.TrimSpace(b.Goal) != "")
	check(b.StudyType != "")
	check(b.DeadlinePressure != "")
	check(utf8.RuneCountInString(strings.TrimSpace(b.AudienceDefinition)) >= 10)
	check(b.SegmentSource != "")
	check(b.ReachableN != nil)
	check(b.CoolDown != "")
	check(b.RecentContact != "")
	check(b.ConsentReady != "")
	check(b.IncentiveType != "")
	check(b.SessionMinutes > 0)
	check(b.RequesterRole != "")
	check(b.HasTraining != "")
	check(b.TargetCompletes > 0)
	if fields == 0 {
		return 0
	}
	return float64(ok) / float64(fields)
}

// evaluableShare: checks that are not forced into “unknown-ish” states score higher.
func evaluableShare(b StudyBrief, checks []Check) float64 {
	if len(checks) == 0 {
		return 0
	}
	unknownish := 0
	if b.CoolDown == "not_sure" || b.CoolDown == "no_policy" {
		unknownish++
	}
	if b.RecentContact == "unknown" {
		unknownish++
	}
	if b.ConsentReady == "not_sure" {
		unknownish++
	}
	if b.HasTraining == "not_sure" {
		unknownish++
	}
	if b.AIOnPIIData == "not_sure" {
		unknownish++
	}
	if b.ReachableN == nil {
		unknownish++
	}
	// map unknown count to 0–1 quality (max ~6)
	u := float64(unknownish) / 6.0
	if u > 1 {
		u = 1
	}
	return 1 - u
}

// BuildImpact computes honest estimates only.
func BuildImpact(b StudyBrief, checks []Check, risk int, verdict string) ImpactEstimates {
	passed, failed := 0, 0
	for _, c := range checks {
		if c.Pass {
			passed++
		} else {
			failed++
		}
	}
	// Est ReOps minutes avoided if SHIP: base 45 minus risk factor; if not SHIP, show potential firefight cost higher
	estShip := 45 - risk/3
	if estShip < 10 {
		estShip = 10
	}
	if verdict != VerdictShip {
		// still report the "if it had shipped clean" baseline as the avoided figure concept
		// UI labels as estimate
	}

	var atRisk float64
	if verdict != VerdictShip {
		// panel/budget risk: target × amount when fails involve panel or budget
		panelish := false
		for _, c := range checks {
			if c.Pass {
				continue
			}
			if c.Category == "panel" || c.Category == "budget" || c.Severity == SeverityCritical {
				panelish = true
				break
			}
		}
		if panelish && b.TargetCompletes > 0 && b.IncentiveAmount > 0 {
			atRisk = float64(b.TargetCompletes) * b.IncentiveAmount
		}
	}

	return ImpactEstimates{
		ChecksPassed:          passed,
		ChecksFailed:          failed,
		RiskScore:             risk,
		EstReOpsMinutesIfShip: estShip,
		EstIncentiveAtRiskUSD: atRisk,
		Label:                 "estimates · not guarantees",
	}
}
