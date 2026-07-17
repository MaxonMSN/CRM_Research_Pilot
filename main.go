package main

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"time"

	"launchpilot/ai"
	"launchpilot/engine"
	"launchpilot/export"

	"embed"
	"io/fs"
	"strings"
)

//go:embed all:web all:data
var raw embed.FS

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "7860"
	}
	webFS, err := fs.Sub(raw, "web")
	if err != nil {
		log.Fatal(err)
	}
	staticFS, err := fs.Sub(raw, "web/static")
	if err != nil {
		log.Fatal(err)
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, map[string]any{"ok": true, "service": "studyguard"})
	})
	mux.HandleFunc("/api/models", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, ai.ModelsJSON())
	})
	mux.HandleFunc("/api/analyze", handleAnalyze)
	mux.HandleFunc("/api/export/pdf", handleExportPDF)
	mux.HandleFunc("/api/export/docx", handleExportDOCX)
	mux.HandleFunc("/api/ai/test", handleAITest)
	mux.HandleFunc("/api/ai/agent", handleAIAgent)
	mux.HandleFunc("/api/ai/enrich", handleAIEnrich)
	mux.HandleFunc("/api/ai/chat", handleAIChat)
	mux.Handle("/static/", http.StripPrefix("/static/", cache(http.FileServer(http.FS(staticFS)))))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		b, err := fs.ReadFile(webFS, "index.html")
		if err != nil {
			http.Error(w, "missing index", 500)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(b)
	})

	srv := &http.Server{
		Addr:              "0.0.0.0:" + port,
		Handler:           logMW(mux),
		ReadHeaderTimeout: 8 * time.Second,
	}
	log.Printf("StudyGuard → http://0.0.0.0:%s", port)
	log.Fatal(srv.ListenAndServe())
}

func handleAnalyze(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	var brief engine.StudyBrief
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&brief); err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	writeJSON(w, engine.Analyze(brief))
}

type exportBody struct {
	Title    string `json:"title"`
	Text     string `json:"text"`
	Filename string `json:"filename"`
}

func readExportBody(r *http.Request) (exportBody, error) {
	var b exportBody
	err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&b)
	if strings.TrimSpace(b.Title) == "" {
		b.Title = "StudyGuard packet"
	}
	if strings.TrimSpace(b.Text) == "" {
		b.Text = "(empty)"
	}
	return b, err
}

func handleExportPDF(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	b, err := readExportBody(r)
	if err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	raw := export.PDF(b.Title, b.Text)
	name := b.Filename
	if name == "" {
		name = "studyguard-packet.pdf"
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	_, _ = w.Write(raw)
}

func handleExportDOCX(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	b, err := readExportBody(r)
	if err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	raw, err := export.DOCX(b.Title, b.Text)
	if err != nil {
		http.Error(w, "docx failed", 500)
		return
	}
	name := b.Filename
	if name == "" {
		name = "studyguard-packet.docx"
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	_, _ = w.Write(raw)
}

type aiBody struct {
	APIKey      string          `json:"apiKey"`
	Model       string          `json:"model"`
	ForceModel  bool            `json:"forceModel"`
	Temperature float64         `json:"temperature"`
	MaxTokens   int             `json:"maxTokens"`
	Job         string          `json:"job"`
	StudyID     string          `json:"studyId"`
	Report      json.RawMessage `json:"report"`
	Stats       json.RawMessage `json:"stats"`
	Question    string          `json:"question"`
	UserMessage string          `json:"userMessage"`
	FAQ         json.RawMessage `json:"faq"`
	Mode        string          `json:"mode"`        // auto|grounded|history|general
	GroundNote  string          `json:"groundNote"`  // extra grounding context
}

func handleAITest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	var b aiBody
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&b)
	model := b.Model
	if model == "" {
		model = ai.DefaultModel
	}
	res := ai.Generate(ai.GenerateRequest{
		APIKey: b.APIKey, Model: model, Prompt: ai.TestPrompt(),
		Temperature: 0.1, MaxTokens: 32,
	})
	writeJSON(w, res)
}

func handleAIAgent(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	var b aiBody
	if err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&b); err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	job := b.Job
	if job == "" {
		job = "A1"
	}

	statsJSON, known := resolveStats(b)
	// Route by job unless user forces a single model for all jobs.
	model := ai.DefaultModelForJob(job)
	if b.ForceModel && b.Model != "" {
		model = b.Model
	}

	msg := b.UserMessage
	if msg == "" {
		msg = b.Question
	}
	env := ai.RunAgent(b.APIKey, model, job, statsJSON, msg, known)
	writeJSON(w, env)
}

// handleAIEnrich runs A1+A2 style warm blurbs via agent (backward compatible shape).
func handleAIEnrich(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	var b aiBody
	if err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&b); err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	statsJSON, known := resolveStats(b)
	model := b.Model
	if model == "" {
		model = ai.DefaultModelForJob("A1")
	}
	env := ai.RunAgent(b.APIKey, model, "A1", statsJSON, "", known)
	// also annotate if possible
	env2 := ai.RunAgent(b.APIKey, model, "A2", statsJSON, "", known)
	env.Commands = append(env.Commands, env2.Commands...)
	if env2.TotalTokens > 0 {
		env.PromptTokens += env2.PromptTokens
		env.OutputTokens += env2.OutputTokens
		env.TotalTokens += env2.TotalTokens
	}
	if env2.Error != "" && env.Error == "" {
		env.Error = env2.Error
	}
	writeJSON(w, env)
}

func handleAIChat(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method", 405)
		return
	}
	var b aiBody
	if err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&b); err != nil {
		http.Error(w, "bad json", 400)
		return
	}
	q := b.Question
	if q == "" {
		q = b.UserMessage
	}
	if q == "" {
		http.Error(w, "question required", 400)
		return
	}
	mode := strings.ToLower(strings.TrimSpace(b.Mode))
	if mode == "" {
		mode = "auto"
	}
	// Prefix user message with mode + optional ground note for the agent.
	var prefix strings.Builder
	prefix.WriteString("mode: ")
	prefix.WriteString(mode)
	prefix.WriteString("\n")
	if b.GroundNote != "" {
		// cap ground note size
		note := b.GroundNote
		if len(note) > 6000 {
			note = note[:6000] + "…"
		}
		prefix.WriteString("GROUNDING CONTEXT:\n")
		prefix.WriteString(note)
		prefix.WriteString("\n---\n")
	}
	prefix.WriteString("USER QUESTION:\n")
	prefix.WriteString(q)

	statsJSON, known := resolveStats(b)
	if mode == "general" && len(b.Report) == 0 && len(b.Stats) == 0 {
		// empty stats packet is fine
		statsJSON = `{"schema":"studyguard.stats.v1","verdict":"","risk_score":0,"note":"general_mode"}`
	}
	model := b.Model
	if model == "" {
		model = ai.DefaultModelForJob("A5")
	}
	env := ai.RunAgent(b.APIKey, model, "A5", statsJSON, prefix.String(), known)
	writeJSON(w, env)
}

func resolveStats(b aiBody) (string, map[string]bool) {
	known := map[string]bool{}
	if len(b.Stats) > 0 {
		var sp engine.StatsPacket
		if json.Unmarshal(b.Stats, &sp) == nil {
			for _, id := range sp.FailedIDs {
				known[id] = true
			}
			for _, f := range sp.TopFails {
				known[f.ID] = true
			}
		}
		return string(b.Stats), known
	}
	if len(b.Report) > 0 {
		var rep engine.Report
		if err := json.Unmarshal(b.Report, &rep); err == nil {
			sp := engine.BuildStatsPacket(rep, b.StudyID)
			for _, c := range rep.Checks {
				known[c.ID] = true
			}
			raw, _ := json.Marshal(sp)
			return string(raw), known
		}
		return string(b.Report), known
	}
	return `{"schema":"studyguard.stats.v1","verdict":"","risk_score":0}`, known
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

func cache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		w.Header().Set("Pragma", "no-cache")
		h.ServeHTTP(w, r)
	})
}

func logMW(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t := time.Now()
		next.ServeHTTP(w, r)
		log.Printf("%s %s %s", r.Method, r.URL.Path, time.Since(t).Round(time.Millisecond))
	})
}
