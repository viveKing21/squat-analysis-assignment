# Build note — SquatLens

## Hip tracking update (skill 1.1)

The original frame-by-frame detector sometimes places the hip close to the elbow
during descent even with visibility near 1.0. The player also used raw detections
while the engine smoothed coordinates and then smoothed the derived angles again.

- `hip_tracking.py` anchors each side on a visible, nearly straight standing leg.
  Pyramidal Lucas–Kanade optical flow follows a 3 × 3 grid around the hip. At least
  five points must agree on motion and track back to their previous positions.
  The tracker uses the previous sampled image only, limits its long edge to 720
  pixels, expires after six seconds and resets on missing or multiple people.
- The motion estimate gets more weight when it restores a shortened projected
  thigh toward the standing length. The tracker never enforces a fixed bone
  length or applies a constant vertical shift. Textureless clothing, perspective,
  unusual stance and failed standing anchors can still degrade the estimate.
- When the ankle is normally stationary, a simultaneous ankle jump and shank
  shortening invalidate the sample. The player interpolates between observations
  at most 0.3 seconds apart. Invalid samples cannot produce a depth verdict.
  The engine smooths the selected coordinates once with a five-sample quadratic
  Savitzky–Golay filter and exports them for the skeleton and angle overlays.
- The skill's depth standard is unchanged. The engine withholds a verdict when
  the original and stabilized hip disagree about the outcome or when the margin
  lies within 8% of the knee-to-ankle length of the threshold. This allowance is
  a configurable engineering heuristic without clinical calibration.
- The updated [visual review and API results](evidence.md) supersede the earlier
  depth and angle claims below. The historical provider and Docker runs predate
  the update. The current verification used the in-process API with LLM calls
  disabled, Node overlay tests and a Webpack build using local Geist font files.
  Local server binding and Docker access were unavailable during this review.

## Original implementation and verification

## 1. What shipped

SquatLens is a monorepo with a **Python FastAPI analysis engine** (all CV/ML processing and
the LLM agent) and a **Next.js 16 UI** (presentation only). A user can upload a side-view
barbell squat video, watch upload/processing stages, see a frame-synced annotated player
(skeleton, live angles, bar path, midfoot, depth guide, timeline markers, evidence keyframes),
read per-repetition findings with citations/quotes/measurements/cues/uncertainty, inspect the
document-derived skill at `/skill`, and download the raw result JSON.

The working end-to-end flow was verified on the assignment's common sample and on a difficult
split-screen recording (explicit “not assessable” outcome). Screenshots and result JSON are in
`docs/evidence/`.

## 2. Architecture and critical path

```
web/  (Next.js 16.5 App Router, Tailwind v4, lucide-react, custom canvas overlay)
  app/page.tsx → components/analyze-experience.tsx     state machine: idle → uploading → processing → completed/failed
    ├─ components/landing.tsx                           upload/drag-drop, requirements, skill glance
    ├─ components/processing-view.tsx                   upload progress + staged processing + failure view
    └─ components/workspace.tsx                         header, JSON download, blocked view, layout
         ├─ components/video-player.tsx                 <video> + <canvas> overlay via requestAnimationFrame
         ├─ keyframes strip + legend                     engine-served JPEGs
         └─ components/feedback-panel.tsx               overall summary, retry-feedback banner, filters,
              └─ FindingCard                            verdict/provenance/measurement/cue/uncertainty/source
  app/skill/page.tsx → components/skill-view.tsx        fetches GET /api/skill and renders the inspectable skill
  lib/api.ts  types.ts  format.ts  overlay.ts           engine client, TS types, formatters, pose/bar interpolation

engine/  (Python 3.12, FastAPI, MediaPipe, OpenCV, SciPy, NumPy, OpenAI SDK, Pydantic)
  app/main.py                                           HTTP API, CORS, upload streaming/limits, frame serving
  app/jobs.py                                           in-memory JobStore, background thread, 1-job semaphore, retention cleanup
  app/pipeline/pipeline.py                              orchestrates validate → pose+bar → metrics/reps → keyframes → assess → agent → result
    ├─ pose.py                                          MediaPipe PoseLandmarker (IMAGE, num_poses=2) + distinct-person de-dup
    ├─ bar.py                                           Hough seed + template tracker (plate) and wrist/shoulder proxy fallback
    ├─ reps.py                                          find_peaks on bar-y (or hip-y) signal + standing boundaries
    ├─ metrics.py                                       angles, depth margin, series cleaning, side selection, midfoot, bar deviations
    └─ agent.py                                         skill prompt + evidence JSON + keyframes → JSON → Pydantic validation
  app/skill/loader.py                                   loads/validates SKILL.md + criteria.yaml fresh on every analysis
  app/skill/evaluator.py                                deterministic rule engine + agent finding merge + fallback/summary
  skills/squat/criteria.yaml + SKILL.md                 the document-derived skill (repo-level, bind-mounted in Compose)
```

**Critical path for one video:**
`POST /api/analyses` (`main.py`) → `JobStore.start` → `run_analysis` (`pipeline.py`):
1. `validate_video` → `probe_video` (ffprobe with OpenCV fallback) enforces duration, size, resolution, fps.
2. `_sample_frames_and_track` sequentially decodes the clip, samples at 12 fps, runs PoseLandmarker
   in IMAGE mode, filters poses by core-joint visibility, merges near-duplicate detections of the
   same person (torso-centre distance), picks a consistent primary person, and runs the OpenCV plate
   tracker seeded on the first frame.
3. `_build_bar`: choose plate tracker if its observed fraction / confidence pass the skill's
   `quality_rules`; else wrist/shoulder proxy; else unavailable. Smooth with Savitzky–Golay.
4. `choose_side` → side series → smoothed angles + depth margin. Midfoot = median midpoint of
   heel/toe landmarks. Bar deviation per sample = signed horizontal offset in foot lengths.
5. Rep detection on smoothed bar-y (fallback hip-y): `scipy.signal.find_peaks` → bottom peaks, and
   standing start/end as local minima between peaks. Early-ascent sample = bottom + 0.35 s.
6. Global quality gates: `multiple_people_frame_fraction`, `min_tracking_valid_fraction`,
   `min_reps_required`. Any blocking issue → no findings, no LLM call, explicit not-assessable report.
7. Keyframes (standing, rep bottom, rep early ascent) saved as JPEGs from the original video.
8. `evaluator.evaluate_deterministic` applies criteria marked `evaluation: deterministic` (metric,
   operator, threshold, required inputs, visibility gates) per rep from `criteria.yaml`.
9. `_run_feedback` → `agent.run_agent` if LLM configured: system prompt = `SKILL.md` + global
   rules + verdicts + assumptions + agent criteria; user message = evidence JSON + labelled keyframes.
   Output is parsed/validated with Pydantic (1 retry) and merged by `evaluator.build_agent_findings`:
   deterministic verdicts/measurements are never altered; only explanations/cues may be rewritten;
   missing/invalid agent findings become `cannot_assess`.
10. Result JSON is stored in the job; the browser polls every 0.8 s and draws overlays from the
    returned landmarks/bar points against its **local** object URL.

### API
`POST /api/analyses`, `GET /api/analyses/{id}`, `POST /api/analyses/{id}/feedback`,
`GET /api/analyses/{id}/frames/{name}`, `GET /api/skill`, `GET /api/health`.

## 3. Document → skill design

`skills/squat/criteria.yaml` is the single source of truth. It is validated on load (required
sections, criterion fields, evaluation/observability enums, deterministic measurement fields,
assumption references, unique ids) and reloaded on **every** analysis, so edits apply to the next
run without code changes or restarts.

**12 criteria** (`reference_page` is 1–35; supplied PDF page = ref + 3):

| Criterion | Mode | Side-view | Ref page (PDF) | Rule / handling |
|---|---|---|---|---|
| `depth` | deterministic | yes | 2 (5), supports 15/35 | `depth_margin >= 0.0` frame heights, threshold provenance **document**; patella-top offset is an assumption |
| `bar_path_midfoot` | deterministic | partial | 11 (14), supports 6/8/11 | `max_abs_bar_deviation_foot_lengths <= 0.10`, provenance **implementation_assumption** |
| `back_angle` | agent | partial | 22 (25), supports 32/35 | Agent sees bottom/early angles + keyframes; document says “about 45°” and warns too vertical/horizontal; no invented cutoffs |
| `hip_drive` | agent | partial | 22 (25), supports 32/35 | Agent compares bottom vs +0.35 s keyframes + angle change |
| `gaze_direction` | agent | partial | 26 (29), supports 35 | Agent judges head/chin; `cannot_assess` if occluded/too small |
| `bar_placement_on_back` | agent | partial | 13 (16), supports 35 | Agent only if upper back/bar visible; often `cannot_assess` with plates |
| `knee_tracking` | not_assessable | no | 14 (17), supports 35 | Frontal-plane; needs front/rear view |
| `stance_width_toe_out` | not_assessable | no | 19 (22), supports 35 | Frontal-plane; needs front/rear/overhead view |
| `grip_wrist_elbows` | not_assessable | no | 28 (31), supports 28 | Hands/elbows occluded in side view |
| `spine_position` | not_assessable | no | 22 (25), supports 32 | Two-point torso line cannot measure spinal curvature |
| `rack_height_and_racking` | not_assessable | no | 26 (29), supports 30 | Usually outside the clip |
| `breathing_bracing` | not_assessable | no | 32 (35) | Not visible in video |

**Why the split:** the assignment warns against invented precision and unsupported thresholds.
Only depth and the bar-over-midfoot rule have a computable structure in the document; everything
else is qualitative or invisible from a single side view. The LLM therefore never decides a
measurable verdict; code does. The document gives almost no numeric tolerances, so the only two
numeric engineering choices are disclosed in `assumptions` and on every affected finding:

- `patella_top_offset = 0.06 × shank length`: MediaPipe's knee landmark approximates the joint
  centre, which sits slightly below the document's “top of the patella”.
- `bar_deviation_tolerance = 0.10 foot lengths`: absorbs tracker/landmark noise; explicitly not a
  document threshold.
- `midfoot_definition`, `bar_position_estimate`, `sampling_rate` (12 fps), `camera_assumption`.

The `/skill` page renders all criteria, quotes, supporting sources, agent guidance (inside agent
criteria), assumptions, global rules, verdict definitions and the raw `SKILL.md`.

## 4. Measurement & tracking decisions (what was tested)

- **Pose model selection** on the common sample (40 sampled frames, IMAGE mode, CPU):
  `lite` 23 ms/frame / 0 misses; `full` 25 ms/frame / 4 misses; `heavy` 42 ms/frame / 1 miss.
  `heavy` was chosen for coverage/landmark quality; full video takes ~5 s on the 7.9 s sample.
  VIDEO mode was tried first but lost 8–18 frames, especially near the bottom; IMAGE mode with
  `num_poses=2` re-detects each sampled frame and missed 4/118 in the exploratory pass, 1/95 in
  the final run (interpolated/flagged).
- **Duplicate detections:** `num_poses=2` frequently returned two near-identical poses for the
  same lifter (same torso centre). Counting raw poses would falsely block normal videos. We
  cluster by torso-centre distance (0.12 of frame diagonal) and count only spatially distinct
  people; the common sample reports 0% multi-person, the split-screen clip 39% (two people).
- **Bar tracking:** pure Hough circles were unreliable at the bottom (picked background circles).
  Final approach: Hough circle seed near the upper-body anchor on frame 0, then OpenCV
  normalized cross-correlation template tracking in a local search window, with re-acquisition
  and a wrist/shoulder pose-proxy fallback. On the common sample: 100% observed frames, mean
  correlation 0.715, plate radius ≈63 px; trail visually checked against the plate hub across the
  whole clip (sheet retained during development). Always labelled **estimated**.
- **Midfoot:** median midpoint of visible heel and foot-index landmarks (document: halfway between
  ends of the sole). Common sample: x≈0.603, foot length≈0.146 of frame width, facing left.
- **Depth:** `(hip_y − (knee_y − 0.06 × shank_px)) / frame_height` at the bottom sample.
- **Reps:** smoothed bar-y peaks (`prominence 0.03`, distance 0.7 s); fallback hip-y if no usable
  bar. Sample: 2 reps, bottoms at frames 62 (2.067 s) and 188 (6.267 s).
- **Blocking quality:** multiple people ≥25% of samples, valid tracking <60% of samples, or no
  reps → report is a not-assessable page with reasons; no scoring, no LLM call.

Observed results on the common sample:
- Depth margins −0.0402 and −0.0308 frame heights → **does not meet** (hip joint estimated above
  patella top by ~4.0% / 3.1% of frame height; near/borderline parallel — uncertainty disclosed).
- Bar path worst deviation 0.454 and 0.427 foot lengths from midfoot; at the bottom +0.370 /
  +0.282 foot lengths **forward** of the midfoot → **does not meet** (against the disclosed
  0.10 tolerance). Visually verified plate tracking; the drift is real and larger than tracker noise.
- 4 deterministic findings `does_not_meet_standard`; 8 agent findings `cannot_assess` in the
  evidence run only because no LLM key was configured (see §6/§9).

## 5. Agent design

- **Provider/model:** OpenAI-compatible client (`openai` Python SDK), default base URL
  `https://openrouter.ai/api/v1`, default model **`particle-ai/particle-1:free`** (free
  vision-language model on OpenRouter; supports text + image input, JSON mode) with
  `openrouter/free` as fallback and up to 4 retries with exponential backoff for
  rate-limited/busy free providers (`LLM_TIMEOUT_S=120`, `LLM_MAX_TOKENS=6000`). NVIDIA
  Nemotron 3.5 Super VL was tried first as requested, but its image endpoint returned upstream
  HTTP 503 (`content safety screening is temporarily unavailable`) and the Gemma free models
  were rate-limited upstream; Particle-1 accepted images and completed the full call. Swap to
  any other model via `LLM_MODEL`.
- **Prompt:** `SKILL.md` + global rules + verdict definitions + implementation assumptions + the
  4 agent criteria with their `agent_guidance` (~18 KB system prompt). User message: video meta,
  quality, bar/midfoot summary, per-rep metrics and quality, deterministic findings (with IDs,
  verdicts, measurements and default text/cues), keyframe references, followed by labelled JPEG
  images (standing + bottom + early ascent per rep, capped at 16; 5 images for the sample).
- **Output contract:** JSON object `{overall_summary, key_takeaway, agent_findings[],
  deterministic_text[]}` requested with `response_format: json_object`, parsed with Pydantic,
  one corrective retry on invalid JSON/validation failure.
- **Guardrails after the call:**
  - agent findings are accepted only for known agent criteria and detected rep indices; invalid
    verdict strings/unknown ids are dropped; expected pairs missing from the response become
    `cannot_assess`;
  - evidence frame/time outside a rep's frame range is replaced with the rep is bottom;
  - deterministic findings only receive rewritten explanation/cue; verdict, measurement,
    threshold and provenance are untouched;
  - agent source citations are attached from the skill, not trusted from the LLM;
  - `not_assessable` criteria are never sent for scoring; blocking quality issues skip the LLM;
  - LLM unavailable/failed → deterministic findings are still returned, agent criteria are
    `cannot_assess`, and the UI offers **Retry AI feedback** (`POST /api/analyses/{id}/feedback`).
- **Live run (23 Dec 2026, Docker stack):** `particle-ai/particle-1:free` completed the real
  request in 45.8 s (whole job 59.5 s including pose/bar tracking) with 8,472 prompt tokens and
  2,938 completion tokens, $0 on the free tier. Result: **2 meets / 4 does not meet / 6 cannot
  assess**. Deterministic depth and bar-path verdicts/measurements were untouched; the agent
  rewrote their explanations/cues using the supplied measurements; it returned
  `hip_drive=meets_standard` for both reps from the keyframes and metrics; it correctly marked
  gaze and bar placement `cannot_assess` because the plate occludes the head and upper back;
  and it conservatively marked the ~66°/65° back angle `cannot_assess` (“more upright than the
  ~45-degree cue but not clearly vertical”). A second live run gave `back_angle=meets_standard`
  (4 meets / 4 does not meet / 4 cannot assess), showing minor run-to-run variation on that
  qualitative borderline criterion while all deterministic verdicts stayed identical.
- **Mock verification retained:** a local OpenAI-compatible mock server also verified the
  schema/merge path deterministically (agent findings across 2 reps, text overrides, token
  usage, missing/invalid findings → `cannot_assess`). Request inspection confirmed 2 messages,
  an 18,287-character system prompt containing `SKILL.md`/rules/assumptions/agent criteria,
  5 labelled keyframe images and the full evidence JSON.

## 6. Frontend decisions

- Next.js 16.5 (App Router, Turbopack, React Compiler) + Tailwind v4 + lucide-react; no component
  library to keep the bundle and styling predictable. System Geist fonts via `next/font`.
- Single-page analysis flow keeps the **local object URL** alive (no re-download from server for
  playback); `/skill` is a separate inspectable page. No auth/DB.
- Canvas overlay runs a `requestAnimationFrame` loop, resolves nearest/interpolated pose and bar
  position at `video.currentTime`, maps normalized coordinates into the video's `object-contain`
  rectangle (verified in Chrome at 1440×1000 and 390×844 mobile), and draws under-strokes for
  contrast. Layer toggles: Skeleton, Angles, Bar path, Depth guide. Timeline shows rep spans and
  finding markers; rep chips, finding timestamps and keyframe thumbnails seek/pause the player.
- Semantics/accessibility: verdict colour + icon + text, focus rings, `aria` roles on tabs/progress,
  reduced-motion CSS, keyboard-operable upload zone.
- `ProcessingView` maps engine stages to a checklist and overall %; failures show the engine's
  specific message plus recording tips and retry options.

## 7. Time spent

- **Actual build time:** roughly **one hour** of wall-clock time in a single AI-assisted session
  (OpenCode), including environment setup, sample download/transcode, implementation, visual
  verification, tests and documentation. No prior codebase existed.
- Without an agent, this scope (Python CV pipeline + Next UI + skill + tests + docs) is
  realistically a 4–6 hour build. Time-box was not exceeded.

## 8. Costs (approximate)

| Item | Cost |
|---|---|
| Pose tracking (MediaPipe, CPU) | $0 marginal — self-hosted; ~5 s for the 7.9 s common sample, ~28 s for the 31.5 s split-screen clip on this Apple-silicon machine |
| Bar tracking / metrics / deterministic assessment | $0 marginal (OpenCV/SciPy) |
| LLM agent | 1 call per video. **Measured live on the common sample:** 8,472 prompt tokens (skill + evidence + 5 keyframes) + 2,538–2,938 completion tokens; 33–46 s latency. **$0** on `particle-ai/particle-1:free`. If switched to a paid Flash/Haiku-class model roughly **<$0.01–0.03/video**; Sonnet/GPT-4o-class **~$0.03–0.10/video**, depending on pricing and rep count |
| Hosting | Local $0; Compose on any Docker host; a 1 GB RAM VM/Fly/Render class instance is sufficient (~$5–10/month). Managed serverless not used because OpenCV+MediaPipe video workload suits a small container |
| Build tools | AI coding-agent subscription + free/open-source libraries; no paid SaaS, vector DB or GPU |

## 9. Key trade-offs

- **Server-side Python over in-browser MediaPipe:** solves Safari/low-end-device load and gives
  access to OpenCV, at the cost of upload latency, temp storage and a second service to run. Chosen
  after evaluating client-side MediaPipe; low-end phones would otherwise bear the compute.
- **IMAGE-mode pose over VIDEO tracking:** more robust when a plate occludes the upper body; no
  temporal smoothing from the tracker, handled by Savitzky–Golay + interpolation flags.
- **Deterministic rules over LLM scoring for measurable criteria:** accuracy and reproducibility
  win; LLM is limited to the qualitative criteria and coaching language.
- **No RAG/vector DB:** the skill is small structured YAML/Markdown loaded whole. Cheaper, more
  inspectable and deterministic grounding than retrieving chunks of a 35-page PDF at runtime.
- **Explicit cannot-assess / blocking quality gates:** fewer scores, but no invented precision.
- **Canvas overlays instead of rendered MP4:** satisfies the annotation requirement with instant
  playback, no re-encode cost or storage; loses shareable annotated video export.
- **10% foot-length bar tolerance and 6% patella offset:** pragmatic engineering choices labelled
  as assumptions rather than silently baked in.

## 10. Known limitations / unresolved

1. **Live LLM feedback is now verified, but only with one free model and one video.**
   `particle-ai/particle-1:free` completed the live agent run (see §5). NVIDIA Nemotron 3.5
   Super VL (the initially requested free model) returned upstream HTTP 503 on image requests
   during testing and Gemma free models were rate-limited, so they are not verified live.
   Free-model availability and latency vary (33–46 s agent time observed); qualitative
   judgments at the document's approximate cues are slightly nondeterministic across runs
   (`back_angle` at ~66° was `meets_standard` once and `cannot_assess` once). The pre-key run
   is archived in `docs/evidence/common-sample-result.json`; the live run is
   `docs/evidence/common-sample-live-result.json`.
2. **Docker Compose was verified on 23 Dec 2026 (follow-up).** Initial `docker compose up` hit
   host port 3000 already allocated by an unrelated container (`heydoc-gateway-api-1`), and the
   first engine container lacked `libEGL.so.1` for MediaPipe in `python:3.12-slim`. Fixed by
   making the web host port configurable (`WEB_PORT`, local `.env` uses 3100; CORS allows 3000 and
   3100) and adding `libegl1 libgles2 libgl1 libglib2.0-0 libgomp1 libsm6 libxext6 libxrender1
   libx11-6 libxcb1` to `engine/Dockerfile`. Rebuilt: engine healthy on :8000, web on :3100, and
   the common-sample browser flow passed through the Docker stack (12 findings, 0 console errors).
3. **Single assessable real video** verified (`common-sample`). The difficult split-screen clip
   verifies the blocked path only. Accuracy on other lifters, rack angles, lighting, clothing,
   close-ups, multiple sets or ≥60 s clips is not established.
4. **Bar tracking** needs a visible plate face and a decent frame-0 seed; otherwise falls back to
   wrist/shoulder proxy (often low quality when arms are hidden) and the bar criterion may become
   `cannot_assess`. Tracker can drift under heavy motion blur.
5. **Depth near parallel** is sensitive to hip/knee landmark placement, camera tilt and clothing.
   The common sample is borderline: our estimate places the hip slightly above the patella top;
   the finding is honest about uncertainty but a coach may disagree by a centimetre or two.
6. **Occlusion:** plates hide arms/shoulders in the common sample; gaze and bar placement are
   usually `cannot_assess`. Spine position could be judged coarsely by a human coach from a clear
   side view; we deliberately do not score it automatically.
7. **Rep detection** uses the bar signal; unusual pauses or very shallow dips could be missed;
   non-squat bar movement could be counted as a rep if it has sufficient prominence.
8. **No annotated MP4 export, no auth, no persistence, in-memory jobs (lost on restart), single
   worker semaphore, temp files retained up to 2 h.** Not production-hardened.
9. **Video codec/browser playback:** evidence sample is H.264/AAC; the engine can decode more
   codecs via OpenCV/ffmpeg but the browser can only preview formats it supports (overlay still
   works for analysis results if the local video fails, with a fallback message).
10. **Time/accuracy of heavy model on large 60 s videos** on small hosting may approach 60–90 s;
    limits are disclosed in the UI; no async queue beyond one job at a time.

## 11. If there were more time

- Add an integration test against a real provider key and capture a live agent evidence run.
- Build and run Compose in CI; add GitHub Actions for pytest/build/E2E.
- Improve bar tracking with plate-circle refinement (Hough near predicted centre + Kalman
  smoothing), confidence calibration and a manual seed-correction UI.
- Allow a calibration step for camera tilt / midfoot, and add an optional front-view upload for
  stance/knee-tracking criteria.
- Server-rendered annotated MP4 export and shareable report link.
- More real videos across lighting/angles to calibrate visibility thresholds and depth offset.
