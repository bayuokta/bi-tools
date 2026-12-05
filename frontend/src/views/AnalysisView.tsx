import { Select } from "../components/Select";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  MoreVertical,
  Search,
} from "lucide-react";
import { Fragment, Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";

import {
  exportAnalysis,
  fetchAnalysisDatasets,
  fetchAnalysisSnapshot,
  fetchAnalysisState,
  saveAnalysisPreferences,
} from "../api/endpoints";
import type {
  AnalysisItemKind,
  AnalysisResult,
  AnalysisRow,
} from "../api/types";
import { Modal } from "../components/Modal";
import { useJobRunner } from "../hooks/useJobRunner";
import { copyText } from "../lib/clipboard";
import { toast } from "../state/toast";
import { AnalysisItemDialog } from "./AnalysisItemDialog";
import { AnalysisPreviewDialog } from "./AnalysisPreviewDialog";
import {
  itemKind,
  itemLabel,
  itemName,
  itemTable,
  rowKey,
  usageGroups,
} from "./analysis-utils";

const AnalysisLineageDialog = lazy(() =>
  import("./AnalysisLineageDialog").then((module) => ({
    default: module.AnalysisLineageDialog,
  })),
);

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

const TAB_ORDER = [
  "all",
  "tables",
  "relationships",
  "roles",
  "report",
  "dax",
  "m",
  "unloaded",
  "health",
  "bestpractice",
];
const TAB_LIST = [...TABS].sort(
  (left, right) => TAB_ORDER.indexOf(left.id) - TAB_ORDER.indexOf(right.id),
);

const TYPE_FILTERS: Array<[string, string]> = [
  ["all", "All types"],
  ["columns", "Columns"],
  ["measures", "Measure"],
  ["hierarchies", "Hierarchies"],
  ["functions", "Functions"],
];

function matchesTypeFilter(row: AnalysisRow, filter: string): boolean {
  if (filter === "all") return true;
  const type = String(row.type ?? "").toLowerCase();
  if (filter === "columns") return type.includes("column");
  if (filter === "measures") return type.includes("measure");
  if (filter === "hierarchies") return type === "hierarchy";
  if (filter === "functions") return type.includes("function");
  return true;
}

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
  hint,
  tone,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "ok" | "warn";
}) {
  return (
    <div className={`stat${tone ? ` tone-${tone}` : ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

function sizeLabel(bytes: number | undefined): string {
  const value = Number(bytes || 0);
  if (!value) return "—";
  if (value >= 1073741824) return `${(value / 1073741824).toFixed(1)} GB`;
  if (value >= 1048576) return `${(value / 1048576).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
}

function DataTable({
  rows,
  columns,
  tab,
  expanded,
  onToggle,
  onOpen,
  onMenu,
  interactive,
}: {
  rows: AnalysisRow[];
  columns: Column[];
  tab: string;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  onOpen: (row: AnalysisRow, tab: string) => void;
  onMenu: (event: React.MouseEvent, row: AnalysisRow, tab: string) => void;
  interactive: boolean;
}) {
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
          {rows.map((row, index) => {
            const key = rowKey(row, tab);
            const groups = usageGroups(row);
            const isOpen = expanded.has(key);
            return (
              <Fragment key={`${key}:${index}`}>
                <tr
                  onContextMenu={(event) => {
                    event.preventDefault();
                    onMenu(event, row, tab);
                  }}
                >
                  {columns.map((column, columnIndex) => (
                    <td key={column.key} className={column.num ? "num" : ""}>
                      {columnIndex === 0 ? (
                        <span className="row-name">
                          {groups.length ? (
                            <button
                              className="row-toggle"
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={isOpen ? "Collapse row" : "Expand row"}
                              onClick={() => onToggle(key)}
                            >
                              {isOpen ? (
                                <ChevronDown size={12} />
                              ) : (
                                <ChevronRight size={12} />
                              )}
                            </button>
                          ) : (
                            <span className="row-toggle-spacer" />
                          )}
                          <button
                            className="row-name-button"
                            type="button"
                            title={text(row[column.key])}
                            onClick={() => onOpen(row, tab)}
                            disabled={!interactive}
                          >
                            {text(row[column.key])}
                          </button>
                          <button
                            className="row-menu-button"
                            type="button"
                            aria-label="Row actions"
                            title="Row actions"
                            onClick={(event) => onMenu(event, row, tab)}
                          >
                            <MoreVertical size={12} />
                          </button>
                        </span>
                      ) : (
                        text(row[column.key])
                      )}
                    </td>
                  ))}
                </tr>
                {isOpen && groups.length ? (
                  <tr className="analysis-expand-row">
                    <td colSpan={columns.length}>
                      {groups.map((group) => (
                        <section className="usage-group" key={group.label}>
                          <h4>
                            {group.label}{" "}
                            <span className="tab-count">{group.count}</span>
                          </h4>
                          <table className="mini-table">
                            <thead>
                              <tr>
                                {group.columns.map((column) => (
                                  <th key={column.index}>{column.label}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {group.rows.slice(0, 100).map((child, childIndex) => (
                                <tr key={childIndex}>
                                  {group.columns.map((column) => (
                                    <td key={column.index} title={child.cells?.[String(column.index)] ?? child.name ?? ""}>
                                      {column.index === 0
                                        ? child.cells?.["0"] ?? child.name ?? "-"
                                        : child.cells?.[String(column.index)] ?? "-"}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {group.rows.length > 100 ? (
                            <p className="helper">
                              Showing the first 100 of {group.rows.length} rows.
                            </p>
                          ) : null}
                        </section>
                      ))}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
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
  const [refresh] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [tab, setTab] = useState<TabId>("all");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [unusedOnly, setUnusedOnly] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    row: AnalysisRow;
    tab: string;
  } | null>(null);
  const [detail, setDetail] = useState<{
    kind: AnalysisItemKind;
    table: string;
    name: string;
    initialTab: "properties" | "usage" | "dependencies" | "raw";
  } | null>(null);
  const [preview, setPreview] = useState<{
    kind: AnalysisItemKind;
    table: string;
    name: string;
  } | null>(null);
  const [expression, setExpression] = useState<{
    title: string;
    text: string;
  } | null>(null);
  const [lineage, setLineage] = useState<{
    kind: AnalysisItemKind;
    table: string;
    name: string;
  } | null>(null);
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
    const objectFilter = String(settings.object_filter ?? "all");
    setTypeFilter(
      TYPE_FILTERS.some(([value]) => value === objectFilter) ? objectFilter : "all",
    );
    setUnusedOnly(Boolean(settings.unused_only ?? false));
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
    let all = rowsFor(result, tab);
    if (unusedOnly) {
      all = all.filter((row) => String(row.status ?? "") === "Unused");
    }
    if (typeFilter !== "all") {
      all = all.filter((row) => matchesTypeFilter(row, typeFilter));
    }
    const term = query.trim().toLowerCase();
    if (!term) return all;
    return all.filter((row) =>
      Object.values(row).join(" ").toLowerCase().includes(term),
    );
  }, [query, result, tab, typeFilter, unusedOnly]);

  const supportsItems = tab === "all" || tab === "tables" || tab === "dax";

  const toggleRow = (key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const openItem = (
    row: AnalysisRow,
    sourceTab: string,
    initialTab: "properties" | "usage" | "dependencies" | "raw" = "properties",
  ) => {
    if (!supportsItems || !result) return;
    const kind = itemKind(row, sourceTab);
    setDetail({
      kind,
      table: itemTable(row, sourceTab),
      name: itemName(row),
      initialTab,
    });
  };

  const openMenu = (
    event: React.MouseEvent,
    row: AnalysisRow,
    sourceTab: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const fromButton = event.type !== "contextmenu";
    setMenu({
      x: fromButton ? rect.left : event.clientX,
      y: fromButton ? rect.bottom + 2 : event.clientY,
      row,
      tab: sourceTab,
    });
  };

  useEffect(() => {
    if (!menu) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);

  const menuItem = menu
    ? {
        kind: itemKind(menu.row, menu.tab),
        table: itemTable(menu.row, menu.tab),
        name: itemName(menu.row),
        groups: usageGroups(menu.row),
        key: rowKey(menu.row, menu.tab),
      }
    : null;

  const mExpressionFor = (table: string): string => {
    const match = (result?.m_queries ?? []).find(
      (row) =>
        String(row.kind ?? "").toLowerCase() === "table" &&
        (String(row.name ?? "") === table || String(row.table ?? "") === table),
    );
    return String(match?.expression ?? "");
  };

  const copyValue = async (value: string, message: string) => {
    if (await copyText(value)) toast(message);
    else toast("Copy failed");
    setMenu(null);
  };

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

  return (
    <section className="view">
      <header className="view-header">
        <div>
          <h2>Semantic model analysis</h2>
          <p>
            Inventory of columns, measures, relationships, reports, DAX, and M
            queries with usage status. Read-only.
          </p>
        </div>
        <button
          className="button primary"
          type="button"
          disabled={runner.busy}
          onClick={() => void run()}
        >
          {runner.busy ? "Analyzing..." : "Analysis"}
        </button>
      </header>

      {state.isLoading ? <p className="muted">Loading analysis state...</p> : null}
      {state.error ? <p className="error-text">{errorText(state.error)}</p> : null}

      {state.data ? (
        <div className="card-grid">
          <article className="card card-wide source-panel">
            <div className="card-head">
              Source &amp; options
              <span className="card-head-spacer" />
              <span className={state.data.credentials_missing.length ? "status-pill status-warn" : "status-pill status-ok"}>
                <span className="status-dot" />
                {state.data.credentials_missing.length ? "Not signed in" : "Signed in"}
              </span>
            </div>
            <div className="filter-row">
              <label className="field">
                <span>Workspace</span>
                <Select
                  value={workspaceId}
                  onChange={(event) => {
                    setWorkspaceId(event.target.value);
                    setDatasetId("");
                    setResult(null);
                  }}
                >
                  <option value="">Choose a workspace…</option>
                  {state.data.workspaces.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="field grow">
                <span>Semantic model</span>
                <Select
                  value={datasetId}
                  onChange={(event) => {
                    setDatasetId(event.target.value);
                    setResult(null);
                  }}
                  disabled={!workspaceId || datasets.isLoading}
                >
                  <option value="">
                    {datasets.isLoading ? "Loading..." : "Choose a semantic model…"}
                  </option>
                  {(datasets.data?.datasets ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              </label>
              <button
                className="button"
                type="button"
                onClick={() => void state.refetch()}
                disabled={state.isFetching}
              >
                Reload
              </button>
            </div>
            <div className="filter-row">
              <label className="check">
                <input
                  type="checkbox"
                  checked={includeReports}
                  onChange={(event) => setIncludeReports(event.target.checked)}
                />
                <span>Include report usage (pages, visuals, filters)</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={includeOther}
                  onChange={(event) => setIncludeOther(event.target.checked)}
                />
                <span>Include reports from other workspaces (snapshot)</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={includePersonal}
                  onChange={(event) => setIncludePersonal(event.target.checked)}
                />
                <span>Include My Workspace (personal)</span>
              </label>
            </div>
            {datasets.error ? <p className="error-text">{errorText(datasets.error)}</p> : null}
            {snapshot.error ? <p className="error-text">{errorText(snapshot.error)}</p> : null}
          </article>

          <div className="stats-row">
            <Stat
              label="Dataset size"
              value={totals ? sizeLabel(totals.model_bytes) : "—"}
              hint={totals ? "Model in memory" : "Not analyzed yet"}
            />
            <Stat
              label="Total columns"
              value={totals?.columns ?? "—"}
              hint="Includes hidden columns"
            />
            <Stat
              label="Total measures"
              value={totals?.measures ?? "—"}
              hint="DAX expressions in the model"
            />
            <Stat
              label="Unused columns"
              value={totals?.unused_columns ?? "—"}
              hint="No visual or model reference"
              tone="warn"
            />
            <Stat
              label="Unused measures"
              value={totals?.unused_measures ?? "—"}
              hint="Not referenced"
              tone="warn"
            />
            <Stat
              label="Reports & pages"
              value={
                totals
                  ? `${totals.reports_scanned ?? 0}/${totals.reports ?? 0}`
                  : "—"
              }
              hint="Visuals, pages, and filters"
            />
          </div>

          <article className="card card-wide result-panel">
            <div className="analysis-tabs">
              {TAB_LIST.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`tab-button${tab === item.id ? " is-active" : ""}`}
                  onClick={() => {
                    setTab(item.id);
                    setQuery("");
                    setExpanded(new Set());
                    setMenu(null);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="result-tools">
              <label className="field result-search">
                <span>Search items</span>
                <span className="search-field">
                  <Search size={13} />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Column, measure, or table name"
                  />
                </span>
              </label>
              <label className="field">
                <span>Type</span>
                <Select
                  value={typeFilter}
                  onChange={(event) => {
                    const value = event.target.value;
                    setTypeFilter(value);
                    void saveAnalysisPreferences({ object_filter: value });
                  }}
                >
                  {TYPE_FILTERS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="check result-unused">
                <input
                  type="checkbox"
                  checked={unusedOnly}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setUnusedOnly(checked);
                    void saveAnalysisPreferences({ unused_only: checked });
                  }}
                />
                <span>Unused only</span>
              </label>
              <button
                className="button"
                type="button"
                onClick={() => setExpanded(new Set(rows.map((row) => rowKey(row, tab))))}
              >
                Expand
              </button>
              <button
                className="button"
                type="button"
                onClick={() => setExpanded(new Set())}
              >
                Collapse
              </button>
              <button
                className="button"
                type="button"
                disabled={!result}
                onClick={() => void exportTab()}
              >
                Export Result
              </button>
            </div>

            {!result ? (
              <div className="analysis-empty">
                <span className="analysis-empty-icon">
                  <BarChart3 size={20} />
                </span>
                <strong>No analysis results yet</strong>
                <p>
                  Choose a workspace and semantic model, then press{" "}
                  <button className="button-link" type="button" onClick={() => void run()}>
                    Analyze now
                  </button>
                  .
                </p>
              </div>
            ) : (
              <>
                {!result.coverage_complete ? (
                  <p className="error-text">
                    Coverage is incomplete. Objects without references remain
                    Needs review.
                  </p>
                ) : null}
                {result.messages.length ? (
                  <ul className="warning-list">
                    {result.messages.slice(0, 4).map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                ) : null}
                <DataTable
                  rows={rows}
                  columns={config.columns}
                  tab={tab}
                  expanded={expanded}
                  onToggle={toggleRow}
                  onOpen={(row, sourceTab) => openItem(row, sourceTab)}
                  onMenu={openMenu}
                  interactive={supportsItems}
                />
              </>
            )}

            <div className="result-foot">
              <span>
                {result
                  ? `${result.dataset.workspace_name} / ${result.dataset.name}`
                  : "Not analyzed yet"}
              </span>
              <span>Read-only mode - no changes to the model</span>
            </div>
          </article>
        </div>
      ) : null}

      {menu && menuItem ? (
        <>
          <div className="menu-backdrop" onMouseDown={() => setMenu(null)} />
          <div
            className="context-menu"
            role="menu"
            style={{
              left: Math.min(menu.x, window.innerWidth - 240),
              top: Math.min(menu.y, window.innerHeight - 320),
            }}
            onContextMenu={(event) => event.preventDefault()}
          >
            {menuItem.groups.length ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  toggleRow(menuItem.key);
                  setMenu(null);
                }}
              >
                {expanded.has(menuItem.key)
                  ? "Collapse items below"
                  : "Expand items below"}
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              onClick={() =>
                void copyValue(
                  itemLabel(menuItem.kind, menuItem.table, menuItem.name),
                  "Name copied",
                )
              }
            >
              Copy text
            </button>
            {menuItem.kind === "table" && supportsItems ? (
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  void copyValue(String(menu.row.name ?? ""), "Table name copied")
                }
              >
                Copy table name
              </button>
            ) : null}
            {supportsItems ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  openItem(menu.row, menu.tab);
                  setMenu(null);
                }}
              >
                {menuItem.kind === "table"
                  ? "Table details"
                  : menuItem.kind === "measure"
                    ? "Measure details"
                    : menuItem.kind === "column"
                      ? "Column details"
                      : "Item details"}
              </button>
            ) : null}
            {String(menu.row.expression ?? "").trim() ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExpression({
                    title: itemLabel(
                      menuItem.kind,
                      menuItem.table,
                      menuItem.name,
                    ),
                    text: String(menu.row.expression ?? ""),
                  });
                  setMenu(null);
                }}
              >
                View expression
              </button>
            ) : null}
            {menuItem.kind === "table" && supportsItems ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const text = mExpressionFor(menuItem.table);
                  if (!text) {
                    toast("No M expression found for this table");
                  } else {
                    setExpression({
                      title: `${menuItem.table} · M query`,
                      text,
                    });
                  }
                  setMenu(null);
                }}
              >
                View M expression
              </button>
            ) : null}
            {supportsItems && (menuItem.kind === "column" || menuItem.kind === "measure") ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPreview({
                    kind: menuItem.kind,
                    table: menuItem.table,
                    name: menuItem.name,
                  });
                  setMenu(null);
                }}
              >
                Preview values
              </button>
            ) : null}
            {supportsItems &&
            (menuItem.kind === "column" ||
              menuItem.kind === "measure" ||
              menuItem.kind === "table") ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setLineage({
                    kind: menuItem.kind,
                    table: menuItem.table,
                    name: menuItem.name,
                  });
                  setMenu(null);
                }}
              >
                {menuItem.kind === "table"
                  ? "Table lineage"
                  : menuItem.kind === "measure"
                    ? "Measure lineage"
                    : "Column lineage"}
              </button>
            ) : null}
            {supportsItems ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  openItem(menu.row, menu.tab, "raw");
                  setMenu(null);
                }}
              >
                Raw metadata
              </button>
            ) : null}
          </div>
        </>
      ) : null}

      {detail && result ? (
        <AnalysisItemDialog
          datasetId={result.dataset.id}
          kind={detail.kind}
          table={detail.table}
          name={detail.name}
          initialTab={detail.initialTab}
          onClose={() => setDetail(null)}
        />
      ) : null}

      {preview && result ? (
        <AnalysisPreviewDialog
          datasetId={result.dataset.id}
          kind={preview.kind}
          table={preview.table}
          name={preview.name}
          onClose={() => setPreview(null)}
        />
      ) : null}

      {lineage && result ? (
        <Suspense fallback={null}>
          <AnalysisLineageDialog
            datasetId={result.dataset.id}
            kind={lineage.kind}
            table={lineage.table}
            name={lineage.name}
            onClose={() => setLineage(null)}
          />
        </Suspense>
      ) : null}

      {expression ? (
        <Modal
          title={expression.title}
          subtitle="Expression"
          onClose={() => setExpression(null)}
          wide
        >
          <div className="code-cell">
            <button
              className="copy-code"
              type="button"
              title="Copy expression"
              onClick={() => void copyValue(expression.text, "Expression copied")}
            >
              Copy
            </button>
            <pre>{expression.text}</pre>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
