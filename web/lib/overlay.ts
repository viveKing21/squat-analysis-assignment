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
  // Bracket missing detections with real observations. Holding the last pose
  // during a descent makes the hip appear to travel above the lifter.
  const index = lowerBound(frames, t);
  let left = index - 1;
  let right = index;
  while (left >= 0 && (!frames[left].valid || !frames[left].points)) left--;
  while (right < frames.length && (!frames[right].valid || !frames[right].points)) right++;
  const a = frames[left];
  const b = frames[right];
  const nearest = !a || (b && b.time_s - t < t - a.time_s) ? b : a;
  if (!nearest?.points) return null;

  const distance = Math.abs(nearest.time_s - t);
  if (distance <= 0.001 || !a || !b) {
    // Allow the final partial sample interval, but never hold a stale skeleton.
    if (distance > 0.1) return null;
    return {
      points: nearest.points,
      time_s: nearest.time_s,
      interpolated: distance > 0.001,
      visibility: meanJointVisibility(nearest.points),
    };
  }
  const span = b.time_s - a.time_s;
  if (span > 0.3 || span <= 0 || !a.points || !b.points) return null;
  const alpha = (t - a.time_s) / span;
  const points: [number, number, number][] = [];
  for (let i = 0; i < Math.min(a.points.length, b.points.length); i++) {
    const p = a.points[i];
    const q = b.points[i];
    points.push([
      p[0] + (q[0] - p[0]) * alpha,
      p[1] + (q[1] - p[1]) * alpha,
      Math.min(p[2], q[2]),
    ]);
  }
  return { points, time_s: t, interpolated: right - left > 1, visibility: meanJointVisibility(points) };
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
    if (Math.abs(p1.time_s - t) <= 0.001) {
      return { x: p1.x, y: p1.y, deviation: p1.deviation_foot_lengths ?? null, interpolated: Boolean(p1.interpolated) };
    }
    if (Math.abs(p0.time_s - t) <= 0.001) {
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
