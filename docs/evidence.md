# Evidence & verification

## Hip tracking review

![Hip estimates at standing, during descent and at both bottoms](evidence/hip-tracking.png)

The orange circles show the original hip detections from the archived sample JSON.
The green markers and lines use the current player coordinates on the same source
frames. Coordinates below use the original 406 × 720 image with the origin at top left.

| Frame | Phase | Original hip (x, y) | Updated hip (x, y) |
|---|---|---|---|
| 5 | Standing | (265, 470) | (263, 470) |
| 50 | Descent | (268, 549) | (283, 560) |
| 62 | First bottom | (255, 561) | (286, 587) |
| 188 | Second bottom | (248, 561) | (286, 591) |

Both reps still bottom out at frames 62 and 188. The first depth margin is −0.0028
of frame height, about 2 pixels above the estimated patella top. The second is
+0.0104, about 7 pixels below it. The first falls within the tracking allowance
and the second changes sign when the original hip is used. Both are **Cannot assess**.
The visible shorts provide evidence of movement but no anatomical ground truth.

The local API run with external feedback disabled returned 12 findings, including
two bar-path failures, two uncertain depths and eight unavailable agent judgments.
It retained 89 of 95 pose samples. Five spurious leg jumps and one missed detection
were excluded. The player flags short interpolations. A horizontally mirrored copy
selected the other side and yielded the same two bottom frames and depth verdicts.
The split-screen example still triggered the multiple-person block with no scores.

[Current sample result](evidence/common-sample-motion-result.json) ·
[Tracking method](build-note.md)

## Archived verification before hip refinement

The following screenshots, live-provider results and measurements document the
earlier implementation. Its depth verdicts and angles have been superseded.

All artifacts in this folder were produced by running the real engine + web app in this
environment. Raw results: `docs/evidence/run-manifest.json`,
`docs/evidence/common-sample-live-result.json`,
`docs/evidence/common-sample-result.json` (archived pre-key run),
`docs/evidence/difficult-split-screen-result.json`. Screenshots: `docs/evidence/01…08-*.png`.

> **LLM status in these runs:** live agent feedback is now verified with
> **`particle-ai/particle-1:free`** on OpenRouter (fallback `openrouter/free`, 4 retries with
> backoff). The Docker-stack run completed with `feedback_status: "completed"` — 2 meets / 4 does
> not meet / 6 cannot assess, 45.8 s agent latency, 11,410 tokens, $0 — and the current screenshots
> show that live result. NVIDIA Nemotron 3.5 Super VL was tried first as requested but its image
> endpoint returned upstream HTTP 503 (`content safety screening is temporarily unavailable`), and
> the Gemma free models were rate-limited upstream; the app handled that gracefully with a
> friendly banner + **Retry AI feedback**. The earlier pre-key deterministic-only run is archived
> as `common-sample-result.json`. A second live run returned `back_angle=meets_standard`
> (4 meets / 4 does not meet / 4 cannot assess); the ~66° back angle is a borderline qualitative
> call for the free model.

## 1. Common sample (required)

- **Source:** https://youtube.com/shorts/TRvg083BrXY (linked in the assignment)
- **Local file:** `samples/common-sample.mp4` (also bundled at `web/public/samples/` for the
  one-click demo), 406×720 portrait, 7.92 s, 30 fps, H.264/AAC after transcoding.
- **Run:** 5.0 s engine time; sampled 95 frames at 12 fps; 94/95 valid pose samples; side selected
  `left`; pose model `heavy`; 0% multi-person; blocked issues: none.

**Detected repetitions**

| Rep | Standing | Bottom | Early ascent | Back to standing |
|---|---|---|---|---|
| 1 | frame 5 · 0.167 s | **frame 62 · 2.067 s** | frame 72 · 2.400 s | frame 108 · 3.600 s |
| 2 | frame 108 · 3.600 s | **frame 188 · 6.267 s** | frame 198 · 6.600 s | frame 232 · 7.733 s |

Both bottoms match the visually inspected contact sheet: the sample contains two full squats.

**Landmark placement (verified visually)**

- Keyframes reviewed: `standing` (0.167 s), `rep1_bottom` (2.067 s), `rep1_early` (2.400 s),
  `rep2_bottom` (6.267 s), `rep2_early` (6.600 s).
- The original overlay missed the hip drift at both bottoms in the initial review
  (`04-workspace-common-rep1-bottom.png`). The upper body is partly occluded by the large weight
  plate; shoulders are present with high model visibility but are less trustworthy than the legs,
  and arms/wrists are mostly hidden. The app labels estimated/interpolated content and lists this
  occlusion in the uncertainty notes for gaze and bar placement.
- Chosen-side landmark visibility at rep 1 bottom: hip 1.00, knee 0.985, ankle 0.99, shoulder
  1.00; foot visibility mean over rep 0.95 (rep 2: 0.96/0.98/0.98/1.00, feet 0.85).

**Bar path (estimated by OpenCV plate tracker; verified visually)**

- Plate tracker seeded near the upper-body anchor on frame 0 (Hough circle radius ≈63 px);
  tracked with normalized cross-correlation on all 95 sampled frames: observed fraction 1.00,
  mean confidence 0.715 (rep 1 mean 0.695, rep 2 0.721).
- Visual check during development: the tracked centre stays on the plate hub through both reps;
  the drawn trail and current-marker follow the plate in the UI screenshot.
- Midfoot (heel/toe landmarks): x ≈ 0.603, foot length ≈ 0.146 of frame width, facing left.
- Results:
  - Rep 1: worst horizontal offset **0.454 foot lengths** from midfoot; at the bottom the bar is
    **0.370 foot lengths forward** of the midfoot.
  - Rep 2: worst **0.427** foot lengths; at the bottom **0.282 foot lengths forward**.
  - Both fail the skill's disclosed 0.10 foot-length tolerance (threshold provenance
    `implementation_assumption`). The drift is much larger than tracker noise and is visible in
    the overlay (red trail segments, red deviation chip).

**Original depth results (superseded)**

- Formula: `(hip_y − (knee_y − 0.06 × shank_px)) / frame_height` at the bottom sample.
- Rep 1: **−0.0402 frame heights** → hip joint estimated ~4.0% of frame height above the estimated
  top of the patella → **does not meet** (document threshold `>= 0.0`).
- Rep 2: **−0.0308 frame heights** (~3.1% above) → **does not meet**.
- Visual check with the depth guide overlay: both reps stop just above/around parallel with the
  hip line slightly above the patella-top line. This is a borderline case; the finding carries the
  uncertainty note about landmark/joint-centre approximation and camera tilt, and the patella
  offset assumption is disclosed. It is not presented as precise to the centimetre.

**Archived assessment output on the common sample**

- Rep-level metrics: bottom back angle 66.5° / 65.2°; bottom knee angle 87.2° / 80.1°; bottom hip
  angle 101.8° / 93.7°; early-ascent back-angle change −4.7° / −0.7°; hip vertical rise in early
  ascent +0.0126 / +0.0303 frame heights.
- Findings, live agent run (`common-sample-live-result.json`): 12 total across 2 reps —
  **2 meets, 4 do not meet, 6 cannot assess**.
  - `depth-rep1`, `depth-rep2`: **does not meet** (document requirement, Ref p.2 Fig 2-1, PDF p.5)
  - `bar_path_midfoot-rep1`, `bar_path_midfoot-rep2`: **does not meet** (Ref p.11 Fig 2-5, PDF
    p.14; tolerance labelled implementation assumption)
  - `hip_drive-rep1`, `hip_drive-rep2`: **meets standard** (agent: hips rise while torso angle
    stays stable / −4.7° and −0.7°, so chest does not lift first)
  - `back_angle-rep1`, `back_angle-rep2`: **cannot assess** (agent: measured ~66°/65° is more
    upright than the document's approximate 45° cue but not clearly vertical; borderline)
  - `gaze_direction-rep1/2`: **cannot assess** (head/chin hidden behind plate)
  - `bar_placement_on_back-rep1/2`: **cannot assess** (plate/arms cover upper back)
  - A second live run returned `back_angle=meets_standard`, total 4 / 4 / 4 — see run-to-run note.
  - Archived pre-key run (`common-sample-result.json`): 0 meets / 4 does not meet / 8 cannot
    assess, with the “AI visual feedback isn’t enabled yet” banner.
- Not-assessable criteria listed separately (never scored): knee tracking, stance width/toe-out,
  grip/wrists/elbows, spine position, rack height/racking, breathing/bracing.
- Source grounding: every finding carries reference page, supplied PDF page, section, figure and
  verbatim quote; collapsed source details were expanded in the UI during review.

**Live agent verification (`particle-ai/particle-1:free` via Docker stack)**

- Request: 2 messages; system prompt 18,287 characters containing `SKILL.md`, global rules,
  verdicts, assumptions and the 4 agent criteria; user message with evidence JSON and 5 labelled
  keyframe images; `response_format: json_object`; `max_tokens=6000`.
- Response: `feedback_model=particle-ai/particle-1:free`, 8,472 prompt tokens, 2,938 completion
  tokens, 45.8 s agent latency, 59.5 s whole job, cost $0. Merged result: 2 meets / 4 does not
  meet / 6 cannot assess across 12 findings.
- Quality inspection: deterministic depth/bar measurements and verdicts unchanged; deterministic
  explanations/cues rewritten using the supplied numbers; agent respected occlusion (gaze and
  bar placement cannot assess) and used the computed angles for hip drive/back angle; every agent
  finding carries the skill's source page/quote and evidence frame within its rep range.
- Run-to-run variance: a second live run on the same sample gave `back_angle=meets_standard`
  (4 meets / 4 does not meet / 4 cannot assess, 33.3 s agent latency, 11,004 tokens). All
  deterministic verdicts were identical across runs.
- Failure paths: while NVIDIA Nemotron 3.5 Super VL returned upstream 503 on image requests, the
  UI showed “AI visual feedback couldn’t be generated” with the friendly message after 4 retries
  and a working **Retry AI feedback** button; the pre-key state showed “isn’t enabled yet”.
- Mock-server verification (schema validation + merge fallbacks) was retained and still passes.

**Screenshots**

| File | What it shows |
|---|---|
| `01-landing.png`, `01-landing-full.png` | Landing/upload UI, requirements, recording checklist, skill glance |
| `02-processing.png` | Upload → processing state with video preview, checklist, percent |
| `03-workspace-common-top.png`, `03-workspace-common-full.png` | Completed workspace with overlay, summary, findings, keyframes, not-assessable list |
| `04-workspace-common-rep1-bottom.png` | Rep 1 bottom overlay: skeleton, angles, bar trail/deviation, midfoot, depth guide |
| `05-workspace-common-finding.png` | Sticky player + expanded/active finding card with measurement, cue, uncertainty |
| `06-skill-page.png`, `06-skill-page-full.png` | `/skill` page: criteria, quotes, sources, agent guidance, assumptions, rules, raw SKILL.md |
| `07-blocked-split-screen.png`, `07-blocked-split-screen-full.png` | Difficult clip explicit not-assessable outcome |
| `08-mobile-landing.png` | Mobile (390×844) landing rendering |

## 2. Difficult / unsuitable recording

- **Source:** https://www.youtube.com/watch?v=Xu7HycdqJnc (split-screen form comparison with two
  lifters side-by-side; 1280×720, 31.49 s, 25 fps, H.264/AAC). Chosen because it is a realistic
  “bad upload” that a single-lifter side-view analyzer must not silently score.
- **Run:** 27.9 s engine time; 378 sampled frames; distinct people detected in 2 poses on **39% of
  sampled frames** (≥ 25% threshold) → blocking issue `multiple_people`.
- **Output:** `No findings`; summary “This video could not be assessed. More than one person was
  detected in 39% of sampled frames…”; key takeaway “Record a single lifter from the side and
  upload again.” No LLM call. The overlay/annotation is intentionally not shown as a scored
  result; the page shows a plain video preview, the reason, recording tips and the 6 criteria that
  are never assessable from a side view.
- This demonstrates explicit handling of poor framing/multiple subjects and an unassessable
  result instead of invented scoring. Screenshot: `07-blocked-split-screen*.png`.

## 3. Automated verification run here

| Check | Command | Result |
|---|---|---|
| Engine unit/API tests | `cd engine && .venv/bin/python -m pytest` | **28 passed** (metrics, reps, skill loader, rule-change demo, evaluator/agent-merge guards, API validation/404/path safety) |
| Web typecheck | `cd web && pnpm typecheck` | passed |
| Web lint | `cd web && pnpm lint` | passed (0 errors/warnings) |
| Web production build | `NEXT_PUBLIC_ENGINE_URL=http://localhost:8000 pnpm build` | passed (Next.js 16.5.3, routes `/` and `/skill` static) |
| E2E smoke (Chrome) | `cd web && pnpm test:e2e` | **E2E OK · 12 findings · screenshots saved**; 0 console errors; common sample, skill page, blocked split-screen, mobile landing |
| API failure paths | curl with fake `.mp4` and `.txt` | unsupported format → HTTP 415 with clear message; unreadable `.mp4` → job `failed` with `unreadable_video` message |
| Live LLM run | OpenRouter `particle-ai/particle-1:free` via Docker stack | **completed** — 45.8 s agent latency, 11,410 tokens, $0; 2 meets / 4 does not meet / 6 cannot assess; deterministic verdicts unchanged; 0 console errors |
| Docker Compose | `docker compose up -d --build` + `WEB_URL=http://localhost:3100 pnpm test:e2e` | **passed** (engine healthy, web on 3100 host port, 12 findings, 0 console errors) after fixing `libEGL` libs and port 3000 conflict (see §5) |

## 4. Rule-change demonstration

Automated test (`engine/tests/test_evaluator.py`):
`test_changing_rule_in_skill_changes_verdict_without_code_change` copies `criteria.yaml` to a temp
skill directory, changes `depth.measurement.threshold` from `0.0` to `-0.05`, reloads the skill and
evaluates a rep with `depth_margin = -0.04`: verdict flips from `does_not_meet_standard` to
`meets_standard` with no code change.

Manual walkthrough for the review:

1. Open `skills/squat/criteria.yaml` → `depth.measurement.threshold: 0.0` → change to `-0.05`.
2. Re-run the common sample (no restart needed; the skill reloads every request).
3. Both depth findings flip to **Meets standard**, while bar-path verdicts, agent prompts and
   everything else use the same unchanged skill file. Revert afterwards.
4. Editing `skills/squat/SKILL.md` or an `agent_guidance` block changes the agent prompt on the
   next run; `GET /api/skill` and `/skill` reflect the edit immediately (new `criteria_sha`).

## 5. What remains unresolved / not verified

- **Free-model availability and qualitative variance:** live feedback is verified with
  `particle-ai/particle-1:free` (fallback `openrouter/free`). NVIDIA Nemotron 3.5 Super VL
  returned upstream HTTP 503 on image requests and Gemma free models were rate-limited during
  testing, so they are not verified live. On the same sample, two Particle-1 runs differed only
  on the borderline `back_angle` criterion (meets_standard vs cannot_assess); deterministic
  depth/bar verdicts were identical. The document gives only an approximate ~45° cue, so the
  agent's conservative/borderline handling is expected; switching `LLM_MODEL` to a paid model
  would likely make this more consistent.
- **Docker Compose:** first launch failed twice for environment reasons, both now fixed and
  verified: (1) host port 3000 was already allocated by an unrelated container
  (`heydoc-gateway-api-1`) → web host port is now configurable (`WEB_PORT`; local `.env` uses
  3100, CORS allows 3000/3100); (2) MediaPipe in `python:3.12-slim` needed `libEGL.so.1` →
  `engine/Dockerfile` now installs `libegl1 libgles2 libgl1 libglib2.0-0 libgomp1 libsm6 libxext6
  libxrender1 libx11-6 libxcb1`. After rebuild, engine is healthy on :8000, web is up on
  `http://localhost:3100`, and the Playwright common-sample flow through the Docker stack passed
  (12 findings, 0 console errors).
- **Accuracy on other videos** is unproven beyond the common sample and the blocked split-screen
  clip. Side-view bar tracking depends on a visible plate; occlusion, camera tilt, very shallow
  reps, and long clips are known risk areas documented in the build note.
- **Depth borderline** on the common sample: estimated slightly above parallel under the chosen
  6%-of-shank patella offset; without the offset it is further above. The finding is flagged with
  uncertainty rather than presented as exact.

## 6. Reproduce this evidence

```bash
# with engine (:8000) and web (:3000) running (see README)
cd engine && .venv/bin/python -m pytest
cd web && pnpm typecheck && pnpm lint && pnpm build && pnpm test:e2e
# or exercise the API directly:
curl -s -X POST -F "file=@samples/common-sample.mp4;type=video/mp4" http://127.0.0.1:8000/api/analyses
curl -s http://127.0.0.1:8000/api/analyses/<id> | python3 -m json.tool | less
```
