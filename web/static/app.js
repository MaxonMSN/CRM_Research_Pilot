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
  };

  const state = {
    report: null,
    screen: "home",
    reopsTab: "slack",
    showAllChecks: false,
    annotations: {},
    uiText: {},
    models: [],
  };

  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

  function toast(msg) {
    const host = $("#toastHost");
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = msg;
    host.appendChild(t);
    setTimeout(() => t.remove(), 4000);
  }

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
  }

  function openAssistant() {
    const el = document.getElementById("assistant");
    if (!el) return;
    el.classList.add("is-open");
    el.hidden = false;
    el.removeAttribute("hidden");
    el.setAttribute("aria-hidden", "false");
    const log = document.getElementById("chatLog");
    if (log && !log.children.length) {
      appendChat(
        "bot",
        "Ask about cool-down, consent, Ship/Fix/Escalate, or your last check. With AI off, answers come from the system FAQ."
      );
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
    $("#riskScore").textContent = score;
    $("#confidence").textContent = r.confidence != null ? Math.round(r.confidence * 100) + "%" : "—";
    const circ = 2 * Math.PI * 52;
    const arc = $("#riskArc");
    const offset = circ - (Math.min(100, score) / 100) * circ;
    arc.style.strokeDasharray = String(circ);
    arc.style.strokeDashoffset = String(offset);
    arc.style.stroke = score >= 60 ? "var(--escalate)" : score > 25 ? "var(--fix)" : "var(--ship)";

    const imp = r.impact || {};
    $("#impactList").innerHTML = `
      <li><span>Checks passed</span><strong>${imp.checksPassed ?? "—"}</strong></li>
      <li><span>Checks failed</span><strong>${imp.checksFailed ?? "—"}</strong></li>
      <li><span>Est. ReOps mins if SHIP</span><strong>${imp.estReopsMinutesIfShip ?? "—"}</strong></li>
      <li><span>Incentive at risk (est.)</span><strong>$${Number(imp.estIncentiveAtRiskUsd || 0).toFixed(0)}</strong></li>
      <li><span></span><strong style="font-family:var(--font);font-size:0.75rem;color:var(--text-2)">${imp.label || "estimates"}</strong></li>
    `;

    $("#fixIntro").textContent = state.uiText.fix_intro || "Address blockers before send — local checkboxes do not re-score until you re-run.";
    $("#fixIntro").classList.toggle("ai-polished", !!state.uiText.fix_intro);

    renderDeepAssistPanels();
    renderChecks();
    renderReops();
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
    let checks = state.showAllChecks ? r.checks || [] : r.failedChecks || [];
    if (!checks.length && state.showAllChecks) checks = r.checks || [];
    if (!checks.length) {
      list.innerHTML = `<div class="glass empty-state"><div class="lamp">✦</div><p>No failed checks — looking clean.</p></div>`;
      return;
    }
    // priority order override
    if (state.uiText.priority_ids?.length) {
      const order = state.uiText.priority_ids;
      checks = [...checks].sort((a, b) => {
        const ia = order.indexOf(a.id);
        const ib = order.indexOf(b.id);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
    }
    checks.forEach((c) => {
      const card = document.createElement("article");
      card.className = `glass check-card ${c.pass ? "pass" : c.severity}`;
      const ann = state.annotations[c.id];
      card.innerHTML = `
        <div class="check-head">
          <span class="sev ${c.severity}">${c.pass ? "Pass" : c.severity}</span>
          <h3>${escapeHtml(c.title)}</h3>
        </div>
        <p>${escapeHtml(c.reason)}</p>
        ${c.pass ? "" : `<p class="fix"><strong>Fix:</strong> ${escapeHtml(c.fix)}</p>`}
        <div class="check-meta">
          <span>${escapeHtml(c.category)}</span>
          <span>Owner: ${escapeHtml(c.ownerHint || "—")}</span>
          <span>Effort: ${escapeHtml(c.effort || "—")}</span>
        </div>
        ${ann ? `<div class="ai-annotate"><span class="badge ai">AI</span> ${escapeHtml(ann.plain_why || "")}${ann.fix_steps?.length ? "<ul>" + ann.fix_steps.map((s) => "<li>" + escapeHtml(s) + "</li>").join("") + "</ul>" : ""}</div>` : ""}
      `;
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
      const text = $("#reopsOut").textContent;
      try {
        await navigator.clipboard.writeText(text);
        toast("Copied");
      } catch {
        toast("Copy failed");
      }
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
      const q = ($("#chatInput")?.value || "").trim();
      if (!q) return;
      $("#chatInput").value = "";
      appendChat("user", q);

      const ql = q.toLowerCase();
      const localFaq = answerLocalFaq(ql, state.report);
      if (localFaq && !aiEnabled()) {
        appendChat("bot", localFaq);
        return;
      }
      if (!aiEnabled()) {
        appendChat(
          "bot",
          localFaq ||
            "Try asking about cool-down, consent, Ship, Fix, Escalate, or risk score. Or turn on AI in Settings for free-form answers."
        );
        return;
      }

      const s = settingsPayload();
      try {
        const env = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            apiKey: s.apiKey,
            model: s.model,
            forceModel: s.forceModel,
            question: q,
            report: state.report,
            faq: state.report?.assistantFaq || {},
          }),
        }).then((r) => r.json());
        trackUsage(env);
        if (env.error) {
          appendChat("bot", localFaq || "AI error: " + env.error);
          return;
        }
        const replyCmd = (env.commands || []).find(
          (c) => c.type === "set_ui_text" && (c.target === "assistant_reply" || c.text)
        );
        if (replyCmd?.text) {
          appendChat("bot", replyCmd.text, true);
        } else {
          applyCommands(env.commands || []);
          if (state.uiText.assistant_reply) {
            appendChat("bot", state.uiText.assistant_reply, true);
          } else {
            appendChat("bot", env.reasoning_short || localFaq || "See the Fixes screen for your blockers.");
          }
        }
      } catch {
        appendChat("bot", localFaq || "Chat request failed. Is the server running?");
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
    await loadModels();
    syncSettingsUI();
    // Hide all non-home screens cleanly
    showScreen("home");
  });
})();
