export type Verdict = "meets_standard" | "does_not_meet_standard" | "cannot_assess";

export type EvaluationMode = "deterministic" | "agent" | "not_assessable";

export interface SourceRef {
  reference_page?: number | null;
  pdf_page?: number | null;
  section?: string | null;
  figure?: string | null;
  quote?: string | null;
}

export interface Assumption {
  id: string;
  value: string | number;
  unit?: string | null;
  applies_to?: string[];
  rationale?: string;
  disclosed_to_user?: boolean;
}

export interface Measurement {
  metric: string;
  value: number | null;
  operator: string;
  threshold: number;
  units?: string | null;
  met: boolean | null;
  provenance: "document" | "implementation_assumption" | string;
  assumption_ids: string[];
}

export interface FindingAssumption {
  id: string;
  value?: string | number | null;
  unit?: string | null;
  rationale?: string | null;
}

export interface Finding {
  id: string;
  criterion_id: string;
  criterion_title: string;
  short_title: string;
  category?: string | null;
  rep_index: number;
  verdict: Verdict;
  verdict_label: string;
  frame_index: number | null;
  time_s: number | null;
  measurement?: Measurement | null;
  supporting_metrics?: Record<string, number | null>;
  measurement_summary?: string | null;
  explanation: string;
  cue?: string | null;
  uncertainty?: string | null;
  provenance: string;
  assumption_ids: string[];
  assumptions?: FindingAssumption[];
  source: SourceRef;
  evaluation: string;
  agent_text?: boolean;
}

export interface RepQuality {
  pose_valid_at_bottom: boolean;
  depth_margin_raw_hip?: number | null;
  shank_frame_fraction?: number | null;
  hip_motion_refined?: boolean;
  hip_visibility_bottom: number;
  knee_visibility_bottom: number;
  ankle_visibility_bottom: number;
  shoulder_visibility_bottom: number;
  foot_visibility_mean: number;
  bar_coverage_rep: number | null;
  bar_confidence_rep: number | null;
}

export interface Rep {
  rep_index: number;
  start_frame: number;
  bottom_frame: number;
  early_ascent_frame: number;
  end_frame: number;
  start_time_s: number;
  bottom_time_s: number;
  early_ascent_time_s: number;
  end_time_s: number;
  descent_s: number;
  ascent_s: number;
  bar_worst_frame?: number | null;
  bar_worst_time_s?: number | null;
  metrics: Record<string, number | null>;
  quality: RepQuality;
}

export interface LandmarkFrame {
  frame_index: number;
  time_s: number;
  pose_count: number;
  hip_motion_refined?: boolean;
  valid: boolean;
  points: [number, number, number][] | null;
}

export interface BarPoint {
  frame_index: number;
  time_s: number;
  x: number;
  y: number;
  confidence: number;
  observed: boolean;
  interpolated: boolean;
  deviation_foot_lengths?: number | null;
}

export interface Midfoot {
  available: boolean;
  x: number | null;
  foot_length: number | null;
  facing: number | null;
  side?: string;
  source?: string;
  valid_frames?: number;
}

export interface Keyframe {
  id: string;
  label: string;
  role: string;
  rep_index: number | null;
  frame_index: number;
  time_s: number;
  filename: string;
  url: string;
}

export interface BlockingIssue {
  code: string;
  title: string;
  message: string;
}

export interface Overall {
  reps_detected: number;
  counts: {
    meets_standard: number;
    does_not_meet_standard: number;
    cannot_assess: number;
  };
  total_findings: number;
  summary: string;
  key_takeaway: string;
  feedback_status: "completed" | "unavailable" | "failed" | "skipped_blocked" | string;
  feedback_error: string | null;
  feedback_model: string | null;
  feedback_usage: { prompt_tokens?: number | null; completion_tokens?: number | null; total_tokens?: number | null } | null;
  feedback_latency_ms: number | null;
}

export interface UnassessableCriterion {
  criterion_id: string;
  title: string;
  short_title: string;
  category?: string | null;
  reason?: string | null;
  standard?: string | null;
  cue?: string | null;
  source: SourceRef;
  uncertainty_notes: string[];
}

export interface BarInfo {
  available: boolean;
  source: string;
  method: string;
  estimated: boolean;
  quality_ok: boolean;
  observed_fraction: number;
  confidence_mean: number;
  plate_radius_px?: number | null;
  note?: string | null;
}

export interface QualityInfo {
  coverage: number;
  valid_sampled_frames: number;
  sampled_frames: number;
  multiple_people_fraction: number;
  pose_model: string;
  side_selected: "left" | "right";
  issues: string[];
  signal_source: string;
  blocking_issues: BlockingIssue[];
  bar: BarInfo;
  midfoot: Midfoot;
}

export interface BarPathInfo extends BarInfo {
  midfoot: Midfoot;
  points: BarPoint[];
}

export interface VideoInfo {
  filename: string;
  width: number;
  height: number;
  duration_s: number;
  fps: number;
  size_bytes: number;
  codec: string | null;
  orientation: string;
  sample_fps: number;
  sampled_frames: number;
}

export interface AgentMeta {
  status: string;
  model: string | null;
  usage: { prompt_tokens?: number | null; completion_tokens?: number | null; total_tokens?: number | null } | null;
  latency_ms: number | null;
  error: string | null;
  configured?: boolean;
}

export interface AnalysisResult {
  video: VideoInfo;
  skill: {
    id: string;
    name: string;
    version: string;
    reference_pages: string;
    criteria_sha: string;
    instructions_sha: string;
  };
  assumptions: Assumption[];
  quality: QualityInfo;
  landmarks: LandmarkFrame[];
  bar_path: BarPathInfo;
  reps: Rep[];
  keyframes: Keyframe[];
  findings: Finding[];
  unassessable_criteria: UnassessableCriterion[];
  overall: Overall;
  agent: AgentMeta;
}

export interface Job {
  id: string;
  status: "queued" | "processing" | "completed" | "failed";
  stage: string;
  progress: number;
  filename: string;
  created_at: number;
  updated_at: number;
  error: { code: string; message: string } | null;
  feedback_running?: boolean;
  result: AnalysisResult | null;
}

// ---- Skill (GET /api/skill) ------------------------------------------------

export interface SkillCriterion {
  id: string;
  title: string;
  short_title?: string;
  category?: string;
  source: SourceRef & {
    reference_page?: number;
    pdf_page?: number;
    section?: string;
    figure?: string;
    quote?: string;
  };
  supporting_sources?: Array<{
    reference_page?: number;
    pdf_page?: number;
    section?: string;
    figure?: string;
    quote?: string;
  }>;
  standard: string;
  observability: { from_side_view: "yes" | "partial" | "no"; reason?: string };
  evaluation: EvaluationMode;
  measurement?: {
    metric?: string;
    claim?: string;
    operator?: string;
    threshold?: number;
    units?: string;
    threshold_provenance?: string;
    assumption_ids?: string[];
    required_landmarks?: string[];
    required?: string[];
    aggregation?: string;
  };
  metrics?: string[];
  evidence?: string[];
  agent_guidance?: string;
  coaching_cues?: string[];
  uncertainty_notes?: string[];
}

export interface SkillDoc {
  skill: {
    id: string;
    name: string;
    version: string;
    source_title: string;
    source_file: string;
    reference_pages: string;
    preferred_style: string;
    summary: string;
  };
  verdicts: Record<string, string>;
  quality_rules: Record<string, number>;
  global_rules: string[];
  assumptions: Assumption[];
  criteria: SkillCriterion[];
  instructions_markdown: string;
  instructions_frontmatter?: Record<string, unknown>;
  meta: {
    criteria_sha: string;
    instructions_sha: string;
    modified_at: string;
    criteria_file: string;
    instructions_file: string;
  };
}

export interface HealthInfo {
  status: string;
  pose_model: string;
  pose_model_exists: boolean;
  llm: { configured: boolean; model: string | null; provider: string };
  limits: {
    max_upload_mb: number;
    max_duration_s: number;
    min_duration_s: number;
    formats: string[];
  };
  skill_dir: string;
}
