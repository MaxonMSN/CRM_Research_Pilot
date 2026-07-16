package engine

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

// EvaluateChecks runs the full v1 check catalog against a study brief.
func EvaluateChecks(b StudyBrief) []Check {
	var out []Check

	out = append(out, checkAudienceDefined(b))
	out = append(out, checkNotAnyone(b))
	out = append(out, checkReachableVsTarget(b))
	out = append(out, checkScreener(b))
	out = append(out, checkCooldown(b))
	out = append(out, checkCooldownUnknown(b))
	out = append(out, checkRecentContact(b))
	out = append(out, checkOptOut(b))
	out = append(out, checkConsent(b))
	out = append(out, checkPIIConsent(b))
	out = append(out, checkIncentiveFair(b))
	out = append(out, checkIncentiveZeroLong(b))
	out = append(out, checkBuffer(b))
	out = append(out, checkTraining(b))
	// reops_blind / deadline_rush depend on prior High+ fails
	out = append(out, checkReopsBlind(b, out))
	out = append(out, checkDeadlineRush(b, out))
	out = append(out, checkAIData(b))

	return out
}

func mk(id, title, cat, sev string, pass bool, reason, fix, impact, effort, owner string) Check {
	return Check{
		ID: id, Title: title, Category: cat, Severity: sev, Pass: pass,
		Reason: reason, Fix: fix, Impact: impact, Weight: severityWeight(sev),
		Effort: effort, OwnerHint: owner,
	}
}

func checkAudienceDefined(b StudyBrief) Check {
	aud := strings.TrimSpace(b.AudienceDefinition)
	goal := strings.TrimSpace(b.Goal)
	vague := aud == "" || utf8.RuneCountInString(aud) < 20 ||
		strings.EqualFold(aud, "TBD") || strings.EqualFold(aud, "tbd") ||
		strings.EqualFold(aud, "TODO")
	goalEmpty := goal == ""
	pass := !vague && !goalEmpty
	reason := "Audience and goal are clear enough to recruit against."
	fix := "Write who is in / out of the study (min ~20 characters) and a one-line goal."
	if goalEmpty {
		reason = "Study goal is empty — reviewers cannot judge fit or risk."
	} else if vague {
		reason = "Audience definition is missing, under 20 characters, or still TBD."
	}
	return mk("audience_defined", "Audience and goal defined", "audience", SeverityHigh,
		pass, reason, fix, "Vague studies burn panel with wrong people", "S", "PM")
}

func checkNotAnyone(b StudyBrief) Check {
	pass := b.SegmentSource != "anyone"
	reason := "Segment source is bounded (panel, CRM, external, or mixed)."
	if !pass {
		reason = "Source is “anyone who signs up” — high spam and quality risk."
	}
	return mk("not_anyone", "Avoid open “anyone” recruitment", "audience", SeverityHigh,
		pass, reason, "Use an existing panel, CRM list, or screened external panel.",
		"Open signup floods wrong participants and burns brand trust", "M", "PM")
}

func checkReachableVsTarget(b StudyBrief) Check {
	target := b.TargetCompletes
	if target <= 0 {
		return mk("reachable_vs_target", "Reachable pool vs target sample", "sample", SeverityMedium,
			false, "Target completes is missing or zero.",
			"Set a realistic target completes count.", "Cannot plan recruit effort", "S", "PM")
	}
	if b.ReachableN == nil {
		// missing reachable + target > 20 → High; else Medium soft fail
		sev := SeverityMedium
		if target > 20 {
			sev = SeverityHigh
		}
		return mk("reachable_vs_target", "Reachable pool vs target sample", "sample", sev,
			false, fmt.Sprintf("Reachable N unknown while target is %d.", target),
			"Estimate how many people you can actually reach before launch.",
			"Over-target studies stall or over-contact the panel", "S", "PM")
	}
	r := *b.ReachableN
	if r <= 0 {
		return mk("reachable_vs_target", "Reachable pool vs target sample", "sample", SeverityHigh,
			false, "Reachable N is zero or negative.",
			"Confirm a real reachable pool before setting target.", "No path to sample", "M", "ReOps")
	}
	// fail when target > 50% of reachable
	pass := float64(target) <= 0.5*float64(r)
	sev := SeverityMedium
	if float64(target) > 0.75*float64(r) {
		sev = SeverityHigh
	}
	reason := fmt.Sprintf("Target %d is within 50%% of reachable %d.", target, r)
	if !pass {
		reason = fmt.Sprintf("Target %d exceeds 50%% of reachable %d — fill rate risk.", target, r)
	}
	return mk("reachable_vs_target", "Reachable pool vs target sample", "sample", sev,
		pass, reason, "Lower target, widen audience, or expand the panel before launch.",
		"Missed targets waste calendar and incentives", "M", "PM")
}

func checkScreener(b StudyBrief) Check {
	needs := b.StudyType == "interview" || b.StudyType == "usability"
	pass := !needs || b.ScreenerPlanned
	reason := "Screener not required or already planned."
	if needs && !b.ScreenerPlanned {
		reason = "Interviews/usability without a screener risk wrong participants."
	}
	return mk("screener", "Screener planned for quality sessions", "sample", SeverityMedium,
		pass, reason, "Add a short screener for role, usage, and must-have criteria.",
		"Bad fits waste sessions and incentives", "S", "PM")
}

func checkCooldown(b StudyBrief) Check {
	pass := b.CoolDown != "no"
	// Critical only when explicitly no; unknown handled separately
	if b.CoolDown == "no" {
		return mk("cooldown", "Cool-down policy respected", "panel", SeverityCritical,
			false, "Cool-down is marked “no” — active panel abuse risk.",
			"Wait for cool-down or pick a different segment before launch.",
			"Over-contact destroys panel trust and response rates", "S", "ReOps")
	}
	return mk("cooldown", "Cool-down policy respected", "panel", SeverityCritical,
		pass, "Cool-down is not explicitly violated.",
		"Confirm cool-down with ReOps before large sends.",
		"Over-contact destroys panel trust and response rates", "S", "ReOps")
}

func checkCooldownUnknown(b StudyBrief) Check {
	// only fail for not_sure / no_policy; "no" is critical on cooldown check
	bad := b.CoolDown == "not_sure" || b.CoolDown == "no_policy"
	pass := !bad
	reason := "Cool-down status is known and not “no policy / not sure”."
	if bad {
		reason = "Cool-down is “not sure” or “no policy” — ReOps cannot protect the panel."
	}
	// if already critical fail on cooldown=no, pass this as N/A-style pass to avoid double-count
	if b.CoolDown == "no" {
		return mk("cooldown_unknown", "Cool-down status confirmed", "panel", SeverityHigh,
			true, "Cool-down explicitly “no” is covered by the critical cool-down check.",
			"N/A", "N/A", "S", "ReOps")
	}
	return mk("cooldown_unknown", "Cool-down status confirmed", "panel", SeverityHigh,
		pass, reason, "Ask ReOps for cool-down rules and confirm this cohort is clear.",
		"Unknown cool-down often means silent over-contact", "S", "PM")
}

func checkRecentContact(b StudyBrief) Check {
	pass := b.RecentContact != "many"
	reason := "Not flagging heavy recent re-use of the same users."
	if !pass {
		reason = "Many of the same users were contacted in the last 30 days."
	}
	return mk("recent_contact", "Limit recent re-contact", "panel", SeverityHigh,
		pass, reason, "Rest those users or recruit a fresh segment.",
		"Fatigue tanks show rates and damages the panel", "M", "ReOps")
}

func checkOptOut(b StudyBrief) Check {
	pass := b.OptOutClear
	reason := "Opt-out / unsubscribe path is clear."
	if !pass {
		reason = "Opt-out path is not clear — compliance and trust risk."
	}
	return mk("opt_out", "Opt-out path clear", "panel", SeverityMedium,
		pass, reason, "Confirm unsubscribe/opt-out language in invites before send.",
		"Missing opt-out creates complaints and legal risk", "S", "PM")
}

func checkConsent(b StudyBrief) Check {
	pass := b.ConsentReady == "yes"
	reason := "Consent template is ready."
	if !pass {
		reason = "Consent is not ready (no or not sure)."
	}
	return mk("consent", "Consent template ready", "legal", SeverityCritical,
		pass, reason, "Use an approved consent template before any session or survey with people.",
		"No consent blocks ethical and often legal launch", "M", "Legal")
}

func checkPIIConsent(b StudyBrief) Check {
	// fail when PII/recording and consent not yes
	pass := !b.PIIOrRecording || b.ConsentReady == "yes"
	reason := "PII/recording not in play, or consent is ready."
	if b.PIIOrRecording && b.ConsentReady != "yes" {
		reason = "Recording or PII is involved but consent is not ready."
	}
	return mk("pii_consent", "PII/recording covered by consent", "legal", SeverityCritical,
		pass, reason, "Do not record or collect PII until consent is approved.",
		"PII without consent is a serious trust and legal failure", "M", "Legal")
}

func checkIncentiveFair(b StudyBrief) Check {
	mins := b.SessionMinutes
	amt := b.IncentiveAmount
	typ := b.IncentiveType
	if typ == "none" || typ == "" {
		// zero incentive handled partly by incentive_zero_long
		if mins >= 20 {
			return mk("incentive_fair", "Incentive fair for session length", "budget", SeverityHigh,
				false, fmt.Sprintf("No incentive for a %dm session (≥20m).", mins),
				"Offer a fair incentive for session length (rule-of-thumb table).",
				"Low/no pay tanks show rate and fairness", "S", "PM")
		}
		return mk("incentive_fair", "Incentive fair for session length", "budget", SeverityMedium,
			true, "Short session with no incentive is acceptable under soft guidance.",
			"Consider a small thank-you for interviews.", "Show-rate and fairness", "S", "PM")
	}

	// hard fail thresholds from recom.md
	pass := true
	sev := SeverityMedium
	reason := fmt.Sprintf("Incentive $%.0f for %dm is within rule-of-thumb guidance.", amt, mins)
	fix := "Raise incentive to match session length guidance (labeled estimate, not legal advice)."

	switch {
	case mins <= 15:
		// warn if 0 and interview — soft
		if amt <= 0 && b.StudyType == "interview" {
			pass = false
			sev = SeverityMedium
			reason = "Interview ≤15m with $0 incentive — weak thank-you signal."
		}
	case mins <= 30:
		if amt <= 0 {
			pass = false
			sev = SeverityHigh
			reason = "16–30m session with $0 incentive fails hard guidance."
		}
	case mins <= 60:
		if amt < 15 {
			pass = false
			sev = SeverityHigh
			reason = fmt.Sprintf("31–60m session with $%.0f is below $15 hard floor.", amt)
		} else if amt < 40 {
			pass = false
			sev = SeverityMedium
			reason = fmt.Sprintf("31–60m session with $%.0f is below soft $40 guidance.", amt)
		}
	default: // > 60
		if amt < 25 {
			pass = false
			sev = SeverityHigh
			reason = fmt.Sprintf(">60m session with $%.0f is below $25 hard floor.", amt)
		} else if amt < 75 {
			pass = false
			sev = SeverityMedium
			reason = fmt.Sprintf(">60m session with $%.0f is below soft $75 guidance.", amt)
		}
	}

	return mk("incentive_fair", "Incentive fair for session length", "budget", sev,
		pass, reason, fix, "Unfair incentives hurt fill rate and reputation", "S", "PM")
}

func checkIncentiveZeroLong(b StudyBrief) Check {
	pass := !(b.IncentiveType == "none" && b.SessionMinutes >= 30)
	reason := "Not a long unpaid session."
	if !pass {
		reason = "No incentive with session ≥30 minutes."
	}
	return mk("incentive_zero_long", "No long unpaid sessions", "budget", SeverityMedium,
		pass, reason, "Add a fair incentive or shorten the session.",
		"Long unpaid asks burn goodwill", "S", "PM")
}

func checkBuffer(b StudyBrief) Check {
	needs := b.StudyType == "interview" || b.StudyType == "usability"
	pass := !needs || b.NoShowBuffer
	sev := SeverityLow
	if needs && !b.NoShowBuffer {
		sev = SeverityMedium
	}
	reason := "No-show buffer not required or planned."
	if needs && !b.NoShowBuffer {
		reason = "Interviews/usability without no-show buffer risk empty calendar slots."
	}
	return mk("buffer", "No-show buffer planned", "ops", sev,
		pass, reason, "Over-recruit slightly or hold backup participants.",
		"Empty slots waste researcher time", "S", "PM")
}

func checkTraining(b StudyBrief) Check {
	nonRes := isNonResearcher(b.RequesterRole)
	pass := !nonRes || b.HasTraining == "yes"
	reason := "Requester is a researcher or has launch training."
	if nonRes && b.HasTraining != "yes" {
		reason = "Non-researcher without confirmed launch training."
	}
	return mk("training", "Launch training for self-serve", "governance", SeverityHigh,
		pass, reason, "Complete team launch training or pair with a researcher/ReOps.",
		"Untrained self-serve is the top quality failure mode", "M", "ReOps")
}

func checkReopsBlind(b StudyBrief, prior []Check) Check {
	nonRes := isNonResearcher(b.RequesterRole)
	hasHighPlus := false
	for _, c := range prior {
		if c.Pass {
			continue
		}
		if c.Severity == SeverityCritical || c.Severity == SeverityHigh {
			hasHighPlus = true
			break
		}
	}
	// fail when non-researcher + ReOps not notified + any High+ fail
	pass := !(nonRes && !b.ReOpsNotified && hasHighPlus)
	reason := "ReOps visibility is adequate for this risk level."
	if !pass {
		reason = "Non-researcher has High/Critical issues and ReOps is not notified."
	}
	return mk("reops_blind", "ReOps notified when risk is high", "governance", SeverityHigh,
		pass, reason, "Notify ReOps before launch and attach this StudyGuard brief.",
		"Blind launches become emergency cleanups", "S", "PM")
}

func checkDeadlineRush(b StudyBrief, prior []Check) Check {
	rushed := b.DeadlinePressure == "already_late"
	hasHigh := false
	for _, c := range prior {
		if !c.Pass && (c.Severity == SeverityHigh || c.Severity == SeverityCritical) {
			hasHigh = true
			break
		}
	}
	pass := !(rushed && hasHigh)
	reason := "Deadline pressure is not compounding open High risks."
	if !pass {
		reason = "Already late and High/Critical fails remain — rush will amplify damage."
	}
	return mk("deadline_rush", "Rush deadline with open high risks", "ops", SeverityHigh,
		pass, reason, "Slip the date or fix High items before send.",
		"Rushed bad launches create the biggest ReOps fires", "M", "PM")
}

func checkAIData(b StudyBrief) Check {
	// AI on participant data = yes + consent no
	pass := !(b.AIOnPIIData == "yes" && b.ConsentReady != "yes")
	reason := "AI-on-participant-data without consent is not flagged."
	if !pass {
		reason = "AI tools on participant data while consent is not ready."
	}
	return mk("ai_data", "AI on participant data needs consent", "trust", SeverityHigh,
		pass, reason, "Hold AI processing until consent and policy are clear.",
		"Unclear AI+PII blocks enterprise trust and may violate policy", "M", "Legal")
}

func isNonResearcher(role string) bool {
	switch strings.ToLower(role) {
	case "pm", "designer", "eng", "other":
		return true
	default:
		return false
	}
}

func severityWeight(sev string) float64 {
	switch sev {
	case SeverityCritical:
		return 35
	case SeverityHigh:
		return 18
	case SeverityMedium:
		return 10
	case SeverityLow:
		return 4
	default:
		return 10
	}
}
