package ai

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

// FreeTierModels selectable in UI.
// Note (2026): gemini-2.5-flash-lite is blocked for many new Gemini API users
// ("no longer available to new users"). Prefer 3.1 Flash-Lite as default.
// See: https://ai.google.dev/gemini-api/docs/models
var FreeTierModels = []ModelInfo{
	{ID: "gemini-3.1-flash-lite", Label: "Gemini 3.1 Flash-Lite", Note: "Recommended · default · writing + agents"},
	{ID: "gemini-2.5-flash", Label: "Gemini 2.5 Flash", Note: "Deeper assist · if your key still has access"},
	{ID: "gemini-3.5-flash", Label: "Gemini 3.5 Flash", Note: "Newer flash · try if listed on your key"},
}

const DefaultModel = "gemini-3.1-flash-lite"

// FallbackModel used when a selected model is retired / blocked for new users.
const FallbackModel = "gemini-3.1-flash-lite"

type ModelInfo struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Note  string `json:"note"`
}

type GenerateRequest struct {
	APIKey      string  `json:"apiKey"`
	Model       string  `json:"model"`
	Prompt      string  `json:"prompt"`
	Temperature float64 `json:"temperature"`
	MaxTokens   int     `json:"maxTokens"`
	JSONMode    bool    `json:"jsonMode"`
}

type GenerateResponse struct {
	Text         string `json:"text"`
	Model        string `json:"model"`
	PromptTokens int    `json:"promptTokens"`
	OutputTokens int    `json:"outputTokens"`
	TotalTokens  int    `json:"totalTokens"`
	Error        string `json:"error,omitempty"`
	FellBack     bool   `json:"fellBack,omitempty"`
}

type geminiReq struct {
	Contents         []geminiContent        `json:"contents"`
	GenerationConfig map[string]interface{} `json:"generationConfig"`
}

type geminiContent struct {
	Parts []geminiPart `json:"parts"`
}

type geminiPart struct {
	Text string `json:"text"`
}

type geminiResp struct {
	Candidates []struct {
		Content struct {
			Parts []struct {
				Text string `json:"text"`
			} `json:"parts"`
		} `json:"content"`
	} `json:"candidates"`
	UsageMetadata struct {
		PromptTokenCount     int `json:"promptTokenCount"`
		CandidatesTokenCount int `json:"candidatesTokenCount"`
		TotalTokenCount      int `json:"totalTokenCount"`
	} `json:"usageMetadata"`
	Error *struct {
		Message string `json:"message"`
	} `json:"error"`
}

// Generate calls Gemini generateContent. Key from request or env fallback.
// If the model is unavailable to new users / retired, retries once with FallbackModel.
func Generate(r GenerateRequest) GenerateResponse {
	res := generateOnce(r)
	if res.Error != "" && shouldFallbackModel(res.Error, r.Model) {
		fb := r
		fb.Model = FallbackModel
		retry := generateOnce(fb)
		if retry.Error == "" {
			retry.FellBack = true
			return retry
		}
		// keep original error context
		res.Error = res.Error + " · fallback " + FallbackModel + ": " + retry.Error
	}
	return res
}

func shouldFallbackModel(errMsg, model string) bool {
	if model == "" || model == FallbackModel {
		return false
	}
	e := strings.ToLower(errMsg)
	return strings.Contains(e, "no longer available") ||
		strings.Contains(e, "not found") ||
		strings.Contains(e, "is not found") ||
		strings.Contains(e, "not supported") ||
		strings.Contains(e, "deprecated") ||
		strings.Contains(e, "invalid model")
}

func generateOnce(r GenerateRequest) GenerateResponse {
	key := r.APIKey
	if key == "" {
		key = os.Getenv("GEMINI_API_KEY")
	}
	if key == "" {
		return GenerateResponse{Error: "missing API key"}
	}
	model := r.Model
	if model == "" {
		model = DefaultModel
	}
	// Normalize retired lite alias for new users
	if model == "gemini-2.5-flash-lite" || model == "gemini-2.0-flash-lite" || model == "gemini-2.0-flash" {
		model = FallbackModel
	}
	temp := r.Temperature
	if temp <= 0 {
		temp = 0.3
	}
	maxTok := r.MaxTokens
	if maxTok <= 0 {
		maxTok = 1024
	}

	genCfg := map[string]interface{}{
		"temperature":     temp,
		"maxOutputTokens": maxTok,
	}
	if r.JSONMode {
		genCfg["responseMimeType"] = "application/json"
	}

	body := geminiReq{
		Contents:         []geminiContent{{Parts: []geminiPart{{Text: r.Prompt}}}},
		GenerationConfig: genCfg,
	}
	raw, _ := json.Marshal(body)
	url := fmt.Sprintf(
		"https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent?key=%s",
		model, key,
	)

	client := &http.Client{Timeout: 45 * time.Second}
	req, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(raw))
	if err != nil {
		return GenerateResponse{Error: err.Error(), Model: model}
	}
	req.Header.Set("Content-Type", "application/json")

	res, err := client.Do(req)
	if err != nil {
		return GenerateResponse{Error: err.Error(), Model: model}
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)

	var gr geminiResp
	if err := json.Unmarshal(b, &gr); err != nil {
		return GenerateResponse{Error: "invalid Gemini response", Model: model}
	}
	if gr.Error != nil {
		return GenerateResponse{Error: gr.Error.Message, Model: model}
	}
	text := ""
	if len(gr.Candidates) > 0 && len(gr.Candidates[0].Content.Parts) > 0 {
		text = gr.Candidates[0].Content.Parts[0].Text
	}
	if text == "" && res.StatusCode >= 400 {
		return GenerateResponse{Error: fmt.Sprintf("HTTP %d: %s", res.StatusCode, truncate(string(b), 200)), Model: model}
	}
	return GenerateResponse{
		Text:         text,
		Model:        model,
		PromptTokens: gr.UsageMetadata.PromptTokenCount,
		OutputTokens: gr.UsageMetadata.CandidatesTokenCount,
		TotalTokens:  gr.UsageMetadata.TotalTokenCount,
	}
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

// ModelsJSON for API.
func ModelsJSON() []ModelInfo {
	return FreeTierModels
}

// RunAgent generates JSON commands for a job given stats JSON.
func RunAgent(apiKey, model, job, statsJSON, userMessage string, knownChecks map[string]bool) CommandEnvelope {
	if model == "" {
		model = DefaultModelForJob(job)
	}
	// Never route A3 writing to retired flash-lite for new users
	if model == "gemini-2.5-flash-lite" {
		model = FallbackModel
	}
	temp := 0.28
	if job == "A6" || job == "deep" {
		temp = 0.4
	}
	res := Generate(GenerateRequest{
		APIKey:      apiKey,
		Model:       model,
		Prompt:      JobPrompt(job, statsJSON, userMessage),
		Temperature: temp,
		MaxTokens:   MaxTokensForJob(job),
		JSONMode:    true,
	})
	if res.Error != "" {
		return CommandEnvelope{
			Schema: "studyguard.commands.v1",
			Agent:  job,
			Model:  model,
			OK:     false,
			Error:  res.Error,
			Commands: []AgentCommand{{Type: "noop", Note: "model_error"}},
		}
	}
	env := ParseAndValidateCommands(res.Text, res.Model, job, knownChecks)
	env.PromptTokens = res.PromptTokens
	env.OutputTokens = res.OutputTokens
	env.TotalTokens = res.TotalTokens
	if res.FellBack {
		env.ReasoningShort = "Used fallback model " + res.Model
	}
	return env
}
