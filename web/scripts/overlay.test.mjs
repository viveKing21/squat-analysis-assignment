import assert from "node:assert/strict";
import test from "node:test";
import { poseAtTime } from "../lib/overlay.ts";

const sample = (time_s, y) => ({
  time_s,
  valid: y != null,
  points: y == null ? null : [[0.5, y, 1]],
});

test("motion is continuous between observations, including near the endpoints", () => {
  const frames = [sample(0, 0.4), sample(0.1, 0.6)];
  const pose = poseAtTime(frames, 0.01);
  assert.ok(Math.abs(pose.points[0][1] - 0.42) < 1e-6);
  assert.equal(pose.interpolated, false);
  assert.equal(poseAtTime(frames, 0.1).points[0][1], 0.6);
});

test("a missed detection interpolates between real neighbours and is flagged", () => {
  const frames = [sample(0, 0.4), sample(0.1), sample(0.2, 0.6)];
  const pose = poseAtTime(frames, 0.1);
  assert.equal(pose.points[0][1], 0.5);
  assert.equal(pose.interpolated, true);
  assert.equal(poseAtTime(frames, 0.2).interpolated, false);
});

test("long gaps and stale poses are hidden", () => {
  const frames = [sample(0, 0.4), sample(0.1), sample(0.5, 0.6)];
  assert.equal(poseAtTime(frames, 0.2), null);
  assert.equal(poseAtTime(frames, 0.8), null);
  assert.equal(poseAtTime([sample(0)], 0), null);
});
