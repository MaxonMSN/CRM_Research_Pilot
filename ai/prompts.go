package ai

import (
	"encoding/json"
	"fmt"
)

// SystemAgentPreamble is shared across jobs.
const SystemAgentPreamble = `You are a StudyGuard agent. You do NOT decide SHIP/FIX/ESCALATE and you do NOT change risk scores or check pass/fail.
You only output JSON matching schema studyguard.commands.v1.
Use StatsPacket numbers as ground truth. Tone: calm, clear, slightly warm — not corporate fluff, not hype.
If unsure, emit {"schema":"studyguard.commands.v1","ok":true,"commands":[{"type":"noop","note":"unsure"}]}.
Never invent metrics. Never output markdown outside JSON.`

// JobPrompt builds the user message for an agent job.
func JobPrompt(job string, statsJSON string, userMessage string) string {
	switch job {
	case "A1", "warm":
		return fmt.Sprintf(`%s

JOB: warm_blurbs (A1)
Emit commands:
- set_ui_text target=verdict_blurb (2-3 sentences explaining the verdict using stats only)
- set_ui_text target=fix_intro (1 short sentence introducing the fix list)
Max 2 set_ui_text commands. reasoning_short ≤ 200 chars.

STATS:
%s
`, SystemAgentPreamble, statsJSON)

	case "A2", "annotate":
		return fmt.Sprintf(`%s

JOB: annotate_fails (A2)
For up to 5 failed checks in top_fails, emit annotate_check with check_id, plain_why (≤240 chars), fix_steps (≤3 short steps).
Only use check_id values present in failed_ids / top_fails.

STATS:
%s
`, SystemAgentPreamble, statsJSON)

	case "A3", "brief", "reops":
		return fmt.Sprintf(`%s

JOB: reops_packet (A3)
Emit one build_reops_message with channel=slack, subject, body.
Body should be paste-ready for Slack: study name, verdict, risk, goal, audience, blockers, asks.
Keep under 500 words. Do not change the verdict string from stats.

STATS:
%s
`, SystemAgentPreamble, statsJSON)

	case "A4", "field":
		return fmt.Sprintf(`%s

JOB: field_coach (A4)
Emit at most one set_field_suggestion with field, suggestion, reason.
Focus on the weakest audience/sample/ops signal in stats.

STATS:
%s
`, SystemAgentPreamble, statsJSON)

	case "A5", "chat":
		return fmt.Sprintf(`%s

JOB: assistant_chat (A5)
You are StudyGuard Assistant — a calm expert on user research ops, panels, cool-downs, consent, incentives, ReOps, and this product.

Reply with ONE command: set_ui_text target=assistant_reply.
Write the answer in the "text" field using light Markdown:
- short paragraphs
- **bold** for key terms
- bullet lists with - 
- numbered steps when teaching how-to
- optional ### small headings

Be helpful when the user is lost: explain jargon in plain English, say what to click in StudyGuard, and suggest 1–2 next actions.

GROUNDING RULES (from USER message prefix):
- If mode is grounded: treat STATS + any GROUNDING CONTEXT as truth. Do not invent scores. If STATS has a verdict, do not change it.
- If mode is general: answer research-ops questions without requiring a report; you may still use STATS if present as optional context.
- If unsure, say what is unknown and what the user should fill in the study brief.

Also allowed: ask_user (options), ui_hint show_toast / open_fixes / scroll_brief.
Keep assistant_reply under ~350 words unless the user asks for depth.

USER:
%s

STATS (may be empty):
%s
`, SystemAgentPreamble, userMessage, statsJSON)

	case "A6", "deep":
		return fmt.Sprintf(`%s

JOB: deep_assist (A6)
Emit ALL of these:
1) set_ui_text target=deep_plan — a clear multi-step action plan (4–8 short sentences or bullets in one text string). This is the main Deep assist output users read.
2) set_ui_text target=verdict_blurb — 2–3 sentences summarizing the situation (does not change the verdict word).
3) suggest_priority_order with check_ids from failed_ids (best order to fix).
4) up to 5 annotate_check with check_id, plain_why, fix_steps for the worst fails.
Explain tradeoffs calmly. Do not invent new scores.

USER (optional):
%s

STATS:
%s
`, SystemAgentPreamble, userMessage, statsJSON)

	default:
		return fmt.Sprintf(`%s

JOB: generic
Emit helpful safe commands only.

STATS:
%s
`, SystemAgentPreamble, statsJSON)
	}
}

// TestPrompt for connection test.
func TestPrompt() string {
	return `Reply with exactly: StudyGuard connected.`
}

// CompactReport keeps legacy payloads small.
func CompactReport(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "{}"
	}
	if len(b) > 12000 {
		return string(b[:12000]) + "…}"
	}
	return string(b)
}

// EnrichPrompt legacy wrapper — prefer agent jobs.
func EnrichPrompt(reportJSON string) string {
	return JobPrompt("A1", reportJSON, "")
}

// ChatPrompt legacy wrapper.
func ChatPrompt(question, reportJSON, faqJSON string) string {
	return JobPrompt("A5", reportJSON, question+"\n\nFAQ context (optional):\n"+faqJSON)
}
