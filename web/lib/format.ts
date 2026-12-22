import type { Finding, Verdict } from "./types";

export const STAGE_ORDER = [
  "queued",
  "validating",
  "tracking_pose",
  "tracking_bar",
  "detecting_reps",
  "assessing",
  "generating_feedback",
  "done",
] as const;

export const STAGE_STEPS: Array<{ key: string; label: string; detail: string; stages: string[]; at: number }> = [
  {
    key: "upload",
    label: "Uploading video",
    detail: "Sending your clip securely to the analysis engine.",
    stages: [],
    at: 0,
  },
  {
    key: "validate",
    label: "Validating video",
    detail: "Checking format, length, resolution and duration.",
    stages: ["queued", "validating"],
    at: 0.04,
  },
  {
    key: "pose",
    label: "Tracking body landmarks",
    detail: "Measuring shoulders, hips, knees, ankles and feet at 12 samples per second.",
    stages: ["tracking_pose"],
    at: 0.62,
  },
  {
    key: "bar",
    label: "Tracking bar path & repetitions",
    detail: "Following the plate / bar, estimating the midfoot and finding each rep.",
    stages: ["tracking_bar", "detecting_reps"],
    at: 0.78,
  },
  {
    key: "assess",
    label: "Assessing against the standard",
    detail: "Applying the document-derived skill rules to every repetition.",
    stages: ["assessing"],
    at: 0.86,
  },
  {
    key: "feedback",
    label: "Writing grounded feedback",
    detail: "The AI agent is reviewing keyframes and measurements against the skill.",
    stages: ["generating_feedback"],
    at: 0.99,
  },
];

export function stageStepIndex(stage: string): number {
  if (stage === "done") return STAGE_STEPS.length;
  const idx = STAGE_STEPS.findIndex((s) => s.stages.includes(stage));
  return idx >= 0 ? idx : 0;
}

export function formatTime(seconds: number | null | undefined, decimals = 1): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  return `${mins}:${rem.toFixed(decimals).padStart(decimals > 0 ? decimals + 3 : 2, "0")}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  return `${seconds.toFixed(1)} s`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface VerdictStyle {
  label: string;
  short: string;
  badge: string;
  dot: string;
  border: string;
  panel: string;
  icon: "check" | "x" | "help";
}

export const VERDICT_STYLES: Record<Verdict, VerdictStyle> = {
  meets_standard: {
    label: "Meets standard",
    short: "Meets",
    badge: "bg-meets-soft text-meets border-meets/20",
    dot: "bg-meets",
    border: "border-l-meets",
    panel: "bg-meets-soft/60",
    icon: "check",
  },
  does_not_meet_standard: {
    label: "Does not meet",
    short: "Needs work",
    badge: "bg-fail-soft text-fail border-fail/20",
    dot: "bg-fail",
    border: "border-l-fail",
    panel: "bg-fail-soft/50",
    icon: "x",
  },
  cannot_assess: {
    label: "Cannot assess",
    short: "Cannot assess",
    badge: "bg-unknown-soft text-unknown border-unknown/20",
    dot: "bg-unknown",
    border: "border-l-unknown",
    panel: "bg-unknown-soft/60",
    icon: "help",
  },
};

export function verdictStyle(verdict: Verdict): VerdictStyle {
  return VERDICT_STYLES[verdict] ?? VERDICT_STYLES.cannot_assess;
}

export function sourceChip(source: Finding["source"]): string {
  const page = source.reference_page ? `Ref p.${source.reference_page}` : "Reference";
  if (source.figure) return `${page} · ${source.figure}`;
  if (source.section) return `${page}`;
  return page;
}

const SUPPORTING_METRIC_LABELS: Record<string, { label: string; format: (v: number) => string }> = {
  bottom_back_angle_deg: { label: "Back angle at bottom", format: (v) => `${v.toFixed(1)}°` },
  early_ascent_back_angle_deg: { label: "Back angle in early ascent", format: (v) => `${v.toFixed(1)}°` },
  back_angle_change_early_ascent_deg: {
    label: "Back angle change into ascent",
    format: (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}°`,
  },
  hip_vertical_rise_early_ascent: {
    label: "Hip rise in early ascent",
    format: (v) => `${(v * 100).toFixed(1)}% of frame height`,
  },
  standing_back_angle_deg: { label: "Standing back angle", format: (v) => `${v.toFixed(1)}°` },
};

export function formatSupportingMetric(key: string, value: number | null | undefined): { label: string; value: string } | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const entry = SUPPORTING_METRIC_LABELS[key];
  if (entry) return { label: entry.label, value: entry.format(value) };
  return { label: key.replaceAll("_", " "), value: value.toFixed(2) };
}

export function provenanceLabel(provenance: string, evaluation?: string): { label: string; tone: "document" | "assumption" | "agent" | "none" } {
  if (evaluation === "agent") return { label: "Agent visual judgment", tone: "agent" };
  if (provenance === "implementation_assumption") return { label: "Implementation tolerance", tone: "assumption" };
  if (provenance === "document") return { label: "Document requirement", tone: "document" };
  return { label: "Cannot assess", tone: "none" };
}
