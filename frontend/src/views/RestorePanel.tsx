import { s } from "../styles/classes";
import { Select } from "../components/Select";
import { useQuery } from "@tanstack/react-query";
import { Archive, Play, RotateCcw, XCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { fetchRestoreState } from "../api/endpoints";
import type { BackupFiles, BackupState, RestoreResult } from "../api/types";
import { useJobRunner } from "../hooks/useJobRunner";
import { toast } from "../state/toast";
import { formatDateTime } from "../utils/format";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sizeText(bytes: number): string {
  const value = Number(bytes || 0);
  if (!value) return "-";
  if (value >= 1048576) return `${(value / 1048576).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
}

function fileLabel(row: BackupFiles): string {
  const kind = row.kind === "model" ? "Model" : "Report";
  return `${kind} · ${row.name} · ${row.workspace} · ${formatDateTime(row.finished_at)}`;
}

export function RestorePanel({
  state,
  onFinished,
}: {
  state: BackupState;
  onFinished: () => void;
}) {
  const [filePath, setFilePath] = useState("");
  const [workspaceId, setWorkspaceId] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [validate, setValidate] = useState(true);
  const [result, setResult] = useState<RestoreResult | null>(null);
  const runner = useJobRunner();
  const handledRef = useRef("");

  const restoreState = useQuery({
    queryKey: ["restore-state", state.folder, workspaceId],
    queryFn: () => fetchRestoreState(state.folder, workspaceId),
    enabled: Boolean(workspaceId),
  });

  const file = useMemo(
    () => state.files.find((row) => row.path === filePath) ?? null,
    [filePath, state.files],
  );
  const workspace = state.workspaces.find((row) => row.id === workspaceId);
  const targets = restoreState.data?.targets;
  const targetItems =
    file?.kind === "model"
      ? targets?.models ?? []
      : targets?.reports ?? [];
  const target = targetItems.find((row) => row.id === targetId);

  useEffect(() => {
    setTargetId("");
  }, [filePath, workspaceId, overwrite]);

  useEffect(() => {
    if (!runner.jobId) return;
    const status = runner.snapshot?.status;
    if (!status || status === "running") return;
    const key = `${runner.jobId}:${status}`;
    if (handledRef.current === key) return;
    handledRef.current = key;
    if (status === "done") {
      const value = runner.snapshot?.result as RestoreResult | null;
      if (value && value.file_name) {
        setResult(value);
        toast("Restore finished");
        void restoreState.refetch();
        onFinished();
      }
    } else {
      toast("Restore failed");
    }
  }, [onFinished, restoreState, runner.jobId, runner.snapshot?.result, runner.snapshot?.status]);

  const start = async () => {
    if (!file) {
      toast("Choose a backup file first");
      return;
    }
    if (!workspace) {
      toast("Choose a target workspace first");
      return;
    }
    if (overwrite && !targetId) {
      toast("Choose the target item to overwrite");
      return;
    }
    if (overwrite) {
      const kind = file.kind === "model" ? "semantic model" : "report";
      if (
        !window.confirm(
          `Replace the entire definition of the selected ${kind}? This cannot be undone.`,
        )
      ) {
        return;
      }
    }
    const started = await runner.start({
      path: "/api/backup/restore/run",
      body: {
        file: file.path,
        workspace_id: workspace.id,
        workspace_name: workspace.name,
        overwrite,
        target_id: overwrite ? targetId : "",
        target_name: overwrite ? target?.name ?? "" : "",
        validate,
      },
    });
    if (!started) toast("Restore could not start");
  };

  return (
    <div className={s("card-grid")}>
      <article className={s("card card-wide")}>
        <div className={s("card-head")}>
          <RotateCcw size={16} /> Restore source
        </div>
        <div className={s("filter-row")}>
          <label className={s("field grow")}>
            <span>Backup file</span>
            <Select
              value={filePath}
              onChange={(event) => {
                setFilePath(event.target.value);
                setResult(null);
              }}
            >
              <option value="">Choose a backup file</option>
              {state.files.map((row) => (
                <option key={row.path} value={row.path}>
                  {fileLabel(row)}
                </option>
              ))}
            </Select>
          </label>
          <label className={s("field grow")}>
            <span>Target workspace</span>
            <Select
              value={workspaceId}
              onChange={(event) => {
                setWorkspaceId(event.target.value);
                setResult(null);
              }}
            >
              <option value="">Choose a workspace</option>
              {state.workspaces.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </Select>
          </label>
        </div>
        {overwrite ? (
          <label className={s("field")}>
            <span>Target item</span>
            <Select
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
              disabled={!workspaceId || restoreState.isLoading}
            >
              <option value="">
                {restoreState.isLoading
                  ? "Loading items..."
                  : file?.kind === "model"
                    ? "Choose a semantic model"
                    : "Choose a report"}
              </option>
              {targetItems.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name} ({row.id.slice(0, 8)})
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        <div className={s("filter-row")}>
          <label className={s("check")}>
            <input
              type="checkbox"
              checked={validate}
              onChange={(event) => setValidate(event.target.checked)}
            />
            <span>Validate structure before restore</span>
          </label>
          <label className={s("check")}>
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(event) => setOverwrite(event.target.checked)}
            />
            <span>Overwrite existing item</span>
          </label>
        </div>
        {file ? (
          <p className={s("helper")}>
            {file.file} · {sizeText(file.size)} · {file.workspace}
          </p>
        ) : null}
        {restoreState.error ? (
          <p className={s("error-text")}>{errorText(restoreState.error)}</p>
        ) : null}
        <div className={s("card-actions")}>
          <button
            className={s("button")}
            type="button"
            disabled={runner.busy || !file || !workspaceId || (overwrite && !targetId)}
            onClick={() => void start()}
          >
            <Play size={14} /> {runner.busy ? "Restoring..." : "Run restore"}
          </button>
          {runner.busy ? (
            <button className={s("button")} type="button" onClick={() => void runner.cancel()}>
              <XCircle size={14} /> Cancel
            </button>
          ) : null}
        </div>
        <p className={s("helper")}>
          Restore uses Fabric updateDefinition/create with your account. Overwriting
          replaces the whole item definition; validate first.
        </p>
      </article>

      {runner.jobId || runner.snapshot ? (
        <article className={s("card card-wide")}>
          <div className={s("card-head")}>
            <Archive size={16} /> Restore job
          </div>
          <p className={s("status-text")}>
            {runner.snapshot?.status || (runner.busy ? "running" : "starting")}
            {runner.jobId ? ` · ${runner.jobId}` : ""}
          </p>
          {runner.error ? <p className={s("error-text")}>{runner.error}</p> : null}
          <div className={s("job-log")}>
            {runner.logs.slice(-8).map((line, index) => (
              <div key={`${index}-${line}`}>{line}</div>
            ))}
            {!runner.logs.length ? <span className={s("muted")}>Waiting for logs...</span> : null}
          </div>
        </article>
      ) : null}

      <article className={s("card card-wide")}>
        <div className={s("card-head")}>
          <Archive size={16} /> Restore result
        </div>
        {result ? (
          <table className={s("mini-table")}>
            <tbody>
              <tr>
                <th>File</th>
                <td>{result.file_name}</td>
              </tr>
              <tr>
                <th>Action</th>
                <td>{result.action || "-"}</td>
              </tr>
              <tr>
                <th>Item</th>
                <td>{result.name || "-"}</td>
              </tr>
              <tr>
                <th>ID</th>
                <td className={s("mono")}>{result.id || "-"}</td>
              </tr>
              <tr>
                <th>Workspace</th>
                <td>{result.workspace_name || "-"}</td>
              </tr>
              <tr>
                <th>Finished</th>
                <td>{formatDateTime(result.finished_at)}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className={s("muted")}>
            Choose a backup file and run restore to see the result.
          </p>
        )}
        <p className={s("helper")}>
          Model restored without processing. Refresh the semantic model after restore.
        </p>
      </article>
    </div>
  );
}
