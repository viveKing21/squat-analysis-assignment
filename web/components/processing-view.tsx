"use client";

import { AlertTriangle, CheckCircle2, Circle, Info, Loader2, RotateCcw, X } from "lucide-react";
import type { Job } from "@/lib/types";
import { STAGE_STEPS, stageStepIndex } from "@/lib/format";

interface ProcessingViewProps {
  phase: "uploading" | "processing";
  uploadProgress: number;
  job: Job | null;
  videoUrl: string;
  filename: string;
  onCancel: () => void;
}

export function ProcessingView({ phase, uploadProgress, job, videoUrl, filename, onCancel }: ProcessingViewProps) {
  const uploading = phase === "uploading";
  const activeIndex = uploading
    ? 0
    : job?.stage === "queued" || job?.stage === "validating"
      ? 1
      : Math.min(STAGE_STEPS.length - 1, Math.max(1, stageStepIndex(job?.stage ?? "validating")));
  const progress = uploading ? uploadProgress : Math.min(0.99, Math.max(0.02, job?.progress ?? 0.02));
  const pct = Math.round(progress * 100);
  const activeStep = STAGE_STEPS[activeIndex] ?? STAGE_STEPS[STAGE_STEPS.length - 1];
  const activeLabel = uploading ? "Uploading video" : activeStep.label;
  const activeDetail = uploading ? "Sending your clip to the analysis engine." : activeStep.detail;

  const stageNote =
    !uploading && job?.stage === "tracking_pose"
      ? `${Math.round(progress * 100)}% of sampled frames processed on the engine.`
      : !uploading && job?.stage === "generating_feedback"
        ? "The agent is reviewing keyframes and measurements against the skill. This can take a few extra seconds."
        : "Keep this tab open — results appear here as soon as the pass finishes.";

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <div className="animate-float-in">
        <span className="pill border-accent/15 bg-accent-soft text-accent">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {uploading ? "Uploading" : "Analyzing"}
        </span>
        <h1 className="mt-4 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
          {uploading ? "Sending your video…" : "Reading your movement…"}
        </h1>
        <p className="mt-2 truncate text-sm text-ink-soft">{filename}</p>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        {/* Video preview */}
        <div className="lg:col-span-5">
          <div className="surface relative overflow-hidden bg-ink p-0">
            <div className="relative flex aspect-[4/5] max-h-[560px] w-full items-center justify-center bg-black">
              <video
                src={videoUrl}
                muted
                autoPlay
                loop
                playsInline
                className="h-full w-full object-contain opacity-90"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/50" />
              <div
                className="pointer-events-none absolute inset-x-0 top-0 h-24 animate-gentle-pulse bg-gradient-to-b from-transparent via-lime/15 to-transparent"
                aria-hidden="true"
              />
              <span className="absolute left-4 top-4 pill border-white/15 bg-black/55 text-white/90 backdrop-blur">
                <span className="h-1.5 w-1.5 rounded-full bg-lime" />
                {uploading ? "Uploading clip" : "Engine processing"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-white/70">
              <span className="truncate">{filename}</span>
              <span className="font-mono">{pct}%</span>
            </div>
          </div>
        </div>

        {/* Progress card */}
        <div className="lg:col-span-7">
          <div className="surface p-5 sm:p-7">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="label-caps">Current step</p>
                <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-ink">{activeLabel}</h2>
              </div>
              <span className="font-mono text-3xl font-semibold tracking-tight text-accent">{pct}%</span>
            </div>
            <div
              className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-paper-deep"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              aria-label="Analysis progress"
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
                style={{ width: `${Math.max(3, pct)}%` }}
              />
            </div>
            <p className="mt-3 text-sm leading-relaxed text-ink-soft">{activeDetail}</p>

            <ol className="mt-6 space-y-1">
              {STAGE_STEPS.map((step, idx) => {
                const state = idx < activeIndex ? "done" : idx === activeIndex ? "active" : "upcoming";
                return (
                  <li key={step.key} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span className="flex h-6 w-6 items-center justify-center">
                        {state === "done" ? (
                          <CheckCircle2 className="h-5 w-5 text-accent" aria-hidden="true" />
                        ) : state === "active" ? (
                          <Loader2 className="h-5 w-5 animate-spin text-accent" aria-hidden="true" />
                        ) : (
                          <Circle className="h-4 w-4 text-line" aria-hidden="true" />
                        )}
                      </span>
                      {idx < STAGE_STEPS.length - 1 ? (
                        <span className={`w-px flex-1 ${state === "done" ? "bg-accent/30" : "bg-line"}`} />
                      ) : null}
                    </div>
                    <div className="pb-4">
                      <p
                        className={`text-sm font-semibold ${
                          state === "upcoming" ? "text-ink-soft/65" : state === "active" ? "text-ink" : "text-ink"
                        }`}
                      >
                        {step.label}
                      </p>
                      {state === "active" ? (
                        <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{step.detail}</p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-paper/80 px-4 py-3 text-[13px] leading-relaxed text-ink-soft">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <span>{stageNote}</span>
            </div>

            <div className="mt-6 flex items-center justify-between gap-3 border-t border-line/70 pt-4">
              <p className="text-xs text-ink-soft">Processing uses the Python engine; the heavy work is not running on your device.</p>
              <button type="button" className="btn-ghost shrink-0" onClick={onCancel}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Cancel &amp; start over
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface FailureViewProps {
  message: string;
  filename?: string | null;
  canRetry: boolean;
  onRetry: () => void;
  onReset: () => void;
}

export function FailureView({ message, filename, canRetry, onRetry, onReset }: FailureViewProps) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6 sm:py-20">
      <div className="surface animate-float-in p-7 sm:p-10">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-fail-soft text-fail">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </span>
        <p className="label-caps mt-6">Analysis stopped</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
          We couldn’t analyze this video.
        </h1>
        {filename ? <p className="mt-1 truncate text-sm text-ink-soft">{filename}</p> : null}
        <div role="alert" className="mt-5 rounded-2xl border border-fail/20 bg-fail-soft px-4 py-3.5 text-sm leading-relaxed text-fail">
          {message}
        </div>

        <div className="mt-6 rounded-2xl bg-paper/80 p-5">
          <p className="label-caps">What usually fixes it</p>
          <ul className="mt-3 space-y-2 text-sm text-ink-soft">
            <li>• Record a single lifter from a true side view with the whole body and barbell in frame.</li>
            <li>• Keep the camera level and steady, with good lighting on the lifter.</li>
            <li>• Use an MP4 (H.264), MOV or WebM clip between 1.5 and 60 seconds, at least 480p.</li>
            <li>• For multi-person or split-screen videos, record one person at a time.</li>
          </ul>
        </div>

        <div className="mt-7 flex flex-wrap gap-3">
          <button type="button" className="btn-primary" onClick={onReset}>
            Choose another video
          </button>
          {canRetry ? (
            <button type="button" className="btn-secondary" onClick={onRetry}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Try this file again
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
