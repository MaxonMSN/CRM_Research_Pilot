---
title: StudyGuard
emoji: 🛡️
colorFrom: green
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
---

# StudyGuard

**Launch research without burning the panel.**

Hard verdicts — **SHIP · FIX · ESCALATE** — from deterministic rules (cool-down, consent, sample, incentives, governance). Optional Gemini agents polish wording via **StatsPacket → JSON commands**. They never invent scores.

## Purpose

> Stop unsafe self-serve research launches — so every study either ships clean, gets fixed in minutes, or escalates to ReOps with a clear brief.

## Stack

Go only · vanilla HTML/CSS/JS · Docker / HF **:7860**

| Layer | Role |
|-------|------|
| **A** `engine/` | Study brief → checks → risk → verdict → ReOps packet |
| **B** `ai/` | Optional agents: `gemini-3.1-flash-lite`, `gemini-2.5-flash-lite`, `gemini-2.5-flash` |

## Local

```bash
cd launchpilot
go test ./... -count=1
go run .
# http://localhost:7860
```

Hard refresh after UI edits (`?v=` on CSS/JS).

## API

| Method | Path | Role |
|--------|------|------|
| GET | `/health` | `{ service: "studyguard" }` |
| GET | `/api/models` | Agent model list |
| POST | `/api/analyze` | Layer A `StudyBrief` → `Report` |
| POST | `/api/ai/agent` | Job + report/stats → `CommandEnvelope` |
| POST | `/api/ai/test` | Connection test |
| POST | `/api/ai/enrich` | A1+A2 warm blurbs |
| POST | `/api/ai/chat` | Assistant (A5) |

### Agent jobs

| Job | Model (default) | Purpose |
|-----|-----------------|---------|
| A1 | 3.1 Flash-Lite | Verdict / fix intro blurbs |
| A2 | 3.1 Flash-Lite | Annotate failed checks |
| A3 | 2.5 Flash-Lite | ReOps packet prose |
| A5 | 3.1 Flash-Lite | Chat |
| A6 | 2.5 Flash | Deep assist |

Forbidden commands (`set_verdict`, `set_risk_score`, …) are rejected server-side.

## UI

Moss & Lamp aesthetic: sage + lamp-warm accents, glass panels, bento verdict, cozy motion (respects `prefers-reduced-motion`).

Sidebar: Home · New check · History · Demo · Settings · AI usage · About.

## Docker

```bash
docker build -t studyguard .
docker run --rm -p 7860:7860 studyguard
```

## Privacy

- API key: browser localStorage → request body only; **not** stored on server disk  
- Banner: system rules own the verdict; AI only rewrites wording when enabled  
