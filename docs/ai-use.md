# How AI was used

## Summary

The project was built with an **AI coding agent (OpenCode)** in a single session: scaffolding,
writing most code, tests and documentation, downloading/transcoding clips, and running
verification. AI was also used at runtime as the embedded feedback agent (LLM + vision) and,
offline, conceptually for turning the PDF text into structured criteria. The human-owned parts are
the product/architecture decisions, the skill content and thresholds, and the inspection of every
output that mattered for accuracy.

## What was delegated to the coding agent

- Repo scaffolding (Next.js 16 + Tailwind v4 app, FastAPI service, Dockerfiles, Compose,
  `.env.example`, scripts).
- Boilerplate and UI implementation: upload/processing/workspace components, custom canvas
  overlay, finding cards, skill viewer, styling, responsive layout.
- Engine plumbing: job store, polling API, MediaPipe/OpenCV pipeline modules, smoothing, rep
  detection, deterministic evaluator, agent prompt/schema/merge logic.
- Test scaffolding and docs drafts; running pytest, lint, production build, Playwright smoke test.
- Downloading the assignment's common sample and a difficult split-screen clip with `yt-dlp`,
  transcoding with `ffmpeg`, and building contact sheets/overlays for visual inspection.
- A local OpenAI-compatible mock server to exercise the agent call/merge path without an API key.

## What was inspected / verified rather than trusted

- **PDF → page mapping:** extracted page-by-page text with `pdftotext` and scripted phrase searches
  to confirm every criterion's reference page (and PDF page = ref + 3), exact quote wording,
  section names and figure numbers. Two criteria (depth, bar path) were confirmed to have
  document thresholds; the rest were deliberately mapped to agent or `not_assessable`.
- **Skill loader validation** and a test that mutating `criteria.yaml` (depth threshold) flips a
  verdict with no code change.
- **Exploratory pose runs:** benchmarked `lite`/`full`/`heavy` and IMAGE vs VIDEO modes on the
  common sample; inspected a boxed overlay contact sheet to confirm landmarks actually follow
  the lifter and to see where the plate occludes the upper body.
- **Bar tracker prototype:** inspected a contact sheet of the tracked plate centre and trail;
  compared Hough-only candidates (unreliable at bottom) with template tracking (accurate across
  both reps); confirmed observed fraction, confidence and coordinate numbers.
- **Keyframes and annotated overlays at rep bottoms / early ascent:** viewed raw keyframes and a
  rendered overlay sheet to verify the depth lines, hip/knee/ankle points, midfoot line, bar trail
  colours and angle labels before accepting the findings.
- **End-to-end UI:** ran the common sample through the real browser (Chrome via Playwright),
  checked 12 finding cards, rep chips, finding jumps, console errors (0), `/skill` page, the
  blocked split-screen outcome, and mobile landing; reviewed screenshots in `docs/evidence/`.
- **Agent path:** inspected the actual serialized request (system prompt length/content, 5
  keyframes, evidence JSON) and the merged result from the mock server; verified deterministic
  verdicts were not changed by agent text overrides and missing/invalid findings became
  `cannot_assess`.
- **Honesty checks:** confirmed no API key is returned by `/api/health`; assumptions are labelled
  on every affected finding; screenshots show the “AI visual feedback isn’t enabled yet” banner
  rather than pretending the qualitative criteria were assessed.

## Meaningful mistakes caught and corrected

1. **YAML booleans broke the skill contract.** `from_side_view: yes/no` was parsed by PyYAML as
   `True/False`, so the loader rejected every criterion. Fixed by quoting the enum values and
   re-running loader tests. (Also fixed an unescaped quote inside a double-quoted global rule.)
2. **Multi-pose detection produced duplicate people.** `num_poses=2` returned two overlapping
   detections of the same lifter on 20+ common-sample frames. Naively counting poses would have
   blocked normal single-lifter videos as “multiple people”. Added torso-centre clustering
   (`distinct_poses`), verified 0% multi-person on the common sample and 39% on the split-screen
   clip.
3. **VIDEO-mode tracking dropped frames near the bottom.** MediaPipe VIDEO mode lost 8–18 of 118
   samples, including around the bottom where the plate occludes the upper body. Switched to
   IMAGE-mode detection per sampled frame (heavy model) with visibility filtering, smoothing, and
   explicit interpolation/low-visibility flags; final common-sample run had 94/95 valid samples.
4. **Overlay falsely said “Interpolated pose” at the rep bottom.** The interpolation helper flagged
   any pose resolved between adjacent samples, even when the video time matched a tracked sample.
   Changed overlay helpers to distinguish normal playback smoothing from real tracking gaps and
   verified the chip disappears at the rep-bottom screenshot.
5. **Hough-only bar tracking picked wrong circles at the bottom.** Replaced with a Hough seed on
   frame 0 + OpenCV template tracking, with the wrist/shoulder proxy only as fallback, and made
   the report label the bar/midfoot as estimates with a disclosed tolerance.
6. **A wrong unit-test expectation, not a code bug.** The first interior-angle test expected 135°
   for a configuration that is 90°; verified the math by hand and corrected the test fixture.
7. **Missing/duplicate uncertainty text.** The evaluator appended a generic “implementation
   assumption” caveat even though the bar criterion's note already said it; removed the duplicate
   and kept the provenance pill + the skill note.
8. **Repeated-pose / no-rep pathways.** The split-screen run produced 8 spurious “reps” from the
   primary person's bar signal; the blocking quality gate correctly suppressed scoring and the
   LLM call, which the blocked-view screenshot confirms. (This is why blocking is evaluated before
   findings, not after.)

## What was NOT verified with AI

- **No successful live external LLM call** was captured: the build environment initially had no
  provider key, and the agent path was exercised with a local mock OpenAI-compatible server
  returning a schema-valid response. A gitignored `.env` is now configured with an OpenRouter key
  and `LLM_MODEL=nvidia/nemotron-3.5-super-vl:free`; live attempts hit upstream HTTP 503
  (`content safety screening is temporarily unavailable`) for image requests, while other free
  models were rate-limited upstream. The unavailable/failed/retry paths were implemented and
  verified (friendly 503 message after 4 retries with backoff). Pressing **Retry AI feedback**
  when the free provider recovers (or switching `LLM_MODEL`) is the remaining step to capture
  real agent judgments and prose.
- Docker Compose was not run here because the Docker daemon was unavailable; native local launch
  is verified.

## Prompts / traces

- No exhaustive transcript is included. The most useful trace is the mock agent request saved during
  verification (not committed): 2 messages, 18,287-character system prompt containing `SKILL.md`,
  global rules, verdicts, assumptions and the 4 agent criteria; user message with evidence JSON and
  5 labelled keyframe images; `response_format: json_object`; merged output counts
  `{meets: 4, does_not_meet: 4, cannot_assess: 4}`.
- Rules and instructions live in `skills/squat/SKILL.md` and `skills/squat/criteria.yaml` — the
  inspectable version of what the runtime agent receives.

## Note for the candidate

Review `skills/squat/criteria.yaml`, `engine/app/pipeline/pipeline.py`,
`engine/app/skill/evaluator.py` and `engine/app/pipeline/agent.py` before the walkthrough so you
can explain the critical path and defend each threshold/provenance choice in your own words.
