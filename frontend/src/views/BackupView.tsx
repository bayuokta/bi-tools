import { s } from "../styles/classes";
import { Select } from "../components/Select";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  CheckSquare,
  FolderOpen,
  Play,
  RefreshCw,
  Square,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  fetchBackupItems,
  fetchBackupState,
} from "../api/endpoints";
import type { BackupItemOption } from "../api/types";
import { useJobRunner } from "../hooks/useJobRunner";
import { toast } from "../state/toast";
import { RestorePanel } from "./RestorePanel";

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

function itemKey(item: BackupItemOption): string {
  return `${item.kind}:${item.id}`;
}

export function BackupView() {
  const state = useQuery({ queryKey: ["backup-state"], queryFn: () => fetchBackupState() });
  const [workspaceId, setWorkspaceId] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [folder, setFolder] = useState("");
  const [prefix, setPrefix] = useState("Backup");
  const [tab, setTab] = useState<"backup" | "restore">("backup");
  const runner = useJobRunner();
  const refreshedRef = useRef("");

  useEffect(() => {
    if (!state.data) return;
    setFolder(state.data.folder);
    setPrefix(state.data.prefix);
  }, [state.data]);

  const items = useQuery({
    queryKey: ["backup-items", workspaceId],
    queryFn: () => fetchBackupItems(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const workspace = useMemo(
    () => state.data?.workspaces.find((item) => item.id === workspaceId),
    [state.data, workspaceId],
  );

  const allItems = items.data?.items ?? [];
  const selectedItems = allItems.filter((item) => selected.has(itemKey(item)));
  const allSelected = allItems.length > 0 && selectedItems.length === allItems.length;

  useEffect(() => {
    if (!runner.jobId) return;
    const status = runner.snapshot?.status;
    if (!status || status === "running") return;
    const key = `${runner.jobId}:${status}`;
    if (refreshedRef.current === key) return;
    refreshedRef.current = key;
    void state.refetch();
  }, [runner.jobId, runner.snapshot?.status, state.refetch]);

  const toggle = (item: BackupItemOption) => {
    setSelected((current) => {
      const next = new Set(current);
      const key = itemKey(item);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const start = async () => {
    if (!workspace || !selectedItems.length) {
      toast("Choose a workspace and at least one item");
      return;
    }
    const started = await runner.start({
      path: "/api/backup/run",
      body: {
        workspace_id: workspace.id,
        workspace_name: workspace.name,
        items: selectedItems,
        folder,
        prefix,
      },
    });
    if (!started) toast("Backup could not start");
  };

  return (
    <section className={s("view")}>
      <header className={s("view-header")}>
        <div>
          <h2>Backup and Restore</h2>
          <p>
            Save semantic model and report definitions per workspace, per model, or
            per report - then restore from a backup file when needed.
          </p>
        </div>
        <button
          className={s("button")}
          type="button"
          onClick={() => void state.refetch()}
          disabled={state.isFetching}
        >
          <RefreshCw size={14} /> Reload
        </button>
      </header>

      {state.isLoading ? <p className={s("muted")}>Loading backup state...</p> : null}
      {state.error ? <p className={s("error-text")}>{errorText(state.error)}</p> : null}

      {state.data ? (
        <>
          <div className={s("analysis-tabs")}>
            <button
              type="button"
              className={s(`tab-button${tab === "backup" ? " is-active" : ""}`)}
              onClick={() => setTab("backup")}
            >
              Backup
            </button>
            <button
              type="button"
              className={s(`tab-button${tab === "restore" ? " is-active" : ""}`)}
              onClick={() => setTab("restore")}
            >
              Restore
            </button>
          </div>
          {tab === "backup" ? (
            <div className={s("card-grid")}>
          <article className={s("card")}>
            <div className={s("card-head")}>
              <FolderOpen size={16} /> Workspace
            </div>
            <label className={s("field")}>
              <span>Workspace</span>
              <Select
                value={workspaceId}
                onChange={(event) => {
                  setWorkspaceId(event.target.value);
                  setSelected(new Set());
                }}
              >
                <option value="">Choose a workspace</option>
                {state.data.workspaces.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </label>
            {state.data.hint ? <p className={s("helper")}>{state.data.hint}</p> : null}
            {items.error ? (
              <p className={s("error-text")}>{errorText(items.error)}</p>
            ) : null}
            {workspace ? (
              <p className={s("helper")}>
                {items.isLoading
                  ? "Loading items..."
                  : `${allItems.length} items in ${workspace.name}`}
              </p>
            ) : null}
          </article>

          <article className={s("card")}>
            <div className={s("card-head")}>
              <Archive size={16} /> Output
            </div>
            <label className={s("field")}>
              <span>Backup folder</span>
              <input
                className={s("mono")}
                value={folder}
                onChange={(event) => setFolder(event.target.value)}
              />
            </label>
            <label className={s("field")}>
              <span>Prefix</span>
              <input
                value={prefix}
                onChange={(event) => setPrefix(event.target.value)}
              />
            </label>
            <div className={s("card-actions")}>
              <button
                className={s("button")}
                type="button"
                disabled={runner.busy || !workspace || !selectedItems.length}
                onClick={() => void start()}
              >
                <Play size={14} />
                {runner.busy ? "Backing up..." : "Run backup"}
              </button>
              {runner.busy ? (
                <button
                  className={s("button")}
                  type="button"
                  onClick={() => void runner.cancel()}
                >
                  <XCircle size={14} /> Cancel
                </button>
              ) : null}
            </div>
            <p className={s("helper")}>
              One ZIP per item. Folder must be absolute and writable.
            </p>
          </article>

          <article className={s("card card-wide")}>
            <div className={s("card-head")}>
              <CheckSquare size={16} /> Items
            </div>
            {!workspaceId ? (
              <p className={s("muted")}>Choose a workspace to load its items.</p>
            ) : items.isLoading ? (
              <p className={s("muted")}>Loading items...</p>
            ) : allItems.length ? (
              <>
                <label className={s("check")}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={(event) =>
                      setSelected(
                        event.target.checked
                          ? new Set(allItems.map(itemKey))
                          : new Set(),
                      )
                    }
                  />
                  <span>Select all ({selectedItems.length}/{allItems.length})</span>
                </label>
                <div className={s("item-list")}>
                  {allItems.map((item) => {
                    const checked = selected.has(itemKey(item));
                    return (
                      <label className={s("item-row")} key={itemKey(item)}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(item)}
                        />
                        {checked ? <CheckSquare size={13} /> : <Square size={13} />}
                        <span className={s("item-kind")}>{item.kind}</span>
                        <span className={s("item-name")}>{item.name}</span>
                      </label>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className={s("muted")}>This workspace has no models or reports.</p>
            )}
          </article>

          {runner.jobId || runner.snapshot ? (
            <article className={s("card card-wide")}>
              <div className={s("card-head")}>
                <Archive size={16} /> Backup job
              </div>
              <p className={s(`status-text tone-${runner.snapshot?.status === "done" ? "ok" : runner.snapshot?.status === "error" ? "error" : "idle"}`)}>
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
              <Archive size={16} /> History
            </div>
            {state.data.history.length ? (
              <table className={s("mini-table")}>
                <thead>
                  <tr>
                    <th>Run</th>
                    <th>Workspace</th>
                    <th>Items</th>
                    <th>OK</th>
                    <th>Failed</th>
                    <th>Skipped</th>
                    <th>Size</th>
                    <th>Finished</th>
                  </tr>
                </thead>
                <tbody>
                  {state.data.history.map((row) => (
                    <tr key={row.run}>
                      <td className={s("mono")}>{row.run}</td>
                      <td>{row.workspace || "-"}</td>
                      <td>{row.items}</td>
                      <td>{row.ok}</td>
                      <td>{row.failed}</td>
                      <td>{row.skipped}</td>
                      <td>{sizeText(row.size)}</td>
                      <td>{row.finished_at || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className={s("muted")}>No backup history in this folder.</p>
            )}
          </article>
            </div>
          ) : (
            <RestorePanel
              state={state.data}
              onFinished={() => void state.refetch()}
            />
          )}
        </>
      ) : null}
    </section>
  );
}
