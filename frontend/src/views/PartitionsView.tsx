import { s } from "../styles/classes";
import { Select } from "../components/Select";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Layers,
  Play,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  fetchPartitionDatasets,
  fetchPartitionState,
} from "../api/endpoints";
import type {
  PartitionInventory,
  PartitionRow,
} from "../api/types";
import { useJobRunner } from "../hooks/useJobRunner";
import { toast } from "../state/toast";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function number(value: number | null | undefined): string {
  return value == null ? "-" : new Intl.NumberFormat("en-US").format(value);
}

function itemKey(row: PartitionRow): string {
  return `${row.table}::${row.partition}`;
}

function isInventory(value: unknown): value is PartitionInventory {
  return Boolean(
    value &&
      typeof value === "object" &&
      Array.isArray((value as { partitions?: unknown }).partitions),
  );
}

export function PartitionsView() {
  const state = useQuery({ queryKey: ["partitions-state"], queryFn: fetchPartitionState });
  const [workspaceId, setWorkspaceId] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [inventory, setInventory] = useState<PartitionInventory | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [refreshType, setRefreshType] = useState("full");
  const [confirmation, setConfirmation] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const runner = useJobRunner();
  const startJob = runner.start;
  const actionRef = useRef("");
  const handledRef = useRef("");

  const datasets = useQuery({
    queryKey: ["partition-datasets", workspaceId],
    queryFn: () => fetchPartitionDatasets(workspaceId),
    enabled: Boolean(workspaceId),
  });

  useEffect(() => {
    if (!state.data?.refresh_types.length) return;
    setRefreshType((current) =>
      state.data!.refresh_types.includes(current)
        ? current
        : state.data!.refresh_types[0],
    );
  }, [state.data]);

  const groups = useMemo(() => {
    const map = new Map<string, PartitionRow[]>();
    for (const row of inventory?.partitions ?? []) {
      const rows = map.get(row.table) ?? [];
      rows.push(row);
      map.set(row.table, rows);
    }
    return [...map.entries()].sort((left, right) =>
      left[0].localeCompare(right[0]),
    );
  }, [inventory]);

  const selectedRows = useMemo(
    () =>
      (inventory?.partitions ?? []).filter((row) =>
        selected.has(itemKey(row)),
      ),
    [inventory, selected],
  );

  const loadInventory = useCallback(async () => {
    if (!workspaceId || !datasetId) {
      toast("Choose a workspace and semantic model first");
      return;
    }
    actionRef.current = "inventory";
    const started = await startJob({
      path: "/api/partitions/inventory",
      body: { workspace_id: workspaceId, dataset_id: datasetId },
    });
    if (!started) toast("Partition inventory could not start");
  }, [datasetId, startJob, workspaceId]);

  useEffect(() => {
    if (!runner.jobId) return;
    const status = runner.snapshot?.status;
    if (!status || status === "running") return;
    const key = `${runner.jobId}:${status}`;
    if (handledRef.current === key) return;
    handledRef.current = key;
    const action = actionRef.current;
    actionRef.current = "";
    if (action === "inventory") {
      if (status === "done" && isInventory(runner.snapshot?.result)) {
        const result = runner.snapshot.result;
        setInventory(result);
        setSelected(new Set());
        setOpenGroups(new Set(result.partitions.map((row) => row.table)));
        toast(`Loaded ${result.partitions.length} partitions`);
      } else if (status !== "done") {
        toast("Partition inventory failed");
      }
    } else if (action === "refresh") {
      if (status === "done") toast("Partition refresh completed");
      else toast("Partition refresh failed");
      void loadInventory();
    }
  }, [loadInventory, runner.jobId, runner.snapshot?.result, runner.snapshot?.status]);

  const toggleRow = (row: PartitionRow) => {
    setSelected((current) => {
      const next = new Set(current);
      const key = itemKey(row);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleGroup = (rows: PartitionRow[], checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const row of rows) {
        if (checked) next.add(itemKey(row));
        else next.delete(itemKey(row));
      }
      return next;
    });
  };

  const toggleOpen = (table: string) => {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(table)) next.delete(table);
      else next.add(table);
      return next;
    });
  };

  const runRefresh = async () => {
    if (!workspaceId || !datasetId || !selectedRows.length) {
      toast("Choose a workspace, model, and at least one partition");
      return;
    }
    if (confirmation !== (state.data?.confirmation ?? "PROCESS") || !confirmed) {
      toast("Type PROCESS and confirm the refresh first");
      return;
    }
    actionRef.current = "refresh";
    const started = await runner.start({
      path: "/api/partitions/refresh",
      body: {
        workspace_id: workspaceId,
        dataset_id: datasetId,
        targets: selectedRows.map((row) => ({
          table: row.table,
          partition: row.partition,
        })),
        refresh_type: refreshType,
        confirmation,
      },
    });
    if (!started) toast("Partition refresh could not start");
  };

  const credentials = state.data?.credentials_missing ?? [];
  const allOpen = groups.length > 0 && groups.every(([table]) => openGroups.has(table));

  return (
    <section className={s("view")}>
      <header className={s("view-header")}>
        <div>
          <h2>Semantic model partitions</h2>
          <p>
            Partition inventory from Power BI Service via XMLA. Load the inventory,
            select partitions, then process them. Processing changes model data.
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

      {state.isLoading ? <p className={s("muted")}>Loading partition state...</p> : null}
      {state.error ? <p className={s("error-text")}>{errorText(state.error)}</p> : null}
      {credentials.length ? (
        <p className={s("error-text")}>
          Credentials are incomplete: {credentials.join(", ")}. Complete them in
          Settings.
        </p>
      ) : null}

      {state.data ? (
        <div className={s("card-grid")}>
          <article className={s("card")}>
            <div className={s("card-head")}>
              <Layers size={16} /> Semantic model
            </div>
            <label className={s("field")}>
              <span>Workspace</span>
              <Select
                value={workspaceId}
                onChange={(event) => {
                  setWorkspaceId(event.target.value);
                  setDatasetId("");
                  setInventory(null);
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
            <label className={s("field")}>
              <span>Semantic model</span>
              <Select
                value={datasetId}
                onChange={(event) => {
                  setDatasetId(event.target.value);
                  setInventory(null);
                  setSelected(new Set());
                }}
                disabled={!workspaceId || datasets.isLoading}
              >
                <option value="">
                  {datasets.isLoading ? "Loading..." : "Choose a semantic model"}
                </option>
                {(datasets.data?.datasets ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </label>
            <div className={s("card-actions")}>
              <button
                className={s("button")}
                type="button"
                disabled={runner.busy || !workspaceId || !datasetId}
                onClick={() => void loadInventory()}
              >
                <Play size={14} />
                {runner.busy ? "Working..." : "Load inventory"}
              </button>
            </div>
            {state.data.hint ? <p className={s("helper")}>{state.data.hint}</p> : null}
            {datasets.error ? (
              <p className={s("error-text")}>{errorText(datasets.error)}</p>
            ) : null}
          </article>

          <article className={s("card")}>
            <div className={s("card-head")}>
              <Play size={16} /> Refresh
            </div>
            <label className={s("field")}>
              <span>Refresh type</span>
              <Select
                value={refreshType}
                onChange={(event) => setRefreshType(event.target.value)}
              >
                {state.data.refresh_types.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
            </label>
            <label className={s("field")}>
              <span>Type {state.data.confirmation} to confirm</span>
              <input
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder={state.data.confirmation}
              />
            </label>
            <label className={s("check")}>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              <span>
                I understand the TMSL command cannot be cancelled after it is
                sent.
              </span>
            </label>
            <div className={s("card-actions")}>
              <button
                className={s("button button-danger")}
                type="button"
                disabled={
                  runner.busy ||
                  !selectedRows.length ||
                  confirmation !== state.data.confirmation ||
                  !confirmed
                }
                onClick={() => void runRefresh()}
              >
                <Play size={14} />
                Refresh {selectedRows.length || ""} partition
                {selectedRows.length === 1 ? "" : "s"}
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
              Selected: {selectedRows.length} partition(s).
            </p>
          </article>

          {runner.jobId || runner.snapshot ? (
            <article className={s("card card-wide")}>
              <div className={s("card-head")}>
                <RefreshCw size={16} /> Job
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
                {!runner.logs.length ? (
                  <span className={s("muted")}>Waiting for logs...</span>
                ) : null}
              </div>
            </article>
          ) : null}

          <article className={s("card card-wide")}>
            <div className={s("card-head")}>
              <Layers size={16} /> Inventory
              <span className={s("card-head-spacer")} />
              {groups.length ? (
                <button
                  className={s("text-button")}
                  type="button"
                  onClick={() =>
                    setOpenGroups(
                      allOpen
                        ? new Set()
                        : new Set(groups.map(([table]) => table)),
                    )
                  }
                >
                  {allOpen ? "Collapse all" : "Expand all"}
                </button>
              ) : null}
            </div>
            {inventory ? (
              <>
                <p className={s("helper")}>
                  {inventory.workspace.name} · {inventory.dataset.name} ·{" "}
                  {inventory.partitions.length} partitions · loaded{" "}
                  {inventory.loaded_at}
                </p>
                {inventory.warnings.length ? (
                  <ul className={s("warning-list")}>
                    {inventory.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : null}
                <table className={s("mini-table inventory-table")}>
                  <thead>
                    <tr>
                      <th />
                      <th>Table / partition</th>
                      <th>Rows</th>
                      <th>Range</th>
                      <th>Mode</th>
                      <th>Source type</th>
                      <th>State</th>
                      <th>Last processed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map(([table, rows]) => {
                      const open = openGroups.has(table);
                      const groupSelected =
                        rows.length > 0 &&
                        rows.every((row) => selected.has(itemKey(row)));
                      return (
                        <TableGroup
                          key={table}
                          table={table}
                          rows={rows}
                          open={open}
                          groupSelected={groupSelected}
                          selected={selected}
                          onToggleOpen={() => toggleOpen(table)}
                          onToggleGroup={(checked) =>
                            toggleGroup(rows, checked)
                          }
                          onToggleRow={toggleRow}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </>
            ) : (
              <p className={s("muted")}>
                Choose a workspace and model, then load the inventory.
              </p>
            )}
          </article>
        </div>
      ) : null}
    </section>
  );
}

interface TableGroupProps {
  table: string;
  rows: PartitionRow[];
  open: boolean;
  groupSelected: boolean;
  selected: Set<string>;
  onToggleOpen: () => void;
  onToggleGroup: (checked: boolean) => void;
  onToggleRow: (row: PartitionRow) => void;
}

function TableGroup({
  table,
  rows,
  open,
  groupSelected,
  selected,
  onToggleOpen,
  onToggleGroup,
  onToggleRow,
}: TableGroupProps) {
  const totalRows = rows.reduce((sum, row) => sum + (row.rows ?? 0), 0);
  const modes = [...new Set(rows.map((row) => row.mode).filter(Boolean))].join(", ");
  return (
    <>
      <tr className={s("inventory-group")}>
        <td>
          <input
            type="checkbox"
            checked={groupSelected}
            onChange={(event) => onToggleGroup(event.target.checked)}
            aria-label={`Select ${table}`}
          />
        </td>
        <td>
          <button className={s("group-toggle")} type="button" onClick={onToggleOpen}>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>{table}</span>
            <span className={s("muted")}>({rows.length})</span>
          </button>
        </td>
        <td>{number(totalRows)}</td>
        <td />
        <td>{modes || "-"}</td>
        <td />
        <td />
        <td />
      </tr>
      {open
        ? rows.map((row) => (
            <tr key={itemKey(row)}>
              <td>
                <input
                  type="checkbox"
                  checked={selected.has(itemKey(row))}
                  onChange={() => onToggleRow(row)}
                  aria-label={`Select ${row.table} ${row.partition}`}
                />
              </td>
              <td className={s("mono")}>{row.partition}</td>
              <td>{number(row.rows)}</td>
              <td>{row.range || row.range_start || "-"}</td>
              <td>{row.mode || "-"}</td>
              <td>{row.source_type || "-"}</td>
              <td>{row.state || "-"}</td>
              <td>{row.last_processed || "-"}</td>
            </tr>
          ))
        : null}
    </>
  );
}
