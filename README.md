# Fab16 Brand Center & VectorReel Studio

A **fully automated multi-channel content factory and Brand Operating System** built with **Next.js (App Router)** and **FastAPI**. Fab16 extracts a brand's living identity, maps competitors with live web intelligence, plans multi-week campaigns on a real calendar, generates studio-grade vertical videos, image carousels, LinkedIn PDF decks, and social copy, tracks content development & performance in ClickHouse, and publishes directly across social platforms via Zernio.

---

## Architecture & Core Integrations

| Capability | Technology / Integration | What It Does |
|---|---|---|
| **Competitor & Brand Research** | **Tavily** + **Gemini 4 Hydrogen** | Crawls live websites and competitors, extracts brand logos, color palettes, typography, voice archetypes, whitespace positioning, and compiles an LLM-maintained Brand Wiki (`SKILL.md`, `tokens.json`, markdown wiki) + interactive Knowledge Graph. |
| **Video Generation (F13 / VectorReel)** | **Gemini 4 Hydrogen** + **Espresso** + **FFmpeg / Playwright** | Generates animated 9:16 Reels & YouTube Shorts across 5 visual layouts (`full_bleed`, `split_poster`, `kinetic_type`, `spotlight_stage`, `editorial_card`), injects brand color palettes, runs a multimodal **AI Director** visual & continuity review loop, and supports toggleable Brand Promo Outros. |
| **Voiceover & Voice Cloning** | **Gradium TTS** | Expressive neural narration with an in-app **Voice Lab** to audition presets or clone custom brand voices directly from audio samples. |
| **Image Carousels & LinkedIn PDFs** | **Nano Banana 2.1 (Gemini Image)** | Generates **Instagram Carousels** (memes, comic strips, progressive visual stories + background music) and **LinkedIn PDF Carousels** (no music, long-form copy-ready posting kit + downloadable multi-page PDF export). |
| **Social Publishing Pipeline** | **Zernio** | End-to-end OAuth connector and publishing pipeline for Instagram (Reels & Carousels), YouTube Shorts, LinkedIn, X, and Reddit — supporting instant publish, scheduled **Auto-Post** calendar sync, and a live Publish Inbox. |
| **Content Development & Analytics Tracking** | **ClickHouse** | Tracks content generation pipeline telemetry, iteration scores, and synced social performance metrics (with automated 4-hour YouTube & Instagram → ClickHouse sync). |
| **Agent Interoperability & Auth** | **MCP Server** (`/mcp`) + **Clerk** | Exposes brand DNA, wiki, Judge scoring, and VectorReel generation tools over JSON-RPC MCP for external coding/marketing agents, with optional Clerk auth and scoped API keys. |
| **Security & Static Analysis** | **Aikido Security** | Continuous SAST, dependency, and secret scanning — all Critical, High, and Medium vulnerabilities resolved ([Aikido Security scan screenshot](./docs/aikido-security-scan.jpg)). |

---

## Security Verification (Aikido Security)

Scanned and verified with **Aikido Security** ([view full Aikido scan results](./docs/aikido-security-scan.jpg)) — 16 issues resolved including ClickHouse parameterized queries, sanitized `DOMParser` SVG mounting, strict HTTP(S) URL validation, `defusedxml` parsing, path-traversal containment, SSRF guards, and upgraded `numpy`.

![Aikido Security scan showing 16 resolved issues](./docs/aikido-security-scan.jpg)

---

## Key Features

- **Brand Onboarding & Blueprint Studio**: Paste a URL or brief to synthesize a complete Brand Brain — colors, typography, real brand logo extraction, tone/voice rules, pillars, audiences, and initial 4-week strategy.
- **Interactive Strategy Calendar & Campaign Planner**:
  - Real calendar views (4-Week, Month, Week) with drag-and-drop rescheduling and channel best-practice peak times.
  - Clear visual generation states (neutral planned → amber generating → emerald generated) plus connected-account indicators.
  - **2-Step Manual Post Composer**: Pick **Platform** (`Instagram`, `YouTube`, `LinkedIn`, `X`, `Reddit`, `Blog`) and **Content Type** (`Reel`, `IG Carousel`, `YouTube Short`, `LinkedIn PDF Deck`, `LinkedIn Post`, `X Thread`, `Reddit Post`, `Editorial Article`).
  - **Multi-Channel Campaign Planner**: Configure start date, duration (`1 Week` – `1 Month` or custom `2–60` days), posting pace, target channels, and Brand Promo Outro policy to generate a cohesive campaign arc directly onto the calendar.
- **Generated Assets Hub**: Unified gallery for Reels, Instagram Carousels, LinkedIn PDF Decks, and written posts — with accurate audio-synced playback, post-generation Brand Promo Outro toggling (append/remove final cut or promo slide anytime), and one-click Zernio publishing or manual LinkedIn PDF download + copy kit.
- **Competitor Intelligence & Brand Wiki**: Editorial competitor matrix, whitespace map, and living markdown wiki connected to an interactive Knowledge Graph.

---

## Repository Structure

```text
.
├── backend/
│   ├── app/
│   │   ├── main.py                 # FastAPI entrypoint, media serving & SSE streams
│   │   ├── config.py               # Environment & integration settings
│   │   ├── mcp_vectorreel.py       # VectorReel MCP tools
│   │   ├── fab16/
│   │   │   ├── ai_svc.py           # Brand DNA, competitor synthesis, campaign & copy planning
│   │   │   ├── auth.py             # Clerk JWT & scoped MCP API key verification
│   │   │   ├── graph_svc.py        # Brand Knowledge Graph builder
│   │   │   ├── mcp_server.py       # Fab16 Brand Center MCP server (/mcp)
│   │   │   ├── models.py           # Pydantic schemas for BrandBrain, schedules & campaigns
│   │   │   ├── routes.py           # REST API endpoints (/api/brands/*)
│   │   │   ├── services.py         # Brand lifecycle, schedule, campaign & Auto-Post orchestration
│   │   │   ├── social_analytics.py # Zernio social metrics -> ClickHouse sync
│   │   │   └── storage.py          # Local disk + optional Firestore/GCS persistence & SKILL.md export
│   │   └── services/
│   │       ├── pipeline.py         # F13 / VectorReel end-to-end video generation pipeline
│   │       ├── gemini_svc.py       # Gemini 4 Hydrogen storyboard, SVG scene & review calls
│   │       ├── espresso_svc.py     # Espresso OpenAI-compatible inference client
│   │       ├── reviewer_svc.py     # Multimodal AI Director visual + continuity audit
│   │       ├── renderer_svc.py     # Headless vector-to-MP4 + audio + outro renderer
│   │       ├── carousel_svc.py     # Nano Banana 2.1 IG Carousels & LinkedIn PDF exporter
│   │       ├── gradium_svc.py      # Gradium TTS synthesis, preview & voice cloning
│   │       ├── tavily_svc.py       # Tavily live web & competitor search
│   │       ├── zernio_svc.py       # Zernio social OAuth, publishing & scheduling
│   │       └── clickhouse_svc.py   # ClickHouse event & content performance telemetry
│   ├── Dockerfile
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── app/                    # Next.js App Router pages (/, /brand/[id], /studio, /sign-in, /sign-up)
│   │   ├── components/
│   │   │   ├── fab16/              # Brand Workspace, Calendar, Campaign Planner, Carousels, Voice Lab, Wiki, Competitors, Analytics
│   │   │   ├── ReelPlayer.tsx      # Audio-synced 9:16 Reel player
│   │   │   ├── PublishSocialModal.tsx # Zernio multi-platform publish & schedule UI
│   │   │   └── StudioApp.tsx       # Standalone VectorReel Studio UI
│   │   └── lib/                    # Typed API clients & brand theming
│   ├── Dockerfile
│   └── package.json
├── deploy-gcp.sh                   # Cloud Run + Firestore + GCS + Cloud Scheduler deployment script
└── .env.example                    # Template environment variables
```

---

## Local Development Setup

### Prerequisites
- **Python 3.12+** with [`uv`](https://docs.astral.sh/uv/)
- **Node.js 20+** and `npm`
- **FFmpeg** installed on your PATH (for video/audio rendering)

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the repository root and fill in your API keys:

```bash
cp .env.example .env
```

Core variables:
- `GEMINI_API_KEY` — Gemini 4 Hydrogen & Nano Banana 2.1 image generation
- `ESPRESSO_API_KEY` — Espresso inference endpoint
- `GRADIUM_API_KEY` — Gradium expressive voiceover & voice cloning
- `TAVILY_API_KEY` — Live competitor & brand web research
- `ZERNIO_API_KEY` — Social media OAuth, scheduling & publishing
- `CLICKHOUSE_HOST`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` — Content telemetry & social analytics tracking *(optional for local runs)*
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `FAB16_REQUIRE_AUTH` — Clerk auth *(optional; defaults to open local mode when `FAB16_REQUIRE_AUTH=0`)*

### 2. Start the Backend (FastAPI on `:8000`)

```bash
cd backend
uv sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 3. Start the Frontend (Next.js on `:3000`)

```bash
cd frontend
npm install
npm run dev -- --port 3000
```

Open **http://localhost:3000** for the Fab16 Brand Center (and **http://localhost:3000/studio** for the standalone VectorReel Studio).

---

## Cloud Deployment (Google Cloud Run)

A turnkey deployment script is included in `deploy-gcp.sh` that provisions:
- **Cloud Run** services for both backend (gen2 with persistent GCS mount) and frontend
- **Firestore** (Native mode) + **Google Cloud Storage** for Brand Brain & compiled `SKILL.md` / `tokens.json` persistence
- **Cloud Scheduler** job syncing YouTube & Instagram metrics into ClickHouse every 4 hours

```bash
export GCP_PROJECT_ID="your-gcp-project-id"
./deploy-gcp.sh
# Or backend-only if hosting the frontend on Vercel:
./deploy-gcp.sh --backend-only
```
