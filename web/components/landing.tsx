"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  EyeOff,
  FileVideo,
  Info,
  Loader2,
  Play,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Upload,
  Video,
} from "lucide-react";
import type { SkillDoc } from "@/lib/types";

const ACCEPTED_EXTENSIONS = [".mp4", ".mov", ".m4v", ".webm"];
const MAX_UPLOAD_MB = 100;

interface LandingProps {
  onFile: (file: File) => void;
  onSample: () => void;
  sampleLoading: boolean;
  error: string | null;
  skill: SkillDoc | null;
  skillError: boolean;
}

function validateFile(file: File): string | null {
  const name = file.name.toLowerCase();
  const ext = ACCEPTED_EXTENSIONS.find((e) => name.endsWith(e));
  if (!ext) return "That file type isn’t supported. Upload an MP4, MOV or WebM video.";
  if (file.size === 0) return "That file is empty. Pick another video.";
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    return `That video is ${(file.size / (1024 * 1024)).toFixed(0)} MB. The limit is ${MAX_UPLOAD_MB} MB — trim or compress it and try again.`;
  }
  return null;
}

function SkillGlance({ skill, error }: { skill: SkillDoc | null; error: boolean }) {
  if (!skill && !error) {
    return (
      <div className="grid gap-4 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="surface-flat h-44 animate-gentle-pulse bg-card/60 p-5" />
        ))}
      </div>
    );
  }
  if (!skill) {
    return (
      <div className="surface-flat flex items-start gap-3 p-5 text-sm text-ink-soft">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          The standards could not be loaded from the analysis engine right now. Start the Python engine and refresh
          to inspect the skill; you can still read what SquatLens checks below.
        </p>
      </div>
    );
  }

  const groups: Array<{
    key: "yes" | "partial" | "no";
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    tone: string;
  }> = [
    {
      key: "yes",
      title: "Measured from side view",
      subtitle: "Deterministic checks from landmarks and the tracked bar",
      icon: <CheckCircle2 className="h-4 w-4" />,
      tone: "text-meets bg-meets-soft",
    },
    {
      key: "partial",
      title: "Judged with caution",
      subtitle: "Agent review of keyframes + metrics; cannot assess when unclear",
      icon: <AlertCircle className="h-4 w-4" />,
      tone: "text-unknown bg-unknown-soft",
    },
    {
      key: "no",
      title: "Not assessable from side view",
      subtitle: "Needs another angle or is not visible — never guessed",
      icon: <EyeOff className="h-4 w-4" />,
      tone: "text-ink-soft bg-paper-deep",
    },
  ];

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {groups.map((group) => {
        const items = skill.criteria.filter((c) => c.observability.from_side_view === group.key);
        return (
          <div key={group.key} className="surface-flat flex flex-col p-5">
            <div className="flex items-center justify-between gap-2">
              <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full ${group.tone}`}>
                {group.icon}
              </span>
              <span className="font-mono text-xs font-semibold text-ink-soft">
                {items.length} {items.length === 1 ? "criterion" : "criteria"}
              </span>
            </div>
            <h3 className="mt-4 text-[15px] font-semibold text-ink">{group.title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-ink-soft">{group.subtitle}</p>
            <ul className="mt-4 space-y-1.5 border-t border-line/70 pt-3">
              {items.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="truncate text-ink">{c.title}</span>
                  <span className="shrink-0 font-mono text-[10px] text-ink-soft">p.{c.source.reference_page}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function Landing({ onFile, onSample, sampleLoading, error, skill, skillError }: LandingProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    const problem = validateFile(file);
    if (problem) {
      setLocalError(problem);
      return;
    }
    setLocalError(null);
    onFile(file);
  }

  const shownError = localError ?? error;
  const criteriaCount = skill?.criteria.length;

  return (
    <div>
      {/* Hero */}
      <section className="grain relative overflow-hidden">
        <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto max-w-6xl px-4 pb-14 pt-12 sm:px-6 sm:pt-16 lg:pb-20">
          <div className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-6 lg:pt-4">
              <span className="pill border-accent/15 bg-accent-soft text-accent">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Grounded in the supplied standard
              </span>
              <h1 className="mt-6 text-[42px] font-semibold leading-[1.02] tracking-[-0.035em] text-ink sm:text-[58px]">
                See your squat
                <br />
                <span className="relative inline-block">
                  clearly.
                  <svg
                    viewBox="0 0 220 16"
                    className="absolute -bottom-2 left-0 h-3 w-full text-accent"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path d="M3 11 C 60 2, 150 3, 217 9" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
                  </svg>
                </span>
              </h1>
              <p className="mt-7 max-w-xl text-[17px] leading-relaxed text-ink-soft">
                Upload a <strong className="font-semibold text-ink">side-view barbell squat video</strong>. SquatLens
                tracks your body and bar, draws the evidence on your video, and gives per-repetition feedback
                grounded in the reference document — not generic gym advice.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button type="button" className="btn-primary" onClick={() => inputRef.current?.click()}>
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Upload a video
                </button>
                <button type="button" className="btn-secondary" onClick={onSample} disabled={sampleLoading}>
                  {sampleLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  )}
                  Try the common sample
                </button>
              </div>

              <div className="mt-9 flex flex-wrap gap-x-7 gap-y-3 text-[13px] text-ink-soft">
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                  {criteriaCount ? `${criteriaCount} document-derived criteria` : "Document-derived criteria"}
                </span>
                <span className="inline-flex items-center gap-2">
                  <EyeOff className="h-4 w-4 text-accent" aria-hidden="true" />
                  Says “cannot assess” instead of guessing
                </span>
                <span className="inline-flex items-center gap-2">
                  <ScanLine className="h-4 w-4 text-accent" aria-hidden="true" />
                  Frame-synced overlays
                </span>
              </div>
            </div>

            {/* Upload card */}
            <div className="lg:col-span-6">
              <div className="surface p-5 sm:p-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold tracking-tight text-ink">Analyze a squat</h2>
                    <p className="mt-1 text-sm text-ink-soft">Side view · one lifter · multiple reps welcome</p>
                  </div>
                  <span className="pill border-line bg-paper text-ink-soft">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    ~30–60 s
                  </span>
                </div>

                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Upload a squat video"
                  onClick={() => inputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      inputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    handleFiles(e.dataTransfer.files);
                  }}
                  className={`mt-5 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-9 text-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    dragging
                      ? "border-accent bg-accent-soft"
                      : "border-line bg-paper/60 hover:border-accent/60 hover:bg-accent-soft/40"
                  }`}
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink text-lime">
                    <Upload className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <p className="mt-4 text-[15px] font-semibold text-ink">
                    {dragging ? "Drop to start analysis" : "Drop your squat video here"}
                  </p>
                  <p className="mt-1 text-sm text-ink-soft">
                    or <span className="font-semibold text-accent underline decoration-accent/30 underline-offset-4">browse files</span>
                  </p>
                  <p className="mt-3 text-xs text-ink-soft">MP4, MOV or WebM · up to 100 MB · 1.5–60 seconds</p>
                </div>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".mp4,.mov,.m4v,.webm,video/mp4,video/quicktime,video/webm"
                  className="sr-only"
                  onChange={(e) => {
                    handleFiles(e.target.files);
                    e.target.value = "";
                  }}
                />

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <button type="button" className="btn-secondary" onClick={onSample} disabled={sampleLoading}>
                    {sampleLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Video className="h-4 w-4" aria-hidden="true" />
                    )}
                    Use the common sample
                  </button>
                  <span className="text-xs text-ink-soft">Common sample · 8 s · 2 reps</span>
                </div>

                {shownError ? (
                  <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-2xl border border-fail/20 bg-fail-soft px-4 py-3 text-sm text-fail">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{shownError}</span>
                  </div>
                ) : null}

                <div className="mt-6 rounded-2xl bg-paper/80 p-4">
                  <p className="label-caps">Recording checklist</p>
                  <ul className="mt-2.5 grid gap-2 text-[13px] text-ink-soft sm:grid-cols-2">
                    {[
                      "True side view, camera level",
                      "Whole body + barbell in frame",
                      "One lifter, good lighting",
                      "At least 480p, steady camera",
                    ].map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <p className="mt-4 flex items-start gap-2 text-[11.5px] leading-relaxed text-ink-soft">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
                  Your video is processed on the analysis engine and removed after two hours. Only measurements and a
                  few keyframes are sent to the feedback model.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-14 sm:px-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="label-caps">How it works</p>
            <h2 className="mt-2 max-w-xl text-3xl font-semibold tracking-[-0.025em] text-ink">
              From video to evidence-backed feedback in one pass.
            </h2>
          </div>
          <p className="max-w-sm text-sm leading-relaxed text-ink-soft">
            Measurements come from pose tracking and OpenCV. The document-derived skill decides the rules. An LLM agent
            only judges what needs visual judgment — and writes the coaching.
          </p>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {[
            {
              n: "01",
              icon: <Upload className="h-5 w-5" aria-hidden="true" />,
              title: "Upload your set",
              body: "Drop a side-view clip of barbell squats. We validate format, length and resolution before processing starts, and tell you exactly what went wrong if it can’t be used.",
            },
            {
              n: "02",
              icon: <ScanLine className="h-5 w-5" aria-hidden="true" />,
              title: "Track & annotate",
              body: "MediaPipe tracks shoulders, hips, knees, ankles and feet at 12 samples per second; OpenCV follows the weight plate for bar path. Every estimate is labelled, and every rep gets a bottom frame.",
            },
            {
              n: "03",
              icon: <FileVideo className="h-5 w-5" aria-hidden="true" />,
              title: "Assess against the document",
              body: "Depth and bar-path rules are computed directly from the skill. Qualitative criteria go to the agent with keyframes and metrics; everything else is reported as not assessable from a side view.",
            },
          ].map((step) => (
            <div key={step.n} className="surface-flat relative flex flex-col p-6">
              <div className="flex items-center justify-between">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-ink text-lime">{step.icon}</span>
                <span className="font-mono text-xs font-semibold text-ink-soft">{step.n}</span>
              </div>
              <h3 className="mt-5 text-base font-semibold text-ink">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Standards glance */}
      <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <div className="surface p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="label-caps">The skill behind the score</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-ink">
                What a side-view video can — and cannot — tell us.
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
                Every rule and source page lives in an inspectable skill file. Some standards need an angle the side view
                doesn’t have; SquatLens lists them honestly instead of inventing a verdict.
              </p>
            </div>
            <Link href="/skill" className="btn-secondary shrink-0">
              Read the full skill
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="mt-6">
            <SkillGlance skill={skill} error={skillError} />
          </div>
        </div>
      </section>
    </div>
  );
}
