import { s } from "../styles/classes";
import { Select } from "../components/Select";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Search,
} from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";

import {
  exportAnalysis,
  fetchAnalysisDatasets,
  fetchAnalysisReportDetail,
  fetchAnalysisSnapshot,
  fetchAnalysisState,
  saveAnalysisPreferences,
} from "../api/endpoints";
import type {
  AnalysisItemKind,
  AnalysisReportDetail,
  AnalysisResult,
  AnalysisRow,
} from "../api/types";
import { Modal } from "../components/Modal";
import { useJobRunner } from "../hooks/useJobRunner";
import { copyText } from "../lib/clipboard";
import { toast } from "../state/toast";
import { AnalysisItemDialog } from "./AnalysisItemDialog";
import { AnalysisPreviewDialog } from "./AnalysisPreviewDialog";
import { AnalysisTable } from "./AnalysisTable";
import { reportTreeRows } from "./analysis-report-tree";
import {
  daxRows,
  itemKind,
  itemLabel,
  itemName,
  itemTable,
  roleRows,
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
  width?: string;
  hint?: string;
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
      { key: "name", label: "Name", width: "24%" },
      { key: "type", label: "Type", width: "7%" },
      { key: "table", label: "Table / page", width: "9%" },
      { key: "source", label: "Source", width: "6%" },
      { key: "data_type", label: "Data type", width: "7%" },
      { key: "size", label: "Size", num: true, width: "7%" },
      { key: "status", label: "Status", width: "13%" },
      { key: "uses", label: "Uses", num: true, width: "7%" },
      { key: "format_string", label: "Format string", width: "8%" },
      { key: "has_error", label: "Has error", width: "5%" },
      { key: "display_folder", label: "Display folder", width: "7%" },
    ],
  },
  {
    id: "tables",
    label: "Tables",
    columns: [
      { key: "name", label: "Name", width: "24%" },
      { key: "type_label", label: "Type", width: "8%" },
      { key: "table", label: "Table", width: "7%" },
      { key: "source", label: "Source", width: "7%" },
      { key: "data_type", label: "Data type", width: "7%" },
      { key: "size", label: "Size", num: true, width: "6%" },
      { key: "status_label", label: "Status", width: "13%" },
      { key: "table_uses", label: "Uses", num: true, width: "6%" },
      { key: "has_error", label: "Has error", width: "7%" },
      { key: "storage_mode", label: "Mode", width: "8%" },
      { key: "partition_count", label: "Partitions", num: true, width: "7%" },
    ],
  },
  {
    id: "relationships",
    label: "Relationships",
    columns: [
      { key: "label", label: "Name", width: "28%" },
      { key: "is_active", label: "Is active", width: "7%" },
      { key: "cross", label: "Cross filter", width: "7%" },
      { key: "cardinality", label: "Cardinality", width: "7%" },
      { key: "status", label: "Status", width: "9%" },
      {
        key: "auto",
        label: "Auto created",
        width: "7%",
        hint: "RelationshipIsAuto or AutoDetected_ name; GUID is not an auto-created marker",
      },
      {
        key: "used",
        label: "DAX uses",
        num: true,
        width: "6%",
        hint: "Number of model objects that depend on the relationship (DMV DISCOVER_CALC_DEPENDENCY)",
      },
      { key: "from_column", label: "From column", width: "12%" },
      { key: "to_column", label: "To column", width: "17%" },
    ],
  },
  {
    id: "report",
    label: "Report results",
    columns: [
      { key: "report_name", label: "Name", width: "24%" },
      { key: "report_type", label: "Type", width: "10%" },
      { key: "workspace_name", label: "Source", width: "16%" },
      { key: "visual_count", label: "Visuals", num: true, width: "7%" },
      { key: "broken_visuals", label: "Broken visuals", num: true, width: "8%" },
      { key: "views", label: "Views", width: "6%" },
      { key: "page_count", label: "Pages", num: true, width: "6%" },
      { key: "theme", label: "Theme", width: "10%" },
      { key: "practice_score", label: "Practice score", num: true, width: "9%" },
    ],
  },
  {
    id: "dax",
    label: "DAX expressions",
    columns: [
      { key: "name", label: "Name", width: "15%" },
      { key: "table", label: "Table", width: "8%" },
      { key: "type", label: "Type", width: "10%" },
      { key: "has_error", label: "Has error", width: "6%" },
      { key: "violations", label: "Best practices violations", num: true, width: "7%" },
      { key: "source", label: "Source", width: "12%" },
      { key: "source_type", label: "Source type", width: "8%" },
      { key: "lineage_tag", label: "Lineage tag", width: "13%" },
      { key: "display_folder", label: "Display folder", width: "7%" },
      { key: "description", label: "Description", width: "14%" },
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
      { key: "name", label: "Name", width: "40%" },
      { key: "kind", label: "Type", width: "14%" },
      { key: "source", label: "Source", width: "24%" },
      { key: "status", label: "Status", width: "14%" },
      { key: "uses", label: "# of uses", num: true, width: "8%" },
    ],
  },
  {
    id: "health",
    label: "Health",
    columns: [
      { key: "severity", label: "Severity", width: "9%" },
      { key: "area", label: "Area", width: "8%" },
      { key: "rule", label: "Rule", width: "16%" },
      { key: "object", label: "Object", width: "28%" },
      { key: "detail", label: "Detail", width: "31%" },
      { key: "size_bytes", label: "Size", num: true, width: "8%" },
    ],
  },
  {
    id: "bestpractice",
    label: "Best practice",
    columns: [
      { key: "rule_name", label: "Rule", width: "38%" },
      { key: "rule_score", label: "Violation Score", num: true, width: "12%" },
      { key: "severity", label: "Severity", num: true, width: "10%" },
      { key: "object", label: "Object", width: "40%" },
    ],
  },
  {
    id: "roles",
    label: "Roles",
    columns: [
      { key: "name", label: "Name", width: "24%" },
      { key: "type", label: "Type", width: "7%" },
      { key: "table", label: "Table / page", width: "9%" },
      { key: "source", label: "Source", width: "6%" },
      { key: "data_type", label: "Data type", width: "7%" },
      { key: "size", label: "Size", num: true, width: "7%" },
      { key: "status", label: "Status", width: "13%" },
      { key: "uses", label: "Uses", num: true, width: "7%" },
      { key: "format_string", label: "Format string", width: "8%" },
      { key: "has_error", label: "Has error", width: "5%" },
      { key: "display_folder", label: "Display folder", width: "7%" },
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

const TAB_META: Record<
  TabId,
  { placeholder: string; filters: Array<[string, string]>; unused: boolean }
> = {
  all: {
    placeholder: "Column, measure, or table name",
    filters: TYPE_FILTERS,
    unused: true,
  },
  tables: {
    placeholder: "Table, column, or measure name",
    filters: [
      ["all", "All types"],
      ["columns", "Columns"],
      ["measures", "Measure"],
    ],
    unused: true,
  },
  relationships: {
    placeholder: "Relationship or column name",
    filters: [
      ["all", "All statuses"],
      ["active", "Active"],
      ["inactive", "Inactive"],
    ],
    unused: false,
  },
  roles: {
    placeholder: "Role or member name",
    filters: [
      ["all", "All types"],
      ["Role", "Role"],
      ["Member", "Member"],
    ],
    unused: false,
  },
  report: {
    placeholder: "Report, page, or workspace name",
    filters: [
      ["all", "All statuses"],
      ["used", "Used"],
      ["unused", "Unused"],
    ],
    unused: false,
  },
  dax: {
    placeholder: "Measure, calculated column/table, function, or DAX expression",
    filters: [
      ["all", "All types"],
      ["Measure", "Measure"],
      ["Calculated Column", "Calculated Column"],
      ["Calculated Table", "Calculated Table"],
      ["Field param. table", "Field param. table"],
      ["User-defined function", "User-defined function"],
    ],
    unused: false,
  },
  m: {
    placeholder: "Table, M query, parameter, or expression",
    filters: [
      ["all", "All types"],
      ["Table", "Table"],
      ["M Query", "M Query"],
      ["M Parameter", "M Parameter"],
      ["M Function", "M Function"],
    ],
    unused: false,
  },
  unloaded: {
    placeholder: "Unloaded query or parameter",
    filters: [
      ["all", "All types"],
      ["M Query", "M Query"],
      ["M Parameter", "M Parameter"],
      ["M Function", "M Function"],
    ],
    unused: false,
  },
  health: {
    placeholder: "Rule, object, or report name",
    filters: [
      ["all", "All severities"],
      ["critical", "Critical"],
      ["warning", "Warning"],
      ["info", "Info"],
    ],
    unused: false,
  },
  bestpractice: {
    placeholder: "Rule, object, or category",
    filters: [
      ["all", "All categories"],
      ["Performance", "Performance"],
      ["DAX Expressions", "DAX Expressions"],
      ["Error Prevention", "Error Prevention"],
      ["Maintenance", "Maintenance"],
      ["Formatting", "Formatting"],
      ["Naming Conventions", "Naming Conventions"],
    ],
    unused: false,
  },
};

function matchesTypeFilter(row: AnalysisRow, filter: string): boolean {
  if (filter === "all") return true;
  if (filter === "active") return Boolean(row.is_active);
  if (filter === "inactive") return !row.is_active;
  if (filter === "critical" || filter === "warning" || filter === "info") {
    return String(row.severity ?? "") === filter;
  }
  if (filter === "used" || filter === "unused") {
    const status = String(row.status ?? "").toLowerCase();
    const unused = status === "unused";
    return filter === "unused" ? unused : !unused;
  }
  if (
    ["Performance", "DAX Expressions", "Error Prevention", "Maintenance", "Formatting", "Naming Conventions"].includes(
      filter,
    )
  ) {
    const category = String(row.category ?? "");
    return category === filter || String(row.rule_name ?? "").includes(`[${filter}]`);
  }
  const type = String(row.type ?? row.kind ?? "").toLowerCase();
  return type.includes(filter.toLowerCase());
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function rowsFor(result: AnalysisResult, tab: TabId): AnalysisRow[] {
  switch (tab) {
    case "tables":
      return result.tables.map((row) => ({
        ...row,
        __key: `table:${String(row.name ?? "")}`,
      }));
    case "relationships":
      return result.relationships.map((row) => ({
        ...row,
        __key: `relationship:${String(
          row.relationship_id ?? row.name ?? row.label ?? "",
        )}`,
      }));
    case "report":
      return result.reports.map((row) => ({
        ...row,
        __key: `report:${String(row.report_id ?? row.report_name ?? "")}`,
      }));
    case "dax":
      return daxRows(result);
    case "m":
      return result.m_queries.map((row, index) => ({
        ...row,
        __key: `m:${String(row.entry_key ?? `${row.kind}:${row.name}:${index}`)}`,
      }));
    case "unloaded":
      return result.unloaded_queries.map((row, index) => ({
        ...row,
        __key: `unloaded:${String(row.name ?? index)}`,
        kind: String(row.type ?? row.kind ?? ""),
      }));
    case "health":
      return result.health.items.map((row, index) => ({
        ...row,
        __key: `health:${String(row.id ?? index)}`,
      }));
    case "bestpractice":
      return result.best_practice.items.map((row, index) => ({
        ...row,
        __key: `bp:${String(row.rule_id ?? "")}:${String(row.object ?? index)}`,
      }));
    case "roles":
      return roleRows(result);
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
    <div className={s(`stat${tone ? ` tone-${tone}` : ""}`)}>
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
  const [reportDetails, setReportDetails] = useState<
    Record<string, AnalysisReportDetail>
  >({});
  const [reportLoading, setReportLoading] = useState<Set<string>>(new Set());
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

  useEffect(() => {
    setReportDetails({});
    setReportLoading(new Set());
  }, [result?.dataset.id]);

  const loadReportDetail = async (reportId: string) => {
    if (!result || reportDetails[reportId] || reportLoading.has(reportId)) return;
    setReportLoading((current) => new Set(current).add(reportId));
    try {
      const detail = await fetchAnalysisReportDetail({
        dataset_id: result.dataset.id,
        report_id: reportId,
      });
      setReportDetails((current) => ({ ...current, [reportId]: detail }));
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setReportLoading((current) => {
        const next = new Set(current);
        next.delete(reportId);
        return next;
      });
    }
  };

  const config = TABS.find((item) => item.id === tab) ?? TABS[0];
  const meta = TAB_META[tab];
  const rows = useMemo(() => {
    if (!result) return [];
    let all =
      tab === "report"
        ? reportTreeRows(result, reportDetails, expanded)
        : rowsFor(result, tab);
    if (tab !== "report") {
      if (unusedOnly) {
        all = all.filter((row) => String(row.status ?? "") === "Unused");
      }
      if (typeFilter !== "all") {
        all = all.filter((row) => matchesTypeFilter(row, typeFilter));
      }
    }
    const term = query.trim().toLowerCase();
    if (!term) return all;
    return all.filter((row) =>
      Object.values(row).join(" ").toLowerCase().includes(term),
    );
  }, [expanded, query, reportDetails, result, tab, typeFilter, unusedOnly]);

  const supportsItems = tab === "all" || tab === "tables" || tab === "dax";

  const toggleRow = (key: string) => {
    const opening = !expanded.has(key);
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    if (opening && tab === "report" && key.startsWith("report:")) {
      void loadReportDetail(key.slice("report:".length));
    }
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
    <section className={s("view")}>
      <header className={s("view-header")} data-testid="view-header">
        <div>
          <h2>Semantic model analysis</h2>
          <p>
            Inventory of columns, measures, relationships, reports, DAX, and M
            queries with usage status. Read-only.
          </p>
        </div>
        <button
          className={s("button primary")}
          type="button"
          disabled={runner.busy}
          onClick={() => void run()}
        >
          {runner.busy ? "Analyzing..." : "Analysis"}
        </button>
      </header>

      {state.isLoading ? <p className={s("muted")}>Loading analysis state...</p> : null}
      {state.error ? <p className={s("error-text")}>{errorText(state.error)}</p> : null}

      {state.data ? (
        <div className={s("card-grid")}>
          <article className={s("card card-wide source-panel")} data-testid="source-panel">
            <div className={s("card-head")}>
              Source &amp; options
              <span className={s("card-head-spacer")} />
              <span className={s(state.data.credentials_missing.length && !result ? "status-pill status-warn" : "status-pill status-ok")}>
                <span className={s("status-dot")} />
                {result
                  ? result.coverage_complete
                    ? "Full coverage"
                    : "Partial coverage"
                  : state.data.credentials_missing.length
                    ? "Not signed in"
                    : "Signed in"}
              </span>
            </div>
            <div className={s("filter-row")} data-testid="source-filters">
              <label className={s("field")}>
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
              <label className={s("field grow")}>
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
                className={s("button")}
                type="button"
                onClick={() => void state.refetch()}
                disabled={state.isFetching}
              >
                Reload
              </button>
            </div>
            <div className={s("filter-row")}>
              <label className={s("check")}>
                <input
                  type="checkbox"
                  checked={includeReports}
                  onChange={(event) => setIncludeReports(event.target.checked)}
                />
                <span>Include report usage (pages, visuals, filters)</span>
              </label>
              <label className={s("check")}>
                <input
                  type="checkbox"
                  checked={includeOther}
                  onChange={(event) => setIncludeOther(event.target.checked)}
                />
                <span>Include reports from other workspaces (snapshot)</span>
              </label>
              <label className={s("check")}>
                <input
                  type="checkbox"
                  checked={includePersonal}
                  onChange={(event) => setIncludePersonal(event.target.checked)}
                />
                <span>Include My Workspace (personal)</span>
              </label>
            </div>
            {datasets.error ? <p className={s("error-text")}>{errorText(datasets.error)}</p> : null}
            {snapshot.error ? <p className={s("error-text")}>{errorText(snapshot.error)}</p> : null}
          </article>

          <div className={s("stats-row")} data-testid="stats-row">
            <Stat
              label="Dataset size"
              value={totals ? sizeLabel(totals.model_bytes) : "—"}
              hint={totals ? `${totals.tables} tables in the model` : "Not analyzed yet"}
            />
            <Stat
              label="Total columns"
              value={totals?.columns ?? "—"}
              hint={totals ? `${totals.hidden_columns} hidden columns` : "Includes hidden columns"}
            />
            <Stat
              label="Total measures"
              value={totals?.measures ?? "—"}
              hint="measures in the model"
            />
            <Stat
              label="Unused columns"
              value={totals?.unused_columns ?? "—"}
              hint={
                totals
                  ? `${sizeLabel(totals.unused_bytes)} · ${Math.round(
                      (Number(totals.unused_bytes || 0) / Math.max(1, Number(totals.model_bytes || 0))) * 100,
                    )}% dataset`
                  : "No visual or model reference"
              }
              tone="warn"
            />
            <Stat
              label="Unused measures"
              value={totals?.unused_measures ?? "—"}
              hint={
                totals
                  ? `${Math.round(
                      (Number(totals.unused_measures || 0) / Math.max(1, Number(totals.measures || 0))) * 100,
                    )}% of total measures`
                  : "Not referenced"
              }
              tone="warn"
            />
            <Stat
              label="Reports & pages"
              value={totals ? `${totals.reports_scanned ?? 0} reports` : "—"}
              hint={
                totals
                  ? `${totals.pages} pages · ${totals.visuals} visuals`
                  : "Visuals, pages, and filters"
              }
            />
          </div>

          <article className={s("card card-wide result-panel")} data-testid="result-panel">
            <div className={s("analysis-tabs")} role="tablist" aria-label="Semantic model analysis tabs">
              {TAB_LIST.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  className={s(`tab-button${tab === item.id ? " is-active" : ""}`)}
                  onClick={() => {
                    setTab(item.id);
                    setQuery("");
                    setTypeFilter("all");
                    setExpanded(new Set());
                    setMenu(null);
                  }}
                >
                  {item.label}
                  <span className={s("tab-count")}>
                    {result
                      ? item.id === "report"
                        ? result.reports.length
                        : rowsFor(result, item.id).length
                      : 0}
                  </span>
                </button>
              ))}
            </div>
            <div className={s("result-tools")}>
              <label className={s("field result-search")}>
                <span>Search items</span>
                <span className={s("search-field")}>
                  <Search size={13} />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={meta.placeholder}
                  />
                </span>
              </label>
              <label className={s("field")}>
                <span>Type</span>
                <Select
                  value={typeFilter}
                  onChange={(event) => {
                    const value = event.target.value;
                    setTypeFilter(value);
                    void saveAnalysisPreferences({ object_filter: value });
                  }}
                >
                  {meta.filters.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              {meta.unused ? (
                <label className={s("check result-unused")}>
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
              ) : null}
              <button
                className={s("button")}
                type="button"
                onClick={() => setExpanded(new Set(rows.map((row) => rowKey(row, tab))))}
              >
                Expand
              </button>
              <button
                className={s("button")}
                type="button"
                onClick={() => setExpanded(new Set())}
              >
                Collapse
              </button>
              <button
                className={s("button")}
                type="button"
                disabled={!result}
                onClick={() => void exportTab()}
              >
                Export Result
              </button>
            </div>

            {!result ? (
              <div className={s("analysis-empty")}>
                <span className={s("analysis-empty-icon")}>
                  <BarChart3 size={20} />
                </span>
                <strong>No analysis results yet</strong>
                <p>
                  Choose a workspace and semantic model, then press{" "}
                  <button className={s("button-link")} type="button" onClick={() => void run()}>
                    Analyze now
                  </button>
                  .
                </p>
              </div>
            ) : (
              <>
                {!result.coverage_complete ? (
                  <p className={s("error-text")}>
                    Coverage is incomplete. Objects without references remain
                    Needs review.
                  </p>
                ) : null}
                {result.messages.length ? (
                  <ul className={s("warning-list")}>
                    {result.messages.slice(0, 4).map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                ) : null}
                <AnalysisTable
                  key={tab}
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

            <div className={s("result-foot")}>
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
        <DropdownMenu.Root
          open
          onOpenChange={(open) => {
            if (!open) setMenu(null);
          }}
        >
          <DropdownMenu.Trigger asChild>
            <span
              className={s("menu-anchor")}
              aria-hidden="true"
              style={{
                left: Math.min(menu.x, window.innerWidth - 240),
                top: Math.min(menu.y, window.innerHeight - 320),
              }}
            />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className={s("context-menu")}
              side="bottom"
              align="start"
              sideOffset={2}
              collisionPadding={8}
              onContextMenu={(event) => event.preventDefault()}
            >
              {menuItem.groups.length ? (
                <DropdownMenu.Item
                  className={s("menu-item")}
                  onSelect={() => toggleRow(menuItem.key)}
                >
                  {expanded.has(menuItem.key)
                    ? "Collapse items below"
                    : "Expand items below"}
                </DropdownMenu.Item>
              ) : null}
              <DropdownMenu.Item
                className={s("menu-item")}
                onSelect={() =>
                  void copyValue(
                    itemLabel(menuItem.kind, menuItem.table, menuItem.name),
                    "Name copied",
                  )
                }
              >
                Copy text
              </DropdownMenu.Item>
              {menuItem.kind === "table" && supportsItems ? (
                <DropdownMenu.Item
                  className={s("menu-item")}
                  onSelect={() =>
                    void copyValue(String(menu.row.name ?? ""), "Table name copied")
                  }
                >
                  Copy table name
                </DropdownMenu.Item>
              ) : null}
              {supportsItems ? (
                <DropdownMenu.Item
                  className={s("menu-item")}
                  onSelect={() => openItem(menu.row, menu.tab)}
                >
                  {menuItem.kind === "table"
                    ? "Table details"
                    : menuItem.kind === "measure"
                      ? "Measure details"
                      : menuItem.kind === "column"
                        ? "Column details"
                        : "Item details"}
                </DropdownMenu.Item>
              ) : null}
              {String(menu.row.expression ?? "").trim() ? (
                <DropdownMenu.Item
                  className={s("menu-item")}
                  onSelect={() =>
                    setExpression({
                      title: itemLabel(
                        menuItem.kind,
                        menuItem.table,
                        menuItem.name,
                      ),
                      text: String(menu.row.expression ?? ""),
                    })
                  }
                >
                  View expression
                </DropdownMenu.Item>
              ) : null}
              {menuItem.kind === "table" && supportsItems ? (
                <DropdownMenu.Item
                  className={s("menu-item")}
                  onSelect={() => {
                    const value = mExpressionFor(menuItem.table);
                    if (!value) {
                      toast("No M expression found for this table");
                    } else {
                      setExpression({
                        title: `${menuItem.table} · M query`,
                        text: value,
                      });
                    }
                  }}
                >
                  View M expression
                </DropdownMenu.Item>
              ) : null}
              {supportsItems && (menuItem.kind === "column" || menuItem.kind === "measure") ? (
                <DropdownMenu.Item
                  className={s("menu-item")}
                  onSelect={() =>
                    setPreview({
                      kind: menuItem.kind,
                      table: menuItem.table,
                      name: menuItem.name,
                    })
                  }
                >
                  Preview values
                </DropdownMenu.Item>
              ) : null}
              {supportsItems &&
              (menuItem.kind === "column" ||
                menuItem.kind === "measure" ||
                menuItem.kind === "table") ? (
                <DropdownMenu.Item
                  className={s("menu-item")}
                  onSelect={() =>
                    setLineage({
                      kind: menuItem.kind,
                      table: menuItem.table,
                      name: menuItem.name,
                    })
                  }
                >
                  {menuItem.kind === "table"
                    ? "Table lineage"
                    : menuItem.kind === "measure"
                      ? "Measure lineage"
                      : "Column lineage"}
                </DropdownMenu.Item>
              ) : null}
              {supportsItems ? (
                <DropdownMenu.Item
                  className={s("menu-item")}
                  onSelect={() => openItem(menu.row, menu.tab, "raw")}
                >
                  Raw metadata
                </DropdownMenu.Item>
              ) : null}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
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
          <div className={s("code-cell")}>
            <button
              className={s("copy-code")}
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
