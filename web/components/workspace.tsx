"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  EyeOff,
  ImageOff,
  Info,
  Play,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import type { AnalysisResult, Job, Keyframe } from "@/lib/types";
import { engineAsset, retryFeedback } from "@/lib/api";
import { formatBytes, formatTime } from "@/lib/format";
import { FeedbackPanel } from "./feedback-panel";
import { VideoPlayer, type SeekRequest } from "./video-player";

interface WorkspaceProps {
  job: Job;
  initialResult: AnalysisResult;
  videoUrl: string;
  onReset: () => void;
}

function KeyframeThumb({ kf, onJump }: { kf: Keyframe; onJump: (time: number) => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => onJump(kf.time_s)}
      className="group w-[104px] shrink-0 overflow-hidden rounded-xl border border-line bg-card text-left transition hover:border-accent/50 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      title={`Jump to ${kf.label} (${formatTime(kf.time_s, 2)})`}
    >
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-paper-deep">
        {failed ? (
          <span className="flex h-full w-full items-center justify-center text-ink-soft/50">
            <ImageOff className="h-5 w-5" aria-hidden="true" />
          </span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={engineAsset(kf.url)}
            alt={kf.label}
            loading="lazy"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover transition group-hover:scale-[1.03]"
          />
        )}
        <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-black/65 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white backdrop-blur">
          <Play className="h-2.5 w-2.5" aria-hidden="true" />
          {formatTime(kf.time_s, 1)}
        </span>
      </div>
      <div className="px-2 py-1.5">
        <p className="truncate text-[11px] font-semibold text-ink">{kf.label}</p>
        <p className="font-mono text-[9.5px] text-ink-soft">frame {kf.frame_index}</p>
      </div>
    </button>
  );
}

function KeyframesStrip({ keyframes, onJump }: { keyframes: Keyframe[]; onJump: (time: number) => void }) {
  if (!keyframes.length) return null;
  return (
    <div className="surface-flat p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="label-caps">Evidence keyframes</p>
          <p className="mt-0.5 text-xs text-ink-soft">Frames reviewed by the agent. Click one to jump the video there.</p>
        </div>
      </div>
      <div className="flex gap-2.5 overflow-x-auto pb-1">
        {keyframes.map((kf) => (
          <KeyframeThumb key={kf.id} kf={kf} onJump={onJump} />
        ))}
      </div>
    </div>
  );
}

function LegendCard({ result }: { result: AnalysisResult }) {
  const bar = result.quality.bar;
  return (
    <div className="surface-flat px-4 py-3.5 text-[11.5px] leading-relaxed text-ink-soft">
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        <span>
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-lime align-middle" />
          <strong className="font-semibold text-ink">Skeleton:</strong> smoothed MediaPipe landmarks ({result.quality.pose_model} model)
          {result.landmarks.some((frame) => frame.hip_motion_refined) ? " with hip motion tracking" : ""}
        </span>
        <span>
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#7dd3fc] align-middle" />
          <strong className="font-semibold text-ink">Bar &amp; midfoot:</strong> estimated —{" "}
          {bar.available ? bar.note : "not tracked in this video"}
        </span>
        <span>
          <strong className="font-semibold text-ink">Trail color:</strong> lime = within skill tolerance, red = beyond
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2">
        <span>
          <strong className="font-semibold text-ink">Depth guide:</strong> red = estimated hip, blue = estimated top of patella
        </span>
        <Link href="/skill" className="inline-flex items-center gap-1 font-semibold text-accent hover:text-accent-strong">
          Standards, sources &amp; assumptions
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

function BlockedWorkspace({
  result,
  videoUrl,
  onReset,
}: {
  result: AnalysisResult;
  videoUrl: string;
  onReset: () => void;
}) {
  const issues = result.quality.blocking_issues;
  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <div className="lg:col-span-5">
        <div className="surface overflow-hidden bg-black p-0">
          <div className="flex max-h-[58vh] min-h-[260px] items-center justify-center bg-black">
            <video src={videoUrl} controls playsInline className="max-h-[58vh] w-full object-contain" />
          </div>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft">
          Video preview only — the movement is not annotated or scored because this recording is not assessable.
        </p>
      </div>

      <div className="lg:col-span-7">
        <div className="surface p-6 sm:p-7">
          <span className="pill border-unknown/25 bg-unknown-soft text-unknown">
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            Not assessed
          </span>
          <h2 className="mt-4 text-2xl font-semibold tracking-[-0.02em] text-ink">Why this video can’t be scored</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">{result.overall.summary}</p>

          <ul className="mt-5 space-y-3">
            {issues.map((issue) => (
              <li key={issue.code} className="flex items-start gap-3 rounded-2xl border border-unknown/20 bg-unknown-soft/70 p-3.5">
                <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-unknown" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-ink">{issue.title}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{issue.message}</p>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-ink px-4 py-3.5 text-white">
            <ShieldAlert className="mt-0.5 h-4.5 w-4.5 shrink-0 text-lime" aria-hidden="true" />
            <p className="text-[13px] leading-relaxed">
              <span className="font-semibold text-lime">What to do next: </span>
              {result.overall.key_takeaway}
            </p>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" className="btn-primary" onClick={onReset}>
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Try another video
            </button>
            <Link href="/skill" className="btn-secondary">
              See the standards
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <p className="mt-5 text-[11.5px] leading-relaxed text-ink-soft">
            A result that cannot be assessed is more useful than a confident wrong score. {result.unassessable_criteria.length}{" "}
            further document criteria are never assessable from a side-view video alone.
          </p>
        </div>
      </div>
    </div>
  );
}

export function Workspace({ job, initialResult, videoUrl, onReset }: WorkspaceProps) {
  const [result, setResult] = useState<AnalysisResult>(initialResult);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);

  const blocked = result.quality.blocking_issues.length > 0;
  const isCompleted = result.overall.feedback_status !== "skipped_blocked";

  const jumpTo = useCallback((time: number) => {
    setSeekRequest((prev) => ({ time, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  const handleRetryFeedback = useCallback(async () => {
    setRetrying(true);
    setRetryError(null);
    try {
      const updated = await retryFeedback(job.id);
      if (updated.result) {
        setResult(updated.result);
        if (updated.result.overall.feedback_status !== "completed") {
          setRetryError(updated.result.overall.feedback_error ?? "AI feedback is still unavailable.");
        }
      } else if (updated.error) {
        setRetryError(updated.error.message);
      } else {
        setRetryError("The engine returned no updated result.");
      }
    } catch (err) {
      setRetryError(err instanceof Error ? err.message : "Could not retry feedback. Try again.");
    } finally {
      setRetrying(false);
    }
  }, [job.id]);

  const downloadJson = useCallback(() => {
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeName = result.video.filename.replace(/[^a-zA-Z0-9._-]+/g, "_");
    link.href = url;
    link.download = `squat-analysis-${safeName}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [result]);

  const metaLine = useMemo(
    () =>
      [
        result.video.filename,
        `${result.video.width}×${result.video.height}`,
        `${result.video.duration_s.toFixed(1)} s`,
        `${result.video.fps.toFixed(0)} fps source`,
        formatBytes(result.video.size_bytes),
      ].join(" · "),
    [result.video],
  );

  return (
    <div className="mx-auto max-w-6xl px-4 pb-10 pt-7 sm:px-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {blocked ? (
              <span className="pill border-unknown/25 bg-unknown-soft text-unknown">
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                Not assessable
              </span>
            ) : (
              <span className="pill border-accent/15 bg-accent-soft text-accent">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Analysis complete
              </span>
            )}
            <span className="pill border-line bg-card text-ink-soft">
              Skill v{result.skill.version} · {result.skill.criteria_sha}
            </span>
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-ink sm:text-4xl">
            {blocked ? "This recording can’t be assessed." : "Your squat, annotated."}
          </h1>
          <p className="mt-1.5 truncate text-sm text-ink-soft">{metaLine}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-secondary" onClick={downloadJson}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Download JSON
          </button>
          <Link href="/skill" className="btn-secondary">
            Standards
          </Link>
          <button type="button" className="btn-primary" onClick={onReset}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            New analysis
          </button>
        </div>
      </div>

      <div className="mt-6">
        {blocked ? (
          <BlockedWorkspace result={result} videoUrl={videoUrl} onReset={onReset} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-3 lg:sticky lg:top-20 lg:col-span-7 lg:self-start">
              <VideoPlayer videoUrl={videoUrl} result={result} seekRequest={seekRequest} />
              <KeyframesStrip keyframes={result.keyframes} onJump={jumpTo} />
              <LegendCard result={result} />
            </div>
            <div className="lg:col-span-5">
              <FeedbackPanel
                result={result}
                retrying={retrying}
                retryError={retryError}
                onRetryFeedback={handleRetryFeedback}
                onJump={jumpTo}
              />
              {isCompleted ? (
                <div className="mt-4 flex items-start gap-2 text-[11.5px] leading-relaxed text-ink-soft">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Estimates (bar path, midfoot, patella top) and implementation tolerances are disclosed in each
                    finding. Measurements come from tracking; the agent only judges qualitative criteria.{" "}
                    <Link href="/skill" className="font-semibold text-accent hover:underline">
                      Inspect the skill
                    </Link>
                    .
                  </span>
                </div>
              ) : null}
              <div className="mt-5">
                <Link href="/" className="btn-ghost -ml-2">
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back to overview
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
