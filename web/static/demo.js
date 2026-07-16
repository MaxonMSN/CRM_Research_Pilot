/* StudyGuard demo — stepped walkthrough: pause, prev/next, anchored coach bubbles */
(function () {
  "use strict";

  const riskyBrief = {
    studyName: "Rush quotes for roadmap deck",
    goal: "Need quotes this week for the roadmap deck.",
    studyType: "interview",
    deadlinePressure: "already_late",
    audienceDefinition: "Anyone free to talk",
    segmentSource: "anyone",
    reachableN: 40,
    criteriaCount: 1,
    coolDown: "no",
    recentContact: "many",
    optOutClear: false,
    consentReady: "no",
    piiOrRecording: true,
    incentiveType: "none",
    incentiveAmount: 0,
    sessionMinutes: 45,
    requesterRole: "pm",
    reopsNotified: false,
    hasTraining: "no",
    aiOnPiiData: "yes",
    targetCompletes: 30,
    screenerPlanned: false,
    noShowBuffer: false,
  };

  /** @type {{ active: boolean, paused: boolean, index: number, autoToken: number, analyzing: boolean }} */
  const state = {
    active: false,
    paused: false,
    index: 0,
    autoToken: 0,
    analyzing: false,
  };

  // Step definitions — anchor places the coach bubble near the real UI
  const STEPS = [
    {
      id: "home",
      label: "Home",
      title: "Start here",
      body: "This is the landing page. Begin a launch check or use Demo to learn the flow.",
      why: "People need a clear place to start before filling a long form.",
      screen: "home",
      anchor: "#btnStart",
      placement: "bottom",
      highlight: "#btnStart",
      dwell: 3800,
    },
    {
      id: "brief",
      label: "Brief",
      title: "Describe the study",
      body: "The brief captures audience, cool-down, consent, incentives, and who is launching. Every field feeds a real rule.",
      why: "Without structure, ops only gets a vague chat message and finds problems after people are contacted.",
      screen: "brief",
      anchor: "#briefForm legend",
      placement: "right",
      highlight: "#briefForm",
      dwell: 4000,
    },
    {
      id: "fill",
      label: "Example",
      title: "A risky PM launch",
      body: "We fill a rushed study: open audience, no cool-down, no consent, no incentive, ReOps not told — a realistic failure pattern.",
      why: "You will see how the system catches this before anyone is invited.",
      screen: "brief",
      anchor: "#briefForm",
      placement: "left",
      highlight: "#briefForm",
      dwell: 4200,
      onEnter: () => {
        window.StudyGuardApp?.fillForm?.(riskyBrief);
        document.getElementById("briefForm")?.classList.add("demo-form-fill");
      },
      onLeave: () => {
        document.getElementById("briefForm")?.classList.remove("demo-form-fill");
      },
    },
    {
      id: "analyze",
      label: "Checking",
      title: "Rules run automatically",
      body: "StudyGuard scores the brief with fixed checks (panel, legal, sample, governance). No API key needed for this step.",
      why: "Same inputs always produce the same verdict — so teams can trust the decision.",
      screen: "analyzing",
      anchor: ".analyze-stage",
      placement: "bottom",
      highlight: ".analyze-stage",
      dwell: 5000,
      async onEnter() {
        // Run analyze once; show analyzing UI via App.analyze
        if (state.analyzing) return;
        state.analyzing = true;
        try {
          await window.StudyGuardApp?.analyze?.(riskyBrief);
        } finally {
          state.analyzing = false;
        }
      },
    },
    {
      id: "verdict",
      label: "Verdict",
      title: "Ship, Fix, or Escalate",
      body: "This example should Escalate: critical cool-down/consent issues plus high risk. Badge and score come from system rules only.",
      why: "A hard decision stops people from launching and hoping for the best.",
      screen: "verdict",
      anchor: "#verdictTile",
      placement: "right",
      highlight: "#verdictTile",
      dwell: 4500,
    },
    {
      id: "risk",
      label: "Risk",
      title: "Risk score (0–100)",
      body: "Failed checks add weight (Critical 35, High 18, Medium 10, Low 4). Higher risk means more danger to the panel or launch quality.",
      why: "You can compare studies at a glance without reading every line first.",
      screen: "verdict",
      anchor: ".risk-tile",
      placement: "left",
      highlight: ".risk-tile",
      dwell: 4000,
    },
    {
      id: "fixes",
      label: "Fixes",
      title: "What to change",
      body: "Each failed check explains the problem, how to fix it, and who should own it (PM, ReOps, Legal).",
      why: "A verdict without next steps is useless. Work this list before re-running the check.",
      screen: "fixes",
      anchor: "#checkList",
      placement: "top",
      highlight: "#checkList",
      dwell: 4800,
    },
    {
      id: "reops",
      label: "Packet",
      title: "Share with Research Ops",
      body: "Copy the Slack message or export Markdown/JSON. ReOps gets context and blockers in one place.",
      why: "Escalation without a packet creates another long clarification call.",
      screen: "reops",
      anchor: "#reopsOut",
      placement: "left",
      highlight: ".reops-preview",
      dwell: 4500,
    },
    {
      id: "done",
      label: "Done",
      title: "Run this on a real study",
      body: "Click New check, fill your own brief, and get Ship / Fix / Escalate. Optional AI only polishes wording — never the scores.",
      why: "Use Demo any time you need a guided walkthrough.",
      screen: "verdict",
      anchor: "#verdictWord",
      placement: "bottom",
      highlight: "#verdictBento",
      dwell: 4200,
    },
  ];

  function App() {
    return window.StudyGuardApp;
  }

  function $(sel) {
    return document.querySelector(sel);
  }

  function ensureUI() {
    ensureBubble();
    ensureBarControls();
  }

  function ensureBubble() {
    let el = document.getElementById("demoCoach");
    if (el) return el;
    el = document.createElement("div");
    el.id = "demoCoach";
    el.className = "demo-coach";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.innerHTML = `
      <div class="demo-coach-inner">
        <div class="demo-coach-step" id="demoCoachStep">Step</div>
        <p class="demo-coach-title" id="demoCoachTitle"></p>
        <p class="demo-coach-body" id="demoCoachBody"></p>
        <p class="demo-coach-why" id="demoCoachWhy"></p>
        <div class="demo-coach-nav">
          <button type="button" class="demo-nav-btn" id="demoCoachPrev" aria-label="Previous step">‹</button>
          <button type="button" class="demo-nav-btn demo-nav-play" id="demoCoachPlay" aria-label="Pause or play">Pause</button>
          <button type="button" class="demo-nav-btn" id="demoCoachNext" aria-label="Next step">›</button>
        </div>
      </div>
    `;
    document.body.appendChild(el);
    el.querySelector("#demoCoachPrev")?.addEventListener("click", (e) => {
      e.stopPropagation();
      prev();
    });
    el.querySelector("#demoCoachNext")?.addEventListener("click", (e) => {
      e.stopPropagation();
      next();
    });
    el.querySelector("#demoCoachPlay")?.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePause();
    });
    return el;
  }

  function ensureBarControls() {
    const bar = document.getElementById("demoBar");
    if (!bar || bar.dataset.enhanced === "1") return;
    bar.dataset.enhanced = "1";
    bar.innerHTML = `
      <span class="demo-dot" aria-hidden="true"></span>
      <span class="demo-bar-label" id="demoBarLabel">Demo</span>
      <div class="demo-bar-controls">
        <button type="button" class="btn ghost sm demo-ctrl" id="btnDemoPrev" aria-label="Previous">‹ Prev</button>
        <button type="button" class="btn ghost sm demo-ctrl" id="btnDemoPause" aria-label="Pause">Pause</button>
        <button type="button" class="btn ghost sm demo-ctrl" id="btnDemoNext" aria-label="Next">Next ›</button>
        <button type="button" class="btn ghost sm" id="btnDemoStop">Stop</button>
      </div>
    `;
    document.getElementById("btnDemoPrev")?.addEventListener("click", prev);
    document.getElementById("btnDemoNext")?.addEventListener("click", next);
    document.getElementById("btnDemoPause")?.addEventListener("click", togglePause);
    document.getElementById("btnDemoStop")?.addEventListener("click", stop);
  }

  function setBarVisible(on) {
    const bar = document.getElementById("demoBar");
    if (!bar) return;
    if (on) {
      bar.hidden = false;
      bar.classList.add("is-on");
      document.body.classList.add("demo-on");
    } else {
      bar.hidden = true;
      bar.classList.remove("is-on");
      document.body.classList.remove("demo-on");
    }
  }

  function updateChrome() {
    const n = STEPS.length;
    const i = state.index + 1;
    const step = STEPS[state.index];
    const label = document.getElementById("demoBarLabel");
    if (label) {
      label.textContent = state.paused
        ? `Paused · step ${i}/${n} · ${step?.label || ""}`
        : `Playing · step ${i}/${n} · ${step?.label || ""}`;
    }
    const pauseText = state.paused ? "Play" : "Pause";
    const bp = document.getElementById("btnDemoPause");
    const cp = document.getElementById("demoCoachPlay");
    if (bp) bp.textContent = pauseText;
    if (cp) cp.textContent = pauseText;

    document.getElementById("btnDemoPrev")?.toggleAttribute("disabled", state.index <= 0);
    document.getElementById("btnDemoNext")?.toggleAttribute("disabled", state.index >= STEPS.length - 1);
    document.getElementById("demoCoachPrev")?.toggleAttribute("disabled", state.index <= 0);
    document.getElementById("demoCoachNext")?.toggleAttribute("disabled", state.index >= STEPS.length - 1);
  }

  function clearHighlights() {
    document.querySelectorAll(".demo-spotlight, .demo-form-fill, .demo-screen-pulse").forEach((n) => {
      n.classList.remove("demo-spotlight", "demo-form-fill", "demo-screen-pulse");
    });
  }

  function highlight(sel) {
    if (!sel) return;
    const node = $(sel);
    if (!node) return;
    node.classList.add("demo-spotlight");
  }

  function positionBubble(anchorSel, placement) {
    const bubble = ensureBubble();
    const pad = 14;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const maxW = Math.min(380, vw - 24);
    bubble.style.width = maxW + "px";
    bubble.classList.add("is-anchored");

    let rect = null;
    const anchor = anchorSel ? $(anchorSel) : null;
    if (anchor) {
      rect = anchor.getBoundingClientRect();
    }

    // Measure bubble after content set
    bubble.classList.add("is-visible");
    const br = bubble.getBoundingClientRect();
    const bw = br.width || maxW;
    const bh = br.height || 160;

    let top = vh / 2 - bh / 2;
    let left = vw / 2 - bw / 2;
    let place = placement || "bottom";

    if (rect && rect.width + rect.height > 0) {
      switch (place) {
        case "top":
          top = rect.top - bh - pad;
          left = rect.left + rect.width / 2 - bw / 2;
          break;
        case "bottom":
          top = rect.bottom + pad;
          left = rect.left + rect.width / 2 - bw / 2;
          break;
        case "left":
          top = rect.top + rect.height / 2 - bh / 2;
          left = rect.left - bw - pad;
          break;
        case "right":
          top = rect.top + rect.height / 2 - bh / 2;
          left = rect.right + pad;
          break;
        default:
          top = rect.bottom + pad;
          left = rect.left;
      }
      // Flip if off-screen
      if (left < 12) {
        if (place === "left" && rect.right + pad + bw < vw - 12) {
          place = "right";
          left = rect.right + pad;
        } else {
          left = 12;
        }
      }
      if (left + bw > vw - 12) {
        if (place === "right" && rect.left - pad - bw > 12) {
          place = "left";
          left = rect.left - bw - pad;
        } else {
          left = Math.max(12, vw - bw - 12);
        }
      }
      if (top < 56) {
        if (place === "top") {
          place = "bottom";
          top = rect.bottom + pad;
        } else {
          top = 56;
        }
      }
      if (top + bh > vh - 12) {
        top = Math.max(56, vh - bh - 12);
      }
    } else {
      // fallback bottom center
      top = vh - bh - 24;
      left = (vw - bw) / 2;
      place = "bottom";
    }

    bubble.style.top = Math.round(top) + "px";
    bubble.style.left = Math.round(left) + "px";
    bubble.style.bottom = "auto";
    bubble.style.right = "auto";
    bubble.style.transform = "none";
    bubble.dataset.placement = place;
  }

  function showBubbleContent(stepMeta) {
    const el = ensureBubble();
    const i = state.index;
    el.classList.remove("is-swap");
    void el.offsetWidth;
    document.getElementById("demoCoachStep").textContent = `Step ${i + 1} / ${STEPS.length} · ${stepMeta.label}`;
    document.getElementById("demoCoachTitle").textContent = stepMeta.title;
    document.getElementById("demoCoachBody").textContent = stepMeta.body;
    document.getElementById("demoCoachWhy").textContent = stepMeta.why
      ? "Why this matters: " + stepMeta.why
      : "";
    el.classList.add("is-visible", "is-swap");
    // position after paint
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        positionBubble(stepMeta.anchor, stepMeta.placement);
      });
    });
  }

  function hideBubble() {
    const el = document.getElementById("demoCoach");
    if (!el) return;
    el.classList.remove("is-visible", "is-swap", "is-anchored");
    el.style.top = "";
    el.style.left = "";
    el.style.transform = "";
  }

  async function runStepEnter(step) {
    const app = App();
    if (!app) return;

    clearHighlights();
    if (step.screen) {
      // Don't force analyzing screen if analyze will navigate itself
      if (step.id !== "analyze") {
        app.showScreen(step.screen);
      }
      const main = document.getElementById("main");
      main?.classList.remove("demo-screen-pulse");
      void main?.offsetWidth;
      main?.classList.add("demo-screen-pulse");
    }

    if (typeof step.onEnter === "function") {
      await step.onEnter();
    }

    // After analyze, ensure we're on verdict for later steps; analyze step ends on verdict
    if (step.id === "analyze") {
      // analyze() already shows verdict — move bubble to analyzing was during wait;
      // re-show analyzing message then user continues — if already on verdict, still ok
    }

    showBubbleContent(step);
    if (step.highlight) highlight(step.highlight);
    updateChrome();
  }

  async function goTo(index, { fromAuto } = {}) {
    if (!state.active) return;
    if (index < 0 || index >= STEPS.length) return;

    const prevStep = STEPS[state.index];
    if (prevStep && typeof prevStep.onLeave === "function" && index !== state.index) {
      try {
        prevStep.onLeave();
      } catch (_) {
        /* */
      }
    }

    state.index = index;
    // Cancel any pending auto-advance from old step
    state.autoToken += 1;
    const token = state.autoToken;

    updateChrome();
    await runStepEnter(STEPS[state.index]);

    // Auto-advance only while playing (not when user paused / stepped manually)
    if (!state.paused) {
      scheduleAutoAdvance(token);
    }
  }

  function scheduleAutoAdvance(token) {
    const step = STEPS[state.index];
    const dwell = step?.dwell || 4000;
    const start = Date.now();

    const tick = () => {
      if (!state.active || token !== state.autoToken) return;
      if (state.paused) {
        // wait until unpaused — reschedule check
        setTimeout(tick, 120);
        return;
      }
      if (Date.now() - start >= dwell) {
        if (state.index < STEPS.length - 1) {
          goTo(state.index + 1, { fromAuto: true });
        } else {
          // finished autoplay — stay on last step, paused
          state.paused = true;
          updateChrome();
        }
        return;
      }
      setTimeout(tick, 100);
    };
    setTimeout(tick, 100);
  }

  async function start() {
    if (state.active) {
      // restart
      stop();
    }
    ensureUI();
    state.active = true;
    state.paused = false;
    state.index = 0;
    state.autoToken += 1;
    setBarVisible(true);
    updateChrome();

    await goTo(0);
  }

  function stop() {
    state.active = false;
    state.paused = false;
    state.autoToken += 1;
    const step = STEPS[state.index];
    if (step && typeof step.onLeave === "function") {
      try {
        step.onLeave();
      } catch (_) {
        /* */
      }
    }
    setBarVisible(false);
    hideBubble();
    clearHighlights();
  }

  function togglePause() {
    if (!state.active) return;
    state.paused = !state.paused;
    updateChrome();
    if (!state.paused) {
      // resume auto-advance for remaining dwell (use full dwell again for simplicity)
      state.autoToken += 1;
      scheduleAutoAdvance(state.autoToken);
    }
  }

  function pause() {
    if (!state.active) return;
    state.paused = true;
    updateChrome();
  }

  async function next() {
    if (!state.active) return;
    // navigating manually pauses autoplay so user can read
    state.paused = true;
    if (state.index < STEPS.length - 1) {
      await goTo(state.index + 1);
    }
    updateChrome();
  }

  async function prev() {
    if (!state.active) return;
    state.paused = true;
    if (state.index > 0) {
      await goTo(state.index - 1);
    }
    updateChrome();
  }

  function onResize() {
    if (!state.active) return;
    const step = STEPS[state.index];
    if (step) positionBubble(step.anchor, step.placement);
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("btnDemoStop")?.addEventListener("click", stop);
    document.addEventListener("keydown", (e) => {
      if (!state.active) return;
      if (e.key === "Escape") stop();
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        prev();
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      }
      if (e.key === " " || e.key === "Spacebar") {
        // don't steal space from inputs
        if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
        e.preventDefault();
        togglePause();
      }
    });
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
  });

  window.StudyGuardDemo = { start, stop, pause, togglePause, next, prev };
})();
