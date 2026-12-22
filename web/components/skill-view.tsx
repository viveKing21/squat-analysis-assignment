"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  EyeOff,
  FileText,
  Info,
  Loader2,
  RefreshCw,
  Ruler,
  Sparkles,
  Wrench,
} from "lucide-react";
import { getSkill } from "@/lib/api";
import type { EvaluationMode, SkillCriterion, SkillDoc } from "@/lib/types";

const EVAL_STYLES: Record<EvaluationMode, { label: string; cls: string; icon: React.ReactNode }> = {
  deterministic: {
    label: "Deterministic rule",
    cls: "border-meets/20 bg-meets-soft text-meets",
    icon: <Ruler className="h-3 w-3" aria-hidden="true" />,
  },
  agent: {
    label: "Agent + keyframes",
    cls: "border-accent/15 bg-accent-soft text-accent",
    icon: <Sparkles className="h-3 w-3" aria-hidden="true" />,
  },
  not_assessable: {
    label: "Not assessable from side view",
    cls: "border-line bg-paper-deep text-ink-soft",
    icon: <EyeOff className="h-3 w-3" aria-hidden="true" />,
  },
};

const OBS_STYLES: Record<string, { label: string; cls: string }> = {
  yes: { label: "Side view: yes", cls: "border-meets/20 bg-meets-soft text-meets" },
  partial: { label: "Side view: partial", cls: "border-unknown/20 bg-unknown-soft text-unknown" },
  no: { label: "Side view: no", cls: "border-line bg-paper-deep text-ink-soft" },
};

function CriterionCard({ criterion, index }: { criterion: SkillCriterion; index: number }) {
  const evalStyle = EVAL_STYLES[criterion.evaluation];
  const obsStyle = OBS_STYLES[criterion.observability.from_side_view];
  const m = criterion.measurement;
  const isAssumption = m?.threshold_provenance === "implementation_assumption";

  return (
    <article id={criterion.id} className="surface-flat scroll-mt-24 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="label-caps">Criterion {String(index + 1).padStart(2, "0")}</span>
          <h3 className="mt-1 text-lg font-semibold tracking-tight text-ink">{criterion.title}</h3>
          <p className="mt-0.5 font-mono text-[11px] text-ink-soft">{criterion.id}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`pill ${evalStyle.cls}`}>
            {evalStyle.icon}
            {evalStyle.label}
          </span>
          <span className={`pill ${obsStyle.cls}`}>{obsStyle.label}</span>
        </div>
      </div>

      <p className="mt-4 text-sm leading-relaxed text-ink">{criterion.standard}</p>

      {criterion.evaluation === "not_assessable" ? (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-line bg-paper px-4 py-3.5">
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
          <div>
            <p className="text-[13px] font-semibold text-ink">Why it isn’t scored</p>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{criterion.observability.reason}</p>
          </div>
        </div>
      ) : null}

      {m ? (
        <div
          className={`mt-4 rounded-2xl border p-4 ${
            isAssumption ? "border-unknown/25 bg-unknown-soft/60" : "border-meets/15 bg-meets-soft/50"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-ink">
              <Ruler className="h-3.5 w-3.5" aria-hidden="true" />
              Measurement rule
            </p>
            <span
              className={`pill ${
                isAssumption
                  ? "border-unknown/25 bg-white/60 text-unknown"
                  : "border-meets/20 bg-white/60 text-meets"
              }`}
            >
              {isAssumption ? "Implementation tolerance — not a document threshold" : "Threshold from the document"}
            </span>
          </div>
          {m.claim ? <p className="mt-2 text-[13px] text-ink">{m.claim}</p> : null}
          <dl className="mt-3 grid gap-2 text-[12px] sm:grid-cols-4">
            <div className="rounded-xl bg-white/70 px-3 py-2">
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-soft">Metric</dt>
              <dd className="mt-0.5 break-words font-mono text-[11px] text-ink">{m.metric}</dd>
            </div>
            <div className="rounded-xl bg-white/70 px-3 py-2">
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-soft">Rule</dt>
              <dd className="mt-0.5 font-mono text-[12px] font-semibold text-ink">
                {m.metric === "depth_margin" || m.metric === "max_abs_bar_deviation_foot_lengths"
                  ? "value"
                  : "metric"}{" "}
                {m.operator} {m.threshold}
              </dd>
            </div>
            <div className="rounded-xl bg-white/70 px-3 py-2 sm:col-span-2">
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-soft">Units</dt>
              <dd className="mt-0.5 text-[11.5px] leading-snug text-ink">{m.units ?? "—"}</dd>
            </div>
          </dl>
          {m.assumption_ids?.length ? (
            <p className="mt-3 text-[11.5px] text-ink-soft">
              Assumptions used:{" "}
              {m.assumption_ids.map((id) => (
                <a
                  key={id}
                  href={`#assumption-${id}`}
                  className="mr-1.5 inline-block rounded-md bg-white/70 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink hover:bg-white"
                >
                  {id}
                </a>
              ))}
            </p>
          ) : null}
        </div>
      ) : null}

      {criterion.agent_guidance ? (
        <details className="group mt-4 rounded-2xl border border-accent/15 bg-accent-soft/50 p-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[12.5px] font-semibold text-accent-strong [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Instructions given to the agent
            </span>
            <ChevronDown className="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" />
          </summary>
          <pre className="mt-3 whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-ink">
            {criterion.agent_guidance}
          </pre>
        </details>
      ) : null}

      {/* Source quote */}
      <div className="mt-4 rounded-2xl border border-line bg-paper/70 p-4">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-soft">
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          Source · Ref p.{criterion.source.reference_page}
          {criterion.source.pdf_page ? ` · supplied PDF p.${criterion.source.pdf_page}` : ""}
          {criterion.source.figure ? ` · ${criterion.source.figure}` : ""}
        </p>
        {criterion.source.quote ? (
          <blockquote className="mt-2 border-l-2 border-accent/40 pl-3 text-[13px] italic leading-relaxed text-ink">
            “{criterion.source.quote}”
          </blockquote>
        ) : null}
        {criterion.source.section ? (
          <p className="mt-2 text-[11.5px] text-ink-soft">{criterion.source.section}</p>
        ) : null}
        {criterion.supporting_sources?.length ? (
          <details className="group mt-3">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[11.5px] font-semibold text-accent [&::-webkit-details-marker]:hidden">
              + {criterion.supporting_sources.length} supporting source
              {criterion.supporting_sources.length === 1 ? "" : "s"}
              <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul className="mt-2 space-y-2.5">
              {criterion.supporting_sources.map((src, i) => (
                <li key={i} className="rounded-xl border border-line bg-card px-3.5 py-3">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider text-ink-soft">
                    Ref p.{src.reference_page}
                    {src.pdf_page ? ` · PDF p.${src.pdf_page}` : ""}
                    {src.figure ? ` · ${src.figure}` : ""}
                    {src.section ? ` · ${src.section}` : ""}
                  </p>
                  {src.quote ? (
                    <blockquote className="mt-1.5 text-[12px] italic leading-relaxed text-ink">“{src.quote}”</blockquote>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {criterion.coaching_cues?.length ? (
          <div>
            <p className="label-caps">Coaching cues</p>
            <ul className="mt-2 space-y-1.5">
              {criterion.coaching_cues.map((cue, i) => (
                <li key={i} className="flex items-start gap-2 text-[13px] leading-relaxed text-ink">
                  <ArrowRight className="mt-1 h-3 w-3 shrink-0 text-accent" aria-hidden="true" />
                  <span>{cue}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {criterion.uncertainty_notes?.length ? (
          <div>
            <p className="label-caps">Uncertainty notes</p>
            <ul className="mt-2 space-y-1.5">
              {criterion.uncertainty_notes.map((note, i) => (
                <li key={i} className="flex items-start gap-2 text-[12.5px] leading-relaxed text-ink-soft">
                  <Info className="mt-1 h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {criterion.observability.from_side_view !== "no" && criterion.observability.reason ? (
        <p className="mt-4 border-t border-line/70 pt-3 text-[11.5px] leading-relaxed text-ink-soft">
          <span className="font-semibold text-ink-soft">Side-view note: </span>
          {criterion.observability.reason}
        </p>
      ) : null}
    </article>
  );
}

export function SkillView() {
  const [skill, setSkill] = useState<SkillDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | EvaluationMode>("all");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getSkill()
      .then((data) => {
        if (!cancelled) {
          setSkill(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load the skill.");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const counts = useMemo(() => {
    if (!skill) return { deterministic: 0, agent: 0, not_assessable: 0 };
    return {
      deterministic: skill.criteria.filter((c) => c.evaluation === "deterministic").length,
      agent: skill.criteria.filter((c) => c.evaluation === "agent").length,
      not_assessable: skill.criteria.filter((c) => c.evaluation === "not_assessable").length,
    };
  }, [skill]);

  const filtered = useMemo(() => {
    if (!skill) return [];
    if (filter === "all") return skill.criteria;
    return skill.criteria.filter((c) => c.evaluation === filter);
  }, [skill, filter]);

  if (error) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="surface p-8 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-fail-soft text-fail">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-ink">The skill couldn’t be loaded</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">{error}</p>
          <div className="mt-6 flex justify-center gap-3">
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setError(null);
                setReloadKey((k) => k + 1);
              }}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
            <Link href="/" className="btn-secondary">
              Back to analysis
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!skill) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center px-4 py-24 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-accent" aria-hidden="true" />
        <p className="mt-3 text-sm text-ink-soft">Loading the document-derived skill…</p>
      </div>
    );
  }

  const filters: Array<{ key: "all" | EvaluationMode; label: string; count: number }> = [
    { key: "all", label: "All criteria", count: skill.criteria.length },
    { key: "deterministic", label: "Deterministic", count: counts.deterministic },
    { key: "agent", label: "Agent + keyframes", count: counts.agent },
    { key: "not_assessable", label: "Not assessable", count: counts.not_assessable },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      {/* Hero */}
      <section className="surface relative overflow-hidden p-6 sm:p-9">
        <div className="grain pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
        <div className="relative">
          <span className="pill border-accent/15 bg-accent-soft text-accent">
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Inspectable agent skill
          </span>
          <h1 className="mt-4 max-w-3xl text-3xl font-semibold leading-tight tracking-[-0.03em] text-ink sm:text-[42px]">
            The standards behind every SquatLens score.
          </h1>
          <p className="mt-4 max-w-3xl text-[15px] leading-relaxed text-ink-soft">
            {skill.skill.summary}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2 text-xs">
            <span className="pill border-line bg-paper text-ink-soft">Skill v{skill.skill.version}</span>
            <span className="pill border-line bg-paper text-ink-soft">{skill.skill.preferred_style}</span>
            <span className="pill border-line bg-paper text-ink-soft">{skill.skill.reference_pages}</span>
            <span className="pill border-line bg-paper font-mono text-ink-soft">criteria {skill.meta.criteria_sha}</span>
            <span className="pill border-line bg-paper font-mono text-ink-soft">instructions {skill.meta.instructions_sha}</span>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/" className="btn-primary">
              Analyze a squat
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <a href="#edit-rule" className="btn-secondary">
              <Wrench className="h-4 w-4" aria-hidden="true" />
              How to change a rule
            </a>
          </div>
        </div>
      </section>

      {/* How the skill is used */}
      <section className="mt-8 grid gap-4 md:grid-cols-3">
        <div className="surface-flat p-5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-meets-soft text-meets">
            <Ruler className="h-4.5 w-4.5" aria-hidden="true" />
          </span>
          <h2 className="mt-3.5 text-[15px] font-semibold text-ink">1 · Measurement engine reads the rules</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
            Deterministic criteria define a metric, operator, threshold and provenance. The Python evaluator applies
            them to every repetition — no hard-coded thresholds live in the app code.
          </p>
        </div>
        <div className="surface-flat p-5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Sparkles className="h-4.5 w-4.5" aria-hidden="true" />
          </span>
          <h2 className="mt-3.5 text-[15px] font-semibold text-ink">2 · Agent reads SKILL.md + criteria</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
            The embedded LLM agent gets the skill instructions, agent criteria, source quotes, metrics and keyframes. It
            judges only the qualitative criteria and writes grounded explanations and cues.
          </p>
        </div>
        <div className="surface-flat p-5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-paper-deep text-ink">
            <FileText className="h-4.5 w-4.5" aria-hidden="true" />
          </span>
          <h2 className="mt-3.5 text-[15px] font-semibold text-ink">3 · Every finding cites this file</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
            Findings carry their reference page, section and quote. Tolerances that are ours — not the document’s — are
            labelled implementation assumptions and shown in the report.
          </p>
        </div>
      </section>

      {/* Criteria */}
      <section className="mt-12">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="label-caps">Criteria</p>
            <h2 className="mt-1.5 text-2xl font-semibold tracking-[-0.02em] text-ink">
              {skill.criteria.length} standards, each with its source and limits.
            </h2>
          </div>
          <p className="flex items-center gap-1.5 text-xs text-ink-soft">
            <CheckCircle2 className="h-3.5 w-3.5 text-meets" aria-hidden="true" />
            {counts.deterministic} deterministic
            <span className="mx-1 text-line">·</span>
            <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            {counts.agent} agent
            <span className="mx-1 text-line">·</span>
            <EyeOff className="h-3.5 w-3.5 text-ink-soft" aria-hidden="true" />
            {counts.not_assessable} not assessable
          </p>
        </div>

        <div className="mt-5 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter criteria">
          {filters.map((f) => {
            const selected = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setFilter(f.key)}
                className={`chip border ${
                  selected
                    ? "border-ink bg-ink text-white"
                    : "border-line bg-card text-ink-soft hover:border-ink/25 hover:text-ink"
                }`}
              >
                {f.label}
                <span className={`font-mono text-[10px] ${selected ? "text-white/65" : "text-ink-soft/70"}`}>{f.count}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-5 space-y-4">
          {filtered.map((criterion) => (
            <CriterionCard
              key={criterion.id}
              criterion={criterion}
              index={skill.criteria.findIndex((c) => c.id === criterion.id)}
            />
          ))}
        </div>
      </section>

      {/* Assumptions */}
      <section className="mt-12">
        <div className="flex items-start gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-unknown-soft text-unknown">
            <Wrench className="h-4.5 w-4.5" aria-hidden="true" />
          </span>
          <div>
            <p className="label-caps">Disclosed assumptions</p>
            <h2 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-ink">
              Engineering choices — not document requirements.
            </h2>
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ink-soft">
              The document gives numeric limits for very few things. Everything below is our interpretation or tolerance,
              kept separate from document thresholds and shown to users where it affects a verdict.
            </p>
          </div>
        </div>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          {skill.assumptions.map((a) => (
            <div key={a.id} id={`assumption-${a.id}`} className="surface-flat scroll-mt-24 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-mono text-[12.5px] font-semibold text-ink">{a.id}</h3>
                <span className="pill border-unknown/25 bg-unknown-soft text-unknown">Implementation assumption</span>
              </div>
              <p className="mt-2 text-sm font-semibold text-ink">
                {String(a.value)}
                {a.unit ? <span className="ml-1 font-normal text-ink-soft">{a.unit}</span> : null}
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">{a.rationale}</p>
              {a.applies_to?.length ? (
                <p className="mt-3 flex flex-wrap gap-1.5">
                  {a.applies_to.map((id) => (
                    <a
                      key={id}
                      href={`#${id}`}
                      className="rounded-md border border-line bg-paper px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink-soft hover:border-accent/40 hover:text-accent"
                    >
                      {id}
                    </a>
                  ))}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* Rules + verdicts */}
      <section className="mt-12 grid gap-4 lg:grid-cols-2">
        <div className="surface-flat p-6">
          <p className="label-caps">Verdict definitions</p>
          <dl className="mt-4 space-y-3">
            {Object.entries(skill.verdicts).map(([key, value]) => (
              <div key={key} className="rounded-xl border border-line bg-paper/60 p-3.5">
                <dt className="font-mono text-[11.5px] font-semibold text-ink">{key}</dt>
                <dd className="mt-1 text-[13px] leading-relaxed text-ink-soft">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="surface-flat p-6">
          <p className="label-caps">Global rules for the agent</p>
          <ol className="mt-4 space-y-2.5">
            {skill.global_rules.map((rule, i) => (
              <li key={i} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ink font-mono text-[10px] font-semibold text-lime">
                  {i + 1}
                </span>
                <span>{rule}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Edit rule callout */}
      <section id="edit-rule" className="mt-12 scroll-mt-24">
        <div className="surface bg-ink p-6 text-white sm:p-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-lime">Change a rule, change the result</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-[-0.02em]">One YAML file drives code and agent.</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-white/70">
            The engine reloads <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-white">skills/squat/criteria.yaml</code>{" "}
            and <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-white">SKILL.md</code> for every
            analysis. Change a threshold, operator, evaluation mode or cue and the next video uses it immediately — no
            application code edits or rebuilds. For example, raising <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-white">bar_path_midfoot.measurement.threshold</code>{" "}
            changes both the measured verdict and what the agent is told.
          </p>
          <details className="group mt-5 rounded-2xl border border-white/10 bg-white/[0.06] p-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-white [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-2">
                <FileText className="h-4 w-4 text-lime" aria-hidden="true" />
                Read SKILL.md (agent instructions)
              </span>
              <ChevronDown className="h-4 w-4 transition group-open:rotate-180" aria-hidden="true" />
            </summary>
            <pre className="mt-4 max-h-[420px] overflow-auto whitespace-pre-wrap rounded-xl bg-black/30 p-4 font-mono text-[11.5px] leading-relaxed text-white/85">
              {skill.instructions_markdown}
            </pre>
          </details>
        </div>
      </section>
    </div>
  );
}
