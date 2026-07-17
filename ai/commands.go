package ai

import (
	"encoding/json"
	"strings"
	"unicode/utf8"
)

// Allowed command types (whitelist).
var allowedCommands = map[string]bool{
	"set_ui_text":            true,
	"set_field_suggestion":   true,
	"annotate_check":         true,
	"build_reops_message":    true,
	"suggest_priority_order": true,
	"ui_hint":                true,
	"ask_user":               true,
	"noop":                   true,
}

// Forbidden types always rejected.
var forbiddenCommands = map[string]bool{
	"set_verdict":    true,
	"set_risk_score": true,
	"set_check_pass": true,
	"delete_check":   true,
	"execute_shell":  true,
	"fetch_url":      true,
	"store_api_key":  true,
}

// CommandEnvelope is the agent response schema studyguard.commands.v1
type CommandEnvelope struct {
	Schema          string          `json:"schema"`
	Agent           string          `json:"agent"`
	Model           string          `json:"model"`
	OK              bool            `json:"ok"`
	ReasoningShort  string          `json:"reasoning_short"`
	Commands        []AgentCommand  `json:"commands"`
	Rejected        []string        `json:"rejected,omitempty"`
	ParseError      string          `json:"parse_error,omitempty"`
	PromptTokens    int             `json:"promptTokens,omitempty"`
	OutputTokens    int             `json:"outputTokens,omitempty"`
	TotalTokens     int             `json:"totalTokens,omitempty"`
	Error           string          `json:"error,omitempty"`
}

// AgentCommand is one whitelist action.
type AgentCommand struct {
	Type string                 `json:"type"`
	// Flexible payload fields
	Target     string   `json:"target,omitempty"`
	Text       string   `json:"text,omitempty"`
	Field      string   `json:"field,omitempty"`
	Suggestion string   `json:"suggestion,omitempty"`
	Reason     string   `json:"reason,omitempty"`
	CheckID    string   `json:"check_id,omitempty"`
	PlainWhy   string   `json:"plain_why,omitempty"`
	FixSteps   []string `json:"fix_steps,omitempty"`
	Channel    string   `json:"channel,omitempty"`
	Subject    string   `json:"subject,omitempty"`
	Body       string   `json:"body,omitempty"`
	CheckIDs   []string `json:"check_ids,omitempty"`
	Hint       string   `json:"hint,omitempty"`
	Toast      string   `json:"toast,omitempty"`
	Question   string   `json:"question,omitempty"`
	Options    []string `json:"options,omitempty"`
	Note       string   `json:"note,omitempty"`
}

// ParseAndValidateCommands parses model text into a safe CommandEnvelope.
func ParseAndValidateCommands(raw, model, agent string, knownCheckIDs map[string]bool) CommandEnvelope {
	env := CommandEnvelope{
		Schema: "studyguard.commands.v1",
		Agent:  agent,
		Model:  model,
		OK:     true,
	}
	text := strings.TrimSpace(raw)
	text = stripCodeFence(text)
	if text == "" {
		env.OK = false
		env.ParseError = "empty model response"
		env.Commands = []AgentCommand{{Type: "noop", Note: "empty"}}
		return env
	}

	// Try full envelope first
	var trial struct {
		Schema         string          `json:"schema"`
		Agent          string          `json:"agent"`
		OK             *bool           `json:"ok"`
		ReasoningShort string          `json:"reasoning_short"`
		Commands       []AgentCommand  `json:"commands"`
	}
	if err := json.Unmarshal([]byte(text), &trial); err != nil {
		// try raw array of commands
		var arr []AgentCommand
		if err2 := json.Unmarshal([]byte(text), &arr); err2 != nil {
			env.OK = false
			env.ParseError = "invalid JSON: " + err.Error()
			env.Commands = []AgentCommand{{Type: "noop", Note: "parse_failed"}}
			return env
		}
		trial.Commands = arr
	}
	if trial.ReasoningShort != "" {
		env.ReasoningShort = truncateRunes(trial.ReasoningShort, 200)
	}
	if trial.Agent != "" {
		env.Agent = trial.Agent
	}

	var kept []AgentCommand
	for _, c := range trial.Commands {
		typ := strings.TrimSpace(c.Type)
		if typ == "" {
			continue
		}
		if forbiddenCommands[typ] {
			env.Rejected = append(env.Rejected, typ+":forbidden")
			continue
		}
		if !allowedCommands[typ] {
			env.Rejected = append(env.Rejected, typ+":unknown")
			continue
		}
		c.Type = typ
		c = sanitizeCommand(c, knownCheckIDs)
		if c.Type == "" {
			continue
		}
		kept = append(kept, c)
	}
	if len(kept) == 0 {
		kept = []AgentCommand{{Type: "noop", Note: "no_valid_commands"}}
	}
	// cap commands
	if len(kept) > 12 {
		kept = kept[:12]
	}
	env.Commands = kept
	return env
}

func sanitizeCommand(c AgentCommand, known map[string]bool) AgentCommand {
	c.Text = truncateRunes(stripDanger(c.Text), 4000)
	c.Suggestion = truncateRunes(stripDanger(c.Suggestion), 800)
	c.Reason = truncateRunes(stripDanger(c.Reason), 400)
	c.PlainWhy = truncateRunes(stripDanger(c.PlainWhy), 240)
	c.Body = truncateRunes(stripDanger(c.Body), 4000)
	c.Subject = truncateRunes(stripDanger(c.Subject), 200)
	c.Question = truncateRunes(stripDanger(c.Question), 400)
	c.Toast = truncateRunes(stripDanger(c.Toast), 200)
	c.Note = truncateRunes(stripDanger(c.Note), 200)
	c.Target = strings.TrimSpace(c.Target)
	c.Field = strings.TrimSpace(c.Field)
	c.Channel = strings.TrimSpace(c.Channel)
	c.Hint = strings.TrimSpace(c.Hint)
	c.CheckID = strings.TrimSpace(c.CheckID)

	if c.Type == "annotate_check" && c.CheckID != "" && known != nil && !known[c.CheckID] {
		// drop unknown check annotations
		return AgentCommand{Type: "noop", Note: "unknown_check:" + c.CheckID}
	}
	if len(c.FixSteps) > 3 {
		c.FixSteps = c.FixSteps[:3]
	}
	for i := range c.FixSteps {
		c.FixSteps[i] = truncateRunes(stripDanger(c.FixSteps[i]), 200)
	}
	if len(c.Options) > 6 {
		c.Options = c.Options[:6]
	}
	if len(c.CheckIDs) > 20 {
		c.CheckIDs = c.CheckIDs[:20]
	}
	return c
}

func stripDanger(s string) string {
	s = strings.ReplaceAll(s, "<script", "")
	s = strings.ReplaceAll(s, "</script", "")
	return s
}

func stripCodeFence(s string) string {
	s = strings.TrimSpace(s)
	if strings.HasPrefix(s, "```") {
		s = strings.TrimPrefix(s, "```json")
		s = strings.TrimPrefix(s, "```JSON")
		s = strings.TrimPrefix(s, "```")
		if i := strings.LastIndex(s, "```"); i >= 0 {
			s = s[:i]
		}
		s = strings.TrimSpace(s)
	}
	return s
}

func truncateRunes(s string, max int) string {
	if max <= 0 || utf8.RuneCountInString(s) <= max {
		return s
	}
	r := []rune(s)
	return string(r[:max]) + "…"
}

// DefaultModelForJob returns the recommended model ID for a job key.
// Writing jobs no longer use gemini-2.5-flash-lite (blocked for many new API users).
func DefaultModelForJob(job string) string {
	switch job {
	case "A6", "deep":
		// Prefer 2.5 Flash when available; Generate() falls back to 3.1 lite if blocked.
		return "gemini-2.5-flash"
	default:
		// A1, A2, A3, A4, A5 — 3.1 Flash-Lite is the stable high-volume default.
		return "gemini-3.1-flash-lite"
	}
}

// MaxTokensForJob returns output token caps.
func MaxTokensForJob(job string) int {
	switch job {
	case "A3", "brief", "reops":
		return 1024
	case "A5", "chat":
		return 1200
	case "A6", "deep":
		return 1536
	default:
		return 512
	}
}
