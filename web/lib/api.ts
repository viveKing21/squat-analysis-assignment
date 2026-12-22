import type { HealthInfo, Job, SkillDoc } from "./types";

export const ENGINE_URL = (process.env.NEXT_PUBLIC_ENGINE_URL || "http://localhost:8000").replace(/\/+$/, "");

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = "error", status = 0) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function engineAsset(url: string): string {
  if (!url) return url;
  if (/^https?:\/\//i.test(url)) return url;
  return `${ENGINE_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

function extractErrorMessage(payload: unknown, fallback: string): { message: string; code: string } {
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    const nested = (obj.error ?? obj.detail) as unknown;
    if (nested && typeof nested === "object") {
      const n = nested as Record<string, unknown>;
      return {
        message: typeof n.message === "string" ? n.message : fallback,
        code: typeof n.code === "string" ? n.code : "error",
      };
    }
    if (typeof nested === "string") return { message: nested, code: "error" };
  }
  return { message: fallback, code: "error" };
}

async function parseResponse<T>(res: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const { message, code } = extractErrorMessage(payload, `Request failed (${res.status})`);
    throw new ApiError(message, code, res.status);
  }
  return payload as T;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${ENGINE_URL}${path}`, { ...init, cache: "no-store" });
  } catch {
    throw new ApiError(
      "Could not reach the analysis engine. Make sure the Python engine is running and NEXT_PUBLIC_ENGINE_URL is correct.",
      "network_error",
      0,
    );
  }
  return parseResponse<T>(res);
}

export function getHealth(): Promise<HealthInfo> {
  return request<HealthInfo>("/api/health");
}

export function getSkill(): Promise<SkillDoc> {
  return request<SkillDoc>("/api/skill");
}

export function getJob(id: string, signal?: AbortSignal): Promise<Job> {
  return request<Job>(`/api/analyses/${encodeURIComponent(id)}`, { signal });
}

export function retryFeedback(id: string): Promise<Job> {
  return request<Job>(`/api/analyses/${encodeURIComponent(id)}/feedback`, { method: "POST" });
}

export interface UploadHandle {
  promise: Promise<{ id: string }>;
  abort: () => void;
}

export function uploadVideo(file: File, onProgress: (fraction: number) => void): UploadHandle {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<{ id: string }>((resolve, reject) => {
    xhr.open("POST", `${ENGINE_URL}/api/analyses`, true);
    xhr.timeout = 0;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(event.loaded / event.total);
      }
    };
    xhr.onerror = () => {
      reject(
        new ApiError(
          "Upload failed — could not reach the analysis engine. Check that the engine is running and try again.",
          "network_error",
          0,
        ),
      );
    };
    xhr.onabort = () => reject(new ApiError("Upload cancelled.", "aborted", 0));
    xhr.ontimeout = () => reject(new ApiError("The upload timed out. Try a shorter clip.", "timeout", 0));
    xhr.onload = () => {
      let payload: unknown = null;
      try {
        payload = JSON.parse(xhr.responseText || "null");
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        const id = (payload as { id?: string } | null)?.id;
        if (!id) {
          reject(new ApiError("The engine returned an unexpected response.", "bad_response", xhr.status));
          return;
        }
        onProgress(1);
        resolve({ id });
      } else {
        const { message, code } = extractErrorMessage(payload, `Upload failed (${xhr.status})`);
        reject(new ApiError(message, code, xhr.status));
      }
    };
    const form = new FormData();
    form.append("file", file, file.name);
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}
