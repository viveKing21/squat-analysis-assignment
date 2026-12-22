"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, getJob, getSkill, uploadVideo } from "@/lib/api";
import type { Job, SkillDoc } from "@/lib/types";
import { Landing } from "./landing";
import { FailureView, ProcessingView } from "./processing-view";
import { Workspace } from "./workspace";

type Phase = "idle" | "uploading" | "processing" | "completed" | "failed";

interface FailureState {
  message: string;
  filename?: string | null;
}

export function AnalyzeExperience() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [file, setFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [failure, setFailure] = useState<FailureState | null>(null);
  const [landingError, setLandingError] = useState<string | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [skill, setSkill] = useState<SkillDoc | null>(null);
  const [skillError, setSkillError] = useState(false);

  const runIdRef = useRef(0);
  const objectUrlRef = useRef<string | null>(null);
  const uploadAbortRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false;
    getSkill()
      .then((data) => {
        if (!cancelled) setSkill(data);
      })
      .catch(() => {
        if (!cancelled) setSkillError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Clean up the local object URL when the component unmounts.
  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  const startWithFile = useCallback((nextFile: File) => {
    const runId = ++runIdRef.current;
    uploadAbortRef.current?.();
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(nextFile);
    objectUrlRef.current = url;

    setLandingError(null);
    setFailure(null);
    setFile(nextFile);
    setVideoUrl(url);
    setJob(null);
    setJobId(null);
    setUploadProgress(0);
    setPhase("uploading");

    const handle = uploadVideo(nextFile, (fraction) => {
      if (runIdRef.current === runId) setUploadProgress(fraction);
    });
    uploadAbortRef.current = handle.abort;

    handle.promise
      .then(({ id }) => {
        if (runIdRef.current !== runId) return;
        setJobId(id);
        setUploadProgress(1);
        setPhase("processing");
        window.scrollTo({ top: 0, behavior: "smooth" });
      })
      .catch((err) => {
        if (runIdRef.current !== runId) return;
        if (err instanceof ApiError && err.code === "aborted") return;
        const message = err instanceof Error ? err.message : "The upload failed. Check your connection and try again.";
        setFailure({ message, filename: nextFile.name });
        setPhase("failed");
      });
  }, []);

  // Poll the engine while processing.
  useEffect(() => {
    if (phase !== "processing" || !jobId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();

    const poll = async () => {
      try {
        const next = await getJob(jobId, controller.signal);
        if (cancelled) return;
        setJob(next);
        if (next.status === "completed" && next.result) {
          setPhase("completed");
          return;
        }
        if (next.status === "failed") {
          setFailure({
            message: next.error?.message ?? "The analysis failed unexpectedly. Try another clip.",
            filename: next.filename,
          });
          setPhase("failed");
          return;
        }
        timer = setTimeout(poll, 800);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        const message = err instanceof Error ? err.message : "Lost connection to the analysis engine.";
        setFailure({ message, filename: file?.name ?? null });
        setPhase("failed");
      }
    };
    void poll();
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [phase, jobId, file?.name]);

  const reset = useCallback(() => {
    runIdRef.current += 1;
    uploadAbortRef.current?.();
    uploadAbortRef.current = null;
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setPhase("idle");
    setFile(null);
    setVideoUrl(null);
    setUploadProgress(0);
    setJobId(null);
    setJob(null);
    setFailure(null);
    setLandingError(null);
    window.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const handleSample = useCallback(async () => {
    setSampleLoading(true);
    setLandingError(null);
    try {
      const res = await fetch("/samples/common-sample.mp4");
      if (!res.ok) throw new Error("Sample video is not bundled.");
      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("text/html")) throw new Error("Sample video is not bundled.");
      const blob = await res.blob();
      const sample = new File([blob], "common-sample.mp4", { type: "video/mp4" });
      startWithFile(sample);
    } catch {
      setLandingError(
        "The common sample isn’t available right now. Upload your own side-view squat clip instead.",
      );
    } finally {
      setSampleLoading(false);
    }
  }, [startWithFile]);

  if (phase === "idle") {
    return (
      <Landing
        onFile={startWithFile}
        onSample={handleSample}
        sampleLoading={sampleLoading}
        error={landingError}
        skill={skill}
        skillError={skillError}
      />
    );
  }

  if (phase === "uploading" || phase === "processing") {
    if (!videoUrl) return null;
    return (
      <ProcessingView
        phase={phase}
        uploadProgress={uploadProgress}
        job={job}
        videoUrl={videoUrl}
        filename={file?.name ?? job?.filename ?? "video"}
        onCancel={reset}
      />
    );
  }

  if (phase === "failed") {
    return (
      <FailureView
        message={failure?.message ?? "Something went wrong."}
        filename={failure?.filename ?? file?.name ?? null}
        canRetry={Boolean(file)}
        onRetry={() => {
          if (file) startWithFile(file);
        }}
        onReset={reset}
      />
    );
  }

  if (phase === "completed" && job?.result && videoUrl) {
    return <Workspace key={job.id} job={job} initialResult={job.result} videoUrl={videoUrl} onReset={reset} />;
  }

  return null;
}
