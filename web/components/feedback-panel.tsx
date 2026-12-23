"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  EyeOff,
  HelpCircle,
  Info,
  Lightbulb,
  Loader2,
  Play,
  RefreshCw,
  Ruler,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { AnalysisResult, Finding, Verdict } from "@/lib/types";
import {
  formatSupportingMetric,
  formatTime,
  provenanceLabel,
  sourceChip,
  verdictStyle,
} from "@/lib/format";

interface FeedbackPanelProps {
  result: AnalysisResult;
  retrying: boolean;
  retryError: string | null;
  onRetryFeedback: () => void;
  onJump: (time: number) => void;
}

function VerdictIcon({ verdict, className }: { verdict: Verdict; className?: string }) {
  if (verdict === "meets_standard") return <CheckCircle2 className={className} aria-hidden="true" />;
  if (verdict === "does_not_meet_standard") return <XCircle className={className} aria-hidden="true" />;
  return <HelpCircle className={className} aria-hidden="true" />;
}

function ProvenanceTag({ provenance, evaluation }: { provenance: string; evaluation?: string }) {
  const { label, tone } = provenanceLabel(provenance, evaluation);
  const cls =
    tone === "assumption"
      ? "border-unknown/25 bg-unknown-soft text-unknown"
      : tone === "agent"
        ? "border-accent/15 bg-accent-soft text-accent"
        : tone === "document"
          ? "border-line bg-paper-deep text-ink-soft"
          : "border-line bg-paper text-ink-soft";
  return (
    <span className={`pill ${cls}`}>
      {tone === "agent" ? <Sparkles className="h-3 w-3" aria-hidden="true" /> : null}
      {label}
    </span>
  );
}

function FindingCard({
  finding,
  active,
  onSelect,
}: {
  finding: Finding;
  active: boolean;
  onSelect: () => void;
}) {
  const style = verdictStyle(finding.verdict);
  const supporting = Object.entries(finding.supporting_metrics ?? {})
    .map(([key, value]) => formatSupportingMetric(key, value))
    .filter(Boolean) as Array<{ label: string; value: string }>;

  const jump = () => {
    if (finding.time_s !== null && finding.time_s !== undefined) onSelect();
  };

  return (
    <article
      className={`rounded-2xl border border-l-4 bg-card p-4 transition sm:p-5 ${style.border} ${
        active ? "border-accent/50 ring-2 ring-accent/15" : "border-line hover:border-ink/20"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="pill border-line bg-paper text-ink-soft">Rep {finding.rep_index}</span>
            <h3 className="text-[15px] font-semibold leading-snug tracking-tight text-ink">{finding.criterion_title}</h3>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className={`pill ${style.badge}`}>
              <VerdictIcon verdict={finding.verdict} className="h-3.5 w-3.5" />
              {style.label}
            </span>
            <ProvenanceTag provenance={finding.provenance} evaluation={finding.evaluation} />
          </div>
        </div>
        {finding.time_s !== null && finding.time_s !== undefined ? (
          <button
            type="button"
            onClick={jump}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-2.5 py-1.5 font-mono text-[11px] font-semibold text-ink transition hover:border-accent/40 hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            title={`Jump to ${formatTime(finding.time_s, 2)} (frame ${finding.frame_index ?? "—"})`}
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            {formatTime(finding.time_s, 1)}
          </button>
        ) : null}
      </div>

      {finding.measurement_summary ? (
        <div className="mt-3.5 flex items-start gap-2 rounded-xl bg-paper px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-soft">
          <Ruler className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>
            <span className="font-semibold text-ink">Measured: </span>
            {finding.measurement_summary}
          </span>
        </div>
      ) : supporting.length ? (
        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {supporting.map((item) => (
            <span
              key={item.label}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-paper px-2.5 py-1 text-[11.5px] text-ink-soft"
            >
              <span>{item.label}</span>
              <span className="font-mono font-semibold text-ink">{item.value}</span>
            </span>
          ))}
        </div>
      ) : null}

      <p className="mt-3 text-sm leading-relaxed text-ink">{finding.explanation}</p>

      {finding.cue ? (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-accent/10 bg-accent-soft/70 px-3 py-2.5">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <p className="text-[13px] leading-relaxed text-ink">
            <span className="font-semibold text-accent-strong">Coach cue: </span>
            {finding.cue}
          </p>
        </div>
      ) : null}

      {finding.uncertainty && finding.uncertainty !== finding.explanation ? (
        <p className="mt-2.5 flex items-start gap-2 text-xs leading-relaxed text-ink-soft">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-semibold text-ink-soft">Uncertainty: </span>
            {finding.uncertainty}
          </span>
        </p>
      ) : null}

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
        <details className="group min-w-0 flex-1 text-xs text-ink-soft">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md font-semibold text-ink-soft transition hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            {sourceChip(finding.source)}
            <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="mt-2 rounded-xl border border-line bg-paper/80 p-3">
            {finding.source.quote ? (
              <blockquote className="border-l-2 border-accent/40 pl-3 text-[12.5px] italic leading-relaxed text-ink">
                “{finding.source.quote}”
              </blockquote>
            ) : null}
            <p className="mt-2 text-[11px] leading-relaxed text-ink-soft">
              {finding.source.section ? `${finding.source.section} · ` : ""}
              Reference p.{finding.source.reference_page ?? "—"}
              {finding.source.pdf_page ? ` (supplied PDF p.${finding.source.pdf_page})` : ""}
            </p>
          </div>
        </details>
        {finding.frame_index !== null && finding.frame_index !== undefined ? (
          <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-ink-soft">
            <Clock className="h-3 w-3" aria-hidden="true" />
            frame {finding.frame_index}
          </span>
        ) : null}
      </div>
    </article>
  );
}

export function FeedbackPanel({ result, retrying, retryError, onRetryFeedback, onJump }: FeedbackPanelProps) {
  const [filter, setFilter] = useState<string>("all");
  const [activeId, setActiveId] = useState<string | null>(null);
  const findings = result.findings;
  const overall = result.overall;

  const counts = useMemo(() => {
    return {
      meets: findings.filter((f) => f.verdict === "meets_standard").length,
      fail: findings.filter((f) => f.verdict === "does_not_meet_standard").length,
      cannot: findings.filter((f) => f.verdict === "cannot_assess").length,
    };
  }, [findings]);

  const tabs = useMemo(() => {
    const list: Array<{ key: string; label: string; count: number }> = [
      { key: "all", label: "All", count: findings.length },
      ...result.reps.map((rep) => ({
        key: `rep-${rep.rep_index}`,
        label: `Rep ${rep.rep_index}`,
        count: findings.filter((f) => f.rep_index === rep.rep_index).length,
      })),
    ];
    if (counts.fail > 0) list.push({ key: "fail", label: "Needs work", count: counts.fail });
    if (counts.cannot > 0) list.push({ key: "cannot", label: "Cannot assess", count: counts.cannot });
    return list;
  }, [findings, result.reps, counts]);

  const visible = useMemo(() => {
    if (filter === "all") return findings;
    if (filter === "fail") return findings.filter((f) => f.verdict === "does_not_meet_standard");
    if (filter === "cannot") return findings.filter((f) => f.verdict === "cannot_assess");
    if (filter.startsWith("rep-")) {
      const rep = Number(filter.slice(4));
      return findings.filter((f) => f.rep_index === rep);
    }
    return findings;
  }, [filter, findings]);

  const feedbackIncomplete = overall.feedback_status !== "completed";
  const notConfigured = (overall.feedback_error ?? "").toLowerCase().includes("not configured");

  function selectFinding(f: Finding) {
    setActiveId(f.id);
    if (f.time_s !== null && f.time_s !== undefined) onJump(f.time_s);
  }

  return (
    <div className="space-y-4">
      {/* Overall summary */}
      <section className="surface p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="label-caps">Overall</p>
            <h2 className="mt-1 text-xl font-semibold tracking-[-0.02em] text-ink">
              {counts.fail === 0 ? "Assessment summary" : "What needs attention"}
            </h2>
          </div>
          <span className="pill border-line bg-paper text-ink-soft">
            {overall.reps_detected} {overall.reps_detected === 1 ? "rep" : "reps"}
          </span>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-ink">{overall.summary}</p>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-2xl border border-meets/15 bg-meets-soft px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-meets">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Meets
            </div>
            <p className="mt-1 font-mono text-2xl font-semibold leading-none text-meets">{counts.meets}</p>
          </div>
          <div className="rounded-2xl border border-fail/15 bg-fail-soft px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-fail">
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Needs work
            </div>
            <p className="mt-1 font-mono text-2xl font-semibold leading-none text-fail">{counts.fail}</p>
          </div>
          <div className="rounded-2xl border border-unknown/15 bg-unknown-soft px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-unknown">
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Cannot assess
            </div>
            <p className="mt-1 font-mono text-2xl font-semibold leading-none text-unknown">{counts.cannot}</p>
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-ink px-3.5 py-3 text-white">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-lime" aria-hidden="true" />
          <p className="text-[13px] leading-relaxed">
            <span className="font-semibold text-lime">Next focus: </span>
            {overall.key_takeaway}
          </p>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-ink-soft">
          Skill v{result.skill.version} · {result.skill.criteria_sha} · {overall.total_findings} checks across{" "}
          {overall.reps_detected} {overall.reps_detected === 1 ? "rep" : "reps"}
          {overall.feedback_model ? ` · agent ${overall.feedback_model}` : ""}
        </p>
      </section>

      {/* LLM feedback unavailable / failed banner */}
      {feedbackIncomplete ? (
        <section className="rounded-2xl border border-unknown/30 bg-unknown-soft p-4 sm:p-5" role="status">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-unknown" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-ink">
                {overall.feedback_status === "failed"
                  ? "AI visual feedback couldn’t be generated"
                  : "AI visual feedback isn’t enabled yet"}
              </h3>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
                Measured checks below are still complete and final. The qualitative criteria (back angle, hip drive,
                gaze, bar placement) are marked <strong className="font-semibold text-ink">cannot assess</strong> until
                the agent reviews the keyframes.
              </p>
              {overall.feedback_error ? (
                <p className="mt-2 rounded-lg bg-white/55 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-ink-soft">
                  {overall.feedback_error}
                </p>
              ) : null}
              {notConfigured ? (
                <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">
                  Add <code className="rounded bg-white/70 px-1 py-0.5 font-mono text-[11px]">OPENROUTER_API_KEY</code>{" "}
                  (or <code className="rounded bg-white/70 px-1 py-0.5 font-mono text-[11px]">LLM_API_KEY</code>) to the
                  engine environment and restart, then retry.
                </p>
              ) : null}
              {retryError ? (
                <p className="mt-2 text-[12px] font-medium leading-relaxed text-fail">{retryError}</p>
              ) : null}
              <button type="button" className="btn-secondary mt-3 border-unknown/25 bg-white/70" onClick={onRetryFeedback} disabled={retrying}>
                {retrying ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                {retrying ? "Generating feedback…" : "Retry AI feedback"}
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {/* Filter tabs */}
      {findings.length ? (
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter findings">
          {tabs.map((tab) => {
            const selected = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setFilter(tab.key)}
                className={`chip border ${
                  selected
                    ? "border-ink bg-ink text-white"
                    : "border-line bg-card text-ink-soft hover:border-ink/25 hover:text-ink"
                }`}
              >
                {tab.label}
                <span className={`font-mono text-[10px] ${selected ? "text-white/65" : "text-ink-soft/70"}`}>{tab.count}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Findings */}
      {visible.length ? (
        <div className="space-y-3">
          {visible.map((finding) => (
            <FindingCard
              key={finding.id}
              finding={finding}
              active={activeId === finding.id}
              onSelect={() => selectFinding(finding)}
            />
          ))}
        </div>
      ) : findings.length ? (
        <div className="surface-flat p-6 text-center text-sm text-ink-soft">No findings match this filter.</div>
      ) : null}

      {/* Not assessable from side view */}
      {result.unassessable_criteria.length ? (
        <section className="surface-flat p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
              <EyeOff className="h-4 w-4 text-ink-soft" aria-hidden="true" />
              Not assessable from a side-view video
            </h3>
            <span className="pill border-line bg-paper text-ink-soft">{result.unassessable_criteria.length}</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">
            These standards are in the document, but a single side view cannot show them reliably. They are never
            guessed — bring a front/rear view or a coach for these.
          </p>
          <ul className="mt-4 space-y-3">
            {result.unassessable_criteria.map((item) => (
              <li key={item.criterion_id} className="rounded-xl border border-line bg-paper/60 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-ink">{item.title}</span>
                  <span className="shrink-0 font-mono text-[10px] text-ink-soft">Ref p.{item.source.reference_page ?? "—"}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-soft">{item.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
