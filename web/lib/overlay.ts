import type { BarPoint, LandmarkFrame, Rep } from "./types";

// MediaPipe Pose landmark indices for the left/right side of the body.
export const SIDE_JOINTS = {
  left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 },
  right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 },
} as const;

export type Side = keyof typeof SIDE_JOINTS;
export type JointName = keyof (typeof SIDE_JOINTS)["left"];

export const JOINT_LABELS: Record<JointName, string> = {
  shoulder: "Shoulder",
  elbow: "Elbow",
  wrist: "Wrist",
  hip: "Hip",
  knee: "Knee",
  ankle: "Ankle",
  heel: "Heel",
  toe: "Toe",
};

export interface InterpolatedPose {
  points: [number, number, number][];
  time_s: number;
  interpolated: boolean;
  visibility: number;
}

function lowerBound<T extends { time_s: number }>(items: T[], t: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].time_s < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function poseAtTime(frames: LandmarkFrame[], t: number): InterpolatedPose | null {
  if (!frames.length) return null;
  const i1 = Math.min(frames.length - 1, Math.max(0, lowerBound(frames, t)));
  const i0 = Math.max(0, i1 - 1);
  const f0 = frames[i0];
  const f1 = frames[i1];
  if (!f0 && !f1) return null;

  const pick = (f: LandmarkFrame | undefined): [number, number, number][] | null =>
    f && f.valid && f.points ? f.points : null;
  const p0 = pick(f0);
  const p1 = pick(f1);

  if (p0 && p1) {
    if (f0 === f1 || Math.abs(f1.time_s - t) <= 0.02) {
      return { points: p1, time_s: f1.time_s, interpolated: false, visibility: meanJointVisibility(p1) };
    }
    if (Math.abs(f0.time_s - t) <= 0.02) {
      return { points: p0, time_s: f0.time_s, interpolated: false, visibility: meanJointVisibility(p0) };
    }
    // Smooth playback interpolation between two valid samples is not flagged as
    // "interpolated tracking" — it is ordinary frame-rate smoothing.
    const span = f1.time_s - f0.time_s;
    const alpha = span > 1e-6 ? Math.min(1, Math.max(0, (t - f0.time_s) / span)) : 0;
    const points: [number, number, number][] = [];
    for (let i = 0; i < Math.min(p0.length, p1.length); i += 1) {
      points.push([
        p0[i][0] + (p1[i][0] - p0[i][0]) * alpha,
        p0[i][1] + (p1[i][1] - p0[i][1]) * alpha,
        Math.min(p0[i][2], p1[i][2]),
      ]);
    }
    return { points, time_s: t, interpolated: false, visibility: meanJointVisibility(points) };
  }

  // A missing sample: fall back to the nearest valid pose within a short gap and
  // flag it so the UI can tell the user tracking was interpolated here.
  const candidates: Array<{ f: LandmarkFrame; p: [number, number, number][] }> = [];
  if (p0) candidates.push({ f: f0, p: p0 });
  if (p1 && f1 !== f0) candidates.push({ f: f1, p: p1 });
  if (!candidates.length) return null;
  const nearest = candidates.reduce((best, cur) =>
    Math.abs(cur.f.time_s - t) < Math.abs(best.f.time_s - t) ? cur : best,
  );
  if (Math.abs(nearest.f.time_s - t) > 0.3) return null;
  return {
    points: nearest.p,
    time_s: nearest.f.time_s,
    interpolated: true,
    visibility: meanJointVisibility(nearest.p),
  };
}

function meanJointVisibility(points: [number, number, number][]): number {
  return meanVis(points, [11, 12, 23, 24, 25, 26, 27, 28]);
}

function meanVis(points: [number, number, number][], indices: number[]): number {
  let sum = 0;
  let count = 0;
  for (const i of indices) {
    if (points[i]) {
      sum += points[i][2];
      count += 1;
    }
  }
  return count ? sum / count : 0;
}

export interface BarAtTime {
  x: number;
  y: number;
  deviation: number | null;
  interpolated: boolean;
}

export function barAtTime(points: BarPoint[], t: number): BarAtTime | null {
  if (!points.length) return null;
  const i1 = Math.min(points.length - 1, Math.max(0, lowerBound(points, t)));
  const i0 = Math.max(0, i1 - 1);
  const p0 = points[i0];
  const p1 = points[i1];
  if (!p0 && !p1) return null;
  if (p0 && p1 && p0 !== p1) {
    if (Math.abs(p1.time_s - t) <= 0.02) {
      return { x: p1.x, y: p1.y, deviation: p1.deviation_foot_lengths ?? null, interpolated: Boolean(p1.interpolated) };
    }
    if (Math.abs(p0.time_s - t) <= 0.02) {
      return { x: p0.x, y: p0.y, deviation: p0.deviation_foot_lengths ?? null, interpolated: Boolean(p0.interpolated) };
    }
    const span = p1.time_s - p0.time_s;
    const alpha = span > 1e-6 ? Math.min(1, Math.max(0, (t - p0.time_s) / span)) : 0;
    const d0 = p0.deviation_foot_lengths;
    const d1 = p1.deviation_foot_lengths;
    const deviation =
      d0 !== null && d0 !== undefined && d1 !== null && d1 !== undefined
        ? d0 + (d1 - d0) * alpha
        : (d0 ?? d1 ?? null);
    return {
      x: p0.x + (p1.x - p0.x) * alpha,
      y: p0.y + (p1.y - p0.y) * alpha,
      deviation,
      // Smooth interpolation between two tracked samples is not a tracking gap.
      interpolated: Boolean(p0.interpolated && p1.interpolated),
    };
  }
  const p = p0 ?? p1;
  return { x: p.x, y: p.y, deviation: p.deviation_foot_lengths ?? null, interpolated: Boolean(p.interpolated) };
}

export function pointVisible(points: [number, number, number][] | null, index: number, min = 0.25): boolean {
  if (!points || !points[index]) return false;
  const [x, y, v] = points[index];
  return v >= min && x > -0.05 && x < 1.05 && y > -0.05 && y < 1.05;
}

export interface Angles {
  hip: number | null;
  knee: number | null;
  back: number | null;
}

function interiorAngle(a: [number, number], b: [number, number], c: [number, number]): number | null {
  const v1: [number, number] = [a[0] - b[0], a[1] - b[1]];
  const v2: [number, number] = [c[0] - b[0], c[1] - b[1]];
  const n1 = Math.hypot(v1[0], v1[1]);
  const n2 = Math.hypot(v2[0], v2[1]);
  if (n1 < 1e-6 || n2 < 1e-6) return null;
  const cos = Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

export function anglesFromPose(
  points: [number, number, number][],
  side: Side,
  width: number,
  height: number,
): Angles {
  const map = SIDE_JOINTS[side];
  const px = (i: number): [number, number] => [points[i][0] * width, points[i][1] * height];
  const shoulder = px(map.shoulder);
  const hip = px(map.hip);
  const knee = px(map.knee);
  const ankle = px(map.ankle);
  const hipAngle = interiorAngle(shoulder, hip, knee);
  const kneeAngle = interiorAngle(hip, knee, ankle);
  const dx = shoulder[0] - hip[0];
  const dy = shoulder[1] - hip[1];
  const back = Math.atan2(Math.abs(dy), Math.abs(dx)) * (180 / Math.PI);
  return { hip: hipAngle, knee: kneeAngle, back };
}

/** Estimated y (normalized) of the top of the patella, for the depth guide. */
export function patellaTopY(points: [number, number, number][], side: Side, width: number, height: number, offsetFraction: number): number | null {
  const map = SIDE_JOINTS[side];
  if (!pointVisible(points, map.knee, 0.15) || !pointVisible(points, map.ankle, 0.15)) return null;
  const knee = points[map.knee];
  const ankle = points[map.ankle];
  const shankPx = Math.hypot((ankle[0] - knee[0]) * width, (ankle[1] - knee[1]) * height);
  return knee[1] - (offsetFraction * shankPx) / height;
}

export function repAtTime(reps: Rep[], t: number): Rep | null {
  for (const rep of reps) {
    if (t >= rep.start_time_s && t <= rep.end_time_s) return rep;
  }
  return null;
}

export function frameLabel(frame: number | null | undefined, fps: number): string {
  if (frame === null || frame === undefined) return "—";
  return `frame ${frame} (${(frame / fps).toFixed(2)} s)`;
}
