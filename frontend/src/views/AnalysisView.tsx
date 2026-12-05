import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Download,
  Play,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  exportAnalysis,
  fetchAnalysisDatasets,
  fetchAnalysisSnapshot,
  fetchAnalysisState,
} from "../api/endpoints";
import type { AnalysisResult, AnalysisRow } from "../api/types";
import { useJobRunner } from "../hooks/useJobRunner";
import { toast } from "../state/toast";

type TabId =
  | "all"
  | "tables"
  | "relationships"
  | "report"
  | "dax"
  | "m"
  | "unloaded"
  | "health"
  | "bestpractice"
  | "roles";

interface Column {
  key: string;
  label: string;
  num?: boolean;
}

interface TabConfig {
  id: TabId;
  label: string;
  columns: Column[];
}

const TABS: TabConfig[] = [
  {
    id: "all",
    label: "All results",
    columns: [
      { key: "name", label: "Name" },
      { key: "type", label: "Type" },
      { key: "table", label: "Table" },
      { key: "data_type", label: "Data type" },
      { key: "size", label: "Size", num: true },
      { key: "status", label: "Status" },
      { key: "uses", label: "Uses", num: true },
      { key: "direct_refs", label: "Direct", num: true },
      { key: "transitive_refs", label: "Transitive", num: true },
      { key: "reports", label: "Reports", num: true },
      { key: "format_string", label: "Format string" },
      { key: "has_error", label: "Has error" },
      { key: "display_folder", label: "Display folder" },
    ],
  },
  {
    id: "tables",
    label: "Tables",
    columns: [
      { key: "name", label: "Name" },
      { key: "type_label", label: "Type" },
      { key: "storage_mode", label: "Mode" },
      { key: "rows", label: "Rows", num: true },
      { key: "size", label: "Size", num: true },
      { key: "partition_count", label: "Partitions", num: true },
      { key: "column_count", label: "Columns", num: true },
      { key: "measure_count", label: "Measures", num: true },
      { key: "table_uses", label: "Uses", num: true },
      { key: "status_label", label: "Status" },
      { key: "has_error", label: "Has error" },
    ],
  },
  {
    id: "relationships",
    label: "Relationships",
    columns: [
      { key: "label", label: "Name" },
      { key: "type", label: "Type" },
      { key: "cross", label: "Cross filter" },
      { key: "cardinality", label: "Cardinality" },
      { key: "status", label: "Status" },
      { key: "auto", label: "Auto created" },
      { key: "used", label: "DAX uses", num: true },
      { key: "from_table", label: "From table" },
      { key: "from_column", label: "From column" },
      { key: "to_table", label: "To table" },
      { key: "to_column", label: "To column" },
    ],
  },
  {
    id: "report",
    label: "Report results",
    columns: [
      { key: "report_name", label: "Report" },
      { key: "workspace_name", label: "Workspace" },
      { key: "report_type", label: "Type" },
      { key: "format", label: "Format" },
      { key: "status", label: "Status" },
      { key: "page_count", label: "Pages", num: true },
      { key: "visual_count", label: "Visuals", num: true },
      { key: "broken_visuals", label: "Broken", num: true },
      { key: "practice_score", label: "Practice score", num: true },
      { key: "health_score", label: "Health score", num: true },
    ],
  },
  {
    id: "dax",
    label: "DAX expressions",
    columns: [
      { key: "name", label: "Name" },
      { key: "table", label: "Table" },
      { key: "type", label: "Type" },
      { key: "has_error", label: "Has error" },
      { key: "uses", label: "Uses", num: true },
      { key: "format_string", label: "Format string" },
      { key: "display_folder", label: "Display folder" },
      { key: "description", label: "Description" },
      { key: "lineage_tag", label: "Lineage tag" },
    ],
  },
  {
    id: "m",
    label: "M queries",
    columns: [
      { key: "name", label: "Name" },
      { key: "kind", label: "Type" },
      { key: "source", label: "Source" },
      { key: "warning", label: "Warnings" },
    ],
  },
  {
    id: "unloaded",
    label: "Unloaded M queries",
    columns: [
      { key: "name", label: "Name" },
      { key: "kind", label: "Type" },
      { key: "source", label: "Source" },
      { key: "status", label: "Status" },
      { key: "uses", label: "Uses", num: true },
    ],
  },
  {
    id: "health",
    label: "Health",
    columns: [
      { key: "severity", label: "Severity" },
      { key: "area", label: "Area" },
      { key: "rule", label: "Rule" },
      { key: "object", label: "Object" },
      { key: "detail", label: "Detail" },
      { key: "size_bytes", label: "Size", num: true },
    ],
  },
  {
    id: "bestpractice",
    label: "Best practice",
    columns: [
      { key: "rule_name", label: "Rule" },
      { key: "rule_score", label: "Score", num: true },
      { key: "severity", label: "Severity", num: true },
      { key: "object", label: "Object" },
    ],
  },
  {
    id: "roles",
    label: "Roles",
    columns: [
      { key: "role", label: "Role" },
      { key: "type", label: "Type" },
      { key: "name", label: "Member / object" },
      { key: "table", label: "Table" },
      { key: "member_type", label: "Member type" },
      { key: "provider", label: "Provider" },
      { key: "permission", label: "Permission" },
      { key: "expression", label: "Expression" },
    ],
  },
];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function text(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return new Intl.NumberFormat("en-US").format(value);
  if (Array.isArray(value)) {
    if (value.length > 4) return `${value.length} item(s)`;
    return value.map((item) => text(item)).join(", ");
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.label === "string") return record.label;
    if (typeof record.name === "string") return record.name;
    return JSON.stringify(value).slice(0, 120);
  }
  return String(value);
}

function rowsFor(result: AnalysisResult, tab: TabId): AnalysisRow[] {
  switch (tab) {
    case "tables":
      return result.tables;
    case "relationships":
      return result.relationships;
    case "report":
      return result.reports;
    case "dax":
      return [
        ...result.measures,
        ...result.columns.filter((row) => Boolean(row.is_calculated)),
        ...result.functions,
      ];
    case "m":
      return result.m_queries;
    case "unloaded":
      return result.unloaded_queries;
    case "health":
      return result.health.items;
    case "bestpractice":
      return result.best_practice.items;
    case "roles":
      return result.roles;
    default:
      return [
        ...result.columns,
        ...result.measures,
        ...result.hierarchies,
        ...result.functions,
      ];
  }
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone?: "ok" | "warn";
}) {
  return (
    <div className={`stat${tone ? ` tone-${tone}` : ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function DataTable({ rows, columns }: { rows: AnalysisRow[]; columns: Column[] }) {
  return (
    <div className="compare-table-wrap">
      <table className="mini-table analysis-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} className={column.num ? "num" : ""}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={String(row.id ?? row.name ?? index)}>
              {columns.map((column) => (
                <td key={column.key} className={column.num ? "num" : ""}>
                  {text(row[column.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AnalysisView() {
  const state = useQuery({ queryKey: ["analysis-state"], queryFn: fetchAnalysisState });
  const [workspaceId, setWorkspaceId] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [includeReports, setIncludeReports] = useState(true);
  const [includeOther, setIncludeOther] = useState(true);
  const [includePersonal, setIncludePersonal] = useState(false);
  const [refresh, setRefresh] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [tab, setTab] = useState<TabId>("all");
  const [query, setQuery] = useState("");
  const runner = useJobRunner();
  const actionRef = useRef("");
  const handledRef = useRef("");

  const datasets = useQuery({
    queryKey: ["analysis-datasets", workspaceId],
    queryFn: () => fetchAnalysisDatasets(workspaceId),
    enabled: Boolean(workspaceId),
  });
  const snapshot = useQuery({
    queryKey: ["analysis-snapshot", datasetId],
    queryFn: () => fetchAnalysisSnapshot(datasetId),
    enabled: Boolean(datasetId),
  });

  useEffect(() => {
    const settings = state.data?.settings;
    if (!settings) return;
    setIncludeReports(Boolean(settings.include_reports ?? true));
    setIncludeOther(Boolean(settings.include_other_workspaces ?? true));
    setIncludePersonal(Boolean(settings.include_personal ?? false));
  }, [state.data]);

  useEffect(() => {
    if (snapshot.data?.result) setResult(snapshot.data.result);
  }, [snapshot.data]);

  useEffect(() => {
    if (!runner.jobId) return;
    const status = runner.snapshot?.status;
    if (!status || status === "running") return;
    const key = `${runner.jobId}:${status}`;
    if (handledRef.current === key) return;
    handledRef.current = key;
    if (actionRef.current !== "analysis") return;
    actionRef.current = "";
    if (status === "done") {
      const value = runner.snapshot?.result as AnalysisResult | null;
      if (value && value.dataset) {
        setResult(value);
        toast(
          `Analysis finished: ${value.totals.columns} columns, ` +
            `${value.totals.measures} measures`,
        );
      }
    } else {
      toast("Analysis failed");
    }
  }, [runner.jobId, runner.snapshot?.result, runner.snapshot?.status]);

  const config = TABS.find((item) => item.id === tab) ?? TABS[0];
  const rows = useMemo(() => {
    if (!result) return [];
    const all = rowsFor(result, tab);
    const term = query.trim().toLowerCase();
    if (!term) return all;
    return all.filter((row) =>
      Object.values(row).join(" ").toLowerCase().includes(term),
    );
  }, [query, result, tab]);

  const run = async () => {
    if (!workspaceId || !datasetId) {
      toast("Choose a workspace and semantic model first");
      return;
    }
    actionRef.current = "analysis";
    setResult(null);
    const started = await runner.start({
      path: "/api/analysis/run",
      body: {
        workspace_id: workspaceId,
        dataset_id: datasetId,
        include_reports: includeReports,
        include_other_workspaces: includeOther,
        include_personal: includePersonal,
        refresh,
        scan_workers: 2,
      },
    });
    if (!started) toast("Analysis could not start");
  };

  const exportTab = async () => {
    if (!result) return;
    try {
      const data = await exportAnalysis({ dataset_id: result.dataset.id, tab });
      toast(`Exported: ${data.path}`);
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  const totals = result?.totals;
  const healthCount = result?.health.items.length ?? 0;
  const bestPracticeScore = result?.best_practice.score;

  return (
    <section className="view">
      <header className="view-header">
        <div>
          <h2>Analysis</h2>
          <p>Read-only semantic model analysis and report usage.</p>
        </div>
        <button
          className="button"
          type="button"
          onClick={() => void state.refetch()}
          disabled={state.isFetching}
        >
          <RefreshCw size={14} /> Reload
        </button>
      </header>

      {state.isLoading ? <p className="muted">Loading analysis state...</p> : null}
      {state.error ? <p className="error-text">{errorText(state.error)}</p> : null}
      {state.data?.credentials_missing.length ? (
        <p className="error-text">
          Credentials are incomplete: {state.data.credentials_missing.join(", ")}.
          Complete them in Settings.
        </p>
      ) : null}

      {state.data ? (
        <div className="card-grid">
          <article className="card card-wide">
            <div className="card-head">
              <BarChart3 size={16} /> Semantic model
            </div>
            <div className="filter-row">
              <label className="field">
                <span>Workspace</span>
                <select
                  value={workspaceId}
                  onChange={(event) => {
                    setWorkspaceId(event.target.value);
                    setDatasetId("");
                    setResult(null);
                  }}
                >
                  <option value="">Choose a workspace</option>
                  {state.data.workspaces.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field grow">
                <span>Semantic model</span>
                <select
                  value={datasetId}
                  onChange={(event) => {
                    setDatasetId(event.target.value);
                    setResult(null);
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
                </select>
              </label>
            </div>
            <div className="filter-row">
              <label className="check">
                <input
                  type="checkbox"
                  checked={includeReports}
                  onChange={(event) => setIncludeReports(event.target.checked)}
                />
                <span>Include report usage</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={includeOther}
                  onChange={(event) => setIncludeOther(event.target.checked)}
                />
                <span>Reports from other workspaces</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={includePersonal}
                  onChange={(event) => setIncludePersonal(event.target.checked)}
                />
                <span>Include My Workspace</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={refresh}
                  onChange={(event) => setRefresh(event.target.checked)}
                />
                <span>Refresh report cache</span>
              </label>
            </div>
            <div className="card-actions">
              <button
                className="button"
                type="button"
                disabled={runner.busy || !workspaceId || !datasetId}
                onClick={() => void run()}
              >
                <Play size={14} /> {runner.busy ? "Analyzing..." : "Analyze now"}
              </button>
              <button
                className="button"
                type="button"
                disabled={!result}
                onClick={() => void exportTab()}
              >
                <Download size={14} /> Export current tab
              </button>
              {runner.busy ? (
                <button className="button" type="button" onClick={() => void runner.cancel()}>
                  <XCircle size={14} /> Cancel
                </button>
              ) : null}
            </div>
            {datasets.error ? <p className="error-text">{errorText(datasets.error)}</p> : null}
            {snapshot.error ? <p className="error-text">{errorText(snapshot.error)}</p> : null}
          </article>

          {runner.jobId || runner.snapshot ? (
            <article className="card card-wide">
              <div className="card-head">
                <RefreshCw size={16} /> Job
              </div>
              <p className="status-text">
                {runner.snapshot?.status || (runner.busy ? "running" : "starting")}
                {runner.jobId ? ` · ${runner.jobId}` : ""}
              </p>
              {runner.error ? <p className="error-text">{runner.error}</p> : null}
              <div className="job-log">
                {runner.logs.slice(-8).map((line, index) => (
                  <div key={`${index}-${line}`}>{line}</div>
                ))}
                {!runner.logs.length ? <span className="muted">Waiting for logs...</span> : null}
              </div>
            </article>
          ) : null}

          {result && totals ? (
            <>
              <article className="card card-wide">
                <div className="card-head">
                  <BarChart3 size={16} /> Result summary
                </div>
                <div className="stats-row">
                  <Stat label="Model size" value={new Intl.NumberFormat("en-US").format(totals.model_bytes || 0) + " B"} />
                  <Stat label="Columns" value={totals.columns ?? 0} />
                  <Stat label="Measures" value={totals.measures ?? 0} />
                  <Stat label="Tables" value={totals.tables ?? 0} />
                  <Stat label="Unused columns" value={totals.unused_columns ?? 0} tone="warn" />
                  <Stat label="Unused measures" value={totals.unused_measures ?? 0} tone="warn" />
                  <Stat label="Reports" value={`${totals.reports_scanned ?? 0}/${totals.reports ?? 0}`} />
                  <Stat label="Health" value={healthCount} tone={healthCount ? "warn" : "ok"} />
                  <Stat label="Best practice" value={bestPracticeScore ?? "-"} />
                </div>
                <p className="helper">
                  {result.dataset.workspace_name} / {result.dataset.name} ·{" "}
                  {result.coverage} · {result.analyzed_at}
                </p>
                {!result.coverage_complete ? (
                  <p className="error-text">
                    Coverage is incomplete. Objects without references remain
                    Needs review.
                  </p>
                ) : null}
                {result.messages.length ? (
                  <ul className="warning-list">
                    {result.messages.slice(0, 6).map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                ) : null}
              </article>

              <article className="card card-wide">
                <div className="card-head">
                  <BarChart3 size={16} /> Details
                </div>
                <div className="analysis-tabs">
                  {TABS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`tab-button${tab === item.id ? " is-active" : ""}`}
                      onClick={() => {
                        setTab(item.id);
                        setQuery("");
                      }}
                    >
                      {item.label}
                      <span className="tab-count">
                        {rowsFor(result, item.id).length}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="filter-row">
                  <label className="field grow">
                    <span>Search items</span>
                    <span className="search-field">
                      <Search size={13} />
                      <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Name, type, table, status"
                      />
                    </span>
                  </label>
                </div>
                <DataTable rows={rows} columns={config.columns} />
                <p className="helper">{rows.length} row(s) shown.</p>
              </article>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
