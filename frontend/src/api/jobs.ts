import { api } from "./client";
import type { JobSnapshot } from "./types";

export interface JobLogPayload {
  index: number;
  line: string;
}

export interface JobStreamHandlers {
  onLog?: (line: string, index: number) => void;
  onState?: (snapshot: JobSnapshot) => void;
  onEnd?: (status: string) => void;
  onError?: (error: Error) => void;
}

export function startJob(
  path: string,
  body: unknown,
): Promise<{ job_id: string }> {
  return api.post<{ job_id: string }>(path, body);
}

export function fetchJob(
  jobId: string,
  includeLog = false,
): Promise<JobSnapshot> {
  return api.get<JobSnapshot>(
    `/api/jobs/${encodeURIComponent(jobId)}?include_log=${includeLog ? "true" : "false"}`,
  );
}

export function cancelJob(jobId: string): Promise<unknown> {
  return api.post(`/api/jobs/${encodeURIComponent(jobId)}/cancel`);
}

export function streamJob(
  jobId: string,
  handlers: JobStreamHandlers,
  startIndex = 0,
): { close: () => void } {
  let closed = false;
  const source = new EventSource(
    `/api/jobs/${encodeURIComponent(jobId)}/stream?index=${Math.max(0, startIndex)}`,
  );
  source.addEventListener("log", (event: MessageEvent<string>) => {
    try {
      const data = JSON.parse(event.data) as JobLogPayload;
      handlers.onLog?.(data.line, data.index);
    } catch {
      // Ignore malformed payloads.
    }
  });
  source.addEventListener("state", (event: MessageEvent<string>) => {
    try {
      handlers.onState?.(JSON.parse(event.data) as JobSnapshot);
    } catch {
      // Ignore malformed payloads.
    }
  });
  source.addEventListener("end", (event: MessageEvent<string>) => {
    try {
      const data = JSON.parse(event.data) as { status?: string };
      handlers.onEnd?.(String(data.status ?? "done"));
    } catch {
      handlers.onEnd?.("done");
    }
    source.close();
  });
  source.onerror = () => {
    if (closed) return;
    source.close();
    handlers.onError?.(new Error("Job log stream disconnected."));
  };
  return {
    close: () => {
      closed = true;
      source.close();
    },
  };
}
