# SquatLens — AI barbell squat analysis

A consumer-facing web app that accepts a **side-view barbell squat video**, tracks the
movement and barbell, returns **frame-synchronised annotations**, and gives
**per-repetition feedback grounded in the supplied "The Squat" reference document** — not
generic gym advice.

The document is distilled into an inspectable agent skill (`skills/squat/SKILL.md` +
`criteria.yaml`). The skill drives both a deterministic measurement engine and an embedded
LLM feedback agent. When a video (or a single criterion) cannot be assessed reliably, the app
says **cannot assess** instead of inventing a verdict.

![Original and refined hip positions on the common sample](docs/evidence/hip-tracking.png)

The orange ring shows the original MediaPipe hip. The green dot shows the estimate
used by the player and the report. The original point drifts toward the elbow at the
bottom of both reps. The motion check keeps the marker on the shorts, but the exact
hip crease remains uncertain. Both depth findings now say **Cannot assess**.
[See the tracking review](docs/evidence.md) for measurements and limitations.

## What it does

- **Upload** MP4 / MOV / WebM (up to 100 MB, 1.5–60 s, ≥480p) with real upload progress,
  processing stages, validation errors, and an optional one-click common sample.
- **Track** shoulders, hips, knees, ankles, heels and toes with MediaPipe Pose on the Python
  engine at 12 samples/second; follow the weight plate with OpenCV for an estimated bar path;
  estimate the midfoot from heel/toe landmarks.
- **Annotate** the local video with canvas overlays synced to playback: skeleton, live
  hip/knee/back angles, bar-path trail (colour-coded against the skill tolerance), estimated
  midfoot line, deviation readout, hip vs estimated patella-top depth guide, rep shading,
  finding markers on the timeline.
- **Detect** every repetition and its bottom / early-ascent evidence frames.
- **Assess** every rep against 12 document-derived criteria with evidence, source page,
  quote, measurement, coaching cue, uncertainty and provenance:
  - 2 deterministic rules (depth, bar path over midfoot) computed in code from the skill;
  - 4 agent criteria (back angle, hip drive, gaze, bar placement on back) judged by the LLM
    agent from metrics + keyframes, with `cannot_assess` when unclear;
  - 6 criteria a side view cannot assess (stance, knees-out tracking, grip/wrists, spine
    position, rack safety, breathing) — listed honestly, never scored.
- **Be explicit** about estimated points, low-confidence frames, implementation tolerances,
  blocking video-quality issues (split-screen / multiple people, low tracking, no reps), and
  when LLM feedback is unavailable.
- **Inspect** the whole skill, sources, quotes, agent instructions and assumptions at `/skill`.

## Repository layout

```
squat-analysis-assignment/
├─ skills/squat/                 # the document-derived skill (single source of truth)
│  ├─ SKILL.md                   # instructions the embedded agent reads
│  └─ criteria.yaml              # criteria, rules, quotes, page cites, assumptions
├─ engine/                       # Python 3.12 FastAPI analysis engine
│  ├─ app/
│  │  ├─ main.py  jobs.py  config.py
│  │  ├─ skill/   loader.py  evaluator.py
│  │  └─ pipeline/ pose.py  bar.py  reps.py  metrics.py  pipeline.py  agent.py
│  ├─ models/pose_landmarker_heavy.task
│  ├─ tests/                     # 28 pytest unit/API tests
│  ├─ requirements.txt  Dockerfile  pytest.ini
├─ web/                          # Next.js 16 + Tailwind v4 UI (presentation only)
│  ├─ app/                       # / (upload → processing → workspace), /skill
│  ├─ components/                # uploader/landing, processing, video player, findings, skill
│  ├─ lib/                       # API client, types, formatting, overlay helpers
│  ├─ public/samples/            # bundled common sample for the one-click demo
│  ├─ scripts/e2e-smoke.mjs      # Playwright smoke test (Chrome)
│  └─ Dockerfile
├─ samples/                      # common sample + difficult split-screen clip
├─ scripts/                      # fetch-models.sh, fetch-samples.sh
├─ docs/                         # build note, AI-use note, evidence, screenshots, result JSON
├─ docker-compose.yml
├─ .env.example
└─ AI_Engineer_Hiring_Assignment.pdf   # assignment brief + reference document
```

## Quick start

### Option A — Docker Compose (recommended for reviewers)

Requires Docker Desktop (or another Compose-capable daemon).

```bash
cp .env.example .env        # optional: add OPENROUTER_API_KEY for AI feedback
docker compose up --build
# open http://localhost:3000   (or http://localhost:3100 if you set WEB_PORT=3100 — see below)
```

- `web` → http://localhost:3000 (UI host port; override with `WEB_PORT=3100` in `.env` if 3000 is already in use — the local `.env` in this workspace uses `3100` because another project holds 3000)
- `engine` → http://localhost:8000 (FastAPI docs at `/docs`, health at `/api/health`); its default CORS origins allow both 3000 and 3100
- `skills/` is bind-mounted read-only into the engine, so editing
  `skills/squat/criteria.yaml` changes the very next analysis without a rebuild.

> Docker Compose was verified on 23 Dec 2026: `docker compose up -d --build` builds both images,
> reports the engine healthy, serves the UI on `WEB_PORT` (local `.env` uses **3100** because an
> unrelated container already holds host port 3000), and the common-sample browser flow completes
> through the containerised engine. If 3000 is free, either remove `WEB_PORT` from `.env` or set
> `WEB_PORT=3000`; open `http://localhost:${WEB_PORT}`.

### Option B — Native local launch (verified)

Prerequisites: Python **3.12** (MediaPipe does not support 3.14 yet), [uv](https://docs.astral.sh/uv/),
Node 20+ with pnpm, optional `ffmpeg`/`ffprobe`.

```bash
# 1. Model file (already bundled in engine/models; this script re-downloads if missing)
./scripts/fetch-models.sh

# 2. Engine
cd engine
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000

# 3. Web (new terminal)
cd web
pnpm install
NEXT_PUBLIC_ENGINE_URL=http://localhost:8000 pnpm dev
# open http://localhost:3000
```

Then click **Try the common sample**, or upload `samples/common-sample.mp4` /
`samples/difficult-split-screen.mp4` / your own clip.

## Environment variables

Copy `.env.example` → `.env` at the repo root. The engine loads it automatically; never commit it.

| Variable | Default | Used by | Notes |
|---|---|---|---|
| `OPENROUTER_API_KEY` | — | engine | Primary LLM key. Also accepts `LLM_API_KEY` or `OPENAI_API_KEY`. Without any key, deterministic findings still work; agent criteria are marked `cannot_assess` and a **Retry AI feedback** button appears in the report. |
| `LLM_MODEL` | `particle-ai/particle-1:free` | engine | Free vision-language model on OpenRouter (NVIDIA Nemotron was tried first but its image endpoint returned upstream 503). Swap to any vision model ID if desired. |
| `LLM_FALLBACK_MODELS` | `openrouter/free` | engine | Comma-separated fallback model IDs tried when the primary model is busy/rate-limited. |
| `LLM_MAX_RETRIES` / `LLM_TIMEOUT_S` / `LLM_MAX_TOKENS` | `4` / `120` / `6000` | engine | Retry/backoff and output limits for the feedback agent. |
| `LLM_BASE_URL` | `https://openrouter.ai/api/v1` | engine | Any OpenAI-compatible endpoint (including local Ollama). |
| `LLM_DISABLED` | `0` | engine | Set `1` to force deterministic-only mode. |
| `LLM_MAX_IMAGES` | `16` | engine | Max keyframes sent to the agent per video. |
| `POSE_MODEL` | `heavy` | engine | `heavy`, `full` or `lite`; model path resolves to `engine/models/pose_landmarker_<name>.task`. |
| `SKILL_DIR` | `<repo>/skills/squat` | engine | `/app/skills/squat` in Compose. |
| `DATA_DIR` | system temp `/squatlens-jobs` | engine | Temporary job inputs/keyframes; cleaned after 2 h (`JOB_RETENTION_S=7200`). |
| `MAX_UPLOAD_MB` | `100` | engine | Upload limit. |
| `MAX_DURATION_S` / `MIN_DURATION_S` | `60` / `1.5` | engine | Clip length limits. |
| `WEB_ORIGIN` | `http://localhost:3000,http://127.0.0.1:3000` | engine (CORS) | Comma-separated allowed origins; `*` allowed. |
| `NEXT_PUBLIC_ENGINE_URL` | `http://localhost:8000` | web (build-time) | URL of the engine as seen from the **browser**. Rebuild the web app if changed. |

### Enabling the LLM feedback agent

The deterministic checks (depth, bar path) and all explanations/cues work without any API key.
The default model is **`particle-ai/particle-1:free`** on OpenRouter (free vision-language model), with **`openrouter/free`** as a fallback; the agent retries with backoff up to 4 times when a free provider is busy. `nvidia/nemotron-3.5-super-vl:free` was tried first as requested, but NVIDIA's endpoint returned upstream HTTP 503 (`content safety screening is temporarily unavailable`) for image requests, and the Gemma free models were rate-limited upstream, so the working free model `particle-ai/particle-1:free` is now the default. To enable the agent criteria (back angle, hip drive, gaze, bar placement), add a key:

```bash
echo 'OPENROUTER_API_KEY=sk-or-...' >> .env
# restart the engine (or `docker compose restart engine`), re-run a video, or press
# "Retry AI feedback" on an existing result.
```

A local `.env` has been prepared with an OpenRouter key, `LLM_MODEL=particle-ai/particle-1:free`
and `LLM_FALLBACK_MODELS=openrouter/free` (gitignored — never commit it). The live agent run
through the Docker stack before the hip tracking update succeeded: 12 findings (2 meets, 4 does not meet, 6 cannot assess),
agent latency 45.8 s, 11,410 tokens, $0 on the free tier. The deterministic depth/bar-path
verdicts and measurements were unchanged by the agent; it respected occlusion (marked gaze and
bar placement as `cannot_assess`) and explained the borderline back angle conservatively.
A second live run returned `back_angle=meets_standard` (4 meets / 4 does not meet / 4 cannot
assess) — free-model judgment at the document's approximate 45-degree cue is borderline, so
expect minor run-to-run variation in that qualitative verdict. The earlier pre-key evidence run
(`docs/evidence/common-sample-result.json`) is archived; `common-sample-live-result.json` and
the current screenshots show the live run.

## How it works

```
Browser (Next.js, presentation only)
  upload (XHR progress) ─► FastAPI engine
  poll GET /api/analyses/{id} every 0.8 s ◄─ status / stage / progress
  local <video> + <canvas> overlays ◄──────── result JSON (landmarks, bar path, reps, findings, keyframes)

FastAPI engine (Python 3.12)
  validate (ffprobe/OpenCV) → sample 12 fps → MediaPipe Pose (heavy, IMAGE mode, up to 2 poses)
  → de-duplicate same-person detections / count distinct people
  → OpenCV plate tracker (Hough seed + NCC template tracking) or wrist/shoulder proxy
  → smooth → rep detection → metrics → deterministic rules from criteria.yaml
  → if not blocked: LLM agent (SKILL.md + agent criteria + metrics + keyframes)
  → validate/merge agent output (never changes a deterministic verdict) → result JSON
```

Key properties:

- **Video processing is 100% on the Python engine**; the browser only uploads, polls and draws
  overlays against its local object URL. Consumer devices only upload and play back.
- **Measured vs estimated** is explicit everywhere: skeleton comes from pose landmarks; bar
  path and midfoot are labelled estimates; the 10% foot-length tolerance and 6% patella-top
  offset are disclosed as implementation assumptions, not document requirements.
- **The skill is reloaded on every analysis**, so a rule edit applies to the next run.
- **Failures are first-class**: wrong format/size (immediate), unreadable/short/long/low-res
  video (failed job with a specific message), multiple people / low tracking / no reps
  (explicit “not assessable” report), LLM unavailable (banner + retry, deterministic results kept).

### API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Status, pose model, LLM configured (never returns keys), limits |
| `GET` | `/api/skill` | Parsed skill: criteria, quotes, sources, assumptions, rules, `SKILL.md` |
| `POST` | `/api/analyses` | Multipart `file` → `202 {id}` (immediate format/size errors as JSON `{error:{code,message}}`) |
| `GET` | `/api/analyses/{id}` | `{status, stage, progress, error, result}` |
| `POST` | `/api/analyses/{id}/feedback` | Retry only the LLM feedback stage |
| `GET` | `/api/analyses/{id}/frames/{name}` | Keyframe JPEG used by the report |

## Changing a rule (live demo)

`skills/squat/criteria.yaml` holds the rules. For a temporary demo, change the
`bar_path_midfoot` measurement threshold from `0.10` to `0.50` and run the common sample
again. The measured offsets of 0.454 and 0.427 foot lengths now fall within the demo
limit. Restore the original value after the demo. The engine reloads the rules on
each analysis. The depth quality checks can withhold a verdict even when a computed
margin is available.
This behaviour is covered by `engine/tests/test_evaluator.py::test_changing_rule_in_skill_changes_verdict_without_code_change`.

Changing a rule that affects the agent (e.g. `agent_guidance` or `global_rules`) updates the
agent prompt on the next run; deterministic verdicts in agent text are rejected by the merge
layer.

## Verification

The overlay tests use Node 24’s built-in TypeScript support.

```bash
# Engine tests, including the bundled sample
cd engine && .venv/bin/python -m pytest

# Web: typecheck, lint, production build
cd web && pnpm typecheck && pnpm lint && pnpm test:overlay && pnpm build

# End-to-end smoke test (engine + web running; uses installed Google Chrome)
cd web && pnpm test:e2e
```

Recorded evidence (screenshots + result JSON) is in `docs/evidence/`; the write-up with what
was verified and what was not is in [`docs/evidence.md`](docs/evidence.md).

## Samples

| File | Source | Purpose |
|---|---|---|
| `samples/common-sample.mp4` | [youtube.com/shorts/TRvg083BrXY](https://youtube.com/shorts/TRvg083BrXY) (the assignment's common sample) | Required common-sample run: 406×720, 7.92 s, 2 reps |
| `samples/difficult-split-screen.mp4` | [youtube.com/watch?v=Xu7HycdqJnc](https://www.youtube.com/watch?v=Xu7HycdqJnc) | Difficult/unsuitable recording: two lifters side-by-side → explicit not-assessable result |

Both were transcoded to H.264/AAC MP4 for browser playback; clips are used only for local
verification/demo and credit belongs to their creators. `scripts/fetch-samples.sh` reproduces
them with `yt-dlp` + `ffmpeg`.

## Reference page numbering

Reference pages are cited as **1–35**, matching supplied PDF pages **4–38**
(`pdf_page = reference_page + 3`). Every criterion in `criteria.yaml` and every finding in the
UI shows its reference page, supplied-PDF page, section and quote.

## Known limitations (summary — full list in the build note)

- Free-model availability is variable: NVIDIA Nemotron's image endpoint returned upstream 503
  and the Gemma free models were rate-limited during testing; `particle-ai/particle-1:free`
  worked, with `openrouter/free` as fallback. Qualitative free-model judgments near the
  document's approximate cues can vary slightly between runs (e.g. back angle 66° was
  `meets_standard` in one run and `cannot_assess` in another).
- Docker Compose was executed and verified on 23 Dec 2026 (engine healthy, web on host port
  3100 via `WEB_PORT`, common-sample browser flow passed).
- Only one assessable real video was verified end-to-end; accuracy on varied gym footage,
  camera angles and lighting is not established.
- Bar position relies on a visible weight-plate face and a clean seed in the first frame; without
  it a wrist/shoulder proxy is used and labelled as an estimate. Midfoot and bar centre are
  estimates, not pose landmarks.
- Depth near parallel is sensitive to landmark placement; the patella-top offset is an
  assumption and every depth finding carries an uncertainty note.
- Arms/hands/shoulders are often occluded by plates, so gaze and bar placement are frequently
  `cannot_assess`.
- The report uses synchronised canvas overlays; annotated-video export (MP4) is not implemented.
- Jobs are in-memory with 2-hour temporary file retention; no auth/DB/multi-instance queue.

## Documentation

- [`docs/build-note.md`](docs/build-note.md) — architecture, critical path, model/tool choices, time, costs, trade-offs, limitations
- [`docs/ai-use.md`](docs/ai-use.md) — how AI was used, what was inspected, real mistakes caught and corrected
- [`docs/evidence.md`](docs/evidence.md) — common sample + difficult recording verification, screenshots, numbers, unresolved items
