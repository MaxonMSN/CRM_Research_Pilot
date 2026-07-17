/* StudyGuard — app state, analyze flow, agent commands, UI */
(function () {
  "use strict";

  const LS = {
    key: "sg_api_key",
    model: "sg_model",
    ai: "sg_ai_on",
    force: "sg_force_model",
    theme: "sg_theme",
    focus: "sg_focus",
    draft: "sg_draft",
    history: "sg_history",
    usage: "sg_usage",
    chats: "sg_chats_v1",
  };

  const state = {
    report: null,
    screen: "home",
    reopsTab: "slack",
    showAllChecks: false,
    annotations: {},
    uiText: {},
    models: [],
    fixFilterSev: "all",
    fixFilterCat: "all",
    fixFilterOwner: "all",
    fixedLocal: {}, // checkId -> bool (client-only progress)
    expandAll: false,
    sortByWeight: false,
    lastInsightsText: "",
    lastInsightsLines: [],
    motionToken: 0,
  };

  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

  function toast(msg) {
    const host = $("#toastHost");
    if (!host) {
      console.info(msg);
      return;
    }
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = msg;
    host.appendChild(t);
    setTimeout(() => t.remove(), 4000);
  }

  /** Clipboard with fallback — fixes Copy insights on non-secure / blocked clipboard */
  async function copyText(text) {
    const str = String(text ?? "");
    if (!str.trim()) return { ok: false, error: "empty" };
    // Prefer async clipboard when available (secure contexts)
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(str);
        return { ok: true };
      } catch (_) {
        /* fall through */
      }
    }
    // Fallback: temporary textarea + execCommand
    try {
      const ta = document.createElement("textarea");
      ta.value = str;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, str.length);
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok ? { ok: true } : { ok: false, error: "execCommand" };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }

  // —— Math motion (easing-based RAF) — valuable: counters track real report numbers ——
  const Motion = {
    prefersReduced() {
      return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    },
    // easeOutExpo — snappy futuristic settle
    easeOutExpo(t) {
      return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
    },
    easeOutCubic(t) {
      return 1 - Math.pow(1 - t, 3);
    },
    // smoothstep for soft organic blends
    smoothstep(t) {
      t = Math.max(0, Math.min(1, t));
      return t * t * (3 - 2 * t);
    },
    animate({ from = 0, to = 1, duration = 900, ease = "expo", onUpdate, onDone }) {
      if (Motion.prefersReduced()) {
        onUpdate && onUpdate(to, 1);
        onDone && onDone();
        return () => {};
      }
      const easeFn =
        ease === "cubic" ? Motion.easeOutCubic : ease === "smooth" ? Motion.smoothstep : Motion.easeOutExpo;
      const t0 = performance.now();
      let raf = 0;
      let cancelled = false;
      const frame = (now) => {
        if (cancelled) return;
        const t = Math.min(1, (now - t0) / duration);
        const e = easeFn(t);
        const v = from + (to - from) * e;
        onUpdate && onUpdate(v, e);
        if (t < 1) raf = requestAnimationFrame(frame);
        else onDone && onDone();
      };
      raf = requestAnimationFrame(frame);
      return () => {
        cancelled = true;
        cancelAnimationFrame(raf);
      };
    },
  };

  function loadUsage() {
    try {
      return JSON.parse(localStorage.getItem(LS.usage) || "{}");
    } catch {
      return {};
    }
  }
  function saveUsage(u) {
    localStorage.setItem(LS.usage, JSON.stringify(u));
  }
  function trackUsage(env) {
    if (!env) return;
    const u = loadUsage();
    u.calls = (u.calls || 0) + 1;
    u.promptTokens = (u.promptTokens || 0) + (env.promptTokens || 0);
    u.outputTokens = (u.outputTokens || 0) + (env.outputTokens || 0);
    u.totalTokens = (u.totalTokens || 0) + (env.totalTokens || 0);
    u.byModel = u.byModel || {};
    const m = env.model || "unknown";
    u.byModel[m] = (u.byModel[m] || 0) + 1;
    if (env.error) {
      u.errors = (u.errors || 0) + 1;
      u.lastError = env.error;
    }
    u.lastUsed = new Date().toISOString();
    saveUsage(u);
    renderUsage();
  }

  function aiEnabled() {
    return localStorage.getItem(LS.ai) === "1" && !!localStorage.getItem(LS.key);
  }

  function settingsPayload() {
    return {
      apiKey: localStorage.getItem(LS.key) || "",
      model: localStorage.getItem(LS.model) || "",
      forceModel: localStorage.getItem(LS.force) === "1",
    };
  }

  function showScreen(name) {
    const next = document.getElementById("screen-" + name);
    if (!next) return;

    // Always hide every screen first — prevents stacked pages (About under AI usage, etc.)
    document.querySelectorAll(".screen").forEach((s) => {
      s.classList.add("hidden");
      s.classList.remove("is-leaving");
      s.setAttribute("hidden", "");
      s.style.display = "none";
    });

    next.classList.remove("hidden");
    next.removeAttribute("hidden");
    next.style.display = "";
    state.screen = name;

    // Nav highlight
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    const map = {
      home: "home",
      brief: "new",
      analyzing: "new",
      verdict: "home",
      fixes: "home",
      reops: "home",
      history: "history",
      settings: "settings",
      usage: "usage",
      about: "about",
    };
    const nav = map[name] || name;
    document.querySelector(`.nav-btn[data-nav="${nav}"]`)?.classList.add("active");
    document.getElementById("sidebar")?.classList.remove("open");
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    updateReportHub(name);
  }

  function updateReportHub(screenName) {
    const hub = document.getElementById("reportHub");
    if (!hub) return;
    const has = !!state.report;
    hub.hidden = !has;
    hub.setAttribute("aria-hidden", has ? "false" : "true");
    if (!has) return;
    const v = state.report.verdict || "—";
    const risk = state.report.riskScore ?? "—";
    const badge = hub.querySelector("[data-hub-verdict]");
    if (badge) {
      badge.textContent = v;
      badge.className = "hub-verdict v-" + String(v).toLowerCase();
    }
    const riskEl = hub.querySelector("[data-hub-risk]");
    if (riskEl) riskEl.textContent = "risk " + risk;
    hub.querySelectorAll("[data-hub-go]").forEach((b) => {
      b.classList.toggle("active", b.dataset.hubGo === screenName);
    });
  }

  function buildInsightsText(r, insights) {
    return [
      `StudyGuard insights — ${r.brief?.studyName || "study"}`,
      `Verdict: ${r.verdict} · Risk ${r.riskScore}/100 · Confidence ${Math.round((r.confidence || 0) * 100)}%`,
      `Failed checks: ${r.impact?.checksFailed ?? "—"} · Passed: ${r.impact?.checksPassed ?? "—"}`,
      "",
      "Top reasons:",
      ...(r.topReasons || []).map((x) => "• " + x),
      "",
      "Insights:",
      ...insights.map((x) => `• [${x.tag}] ${x.text}`),
      r.impact?.estIncentiveAtRiskUsd > 0
        ? `\nIncentive at risk (est.): $${Math.round(r.impact.estIncentiveAtRiskUsd)}`
        : "",
    ].filter((line, i, arr) => !(line === "" && arr[i - 1] === ""));
  }

  async function copyInsightsNow() {
    const r = state.report;
    if (!r) {
      toast("Run a study check first");
      return;
    }
    let text = state.lastInsightsText;
    if (!text) {
      const sevs = severityBreakdown(r.checks);
      const cats = categoryBreakdown(r.checks);
      const failed = (r.checks || []).filter((c) => !c.pass);
      const insights = buildInsights(r, sevs, cats, failed);
      text = buildInsightsText(r, insights).join("\n");
      state.lastInsightsText = text;
    }
    const res = await copyText(text);
    if (res.ok) toast("Insights copied");
    else toast("Copy blocked — select text in the insights panel or try HTTPS/localhost");
  }

  // ─── Advanced Assistant ─────────────────────────────────────────
  const Asst = {
    chats: [],
    activeId: null,
    mode: "auto",
    groundReportId: "",
    init() {
      this.load();
      if (!this.activeId || !this.chats.find((c) => c.id === this.activeId)) {
        this.newChat(false);
      }
      this.renderQuick();
      this.bindUI();
      this.syncModeUI();
      this.renderMessages();
      this.setStatus();
    },
    load() {
      try {
        const raw = JSON.parse(localStorage.getItem(LS.chats) || "null");
        if (raw && Array.isArray(raw.chats)) {
          this.chats = raw.chats.slice(0, 40);
          this.activeId = raw.activeId || (this.chats[0] && this.chats[0].id);
        }
      } catch {
        this.chats = [];
      }
    },
    save() {
      localStorage.setItem(
        LS.chats,
        JSON.stringify({ chats: this.chats.slice(0, 40), activeId: this.activeId })
      );
    },
    active() {
      return this.chats.find((c) => c.id === this.activeId) || null;
    },
    newChat(welcome = true) {
      const id = "c" + Date.now();
      const chat = {
        id,
        title: "New chat",
        createdAt: new Date().toISOString(),
        mode: this.mode || "auto",
        groundReportId: this.groundReportId || "",
        messages: [],
      };
      this.chats.unshift(chat);
      this.activeId = id;
      this.save();
      this.hideHistory();
      this.renderMessages();
      if (welcome) this.pushWelcome();
      this.setStatus();
      this.renderHistoryList();
    },
    pushWelcome() {
      const bits = [
        "Hi — I’m the **StudyGuard Assistant**.",
        "",
        "I can:",
        "- Explain terms (cool-down, ReOps, consent, incentives…)",
        "- Walk you through **what to click** when you’re stuck",
        "- Use your **current check** or a **past research history** item as context",
        "- Answer **general** research-ops questions without a report",
        "",
        state.report
          ? `You have a live check open: **${state.report.verdict}** · risk **${state.report.riskScore}/100**. Ask “what should I do next?”`
          : "No check open yet — use **General** mode, or run a study check first for grounded advice.",
        "",
        aiEnabled()
          ? "AI is **on** — answers can be free-form."
          : "AI is **off** — I’ll use the built-in FAQ. Turn on AI in Settings for richer chat.",
      ];
      this.addMessage("bot", bits.join("\n"), false);
    },
    addMessage(role, text, isAi) {
      const chat = this.active();
      if (!chat) return;
      chat.messages.push({ role, text, ai: !!isAi, ts: Date.now() });
      if (role === "user" && chat.title === "New chat") {
        chat.title = String(text).slice(0, 48) + (text.length > 48 ? "…" : "");
      }
      // cap messages per chat
      if (chat.messages.length > 80) chat.messages = chat.messages.slice(-80);
      this.save();
      this.renderMessages();
    },
    setStatus(extra) {
      const el = document.getElementById("asstStatus");
      if (!el) return;
      const mode = document.getElementById("asstMode")?.value || this.mode;
      const labels = {
        auto: "Auto context",
        grounded: "Grounded · current",
        history: "Grounded · history",
        general: "General Q&A",
      };
      el.textContent = extra || `${labels[mode] || mode}${aiEnabled() ? " · AI on" : " · FAQ mode"}`;
    },
    renderQuick() {
      const host = document.getElementById("asstQuick");
      if (!host) return;
      const chips = [
        { label: "What is cool-down?", q: "What is cool-down and why does it matter?" },
        { label: "What should I do next?", q: "Based on my check, what should I do next? Be concrete." },
        { label: "Explain my verdict", q: "Explain my Ship/Fix/Escalate verdict in simple language." },
        { label: "How do I use this app?", q: "I’m new. How do I use StudyGuard step by step?" },
        { label: "Open Fixes", action: "fixes" },
        { label: "Open Packet", action: "reops" },
        { label: "What is ReOps?", q: "What is ReOps and when should I escalate to them?" },
      ];
      host.innerHTML = chips
        .map(
          (c, i) =>
            `<button type="button" class="asst-chip" data-qi="${i}">${escapeHtml(c.label)}</button>`
        )
        .join("");
      host.querySelectorAll("[data-qi]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const c = chips[Number(btn.dataset.qi)];
          if (c.action === "fixes") {
            if (!state.report) {
              toast("Run a study check first");
              return;
            }
            showScreen("fixes");
            this.addMessage("bot", "Opened **Fixes**. Mark items done as you work, then re-run the check.", false);
            return;
          }
          if (c.action === "reops") {
            if (!state.report) {
              toast("Run a study check first");
              return;
            }
            renderReops();
            showScreen("reops");
            this.addMessage("bot", "Opened the **ReOps packet**. You can copy or export PDF/Word from there.", false);
            return;
          }
          const input = document.getElementById("chatInput");
          if (input) input.value = c.q;
          document.getElementById("chatForm")?.requestSubmit();
        });
      });
    },
    bindUI() {
      document.getElementById("btnAsstNew")?.addEventListener("click", () => this.newChat(true));
      document.getElementById("btnAsstHistory")?.addEventListener("click", () => this.showHistory());
      document.getElementById("btnAsstHistClose")?.addEventListener("click", () => this.hideHistory());
      document.getElementById("asstMode")?.addEventListener("change", (e) => {
        this.mode = e.target.value;
        const chat = this.active();
        if (chat) {
          chat.mode = this.mode;
          this.save();
        }
        this.syncModeUI();
        this.setStatus();
      });
      document.getElementById("asstGroundReport")?.addEventListener("change", (e) => {
        this.groundReportId = e.target.value;
        const chat = this.active();
        if (chat) {
          chat.groundReportId = this.groundReportId;
          this.save();
        }
        this.setStatus("Grounded on history item");
      });
      document.getElementById("btnAsstSuggest")?.addEventListener("click", () => {
        const ideas = this.suggestQuestions();
        this.addMessage(
          "bot",
          "**Ideas you can ask**\n\n" + ideas.map((x) => `- ${x}`).join("\n"),
          false
        );
      });
      // Enter send, Shift+Enter newline
      document.getElementById("chatInput")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          document.getElementById("chatForm")?.requestSubmit();
        }
      });
    },
    suggestQuestions() {
      const r = this.resolveGroundReport();
      if (!r) {
        return [
          "What is a research panel?",
          "What does Ship / Fix / Escalate mean?",
          "How do I fill the study brief?",
          "What is consent vs cool-down?",
        ];
      }
      const fails = (r.failedChecks || []).slice(0, 3).map((c) => c.title);
      return [
        `Why did I get ${r.verdict}?`,
        fails[0] ? `How do I fix: ${fails[0]}?` : "What are my top blockers?",
        "Who should own each fix — PM, ReOps, or Legal?",
        "Should I escalate to ReOps now?",
      ];
    },
    syncModeUI() {
      const modeEl = document.getElementById("asstMode");
      if (modeEl) modeEl.value = this.mode;
      const wrap = document.getElementById("asstGroundWrap");
      const sel = document.getElementById("asstGroundReport");
      if (!wrap || !sel) return;
      const need = this.mode === "history";
      wrap.hidden = !need;
      if (need) this.fillGroundSelect();
    },
    fillGroundSelect() {
      const sel = document.getElementById("asstGroundReport");
      if (!sel) return;
      const hist = loadHistory();
      if (!hist.length) {
        sel.innerHTML = `<option value="">No research history yet</option>`;
        return;
      }
      sel.innerHTML = hist
        .map(
          (h) =>
            `<option value="${escapeHtml(String(h.id))}">${escapeHtml(h.name || "Study")} · ${escapeHtml(
              h.verdict || "?"
            )} · risk ${escapeHtml(String(h.risk ?? "—"))}</option>`
        )
        .join("");
      if (this.groundReportId) sel.value = this.groundReportId;
      else if (hist[0]) {
        this.groundReportId = String(hist[0].id);
        sel.value = this.groundReportId;
      }
    },
    resolveGroundReport() {
      const mode = document.getElementById("asstMode")?.value || this.mode;
      if (mode === "general") return null;
      if (mode === "history") {
        const id = document.getElementById("asstGroundReport")?.value || this.groundReportId;
        const item = loadHistory().find((h) => String(h.id) === String(id));
        return item?.report || null;
      }
      if (mode === "grounded") return state.report || null;
      // auto
      return state.report || null;
    },
    groundNote(report) {
      if (!report) return "";
      const fails = (report.failedChecks || [])
        .slice(0, 8)
        .map((c) => `- [${c.severity}] ${c.title}: ${c.reason}`)
        .join("\n");
      return [
        `Study: ${report.brief?.studyName || "—"}`,
        `Verdict: ${report.verdict} · Risk: ${report.riskScore} · Confidence: ${Math.round(
          (report.confidence || 0) * 100
        )}%`,
        `Goal: ${report.brief?.goal || "—"}`,
        `Role: ${report.brief?.requesterRole || "—"} · Type: ${report.brief?.studyType || "—"}`,
        "Failed checks:",
        fails || "(none)",
        "Top reasons:",
        ...(report.topReasons || []).map((x) => `- ${x}`),
      ].join("\n");
    },
    showHistory() {
      document.getElementById("asstHistoryPanel")?.removeAttribute("hidden");
      document.getElementById("asstMain")?.setAttribute("hidden", "");
      document.getElementById("btnAsstHistory")?.setAttribute("aria-expanded", "true");
      this.renderHistoryList();
    },
    hideHistory() {
      document.getElementById("asstHistoryPanel")?.setAttribute("hidden", "");
      document.getElementById("asstMain")?.removeAttribute("hidden");
      document.getElementById("btnAsstHistory")?.setAttribute("aria-expanded", "false");
    },
    renderHistoryList() {
      const host = document.getElementById("asstHistoryList");
      if (!host) return;
      if (!this.chats.length) {
        host.innerHTML = `<p class="muted sm">No chats yet.</p>`;
        return;
      }
      host.innerHTML = this.chats
        .map(
          (c) => `<div class="asst-hist-item ${c.id === this.activeId ? "active" : ""}" data-cid="${c.id}">
            <button type="button" class="asst-hist-open">
              <strong>${escapeHtml(c.title)}</strong>
              <span class="muted sm">${escapeHtml((c.createdAt || "").slice(0, 16).replace("T", " "))}</span>
            </button>
            <button type="button" class="asst-hist-del" data-del="${c.id}" title="Delete chat" aria-label="Delete">✕</button>
          </div>`
        )
        .join("");
      host.querySelectorAll(".asst-hist-open").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.closest("[data-cid]")?.dataset.cid;
          this.activeId = id;
          const chat = this.active();
          if (chat) {
            this.mode = chat.mode || "auto";
            this.groundReportId = chat.groundReportId || "";
            this.syncModeUI();
          }
          this.save();
          this.hideHistory();
          this.renderMessages();
          this.setStatus();
        });
      });
      host.querySelectorAll("[data-del]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const id = btn.dataset.del;
          this.chats = this.chats.filter((c) => c.id !== id);
          if (this.activeId === id) {
            this.activeId = this.chats[0]?.id || null;
            if (!this.activeId) this.newChat(true);
          }
          this.save();
          this.renderHistoryList();
          this.renderMessages();
        });
      });
    },
    renderMessages() {
      const log = document.getElementById("chatLog");
      if (!log) return;
      const chat = this.active();
      log.innerHTML = "";
      if (!chat || !chat.messages.length) {
        return;
      }
      chat.messages.forEach((m) => {
        this.appendBubble(m.role, m.text, m.ai, false);
      });
      log.scrollTop = log.scrollHeight;
    },
    appendBubble(role, text, isAi, scroll = true) {
      const log = document.getElementById("chatLog");
      if (!log) return;
      const d = document.createElement("div");
      d.className = "chat-bubble " + (role === "user" ? "user" : "bot");
      if (isAi) d.classList.add("ai-polished");
      if (role === "bot") {
        d.innerHTML = `<div class="md">${formatMarkdown(text)}</div>`;
      } else {
        d.textContent = text;
      }
      // action buttons inside bot messages for navigation cues
      if (role === "bot" && /fixes|packet|verdict|settings/i.test(text)) {
        const actions = document.createElement("div");
        actions.className = "chat-actions";
        [
          ["Go to Fixes", "fixes"],
          ["Go to Packet", "reops"],
          ["Go to Verdict", "verdict"],
        ].forEach(([label, scr]) => {
          if (!new RegExp(scr === "reops" ? "packet|reops" : scr, "i").test(text) && scr !== "verdict")
            return;
          if (scr === "verdict" && !/verdict/i.test(text)) return;
          if (scr === "fixes" && !/fix/i.test(text)) return;
          if (scr === "reops" && !/packet|reops/i.test(text)) return;
          const b = document.createElement("button");
          b.type = "button";
          b.className = "btn ghost sm";
          b.textContent = label;
          b.addEventListener("click", () => {
            if (scr === "reops") renderReops();
            showScreen(scr);
          });
          actions.appendChild(b);
        });
        if (actions.children.length) d.appendChild(actions);
      }
      log.appendChild(d);
      if (scroll) log.scrollTop = log.scrollHeight;
    },
    async handleSend(q) {
      q = String(q || "").trim();
      if (!q) return;
      this.addMessage("user", q, false);
      this.setStatus("Thinking…");

      const mode = document.getElementById("asstMode")?.value || "auto";
      this.mode = mode;
      const groundReport = this.resolveGroundReport();
      const ql = q.toLowerCase();

      // Local tools: navigate without AI
      if (/^(open|go to|show)\s+(fixes|fix)/i.test(q) || ql === "fixes") {
        if (state.report || groundReport) {
          if (groundReport && !state.report) {
            state.report = groundReport;
            renderReport(groundReport);
          }
          showScreen("fixes");
          this.addMessage("bot", "Opened **Fixes** for you.", false);
          this.setStatus();
          return;
        }
      }

      const faqReport = groundReport || state.report;
      const localFaq = answerLocalFaq(ql, faqReport);

      // Rich offline help when AI off
      if (!aiEnabled()) {
        const offline = localFaq || offlineHelp(q, faqReport, mode);
        this.addMessage("bot", offline, false);
        this.setStatus();
        return;
      }

      const s = settingsPayload();
      const reportForApi =
        mode === "general" ? null : groundReport || (mode === "auto" ? state.report : null);
      try {
        const env = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            apiKey: s.apiKey,
            model: s.model,
            forceModel: s.forceModel,
            question: q,
            mode,
            groundNote: this.groundNote(reportForApi),
            report: reportForApi || undefined,
            faq: reportForApi?.assistantFaq || {},
          }),
        }).then((r) => r.json());
        trackUsage(env);
        if (env.error) {
          this.addMessage("bot", localFaq || offlineHelp(q, faqReport, mode) + `\n\n_(AI error: ${env.error})_`, false);
          this.setStatus("AI error");
          return;
        }
        applyCommands(env.commands || []);
        const replyCmd = (env.commands || []).find(
          (c) => c.type === "set_ui_text" && (c.target === "assistant_reply" || c.text)
        );
        const text =
          replyCmd?.text ||
          state.uiText.assistant_reply ||
          env.reasoning_short ||
          localFaq ||
          "I couldn’t format a full answer — try rephrasing, or open **Fixes** for your blockers.";
        this.addMessage("bot", text, true);
        // clear one-shot
        delete state.uiText.assistant_reply;
      } catch {
        this.addMessage("bot", localFaq || "Chat request failed. Is the server running?", false);
      }
      this.setStatus();
    },
  };

  function offlineHelp(q, report, mode) {
    const ql = String(q).toLowerCase();
    if (/how (do|to) use|getting started|i'?m new|help me start/.test(ql)) {
      return [
        "### How to use StudyGuard",
        "1. Click **New check** and fill the study brief honestly.",
        "2. Run **Run launch check**.",
        "3. Read **Ship / Fix / Escalate** and the insights charts.",
        "4. Open **Fixes**, work blockers, re-run if needed.",
        "5. If Escalate, open **ReOps packet** and share it.",
        "",
        "Tip: use the **Demo** for a guided risky-launch walkthrough.",
      ].join("\n");
    }
    if (/what should i do|next step|i don'?t know/.test(ql)) {
      if (!report) {
        return "Start with **New check** → fill the brief → run the check. If you’re unsure about a field, ask me “what is cool-down?” (or any term).";
      }
      return [
        `Your last result: **${report.verdict}** (risk ${report.riskScore}/100).`,
        report.verdict === "SHIP"
          ? "You’re clear to launch with normal care. Seed-test invites if possible."
          : report.verdict === "ESCALATE"
            ? "Don’t send invites yet. Open **Fixes** for Critical items, then share the **ReOps packet**."
            : "Open **Fixes**, clear High items first, then re-run the check.",
        "",
        "Turn on **AI** in Settings for longer free-form coaching.",
      ].join("\n");
    }
    if (mode === "general" || !report) {
      return "I can explain research-ops terms offline (cool-down, consent, panel, ReOps, incentive…). Enable **AI** in Settings for richer answers. Or run a check and switch mode to **Grounded**.";
    }
    return `You’re in **${report.verdict}** with risk **${report.riskScore}**. Ask about a specific fail title, or enable AI for a full plan.`;
  }

  /** Lightweight markdown → safe HTML for assistant bubbles */
  function formatMarkdown(src) {
    let s = escapeHtml(String(src ?? ""));
    // code blocks
    s = s.replace(/```([\s\S]*?)```/g, "<pre class='md-pre'><code>$1</code></pre>");
    // headings
    s = s.replace(/^### (.+)$/gm, "<h4 class='md-h'>$1</h4>");
    s = s.replace(/^## (.+)$/gm, "<h3 class='md-h'>$1</h3>");
    // bold / italic / code
    s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    s = s.replace(/`([^`]+)`/g, "<code class='md-code'>$1</code>");
    // lists
    s = s.replace(/(?:^|\n)- (.+)(?=\n|$)/g, "\n<li>$1</li>");
    s = s.replace(/(?:^|\n)\d+\. (.+)(?=\n|$)/g, "\n<li>$1</li>");
    s = s.replace(/(<li>[\s\S]*?<\/li>)/g, (m) => `<ul class="md-ul">${m}</ul>`);
    s = s.replace(/<\/ul>\s*<ul class="md-ul">/g, "");
    // paragraphs
    s = s
      .split(/\n{2,}/)
      .map((block) => {
        if (block.startsWith("<h") || block.startsWith("<ul") || block.startsWith("<pre")) return block;
        return `<p>${block.replace(/\n/g, "<br/>")}</p>`;
      })
      .join("");
    return s;
  }

  function openAssistant() {
    const el = document.getElementById("assistant");
    if (!el) return;
    el.classList.add("is-open");
    el.hidden = false;
    el.removeAttribute("hidden");
    el.setAttribute("aria-hidden", "false");
    if (!Asst.chats.length) Asst.init();
    else {
      Asst.renderQuick();
      Asst.syncModeUI();
      Asst.renderMessages();
      Asst.setStatus();
      if (!Asst.active()?.messages?.length) Asst.pushWelcome();
    }
    document.getElementById("chatInput")?.focus();
  }

  function closeAssistant() {
    const el = document.getElementById("assistant");
    if (!el) return;
    el.classList.remove("is-open");
    el.hidden = true;
    el.setAttribute("hidden", "");
    el.setAttribute("aria-hidden", "true");
    Asst.hideHistory();
  }

  // legacy alias used elsewhere
  function appendChat(role, text, ai) {
    Asst.addMessage(role, text, ai);
  }

  function formToBrief(form) {
    const fd = new FormData(form);
    const num = (k) => {
      const v = fd.get(k);
      if (v === null || v === "") return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };
    const reachable = num("reachableN");
    return {
      studyName: String(fd.get("studyName") || "").trim(),
      goal: String(fd.get("goal") || "").trim(),
      studyType: String(fd.get("studyType") || "interview"),
      deadlinePressure: String(fd.get("deadlinePressure") || "none"),
      audienceDefinition: String(fd.get("audienceDefinition") || "").trim(),
      segmentSource: String(fd.get("segmentSource") || "existing_panel"),
      reachableN: reachable === undefined ? null : reachable,
      criteriaCount: num("criteriaCount") ?? 0,
      coolDown: String(fd.get("coolDown") || "not_sure"),
      recentContact: String(fd.get("recentContact") || "unknown"),
      optOutClear: form.elements.optOutClear?.checked === true,
      consentReady: String(fd.get("consentReady") || "not_sure"),
      piiOrRecording: form.elements.piiOrRecording?.checked === true,
      incentiveType: String(fd.get("incentiveType") || "none"),
      incentiveAmount: num("incentiveAmount") ?? 0,
      sessionMinutes: num("sessionMinutes") ?? 0,
      requesterRole: String(fd.get("requesterRole") || "other"),
      reopsNotified: form.elements.reopsNotified?.checked === true,
      hasTraining: String(fd.get("hasTraining") || "not_sure"),
      aiOnPiiData: String(fd.get("aiOnPiiData") || "no"),
      targetCompletes: num("targetCompletes") ?? 0,
      screenerPlanned: form.elements.screenerPlanned?.checked === true,
      noShowBuffer: form.elements.noShowBuffer?.checked === true,
    };
  }

  function fillForm(brief) {
    const form = $("#briefForm");
    if (!form || !brief) return;
    const set = (name, val) => {
      const el = form.elements[name];
      if (!el) return;
      if (el.type === "checkbox") el.checked = !!val;
      else el.value = val ?? "";
    };
    Object.keys(brief).forEach((k) => {
      if (k === "reachableN") set(k, brief.reachableN == null ? "" : brief.reachableN);
      else set(k, brief[k]);
    });
    updateBriefProgress();
  }

  function updateBriefProgress() {
    const form = $("#briefForm");
    if (!form) return;
    const required = ["studyName", "goal", "audienceDefinition"];
    let filled = 0;
    required.forEach((n) => {
      if (String(form.elements[n]?.value || "").trim()) filled++;
    });
    const pct = 20 + Math.round((filled / required.length) * 60) + (form.elements.coolDown?.value === "yes" ? 10 : 0) + (form.elements.consentReady?.value === "yes" ? 10 : 0);
    $("#briefProgress").style.width = Math.min(100, pct) + "%";
  }

  async function analyze(brief) {
    showScreen("analyzing");
    state.annotations = {};
    state.uiText = {};
    const list = $("#thinkList");
    list.innerHTML = "";
    const steps = [
      "Reading study brief",
      "Checking audience",
      "Contact rules",
      "Consent & legal",
      "Incentive & sample",
      "Governance",
      "Scoring risk",
      "Deciding verdict",
    ];
    steps.forEach((s, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="dot"></span><span>${s}</span>`;
      if (i === 0) li.classList.add("active");
      list.appendChild(li);
    });

    const playSteps = async () => {
      const items = $$("#thinkList li");
      for (let i = 0; i < items.length; i++) {
        items.forEach((el, j) => {
          el.classList.toggle("active", j === i);
          el.classList.toggle("done", j < i);
        });
        await sleep(i === items.length - 1 ? 200 : 320);
      }
      items.forEach((el) => {
        el.classList.remove("active");
        el.classList.add("done");
      });
    };

    const [res] = await Promise.all([
      fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(brief),
      }).then((r) => {
        if (!r.ok) throw new Error("analyze failed");
        return r.json();
      }),
      playSteps(),
    ]);

    state.report = res;
    state.fixedLocal = {};
    state.fixFilterSev = "all";
    state.fixFilterCat = "all";
    pushHistory(res);
    renderReport(res);
    showScreen("verdict");

    if (aiEnabled()) {
      runAgentJobs(["A1", "A2"]).catch(() => toast("AI paused — showing system text"));
    }
  }

  function pushHistory(report) {
    const h = loadHistory();
    h.unshift({
      id: Date.now(),
      at: report.analyzedAt,
      verdict: report.verdict,
      risk: report.riskScore,
      name: report.brief?.studyName || "Study",
      report,
    });
    saveHistory(h.slice(0, 20));
  }

  function renderReport(r) {
    const v = (r.verdict || "").toLowerCase();
    const tile = $("#verdictTile");
    tile.classList.remove("ship", "fix", "escalate");
    tile.classList.add(v === "ship" ? "ship" : v === "escalate" ? "escalate" : "fix");
    $("#verdictWord").textContent = r.verdict || "—";
    $("#verdictEyebrow").textContent = r.verdict === "SHIP" ? "Ready to launch" : r.verdict === "ESCALATE" ? "Needs ReOps" : "Fix before launch";
    $("#verdictBlurb").textContent = state.uiText.verdict_blurb || defaultBlurb(r);
    $("#verdictBlurb").classList.toggle("ai-polished", !!state.uiText.verdict_blurb);

    const chips = $("#reasonChips");
    chips.innerHTML = "";
    (r.topReasons || []).forEach((t) => {
      const d = document.createElement("div");
      d.className = "chip";
      d.textContent = t;
      chips.appendChild(d);
    });

    const score = r.riskScore || 0;
    const confPct = r.confidence != null ? Math.round(r.confidence * 100) : 0;
    state.motionToken += 1;
    const tok = state.motionToken;

    // Risk number: easeOutExpo count-up (real score)
    const riskEl = $("#riskScore");
    if (riskEl) {
      Motion.animate({
        from: 0,
        to: score,
        duration: 1100,
        ease: "expo",
        onUpdate: (v) => {
          if (tok !== state.motionToken) return;
          riskEl.textContent = String(Math.round(v));
        },
      });
    }
    $("#confidence").textContent = r.confidence != null ? confPct + "%" : "—";
    const confFill = $("#confBarFill");
    if (confFill) {
      confFill.style.width = "0%";
      Motion.animate({
        from: 0,
        to: confPct,
        duration: 1000,
        ease: "cubic",
        onUpdate: (v) => {
          if (tok !== state.motionToken) return;
          confFill.style.width = v + "%";
        },
      });
    }
    // Risk ring: dashoffset via same easing (circumference maps score→progress)
    const circ = 2 * Math.PI * 52;
    const arc = $("#riskArc");
    if (arc) {
      arc.style.strokeDasharray = String(circ);
      arc.style.strokeDashoffset = String(circ);
      arc.style.stroke = score >= 60 ? "var(--escalate)" : score > 25 ? "var(--fix)" : "var(--ship)";
      Motion.animate({
        from: 0,
        to: Math.min(100, score) / 100,
        duration: 1200,
        ease: "expo",
        onUpdate: (p) => {
          if (tok !== state.motionToken) return;
          arc.style.strokeDashoffset = String(circ * (1 - p));
        },
      });
    }

    const imp = r.impact || {};
    const passed = imp.checksPassed ?? 0;
    const failed = imp.checksFailed ?? 0;
    const total = passed + failed || 1;
    $("#impactList").innerHTML = `
      <li><span>Checks passed</span><strong>${passed}</strong></li>
      <li><span>Checks failed</span><strong>${failed}</strong></li>
      <li class="stat-bar-row"><span>Pass rate</span>
        <div class="mini-bar"><i style="width:${Math.round((passed / total) * 100)}%"></i></div>
        <strong>${Math.round((passed / total) * 100)}%</strong></li>
      <li><span>Est. ReOps mins if SHIP</span><strong>${imp.estReopsMinutesIfShip ?? "—"}</strong></li>
      <li><span>Incentive at risk (est.)</span><strong>$${Number(imp.estIncentiveAtRiskUsd || 0).toFixed(0)}</strong></li>
      <li><span></span><strong style="font-family:var(--font);font-size:0.75rem;color:var(--text-2)">${imp.label || "estimates"}</strong></li>
    `;

    $("#fixIntro").textContent = state.uiText.fix_intro || "Mark items done locally as you work — re-run the check to update the official verdict.";
    $("#fixIntro").classList.toggle("ai-polished", !!state.uiText.fix_intro);

    renderInsightCharts(r);
    renderDeepAssistPanels();
    buildFixFilters(r);
    renderChecks();
    renderReops();
    // stagger reveal
    $$("#verdictBento .reveal").forEach((el, i) => {
      el.classList.remove("in");
      setTimeout(() => el.classList.add("in"), 40 + i * 55);
    });
  }

  function severityBreakdown(checks) {
    const sevs = { Critical: 0, High: 0, Medium: 0, Low: 0 };
    (checks || []).forEach((c) => {
      if (!c.pass && sevs[c.severity] != null) sevs[c.severity] += c.weight || 1;
    });
    return sevs;
  }

  function categoryBreakdown(checks) {
    const map = {};
    (checks || []).forEach((c) => {
      if (c.pass) return;
      const k = c.category || "other";
      map[k] = (map[k] || 0) + (c.weight || 1);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }

  function renderInsightCharts(r) {
    const failed = (r.checks || []).filter((c) => !c.pass);
    const sevs = severityBreakdown(r.checks);
    const totalW = Object.values(sevs).reduce((a, b) => a + b, 0) || 1;
    const colors = {
      Critical: "var(--escalate)",
      High: "var(--fix)",
      Medium: "var(--warm)",
      Low: "var(--text-2)",
    };
    const stack = $("#sevStack");
    const legend = $("#sevLegend");
    if (stack) {
      stack.innerHTML = "";
      ["Critical", "High", "Medium", "Low"].forEach((s, i) => {
        const pct = (sevs[s] / totalW) * 100;
        if (pct <= 0) return;
        const seg = document.createElement("div");
        seg.className = "sev-seg";
        seg.style.flex = String(Math.max(pct, 2));
        seg.style.background = colors[s];
        seg.style.animationDelay = i * 80 + "ms";
        seg.title = `${s}: ${sevs[s].toFixed(0)} weight (${Math.round(pct)}%)`;
        stack.appendChild(seg);
      });
      if (!stack.children.length) {
        stack.innerHTML = `<div class="sev-seg sev-empty" title="No fails">All clear</div>`;
      }
    }
    if (legend) {
      legend.innerHTML = ["Critical", "High", "Medium", "Low"]
        .map(
          (s) =>
            `<span class="leg"><i style="background:${colors[s]}"></i>${s} <b class="mono">${sevs[s] ? Math.round(sevs[s]) : 0}</b></span>`
        )
        .join("");
    }

    const cats = categoryBreakdown(r.checks);
    const catHost = $("#catBars");
    if (catHost) {
      const max = cats[0]?.[1] || 1;
      if (!cats.length) {
        catHost.innerHTML = `<p class="muted sm">No failed areas — launch looks clean.</p>`;
      } else {
        catHost.innerHTML = cats
          .map(([name, w], i) => {
            const pct = Math.round((w / max) * 100);
            return `<div class="cat-row" style="--d:${i * 60}ms">
              <span class="cat-name">${escapeHtml(name)}</span>
              <div class="cat-track"><i data-target="${pct}" style="width:0%"></i></div>
              <span class="mono cat-val" data-cat-val>${Math.round(w)}</span>
            </div>`;
          })
          .join("");
      }
    }

    const insights = buildInsights(r, sevs, cats, failed);
    state.lastInsightsLines = insights;
    state.lastInsightsText = buildInsightsText(r, insights).join("\n");
    const il = $("#insightList");
    if (il) {
      il.innerHTML = insights
        .map((x, i) => {
          const jump = x.cat
            ? ` data-jump-cat="${escapeHtml(x.cat)}"`
            : x.tag === "Critical"
              ? ` data-jump-sev="Critical"`
              : "";
          return `<li class="insight-item" style="animation-delay:${i * 70}ms"${jump} tabindex="0" role="button">
            <span class="insight-tag">${escapeHtml(x.tag)}</span>
            <span>${escapeHtml(x.text)}</span>
            ${jump ? `<span class="insight-go muted sm">Open fixes →</span>` : ""}
          </li>`;
        })
        .join("");
      il.querySelectorAll("[data-jump-cat], [data-jump-sev]").forEach((el) => {
        const go = () => {
          if (el.dataset.jumpCat) state.fixFilterCat = el.dataset.jumpCat;
          if (el.dataset.jumpSev) state.fixFilterSev = el.dataset.jumpSev;
          showScreen("fixes");
          buildFixFilters(r);
          renderChecks();
        };
        el.addEventListener("click", go);
        el.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            go();
          }
        });
      });
    }
    // Animate category bars with cubic ease (width 0→target) — encodes relative risk weight
    const catHost2 = $("#catBars");
    if (catHost2) {
      catHost2.querySelectorAll(".cat-track i").forEach((el, i) => {
        const target = parseFloat(el.getAttribute("data-target")) || 0;
        el.style.width = "0%";
        setTimeout(() => {
          Motion.animate({
            from: 0,
            to: target,
            duration: 900 + i * 80,
            ease: "cubic",
            onUpdate: (v) => {
              el.style.width = v + "%";
            },
          });
        }, 40 + i * 50);
      });
    }
  }

  function buildInsights(r, sevs, cats, failed) {
    const out = [];
    const v = r.verdict;
    if (v === "SHIP") {
      out.push({ tag: "Ready", text: "No critical launch blockers. Proceed with normal care and a quick seed test of invites." });
    } else if (v === "ESCALATE") {
      out.push({ tag: "Stop", text: "Do not send invites yet. Share the ReOps packet and clear Critical items first." });
    } else {
      out.push({ tag: "Repair", text: "Launch is close but not safe. Work High items, then re-run the check." });
    }
    if (sevs.Critical > 0) {
      out.push({ tag: "Critical", text: `Critical weight ${Math.round(sevs.Critical)} — usually consent or cool-down. These block Ship by design.` });
    }
    if (cats[0]) {
      out.push({
        tag: "Focus",
        cat: cats[0][0],
        text: `Weakest area: “${cats[0][0]}” (weight ${Math.round(cats[0][1])}). Fix this category first for the biggest risk drop.`,
      });
    }
    const legal = failed.filter((c) => c.category === "legal" || c.category === "trust");
    if (legal.length) {
      out.push({
        tag: "Trust",
        cat: legal[0].category,
        text: `${legal.length} legal/trust issue(s). Involve Legal before any recording or AI on participant data.`,
      });
    }
    const panel = failed.filter((c) => c.category === "panel");
    if (panel.length) {
      out.push({
        tag: "Panel",
        cat: "panel",
        text: `${panel.length} panel-safety issue(s). Over-contact now costs response rates later.`,
      });
    }
    if (r.impact?.estIncentiveAtRiskUsd > 0) {
      out.push({
        tag: "Budget",
        text: `~$${Math.round(r.impact.estIncentiveAtRiskUsd)} incentive at risk if you launch with current panel/budget fails.`,
      });
    }
    if (out.length < 3) {
      out.push({ tag: "Next", text: "Open Fixes, mark items done as you work, then re-run for an updated verdict." });
    }
    return out.slice(0, 5);
  }

  function buildFixFilters(r) {
    const sevs = ["all", "Critical", "High", "Medium", "Low"];
    const sevHost = $("#sevFilters");
    if (sevHost) {
      sevHost.innerHTML = sevs
        .map(
          (s) =>
            `<button type="button" class="chip-btn ${state.fixFilterSev === s ? "active" : ""}" data-sev="${s}">${s === "all" ? "All severity" : s}</button>`
        )
        .join("");
      sevHost.querySelectorAll("[data-sev]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.fixFilterSev = btn.dataset.sev;
          buildFixFilters(r);
          renderChecks();
        });
      });
    }
    const cats = ["all", ...new Set((r.checks || []).map((c) => c.category).filter(Boolean))];
    const catHost = $("#catFilters");
    if (catHost) {
      catHost.innerHTML = cats
        .map(
          (c) =>
            `<button type="button" class="chip-btn ${state.fixFilterCat === c ? "active" : ""}" data-cat="${c}">${c === "all" ? "All areas" : c}</button>`
        )
        .join("");
      catHost.querySelectorAll("[data-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.fixFilterCat = btn.dataset.cat;
          buildFixFilters(r);
          renderChecks();
        });
      });
    }
    const owners = ["all", ...new Set((r.failedChecks || []).map((c) => c.ownerHint).filter(Boolean))];
    const ownHost = $("#ownerFilters");
    if (ownHost) {
      ownHost.innerHTML = owners
        .map(
          (o) =>
            `<button type="button" class="chip-btn ${state.fixFilterOwner === o ? "active" : ""}" data-owner="${o}">${o === "all" ? "All owners" : o}</button>`
        )
        .join("");
      ownHost.querySelectorAll("[data-owner]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.fixFilterOwner = btn.dataset.owner;
          buildFixFilters(r);
          renderChecks();
        });
      });
    }
    const sortBtn = $("#btnSortWeight");
    if (sortBtn) {
      sortBtn.classList.toggle("active", state.sortByWeight);
      sortBtn.setAttribute("aria-pressed", state.sortByWeight ? "true" : "false");
    }
  }

  function updateFixProgress(failedCount) {
    const ids = Object.keys(state.fixedLocal).filter((id) => state.fixedLocal[id]);
    // only count fails present in current report
    const failIds = new Set((state.report?.failedChecks || []).map((c) => c.id));
    const done = ids.filter((id) => failIds.has(id)).length;
    const total = failedCount || failIds.size || 0;
    const label = $("#fixProgressLabel");
    const fill = $("#fixProgressFill");
    if (label) label.textContent = `${done} / ${total}`;
    if (fill) fill.style.width = total ? Math.round((done / total) * 100) + "%" : "0%";
  }

  function defaultBlurb(r) {
    if (r.verdict === "SHIP") return "System rules found no critical blockers. Launch with normal care — cool-down and consent look ready.";
    if (r.verdict === "ESCALATE") return "Hard blockers or high risk mean ReOps should see this before anyone hits send. Use the packet below.";
    return "There are fixable issues between you and a clean launch. Work the checklist, then re-run the check.";
  }

  function renderChecks() {
    const r = state.report;
    if (!r) return;
    const list = $("#checkList");
    list.innerHTML = "";
    let checks = state.showAllChecks ? [...(r.checks || [])] : [...(r.failedChecks || [])];
    if (!checks.length && state.showAllChecks) checks = [...(r.checks || [])];

    if (state.fixFilterSev !== "all") {
      checks = checks.filter((c) => c.pass || c.severity === state.fixFilterSev);
    }
    if (state.fixFilterCat !== "all") {
      checks = checks.filter((c) => c.category === state.fixFilterCat);
    }

    if (state.fixFilterOwner !== "all") {
      checks = checks.filter((c) => (c.ownerHint || "") === state.fixFilterOwner);
    }

    if (state.sortByWeight) {
      checks.sort((a, b) => (b.weight || 0) - (a.weight || 0));
    } else if (state.uiText.priority_ids?.length) {
      const order = state.uiText.priority_ids;
      checks.sort((a, b) => {
        const ia = order.indexOf(a.id);
        const ib = order.indexOf(b.id);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
    }

    const failTotal = (r.failedChecks || []).length;
    updateFixProgress(failTotal);

    if (!checks.length) {
      list.innerHTML = `<div class="glass empty-state"><div class="lamp">✦</div><p>No checks match this filter — try All severity / All areas.</p></div>`;
      return;
    }

    checks.forEach((c, idx) => {
      const card = document.createElement("article");
      const done = !!state.fixedLocal[c.id];
      card.className = `glass check-card ${c.pass ? "pass" : c.severity} ${done ? "is-done" : ""} reveal-card`;
      card.style.animationDelay = idx * 40 + "ms";
      const ann = state.annotations[c.id];
      const open = state.expandAll ? "open" : idx < 3 ? "open" : "";
      card.innerHTML = `
        <div class="check-head">
          ${
            c.pass
              ? ""
              : `<label class="fix-done" title="Mark done locally"><input type="checkbox" data-fix-id="${escapeHtml(c.id)}" ${done ? "checked" : ""}/> <span>Done</span></label>`
          }
          <span class="sev ${c.severity}">${c.pass ? "Pass" : c.severity}</span>
          <h3>${escapeHtml(c.title)}</h3>
          <button type="button" class="icon-only check-toggle" aria-label="Expand" data-toggle>${state.expandAll || idx < 3 ? "−" : "+"}</button>
        </div>
        <div class="check-body ${open}">
          <p>${escapeHtml(c.reason)}</p>
          ${c.pass ? "" : `<p class="fix"><strong>Fix:</strong> ${escapeHtml(c.fix)}</p>`}
          <div class="check-meta">
            <span class="pill-mini">${escapeHtml(c.category)}</span>
            <span>Owner: ${escapeHtml(c.ownerHint || "—")}</span>
            <span>Effort: ${escapeHtml(c.effort || "—")}</span>
            ${!c.pass ? `<span class="mono">w${Math.round(c.weight || 0)}</span>` : ""}
          </div>
          ${
            ann
              ? `<div class="ai-annotate"><span class="badge ai">AI</span> ${escapeHtml(ann.plain_why || "")}${
                  ann.fix_steps?.length
                    ? "<ul>" + ann.fix_steps.map((s) => "<li>" + escapeHtml(s) + "</li>").join("") + "</ul>"
                    : ""
                }</div>`
              : ""
          }
        </div>
      `;
      card.querySelector("[data-toggle]")?.addEventListener("click", () => {
        const body = card.querySelector(".check-body");
        const btn = card.querySelector("[data-toggle]");
        const isOpen = body.classList.toggle("open");
        if (btn) btn.textContent = isOpen ? "−" : "+";
      });
      card.querySelector("[data-fix-id]")?.addEventListener("change", (e) => {
        state.fixedLocal[c.id] = e.target.checked;
        card.classList.toggle("is-done", e.target.checked);
        updateFixProgress(failTotal);
      });
      list.appendChild(card);
    });
  }

  function renderReops() {
    const r = state.report;
    if (!r) return;
    const custom = state.uiText.reops_body;
    const text =
      state.reopsTab === "md"
        ? custom && state.reopsTab === "md"
          ? custom
          : r.reopsBrief?.markdown || ""
        : custom || r.reopsBrief?.slack || "";
    // prefer custom for slack when polish ran
    if (state.reopsTab === "slack") {
      $("#reopsOut").textContent = state.uiText.reops_body || r.reopsBrief?.slack || "";
    } else {
      $("#reopsOut").textContent = r.reopsBrief?.markdown || "";
    }
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  /** Offline / no-AI answers — real product FAQ, no marketing fluff */
  function answerLocalFaq(ql, report) {
    const faq = report?.assistantFaq || {};
    if (ql.includes("cool") || ql.includes("cooldown") || ql.includes("cool-down")) {
      return faq.why_cooldown || "Cool-down limits how often the same people get research invites. Skipping it tanks response rates and damages panel trust. If cool-down is “no”, StudyGuard marks a Critical fail and usually Escalates.";
    }
    if (ql.includes("consent")) {
      return faq.why_consent || "Consent must be ready before sessions, recordings, or collecting personal data. Without it, the verdict is Escalate.";
    }
    if (ql.includes("ship")) {
      return faq.why_verdict_ship || "Ship means no Critical fails, low risk score, consent ready, and cool-down not violated. You can launch with normal care.";
    }
    if (ql.includes("fix")) {
      return faq.why_verdict_fix || "Fix means there are Medium or High issues to correct before send. Work the checklist, then re-run the check.";
    }
    if (ql.includes("escalate")) {
      return faq.why_verdict_escalate || "Escalate means Critical blockers, very high risk, or a self-serve pattern that needs ReOps before launch.";
    }
    if (ql.includes("risk") || ql.includes("score")) {
      return faq.how_risk_score || "Risk is the sum of weights on failed checks (Critical 35, High 18, Medium 10, Low 4), capped at 100. Same inputs always produce the same score.";
    }
    if (ql.includes("incentive") || ql.includes("pay") || ql.includes("gift")) {
      return faq.why_incentive || "Incentive guidance is a rule-of-thumb by session length. Unfair or zero pay for long sessions hurts show rates.";
    }
    if (ql.includes("what is") || ql.includes("studyguard") || ql.includes("what does")) {
      return faq.what_is_studyguard || "StudyGuard is a study launch gate. It scores your brief with fixed rules and returns Ship, Fix, or Escalate so self-serve research does not burn panels.";
    }
    if (ql.includes("ai")) {
      return faq.ai_role || "Optional AI only rewrites wording or explains. It never changes the verdict, risk score, or pass/fail on checks.";
    }
    if (report?.verdict) {
      return (
        "Your last check: " +
        report.verdict +
        " · risk " +
        report.riskScore +
        "/100 · " +
        (report.impact?.checksFailed ?? 0) +
        " failed checks. Open Fixes for the full list, or ask about cool-down, consent, or risk."
      );
    }
    return null;
  }

  async function runAgentJobs(jobs) {
    const r = state.report;
    if (!r || !aiEnabled()) return { ok: false, summary: null, error: "AI off" };
    const s = settingsPayload();
    let lastError = "";
    let applied = { blurbs: 0, annotations: 0, priority: false, deepPlan: false, reops: false };
    for (const job of jobs) {
      const body = {
        apiKey: s.apiKey,
        model: s.model,
        forceModel: s.forceModel,
        job,
        report: r,
        studyId: "local-" + (r.analyzedAt || ""),
      };
      try {
        const res = await fetch("/api/ai/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const env = await res.json();
        trackUsage(env);
        if (env.error) {
          lastError = env.error;
          toast("AI: " + env.error);
          continue;
        }
        const part = applyCommands(env.commands || []);
        applied.blurbs += part.blurbs;
        applied.annotations += part.annotations;
        applied.priority = applied.priority || part.priority;
        applied.deepPlan = applied.deepPlan || part.deepPlan;
        applied.reops = applied.reops || part.reops;
      } catch (e) {
        lastError = "request failed";
        toast("AI request failed");
      }
    }
    renderReport(state.report);
    return { ok: !lastError || applied.deepPlan || applied.annotations > 0 || applied.blurbs > 0, applied, error: lastError };
  }

  function applyCommands(commands) {
    const tally = { blurbs: 0, annotations: 0, priority: false, deepPlan: false, reops: false };
    (commands || []).forEach((c) => {
      switch (c.type) {
        case "set_ui_text":
          if (c.target && c.text) {
            state.uiText[c.target] = c.text;
            if (c.target === "assistant_reply") appendChat("bot", c.text, true);
            if (c.target === "deep_plan") tally.deepPlan = true;
            if (c.target === "verdict_blurb" || c.target === "fix_intro") tally.blurbs++;
            // Also treat a long verdict_blurb as deep plan if deep_plan missing
            if (c.target === "verdict_blurb" && c.text.length > 120 && !state.uiText.deep_plan) {
              state.uiText.deep_plan = c.text;
              tally.deepPlan = true;
            }
          }
          break;
        case "annotate_check":
          if (c.check_id) {
            state.annotations[c.check_id] = {
              plain_why: c.plain_why,
              fix_steps: c.fix_steps || [],
            };
            tally.annotations++;
          }
          break;
        case "build_reops_message":
          if (c.body) {
            state.uiText.reops_body = c.body;
            if (c.subject) state.uiText.reops_subject = c.subject;
            tally.reops = true;
          }
          break;
        case "suggest_priority_order":
          if (c.check_ids) {
            state.uiText.priority_ids = c.check_ids;
            tally.priority = true;
          }
          break;
        case "ui_hint":
          if (c.hint === "show_toast" && c.toast) toast(c.toast);
          if (c.hint === "open_fixes") showScreen("fixes");
          if (c.hint === "scroll_brief") showScreen("reops");
          break;
        case "ask_user":
          if (c.question) appendChat("bot", c.question + (c.options?.length ? "\n• " + c.options.join("\n• ") : ""), true);
          break;
        case "set_field_suggestion":
          if (c.suggestion) toast((c.field || "Field") + ": " + c.suggestion);
          break;
        case "noop":
        default:
          break;
      }
    });
    return tally;
  }

  function renderDeepAssistPanels() {
    const plan = state.uiText.deep_plan || "";
    const panel = document.getElementById("deepAssistPanel");
    const body = document.getElementById("deepAssistBody");
    const banner = document.getElementById("deepAssistBanner");
    const annCount = Object.keys(state.annotations || {}).length;

    if (panel && body) {
      if (plan) {
        panel.hidden = false;
        body.textContent = plan;
      } else {
        panel.hidden = true;
        body.textContent = "";
      }
    }
    if (banner) {
      banner.hidden = !(plan || annCount > 0);
    }
  }

  function appendChat(role, text, ai) {
    const log = $("#chatLog");
    const d = document.createElement("div");
    d.className = "chat-bubble " + (role === "user" ? "user" : "bot");
    if (ai) d.classList.add("ai-polished");
    d.textContent = text;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
  }

  function loadHistory() {
    try {
      return JSON.parse(localStorage.getItem(LS.history) || "[]");
    } catch {
      return [];
    }
  }

  function saveHistory(h) {
    localStorage.setItem(LS.history, JSON.stringify(h));
  }

  function updateHistoryDeleteBtn() {
    const n = $$("#historyList .hist-check:checked").length;
    const btn = document.getElementById("btnHistoryDelete");
    if (!btn) return;
    btn.disabled = n === 0;
    btn.textContent = n ? `Delete selected (${n})` : "Delete selected";
  }

  function renderHistory() {
    const h = loadHistory();
    const host = $("#historyList");
    const toolbar = document.getElementById("historyToolbar");
    const selectAll = document.getElementById("historySelectAll");
    if (selectAll) selectAll.checked = false;

    if (!h.length) {
      host.innerHTML = `<div class="glass empty-state"><div class="lamp">✦</div><p>No checks yet. Run a study brief.</p></div>`;
      if (toolbar) toolbar.style.display = "none";
      updateHistoryDeleteBtn();
      return;
    }
    if (toolbar) toolbar.style.display = "";
    host.innerHTML = "";
    h.forEach((item) => {
      const row = document.createElement("div");
      row.className = "glass history-item history-row";
      row.dataset.id = String(item.id);
      row.innerHTML = `
        <label class="hist-pick" title="Select to delete">
          <input type="checkbox" class="hist-check" data-id="${escapeHtml(String(item.id))}" />
        </label>
        <button type="button" class="history-open">
          <div class="history-meta">
            <strong>${escapeHtml(item.name)}</strong>
            <div class="muted sm">${escapeHtml(item.at || "")}</div>
          </div>
          <div class="history-verdict">
            <div class="v ${escapeHtml(item.verdict || "")}">${escapeHtml(item.verdict || "—")}</div>
            <div class="mono muted sm">risk ${escapeHtml(String(item.risk ?? "—"))}</div>
          </div>
        </button>`;
      row.querySelector(".hist-check")?.addEventListener("click", (e) => e.stopPropagation());
      row.querySelector(".hist-check")?.addEventListener("change", updateHistoryDeleteBtn);
      row.querySelector(".history-open")?.addEventListener("click", () => {
        if (!item.report) {
          toast("This history entry has no report data");
          return;
        }
        state.report = item.report;
        state.annotations = {};
        state.uiText = {};
        renderReport(item.report);
        showScreen("verdict");
      });
      host.appendChild(row);
    });
    updateHistoryDeleteBtn();
  }

  function deleteSelectedHistory() {
    const ids = new Set(
      $$("#historyList .hist-check:checked").map((c) => String(c.dataset.id))
    );
    if (!ids.size) {
      toast("Select at least one item");
      return;
    }
    if (!confirm(`Delete ${ids.size} history item(s)? This cannot be undone.`)) return;
    const next = loadHistory().filter((item) => !ids.has(String(item.id)));
    saveHistory(next);
    renderHistory();
    toast(ids.size === 1 ? "Deleted 1 item" : `Deleted ${ids.size} items`);
  }

  function clearAllHistory() {
    const h = loadHistory();
    if (!h.length) {
      toast("History is already empty");
      return;
    }
    if (!confirm(`Clear all ${h.length} history items? This cannot be undone.`)) return;
    saveHistory([]);
    renderHistory();
    toast("History cleared");
  }

  function renderUsage() {
    const u = loadUsage();
    const models = u.byModel || {};
    const lines = Object.keys(models)
      .map((k) => `<li><span>${escapeHtml(k)}</span><strong>${models[k]}</strong></li>`)
      .join("");
    $("#usageCard").innerHTML = `
      <ul class="stat-list">
        <li><span>Calls</span><strong>${u.calls || 0}</strong></li>
        <li><span>Prompt tokens</span><strong>${u.promptTokens || 0}</strong></li>
        <li><span>Output tokens</span><strong>${u.outputTokens || 0}</strong></li>
        <li><span>Total tokens</span><strong>${u.totalTokens || 0}</strong></li>
        <li><span>Errors</span><strong>${u.errors || 0}</strong></li>
        <li><span>Last used</span><strong style="font-family:var(--font);font-size:0.8rem">${escapeHtml(u.lastUsed || "—")}</strong></li>
      </ul>
      ${lines ? `<h3 style="margin:1rem 0 0.5rem;font-size:0.9rem">By model</h3><ul class="stat-list">${lines}</ul>` : ""}
      ${u.lastError ? `<p class="muted sm" style="margin-top:0.75rem">Last error: ${escapeHtml(u.lastError)}</p>` : ""}
    `;
  }

  async function loadModels() {
    try {
      const m = await fetch("/api/models").then((r) => r.json());
      state.models = m || [];
      const sel = $("#setModel");
      sel.innerHTML = "";
      state.models.forEach((mod) => {
        const o = document.createElement("option");
        o.value = mod.id;
        o.textContent = mod.label + (mod.note ? " — " + mod.note : "");
        sel.appendChild(o);
      });
      let saved = localStorage.getItem(LS.model) || "";
      // Migrate retired / new-user-blocked models
      if (
        saved === "gemini-2.5-flash-lite" ||
        saved === "gemini-2.0-flash-lite" ||
        saved === "gemini-2.0-flash" ||
        saved === "gemini-1.5-flash"
      ) {
        saved = "gemini-3.1-flash-lite";
        localStorage.setItem(LS.model, saved);
      }
      if (saved && [...sel.options].some((o) => o.value === saved)) sel.value = saved;
      else if (state.models[0]) {
        sel.value = state.models[0].id;
        localStorage.setItem(LS.model, state.models[0].id);
      }
    } catch {
      /* ignore */
    }
  }

  function syncSettingsUI() {
    $("#setKey").value = localStorage.getItem(LS.key) || "";
    $("#setAI").checked = localStorage.getItem(LS.ai) === "1";
    $("#setForceModel").checked = localStorage.getItem(LS.force) === "1";
    $("#setFocusMode").checked = localStorage.getItem(LS.focus) === "1";
    $("#setLight").checked = localStorage.getItem(LS.theme) === "light";
    applyTheme();
    $("#aiPill").textContent = aiEnabled() ? "AI on" : "AI off";
    $("#aiPill").classList.toggle("on", aiEnabled());
  }

  function applyTheme() {
    const light = localStorage.getItem(LS.theme) === "light";
    document.documentElement.dataset.theme = light ? "light" : "dark";
    document.documentElement.classList.toggle("focus-mode", localStorage.getItem(LS.focus) === "1");
  }

  function download(filename, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function downloadBlob(filename, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function packetExportText() {
    const r = state.report;
    if (!r) return "";
    // Prefer visible panel text; fall back to markdown packet
    const visible = ($("#reopsOut")?.textContent || "").trim();
    if (visible) return visible;
    return r.reopsBrief?.markdown || r.reopsBrief?.slack || "";
  }

  function packetTitle() {
    const name = state.report?.brief?.studyName || "study";
    return "StudyGuard — " + name;
  }

  async function exportViaAPI(path, filename) {
    const text = packetExportText();
    if (!text) {
      toast("Nothing to export yet — run a check first");
      return;
    }
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: packetTitle(),
          text,
          filename,
        }),
      });
      if (!res.ok) throw new Error("export failed");
      const blob = await res.blob();
      downloadBlob(filename, blob);
      toast("Downloaded " + filename);
    } catch {
      toast("Export failed — is the server running?");
    }
  }

  function bind() {
    $$("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const n = btn.dataset.nav;
        if (n === "demo") {
          window.StudyGuardDemo?.start();
          return;
        }
        if (n === "new") {
          showScreen("brief");
          return;
        }
        if (n === "home") {
          showScreen("home");
          return;
        }
        if (n === "history") {
          renderHistory();
          showScreen("history");
          return;
        }
        if (n === "usage") {
          renderUsage();
          showScreen("usage");
          return;
        }
        showScreen(n);
      });
    });

    $("#btnStart")?.addEventListener("click", () => showScreen("brief"));
    document.getElementById("btnWatchDemo")?.addEventListener("click", () => {
      window.StudyGuardDemo?.start();
    });
    document.getElementById("btnHistoryDelete")?.addEventListener("click", deleteSelectedHistory);
    document.getElementById("btnHistoryClear")?.addEventListener("click", clearAllHistory);
    document.getElementById("historySelectAll")?.addEventListener("change", (e) => {
      const on = e.target.checked;
      $$("#historyList .hist-check").forEach((c) => {
        c.checked = on;
      });
      updateHistoryDeleteBtn();
    });
    $("#btnCollapse")?.addEventListener("click", () => $("#app").classList.toggle("collapsed"));
    $("#btnMenu")?.addEventListener("click", () => $("#sidebar").classList.toggle("open"));
    $("#btnTheme")?.addEventListener("click", () => {
      const next = localStorage.getItem(LS.theme) === "light" ? "dark" : "light";
      localStorage.setItem(LS.theme, next);
      applyTheme();
      $("#setLight").checked = next === "light";
    });

    $("#briefForm")?.addEventListener("input", updateBriefProgress);
    $("#briefForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const brief = formToBrief(e.target);
      localStorage.setItem(LS.draft, JSON.stringify(brief));
      try {
        await analyze(brief);
      } catch {
        toast("Analyze failed — is the server running?");
        showScreen("brief");
      }
    });
    $("#btnSaveDraft")?.addEventListener("click", () => {
      localStorage.setItem(LS.draft, JSON.stringify(formToBrief($("#briefForm"))));
      toast("Draft saved in this browser");
    });

    $("#btnToFixes")?.addEventListener("click", () => showScreen("fixes"));
    $("#btnToBrief")?.addEventListener("click", () => {
      renderReops();
      showScreen("reops");
    });
    $("#btnBackVerdict")?.addEventListener("click", () => showScreen("verdict"));
    $("#btnRerun")?.addEventListener("click", () => {
      if (state.report?.brief) fillForm(state.report.brief);
      showScreen("brief");
    });
    $("#btnShowAllChecks")?.addEventListener("click", () => {
      state.showAllChecks = !state.showAllChecks;
      $("#btnShowAllChecks").textContent = state.showAllChecks ? "Show fails only" : "Show all checks";
      renderChecks();
    });
    $("#btnExpandAll")?.addEventListener("click", () => {
      state.expandAll = !state.expandAll;
      $("#btnExpandAll").textContent = state.expandAll ? "Collapse all" : "Expand all";
      renderChecks();
    });
    $("#btnCopyInsights")?.addEventListener("click", (e) => {
      e.preventDefault();
      copyInsightsNow();
    });
    $("#btnDownloadInsights")?.addEventListener("click", () => {
      if (!state.report) {
        toast("Run a study check first");
        return;
      }
      if (!state.lastInsightsText) {
        const r = state.report;
        const sevs = severityBreakdown(r.checks);
        const cats = categoryBreakdown(r.checks);
        const failed = (r.checks || []).filter((c) => !c.pass);
        state.lastInsightsText = buildInsightsText(r, buildInsights(r, sevs, cats, failed)).join("\n");
      }
      download("studyguard-insights.md", state.lastInsightsText, "text/markdown");
      toast("Insights .md downloaded");
    });
    $("#btnSortWeight")?.addEventListener("click", () => {
      state.sortByWeight = !state.sortByWeight;
      if (state.report) buildFixFilters(state.report);
      renderChecks();
      toast(state.sortByWeight ? "Sorted by risk weight (highest first)" : "Default sort restored");
    });
    $("#btnFocusWeakest")?.addEventListener("click", () => {
      const r = state.report;
      if (!r) return;
      const cats = categoryBreakdown(r.checks);
      if (!cats.length) {
        toast("No weak areas — nothing failed");
        return;
      }
      state.fixFilterCat = cats[0][0];
      state.fixFilterSev = "all";
      showScreen("fixes");
      buildFixFilters(r);
      renderChecks();
      toast("Focused on weakest area: " + cats[0][0]);
    });
    document.getElementById("reportHub")?.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-hub-go]");
      if (!btn || !state.report) return;
      const go = btn.dataset.hubGo;
      if (go === "verdict") showScreen("verdict");
      if (go === "fixes") showScreen("fixes");
      if (go === "reops") {
        renderReops();
        showScreen("reops");
      }
      if (go === "insights") {
        showScreen("verdict");
        setTimeout(() => {
          document.getElementById("insightAnchor")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 80);
      }
    });
    $("#btnDeepAssist")?.addEventListener("click", async () => {
      if (!aiEnabled()) {
        toast("Turn on AI in Settings first");
        showScreen("settings");
        return;
      }
      if (!state.report) {
        toast("Run a study check first");
        return;
      }
      const btn = document.getElementById("btnDeepAssist");
      if (btn) btn.disabled = true;
      toast("Deep assist running… (writes a plan + notes on blockers)");
      try {
        const result = await runAgentJobs(["A6"]);
        renderDeepAssistPanels();
        const a = result?.applied || {};
        const bits = [];
        if (a.deepPlan || state.uiText.deep_plan) bits.push("plan on Verdict");
        if (a.annotations) bits.push(a.annotations + " AI notes on Fixes");
        if (a.priority) bits.push("fix order updated");
        if (bits.length) {
          toast("Deep assist ready — " + bits.join(" · "));
          // Take user where the notes live
          showScreen("fixes");
          document.getElementById("deepAssistBanner")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } else if (result?.error) {
          toast("Deep assist failed: " + result.error);
        } else {
          toast("Deep assist returned no text — try again or check AI usage for errors");
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById("btnDeepToFixes")?.addEventListener("click", () => {
      showScreen("fixes");
    });

    $$(".preview-tabs .tab").forEach((t) => {
      t.addEventListener("click", () => {
        $$(".preview-tabs .tab").forEach((x) => x.classList.remove("active"));
        t.classList.add("active");
        state.reopsTab = t.dataset.tab;
        renderReops();
      });
    });
    $("#btnCopy")?.addEventListener("click", async () => {
      const text = $("#reopsOut")?.textContent || "";
      const res = await copyText(text);
      toast(res.ok ? "Copied" : "Copy blocked — try select-all in the packet box");
    });
    $("#btnExportMd")?.addEventListener("click", () => {
      if (!state.report) return;
      download("studyguard-packet.md", state.report.reopsBrief?.markdown || packetExportText(), "text/markdown");
    });
    $("#btnExportJson")?.addEventListener("click", () => {
      if (!state.report) return;
      download("studyguard-report.json", JSON.stringify(state.report, null, 2), "application/json");
    });
    $("#btnExportPdf")?.addEventListener("click", () => {
      exportViaAPI("/api/export/pdf", "studyguard-packet.pdf");
    });
    $("#btnExportDocx")?.addEventListener("click", () => {
      exportViaAPI("/api/export/docx", "studyguard-packet.docx");
    });
    $("#btnPolishBrief")?.addEventListener("click", async () => {
      if (!aiEnabled()) {
        toast("Activate AI in Settings");
        return;
      }
      toast("Polishing packet…");
      await runAgentJobs(["A3"]);
      renderReops();
      toast("Packet polished");
    });

    // settings
    const persistKey = () => {
      const el = document.getElementById("setKey");
      if (!el) return;
      localStorage.setItem(LS.key, el.value.trim());
      syncSettingsUI();
    };
    document.getElementById("setKey")?.addEventListener("change", persistKey);
    document.getElementById("setKey")?.addEventListener("blur", persistKey);
    $("#setAI")?.addEventListener("change", (e) => {
      localStorage.setItem(LS.ai, e.target.checked ? "1" : "0");
      syncSettingsUI();
    });
    $("#setModel")?.addEventListener("change", (e) => localStorage.setItem(LS.model, e.target.value));
    $("#setForceModel")?.addEventListener("change", (e) => localStorage.setItem(LS.force, e.target.checked ? "1" : "0"));
    $("#setFocusMode")?.addEventListener("change", (e) => {
      localStorage.setItem(LS.focus, e.target.checked ? "1" : "0");
      applyTheme();
    });
    $("#setLight")?.addEventListener("change", (e) => {
      localStorage.setItem(LS.theme, e.target.checked ? "light" : "dark");
      applyTheme();
    });
    $("#btnTestAI")?.addEventListener("click", async () => {
      const s = settingsPayload();
      $("#testAIStatus").textContent = "Testing…";
      try {
        const res = await fetch("/api/ai/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ apiKey: s.apiKey, model: s.model || "gemini-3.1-flash-lite" }),
        }).then((r) => r.json());
        trackUsage(res);
        $("#testAIStatus").textContent = res.error ? res.error : res.text || "OK";
      } catch {
        $("#testAIStatus").textContent = "Request failed";
      }
    });
    $("#btnResetUsage")?.addEventListener("click", () => {
      localStorage.removeItem(LS.usage);
      renderUsage();
      toast("Usage reset");
    });

    // assistant — open / close / backdrop / Escape
    document.getElementById("btnAssistant")?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openAssistant();
    });
    document.getElementById("btnCloseAssistant")?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeAssistant();
    });
    document.getElementById("assistant")?.addEventListener("click", (e) => {
      // click dimmed backdrop only (not the panel)
      if (e.target && e.target.id === "assistant") {
        closeAssistant();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAssistant();
    });

    document.getElementById("chatForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.getElementById("chatInput");
      const q = (input?.value || "").trim();
      if (!q) return;
      if (input) input.value = "";
      const sendBtn = document.getElementById("btnAsstSend");
      if (sendBtn) sendBtn.disabled = true;
      try {
        await Asst.handleSend(q);
      } finally {
        if (sendBtn) sendBtn.disabled = false;
        input?.focus();
      }
    });

    // restore draft
    try {
      const d = JSON.parse(localStorage.getItem(LS.draft) || "null");
      if (d) fillForm(d);
    } catch {
      /* */
    }
  }

  // public API for demo
  window.StudyGuardApp = {
    showScreen,
    fillForm,
    analyze,
    formToBrief,
    openAssistant,
    closeAssistant,
    getReport: () => state.report,
    toast,
    setReport(r) {
      state.report = r;
      renderReport(r);
    },
  };

  document.addEventListener("DOMContentLoaded", async () => {
    // Ensure assistant starts closed
    closeAssistant();
    bind();
    Asst.init();
    await loadModels();
    syncSettingsUI();
    // Hide all non-home screens cleanly
    showScreen("home");
    // Keyboard: 1/2/3 jump report sections when a report exists
    document.addEventListener("keydown", (e) => {
      if (!state.report) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) return;
      if (e.key === "1") showScreen("verdict");
      if (e.key === "2") showScreen("fixes");
      if (e.key === "3") {
        renderReops();
        showScreen("reops");
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "i" && state.screen === "verdict") {
        e.preventDefault();
        copyInsightsNow();
      }
    });
  });
})();
