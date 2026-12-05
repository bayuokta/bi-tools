import { useCallback, useEffect, useRef, useState } from "react";

import {
  cancelJob,
  fetchJob,
  startJob,
  streamJob,
} from "../api/jobs";
import type { JobSnapshot } from "../api/types";
import { useConsoleStore } from "../state/console";

export interface StartJobOptions {
  path: string;
  body: unknown;
}

export interface JobRunner {
  jobId: string;
  snapshot: JobSnapshot | null;
  logs: string[];
  busy: boolean;
  error: string;
  start: (options: StartJobOptions) => Promise<boolean>;
  cancel: () => Promise<void>;
  reset: () => void;
}

export function useJobRunner(): JobRunner {
  const addLine = useConsoleStore((state) => state.addLine);
  const [jobId, setJobId] = useState("");
  const [snapshot, setSnapshot] = useState<JobSnapshot | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const streamRef = useRef<{ close: () => void } | null>(null);
  const pollRef = useRef(0);
  const seenRef = useRef(0);
  const activeRef = useRef("");
  const busyRef = useRef(false);

  const appendLogs = useCallback(
    (lines: string[]) => {
      if (!lines.length) return;
      setLogs((current) => [...current, ...lines]);
      for (const line of lines) addLine(line, "JOB");
    },
    [addLine],
  );

  const stopTimers = useCallback(() => {
    streamRef.current?.close();
    streamRef.current = null;
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = 0;
    }
  }, []);

  const finish = useCallback(
    (next: JobSnapshot) => {
      stopTimers();
      busyRef.current = false;
      setBusy(false);
      setSnapshot(next);
      if (next.status !== "running") activeRef.current = "";
    },
    [stopTimers],
  );

  const poll = useCallback(
    (id: string) => {
      if (pollRef.current) return;
      pollRef.current = window.setInterval(async () => {
        try {
          const next = await fetchJob(id, true);
          setSnapshot(next);
          const all = next.log ?? [];
          const fresh = all.slice(seenRef.current);
          seenRef.current = all.length;
          appendLogs(fresh);
          if (next.status !== "running") finish(next);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause));
          finish({
            id,
            kind: "",
            label: "",
            status: "error",
            error: cause instanceof Error ? cause.message : String(cause),
            result: null,
            created_at: 0,
            finished_at: null,
            duration: 0,
            line_count: 0,
            cancel_requested: false,
          });
        }
      }, 1500);
    },
    [appendLogs, finish],
  );

  const start = useCallback(
    async ({ path, body }: StartJobOptions): Promise<boolean> => {
      if (busyRef.current) return false;
      busyRef.current = true;
      setBusy(true);
      setError("");
      setLogs([]);
      setSnapshot(null);
      setJobId("");
      seenRef.current = 0;
      activeRef.current = "";
      try {
        const created = await startJob(path, body);
        activeRef.current = created.job_id;
        setJobId(created.job_id);
        streamRef.current = streamJob(created.job_id, {
          onLog: (line, index) => {
            seenRef.current = Math.max(seenRef.current, index + 1);
            appendLogs([line]);
          },
          onState: (next) => setSnapshot(next),
          onEnd: (status) => {
            stopTimers();
            busyRef.current = false;
            setBusy(false);
            activeRef.current = "";
            setSnapshot((current) =>
              current ? { ...current, status } : current,
            );
          },
          onError: (cause) => {
            setError(cause.message);
            streamRef.current = null;
            poll(created.job_id);
          },
        });
        return true;
      } catch (cause) {
        busyRef.current = false;
        setBusy(false);
        setError(cause instanceof Error ? cause.message : String(cause));
        return false;
      }
    },
    [appendLogs, poll, stopTimers],
  );

  const cancel = useCallback(async () => {
    if (!activeRef.current) return;
    try {
      await cancelJob(activeRef.current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  const reset = useCallback(() => {
    stopTimers();
    activeRef.current = "";
    busyRef.current = false;
    setJobId("");
    setSnapshot(null);
    setLogs([]);
    setBusy(false);
    setError("");
    seenRef.current = 0;
  }, [stopTimers]);

  useEffect(() => stopTimers, [stopTimers]);

  return { jobId, snapshot, logs, busy, error, start, cancel, reset };
}
