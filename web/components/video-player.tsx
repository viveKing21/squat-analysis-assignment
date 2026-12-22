"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Eye,
  Layers,
  Pause,
  Play,
  Ruler,
  SkipBack,
  SkipForward,
  WifiOff,
} from "lucide-react";
import type { AnalysisResult } from "@/lib/types";
import { formatTime } from "@/lib/format";
import {
  SIDE_JOINTS,
  anglesFromPose,
  barAtTime,
  patellaTopY,
  pointVisible,
  poseAtTime,
  repAtTime,
} from "@/lib/overlay";

export interface SeekRequest {
  time: number;
  nonce: number;
}

interface VideoPlayerProps {
  videoUrl: string;
  result: AnalysisResult;
  seekRequest: SeekRequest | null;
  onSeekHandled?: (time: number) => void;
}

interface Layers {
  skeleton: boolean;
  angles: boolean;
  barPath: boolean;
  guides: boolean;
}

const LIME = "#d8f36b";
const FAIL = "#ff9a8f";

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawChip(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  W: number,
  H: number,
  options?: { bg?: string; fg?: string; border?: string },
) {
  ctx.save();
  ctx.font = "600 11.5px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "middle";
  const textW = ctx.measureText(text).width;
  const w = textW + 16;
  const h = 23;
  const cx = Math.min(Math.max(4, x), Math.max(4, W - w - 4));
  const cy = Math.min(Math.max(4, y), Math.max(4, H - h - 4));
  roundRect(ctx, cx, cy, w, h, 8);
  ctx.fillStyle = options?.bg ?? "rgba(16, 20, 18, 0.82)";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = options?.border ?? "rgba(255,255,255,0.16)";
  ctx.stroke();
  ctx.fillStyle = options?.fg ?? "#ffffff";
  ctx.fillText(text, cx + 8, cy + h / 2 + 0.5);
  ctx.restore();
}

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  videoWidth: number,
  videoHeight: number,
  result: AnalysisResult,
  layers: Layers,
  t: number,
) {
  ctx.clearRect(0, 0, W, H);
  if (!W || !H || !videoWidth || !videoHeight) return;

  const vw = videoWidth;
  const vh = videoHeight;
  const scale = Math.min(W / vw, H / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const ox = (W - dw) / 2;
  const oy = (H - dh) / 2;
  const toCanvas = (nx: number, ny: number): [number, number] => [ox + nx * dw, oy + ny * dh];

  const side = result.quality.side_selected;
  const jointMap = SIDE_JOINTS[side];
  const pose = poseAtTime(result.landmarks, t);
  const facing = result.bar_path.midfoot.facing ?? 1;
  const barTolFinding = result.findings.find((f) => f.criterion_id === "bar_path_midfoot");
  const barTolerance = barTolFinding?.measurement?.threshold ?? 0.1;
  const patellaOffset = Number(result.assumptions.find((a) => a.id === "patella_top_offset")?.value ?? 0.06);

  // ---- Bar path layer ----------------------------------------------------
  const barPoints = result.bar_path.available ? result.bar_path.points : [];
  if (layers.barPath && barPoints.length) {
    // Midfoot guide
    const midfoot = result.bar_path.midfoot;
    if (midfoot.available && midfoot.x !== null) {
      const [mx] = toCanvas(midfoot.x, 0);
      ctx.save();
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(125, 211, 252, 0.8)";
      ctx.beginPath();
      ctx.moveTo(mx, oy + 6);
      ctx.lineTo(mx, oy + dh - 6);
      ctx.stroke();
      ctx.restore();
      drawChip(ctx, "midfoot (est.)", mx - 42, oy + dh - 34, W, H, {
        bg: "rgba(8, 47, 73, 0.82)",
        fg: "#e0f2fe",
        border: "rgba(125,211,252,0.45)",
      });
    }

    // Full path faint
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "rgba(255,255,255,0.38)";
    ctx.beginPath();
    let started = false;
    for (const p of barPoints) {
      const [x, y] = toCanvas(p.x, p.y);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    // Progress path coloured by deviation against the skill threshold
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.beginPath();
    let startedDark = false;
    for (const p of barPoints) {
      if (p.time_s > t + 1e-6) break;
      const [x, y] = toCanvas(p.x, p.y);
      if (!startedDark) {
        ctx.moveTo(x, y);
        startedDark = true;
      } else ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (let i = 1; i < barPoints.length; i += 1) {
      const prev = barPoints[i - 1];
      const cur = barPoints[i];
      if (cur.time_s > t + 1e-6) break;
      const dev = cur.deviation_foot_lengths;
      const over = dev !== null && dev !== undefined && Math.abs(dev) > barTolerance;
      ctx.strokeStyle = over ? FAIL : LIME;
      ctx.lineWidth = 2.75;
      const [x0, y0] = toCanvas(prev.x, prev.y);
      const [x1, y1] = toCanvas(cur.x, cur.y);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();

    // Current bar position
    const currentBar = barAtTime(barPoints, t);
    if (currentBar) {
      const [bx, by] = toCanvas(currentBar.x, currentBar.y);
      const over = currentBar.deviation !== null && Math.abs(currentBar.deviation) > barTolerance;
      ctx.save();
      ctx.beginPath();
      ctx.arc(bx, by, 10, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(10,12,11,0.55)";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = over ? FAIL : LIME;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.restore();
      drawChip(ctx, "bar (est.)", bx + 14, by - 30, W, H, {
        bg: over ? "rgba(89, 24, 20, 0.86)" : "rgba(16, 20, 18, 0.82)",
        fg: over ? "#ffd7d2" : "#ecfccb",
        border: over ? "rgba(255,154,143,0.5)" : "rgba(216,243,107,0.4)",
      });
      if (result.bar_path.midfoot.available && result.bar_path.midfoot.x !== null) {
        const [mx] = toCanvas(result.bar_path.midfoot.x, 0);
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = over ? "rgba(255,154,143,0.95)" : "rgba(216,243,107,0.9)";
        ctx.beginPath();
        ctx.moveTo(mx, by);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.restore();
        if (currentBar.deviation !== null) {
          const dev = currentBar.deviation;
          drawChip(
            ctx,
            `${dev > 0 ? "+" : ""}${dev.toFixed(2)} foot-lengths`,
            Math.min(mx, bx),
            by + 14,
            W,
            H,
            {
              bg: over ? "rgba(89, 24, 20, 0.86)" : "rgba(16, 20, 18, 0.82)",
              fg: over ? "#ffd7d2" : "#ecfccb",
              border: over ? "rgba(255,154,143,0.5)" : "rgba(216,243,107,0.4)",
            },
          );
        }
      }
    }
  }

  // ---- Skeleton + angles + depth guides ----------------------------------
  if (pose) {
    const pts = pose.points;
    const jointNames = ["shoulder", "hip", "knee", "ankle", "heel", "toe"] as const;
    const byName: Partial<Record<(typeof jointNames)[number], [number, number]>> = {};
    for (const name of jointNames) {
      const idx = jointMap[name];
      if (pointVisible(pts, idx, 0.25)) {
        byName[name] = toCanvas(pts[idx][0], pts[idx][1]);
      }
    }

    if (layers.skeleton) {
      const links: Array<[(typeof jointNames)[number], (typeof jointNames)[number]]> = [
        ["shoulder", "hip"],
        ["hip", "knee"],
        ["knee", "ankle"],
        ["ankle", "heel"],
        ["heel", "toe"],
      ];
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const pass of [0, 1]) {
        ctx.lineWidth = pass === 0 ? 6 : 2.8;
        ctx.strokeStyle = pass === 0 ? "rgba(8,10,9,0.55)" : LIME;
        for (const [a, b] of links) {
          const pa = byName[a];
          const pb = byName[b];
          if (!pa || !pb) continue;
          ctx.beginPath();
          ctx.moveTo(pa[0], pa[1]);
          ctx.lineTo(pb[0], pb[1]);
          ctx.stroke();
        }
      }
      for (const name of jointNames) {
        const p = byName[name];
        if (!p) continue;
        ctx.beginPath();
        ctx.arc(p[0], p[1], 5.2, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(8,10,9,0.9)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p[0], p[1], 3.1, 0, Math.PI * 2);
        ctx.fillStyle = name === "hip" || name === "knee" ? "#ffffff" : LIME;
        ctx.fill();
      }
      ctx.restore();
    }

    if (layers.angles) {
      const angles = anglesFromPose(pts, side, vw, vh);
      const hip = byName.hip;
      const knee = byName.knee;
      const shoulder = byName.shoulder;
      if (backChipPossible(shoulder, hip) && angles.back !== null) {
        const midX = ((shoulder as [number, number])[0] + (hip as [number, number])[0]) / 2;
        const midY = ((shoulder as [number, number])[1] + (hip as [number, number])[1]) / 2;
        const dir = facing > 0 ? 14 : -118;
        drawChip(ctx, `back ${angles.back.toFixed(0)}°`, midX + dir, midY - 12, W, H, {
          border: "rgba(216,243,107,0.35)",
        });
      }
      if (hip && angles.hip !== null) {
        const dir = facing > 0 ? -96 : 12;
        drawChip(ctx, `hip ${angles.hip.toFixed(0)}°`, hip[0] + dir, hip[1] + 6, W, H, {
          border: "rgba(216,243,107,0.35)",
        });
      }
      if (knee && angles.knee !== null) {
        const dir = facing > 0 ? 12 : -104;
        drawChip(ctx, `knee ${angles.knee.toFixed(0)}°`, knee[0] + dir, knee[1] + 34, W, H, {
          border: "rgba(216,243,107,0.35)",
        });
      }
    }

    if (layers.guides) {
      const kneeTop = patellaTopY(pts, side, vw, vh, patellaOffset);
      const hip = byName.hip;
      const knee = byName.knee;
      const yStart = oy + 4;
      const yEnd = oy + dh - 4;
      ctx.save();
      ctx.lineWidth = 1.5;
      ctx.setLineDash([7, 5]);
      if (kneeTop !== null) {
        const [, ky] = toCanvas(0, kneeTop);
        ctx.strokeStyle = "rgba(125, 211, 252, 0.9)";
        ctx.beginPath();
        ctx.moveTo(ox + 4, ky);
        ctx.lineTo(ox + dw - 4, ky);
        ctx.stroke();
        if (knee) {
          drawChip(ctx, "patella top (est.)", ox + 8, ky + 4, W, H, {
            bg: "rgba(8, 47, 73, 0.82)",
            fg: "#e0f2fe",
            border: "rgba(125,211,252,0.4)",
          });
        }
      }
      if (hip) {
        ctx.strokeStyle = "rgba(255, 154, 143, 0.95)";
        ctx.beginPath();
        ctx.moveTo(ox + 4, hip[1]);
        ctx.lineTo(ox + dw - 4, hip[1]);
        ctx.stroke();
        drawChip(ctx, "hip joint", ox + dw - 84, hip[1] - 27, W, H, {
          bg: "rgba(89, 24, 20, 0.82)",
          fg: "#ffe4e0",
          border: "rgba(255,154,143,0.45)",
        });
      }
      ctx.restore();
      void yStart;
      void yEnd;
    }
  }
}

function backChipPossible(shoulder?: [number, number], hip?: [number, number]): boolean {
  return Boolean(shoulder && hip);
}

export function VideoPlayer({ videoUrl, result, seekRequest }: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(result.video.duration_s);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [layers, setLayers] = useState<Layers>({ skeleton: true, angles: true, barPath: true, guides: true });
  const [videoFailed, setVideoFailed] = useState(false);

  // Handle external seek requests (findings, keyframes, rep chips).
  useEffect(() => {
    if (!seekRequest) return;
    const video = videoRef.current;
    if (!video) return;
    const target = Math.max(0, Math.min(seekRequest.time, Math.max(0, (Number.isFinite(video.duration) ? video.duration : duration) - 0.02)));
    video.pause();
    try {
      video.currentTime = target;
    } catch {
      /* ignore */
    }
    setCurrentTime(target);
  }, [seekRequest, duration]);

  // Draw loop + canvas sizing.
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const video = videoRef.current;
    if (!canvas || !wrap || !video) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let lastStatePush = 0;
    let lastW = 0;
    let lastH = 0;
    let lastDpr = 0;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (w !== lastW || h !== lastH || dpr !== lastDpr) {
        lastW = w;
        lastH = h;
        lastDpr = dpr;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
    };

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const tick = () => {
      resize();
      const now = performance.now();
      const t = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const dpr = lastDpr || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawOverlay(
        ctx,
        lastW,
        lastH,
        video.videoWidth || result.video.width,
        video.videoHeight || result.video.height,
        result,
        layers,
        t,
      );
      if (now - lastStatePush > 70) {
        lastStatePush = now;
        setCurrentTime((prev) => (Math.abs(prev - t) > 0.02 ? t : prev));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [result, layers, videoUrl]);

  const seekTo = useCallback(
    (time: number, pause = true) => {
      const video = videoRef.current;
      if (!video) return;
      if (pause) {
        video.pause();
        setPlaying(false);
      }
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration;
      const target = Math.max(0, Math.min(time, Math.max(0, dur - 0.02)));
      video.currentTime = target;
      setCurrentTime(target);
    },
    [duration],
  );

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.ended) video.currentTime = 0;
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, []);

  const step = useCallback(
    (direction: 1 | -1) => {
      const video = videoRef.current;
      if (!video) return;
      video.pause();
      setPlaying(false);
      const dt = 1 / (result.video.sample_fps || 12);
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration;
      const target = Math.max(0, Math.min((video.currentTime || 0) + direction * dt, dur - 0.02));
      video.currentTime = target;
      setCurrentTime(target);
    },
    [duration, result.video.sample_fps],
  );

  const poseInfo = useMemo(() => poseAtTime(result.landmarks, currentTime), [result.landmarks, currentTime]);
  const barInfo = useMemo(
    () => (result.bar_path.available ? barAtTime(result.bar_path.points, currentTime) : null),
    [result.bar_path, currentTime],
  );
  const activeRep = useMemo(() => repAtTime(result.reps, currentTime), [result.reps, currentTime]);

  const issueMarkers = useMemo(
    () =>
      result.findings
        .filter((f) => f.time_s !== null && f.time_s !== undefined && f.verdict !== "meets_standard")
        .map((f) => ({ id: f.id, time: f.time_s as number, verdict: f.verdict, title: f.criterion_title, rep: f.rep_index })),
    [result.findings],
  );

  const toggleLayer = (key: keyof Layers) => setLayers((prev) => ({ ...prev, [key]: !prev[key] }));

  const timelineMax = Math.max(0.1, duration || result.video.duration_s);
  const pct = Math.min(100, Math.max(0, (currentTime / timelineMax) * 100));

  return (
    <div className="surface overflow-hidden">
      {/* Video + canvas */}
      <div className="relative bg-black">
        <div
          ref={wrapRef}
          className="relative mx-auto w-full overflow-hidden bg-black"
          style={{ aspectRatio: `${result.video.width} / ${result.video.height}`, maxHeight: "62vh" }}
        >
          {videoFailed ? (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 px-6 text-center text-sm text-white/70">
              <WifiOff className="h-6 w-6" aria-hidden="true" />
              This browser could not play the local video preview. The analysis results are still available on the
              right.
            </div>
          ) : (
            <video
              ref={videoRef}
              src={videoUrl}
              playsInline
              preload="auto"
              className="absolute inset-0 h-full w-full object-contain"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d)) setDuration(d);
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onError={() => setVideoFailed(true)}
              onClick={togglePlay}
            />
          )}
          <canvas ref={canvasRef} className="pointer-events-none absolute inset-0" aria-hidden="true" />

          {/* Top-left status chips */}
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-2">
            {activeRep ? (
              <span className="pill border-white/15 bg-black/60 text-white backdrop-blur">
                <span className="h-1.5 w-1.5 rounded-full bg-lime" />
                Rep {activeRep.rep_index}
              </span>
            ) : null}
            {!videoFailed && (!poseInfo || poseInfo.visibility < 0.55) ? (
              <span className="pill border-unknown/30 bg-unknown-soft/95 text-unknown">
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                {poseInfo ? "Low landmark visibility" : "No reliable pose at this frame"}
              </span>
            ) : null}
            {!videoFailed && poseInfo?.interpolated ? (
              <span className="pill border-white/15 bg-black/55 text-white/85 backdrop-blur">Interpolated pose</span>
            ) : null}
            {!videoFailed && barInfo?.interpolated ? (
              <span className="pill border-white/15 bg-black/55 text-white/85 backdrop-blur">Bar est. interpolated</span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-ink px-4 pb-4 pt-3 text-white sm:px-5">
        {/* Rep chips */}
        {result.reps.length ? (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/45">Jump to</span>
            {result.reps.map((rep) => (
              <button
                key={rep.rep_index}
                type="button"
                onClick={() => seekTo(rep.bottom_time_s)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime ${
                  activeRep?.rep_index === rep.rep_index
                    ? "bg-lime text-ink"
                    : "bg-white/10 text-white/75 hover:bg-white/20 hover:text-white"
                }`}
              >
                Rep {rep.rep_index} · {formatTime(rep.bottom_time_s, 1)}
              </button>
            ))}
          </div>
        ) : null}

        {/* Timeline */}
        <div className="relative h-9">
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-lime/80" style={{ width: `${pct}%` }} />
          </div>
          {result.reps.map((rep) => {
            const left = (rep.start_time_s / timelineMax) * 100;
            const width = ((rep.end_time_s - rep.start_time_s) / timelineMax) * 100;
            return (
              <div
                key={rep.rep_index}
                className="pointer-events-none absolute top-0 h-full rounded-md border border-white/10 bg-white/[0.045]"
                style={{ left: `${left}%`, width: `${Math.max(width, 1)}%` }}
                title={`Rep ${rep.rep_index}`}
              >
                <span className="absolute left-1 top-0.5 font-mono text-[9px] font-semibold text-white/45">R{rep.rep_index}</span>
              </div>
            );
          })}
          {issueMarkers.map((m) => (
            <span
              key={m.id}
              className={`pointer-events-none absolute bottom-0.5 h-2 w-2 -translate-x-1/2 rounded-full ring-2 ring-ink ${
                m.verdict === "does_not_meet_standard" ? "bg-fail" : "bg-unknown"
              }`}
              style={{ left: `${(m.time / timelineMax) * 100}%` }}
              title={`Rep ${m.rep} · ${m.title}`}
            />
          ))}
          <input
            type="range"
            min={0}
            max={timelineMax}
            step={0.01}
            value={Math.min(currentTime, timelineMax)}
            onChange={(e) => seekTo(Number(e.target.value), false)}
            aria-label="Video timeline"
            className="range-timeline absolute inset-0 w-full"
          />
        </div>

        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              disabled={videoFailed}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-lime text-ink transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime disabled:opacity-40"
              aria-label={playing ? "Pause" : "Play"}
            >
              {playing ? <Pause className="h-4.5 w-4.5" aria-hidden="true" /> : <Play className="ml-0.5 h-4.5 w-4.5" aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={() => step(-1)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
              aria-label="Step back one sample"
              title="Step back 1/12 s"
            >
              <SkipBack className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
              aria-label="Step forward one sample"
              title="Step forward 1/12 s"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="ml-2 font-mono text-xs tabular-nums text-white/80">
              {formatTime(currentTime, 1)} <span className="text-white/35">/</span> {formatTime(timelineMax, 1)}
            </span>
            <label className="ml-2 inline-flex items-center gap-1.5 text-xs text-white/65">
              <span className="sr-only">Playback speed</span>
              <select
                value={speed}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setSpeed(next);
                  if (videoRef.current) videoRef.current.playbackRate = next;
                }}
                className="rounded-full border border-white/15 bg-white/10 px-2 py-1 text-xs font-semibold text-white outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime"
              >
                <option className="text-ink" value={0.25}>0.25×</option>
                <option className="text-ink" value={0.5}>0.5×</option>
                <option className="text-ink" value={1}>1×</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Overlay layers">
            <LayerToggle active={layers.skeleton} onClick={() => toggleLayer("skeleton")} icon={<Activity className="h-3.5 w-3.5" />} label="Skeleton" />
            <LayerToggle active={layers.angles} onClick={() => toggleLayer("angles")} icon={<Ruler className="h-3.5 w-3.5" />} label="Angles" />
            <LayerToggle active={layers.barPath} onClick={() => toggleLayer("barPath")} icon={<BarChart3 className="h-3.5 w-3.5" />} label="Bar path" />
            <LayerToggle active={layers.guides} onClick={() => toggleLayer("guides")} icon={<Layers className="h-3.5 w-3.5" />} label="Depth guide" />
          </div>
        </div>
      </div>
    </div>
  );
}

function LayerToggle({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lime ${
        active
          ? "border-white/20 bg-white/15 text-white"
          : "border-white/10 bg-transparent text-white/45 hover:text-white/75"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
