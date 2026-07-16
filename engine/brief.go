package engine

import (
	"fmt"
	"strings"
)

// BuildReopsBrief builds Slack plain text + Markdown packet from Layer A truth.
func BuildReopsBrief(b StudyBrief, verdict string, risk int, failed []Check) ReopsBrief {
	name := b.StudyName
	if strings.TrimSpace(name) == "" {
		name = "(unnamed study)"
	}
	role := b.RequesterRole
	if role == "" {
		role = "unknown"
	}

	var blockers strings.Builder
	var asks strings.Builder
	if len(failed) == 0 {
		blockers.WriteString("- (none)\n")
	} else {
		for _, c := range failed {
			blockers.WriteString(fmt.Sprintf("- [%s] %s — %s\n", c.Severity, c.Title, c.Reason))
			if c.OwnerHint == "ReOps" || c.Severity == SeverityCritical || c.Severity == SeverityHigh {
				asks.WriteString(fmt.Sprintf("- %s (%s): %s\n", c.Title, c.OwnerHint, c.Fix))
			}
		}
	}
	if asks.Len() == 0 {
		asks.WriteString("- Review and confirm cool-down + consent if not already done.\n")
	}

	reachable := "unknown"
	if b.ReachableN != nil {
		reachable = fmt.Sprintf("%d", *b.ReachableN)
	}

	slack := fmt.Sprintf(`Study: %s
Requester: %s
Verdict: %s · Risk %d/100

Goal: %s
Audience: %s
Sample: %d / reachable %s · type %s

Blockers:
%s
Asks for ReOps:
%s`,
		name, role, verdict, risk,
		trimOneLine(b.Goal, 200),
		trimOneLine(b.AudienceDefinition, 200),
		b.TargetCompletes, reachable, b.StudyType,
		blockers.String(), asks.String(),
	)

	md := fmt.Sprintf(`# StudyGuard packet — %s

| | |
|--|--|
| **Verdict** | %s |
| **Risk** | %d / 100 |
| **Requester** | %s |
| **Study type** | %s |
| **Deadline** | %s |

## Goal
%s

## Audience
%s

- Segment source: %s
- Reachable N: %s
- Target completes: %d
- Cool-down: %s
- Consent: %s
- Incentive: %s · $%.0f · %dm session

## Blockers
%s
## Asks for ReOps
%s
## Notes
Numbers and verdict come from the StudyGuard system engine (deterministic rules). AI may polish wording later — it does not change the verdict.
`,
		name, verdict, risk, role, b.StudyType, b.DeadlinePressure,
		orDash(b.Goal), orDash(b.AudienceDefinition),
		b.SegmentSource, reachable, b.TargetCompletes,
		b.CoolDown, b.ConsentReady,
		b.IncentiveType, b.IncentiveAmount, b.SessionMinutes,
		blockers.String(), asks.String(),
	)

	return ReopsBrief{Slack: strings.TrimSpace(slack), MD: strings.TrimSpace(md)}
}

func trimOneLine(s string, max int) string {
	s = strings.TrimSpace(strings.ReplaceAll(s, "\n", " "))
	if s == "" {
		return "(empty)"
	}
	r := []rune(s)
	if len(r) > max {
		return string(r[:max]) + "…"
	}
	return s
}

func orDash(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return "_—_"
	}
	return s
}

// BuildThinking returns progressive analyze steps for the UI.
func BuildThinking(b StudyBrief) []ThinkingStep {
	return []ThinkingStep{
		{Label: "Reading study brief", Detail: fmt.Sprintf("Type=%s · role=%s", b.StudyType, b.RequesterRole), MsDelay: 400},
		{Label: "Checking audience", Detail: "Definition length, segment source, reachable vs target", MsDelay: 500},
		{Label: "Contact rules", Detail: "Cool-down, recent contact, opt-out", MsDelay: 450},
		{Label: "Consent & legal", Detail: "Consent readiness, PII/recording, AI-on-data", MsDelay: 450},
		{Label: "Incentive & sample", Detail: "Fairness table, screener, no-show buffer", MsDelay: 500},
		{Label: "Governance", Detail: "Training, ReOps visibility, deadline rush", MsDelay: 400},
		{Label: "Scoring risk", Detail: "Weighted fails → risk 0–100", MsDelay: 350},
		{Label: "Deciding verdict", Detail: "SHIP · FIX · ESCALATE", MsDelay: 300},
	}
}
