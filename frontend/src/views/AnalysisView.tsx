import { s } from "../styles/classes";
import { Select } from "../components/Select";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Search } from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";

import {
  exportAnalysis,
  exportAnalysisDependencies,
  exportAnalysisLineage,
  exportAnalysisObject,
  exportAnalysisUses,
  fetchAnalysisDatasets,
  fetchAnalysisReportDetail,
  fetchAnalysisSnapshot,
  fetchAnalysisState,
  saveAnalysisPreferences,
} from "../api/endpoints";
import type {
  AnalysisItemKind,
  AnalysisReportDetail,
  AnalysisReportField,
  AnalysisResult,
  AnalysisRow,
} from "../api/types";
import { Modal } from "../components/Modal";
import { useJobRunner } from "../hooks/useJobRunner";
import { copyText } from "../lib/clipboard";
import { useAppStore } from "../state/app";
import { toast } from "../state/toast";
import { formatDateTime } from "../utils/format";
import { AnalysisItemDialog } from "./AnalysisItemDialog";
import { AnalysisJsonDialog } from "./AnalysisJsonDialog";
import { AnalysisPreviewDialog } from "./AnalysisPreviewDialog";
import { AnalysisTable } from "./AnalysisTable";
import { AnalysisContextMenu } from "./analysis-menu";
import type { MenuEntry } from "./analysis-menu";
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
      { key: "name", label: "Name", width: "25%" },
      { key: "type", label: "Type", width: "8%" },
      { key: "table", label: "Table / page", width: "7%" },
      { key: "source", label: "Source", width: "7%" },
      { key: "data_type", label: "Data type", width: "7%" },
      { key: "size", label: "Size", num: true, width: "6%" },
      { key: "status", label: "Status", width: "12%" },
      { key: "uses", label: "Uses", num: true, width: "6%" },
      { key: "format_string", label: "Format string", width: "7%" },
      { key: "has_error", label: "Has error", width: "8%" },
      { key: "display_folder", label: "Display folder", width: "7%" },
    ],
  },
  {
    id: "tables",
    label: "Tables",
    columns: [
      { key: "name", label: "Name", width: "25%" },
      { key: "type_label", label: "Type", width: "8%" },
      { key: "table", label: "Table", width: "7%" },
      { key: "source", label: "Source", width: "7%" },
      { key: "data_type", label: "Data type", width: "7%" },
      { key: "size", label: "Size", num: true, width: "6%" },
      { key: "status_label", label: "Status", width: "12%" },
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
      { key: "name", label: "Name", width: "32%" },
      { key: "kind", label: "Type", width: "14%" },
      { key: "source", label: "Source", width: "32%" },
      { key: "warning", label: "Warnings", width: "22%" },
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
      { key: "severity", label: "Severity", width: "10%" },
      { key: "area", label: "Area", width: "9%" },
      { key: "rule", label: "Rule", width: "21%" },
      { key: "object", label: "Object", width: "25%" },
      { key: "detail", label: "Detail", width: "27%" },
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
      { key: "name", label: "Name", width: "25%" },
      { key: "type", label: "Type", width: "8%" },
      { key: "table", label: "Table / page", width: "7%" },
      { key: "source", label: "Source", width: "7%" },
      { key: "data_type", label: "Data type", width: "7%" },
      { key: "size", label: "Size", num: true, width: "6%" },
      { key: "status", label: "Status", width: "12%" },
      { key: "uses", label: "Uses", num: true, width: "6%" },
      { key: "format_string", label: "Format string", width: "7%" },
      { key: "has_error", label: "Has error", width: "8%" },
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

type MenuKind =
  | "column"
  | "measure"
  | "table"
  | "function"
  | "hierarchy"
  | "relationship"
  | "report"
  | "page"
  | "bookmark"
  | "visual"
  | "mtable"
  | "mexpression"
  | "unloaded"
  | "filter"
  | "group";

const LINEAGE_CATEGORIES: Array<[string, string]> = [
  ["all", "All dependencies"],
  ["measures", "Measures"],
  ["columns", "Columns"],
  ["relationships", "Relationships"],
  ["sorting", "Sorting"],
  ["security", "Security"],
  ["field-parameters", "Field parameters"],
  ["reports", "Reports & visuals"],
  ["calculations", "Calculations"],
];

function menuKindOf(row: AnalysisRow, tab: string): MenuKind {
  const key = String(row.__key ?? "");
  if (tab === "report") {
    if (key.startsWith("visual:")) return "visual";
    if (key.startsWith("page:")) return "page";
    if (key.startsWith("bookmark:") || key.includes("bookmark:")) return "bookmark";
    if (String(row.type ?? "").toLowerCase() === "bookmark") return "bookmark";
    if (String(row.type ?? "").toLowerCase() === "page") return "page";
    if (String(row.type ?? "").toLowerCase() === "filter") return "filter";
    if (String(row.type ?? "").toLowerCase() === "group") return "group";
    return "report";
  }
  if (tab === "relationships") return "relationship";
  if (tab === "roles" || tab === "health" || tab === "bestpractice") {
    return "group";
  }
  if (tab === "m") {
    const kind = String(row.kind ?? row.type ?? "").toLowerCase();
    return kind === "table" ? "mtable" : "mexpression";
  }
  if (tab === "unloaded") return "unloaded";
  return itemKind(row, tab) as MenuKind;
}

function canToggleRow(row: AnalysisRow, tab: string): boolean {
  if (row.__has_children) return true;
  if (usageGroups(row).length) return true;
  if (tab === "dax" || tab === "m" || tab === "unloaded") {
    return Boolean(String(row.expression ?? "").trim());
  }
  return false;
}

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
    subtitle?: string;
  } | null>(null);
  const [lineage, setLineage] = useState<{
    kind: AnalysisItemKind;
    table: string;
    name: string;
    view: "graph" | "outline";
    category: string;
  } | null>(null);
  const [definition, setDefinition] = useState<{
    title: string;
    subtitle: string;
    path: string;
    body: Record<string, unknown>;
  } | null>(null);
  const [visualFields, setVisualFields] = useState<{
    title: string;
    fields: AnalysisReportField[];
  } | null>(null);
  const runner = useJobRunner();
  const setView = useAppStore((value) => value.setView);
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

  const ensureReportDetail = async (reportId: string) => {
    if (!result || !reportId) return null;
    const cached = reportDetails[reportId];
    if (cached) return cached;
    if (reportLoading.has(reportId)) return null;
    setReportLoading((current) => new Set(current).add(reportId));
    try {
      const detail = await fetchAnalysisReportDetail({
        dataset_id: result.dataset.id,
        report_id: reportId,
      });
      setReportDetails((current) => ({ ...current, [reportId]: detail }));
      return detail;
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : String(cause));
      return null;
    } finally {
      setReportLoading((current) => {
        const next = new Set(current);
        next.delete(reportId);
        return next;
      });
    }
  };

  const loadReportDetail = async (reportId: string) => {
    await ensureReportDetail(reportId);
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
    const kind = menuKindOf(row, sourceTab);
    if (row.tree_header || kind === "group" || kind === "filter") return;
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

  const menuTarget = menu
    ? {
        kind: menuKindOf(menu.row, menu.tab),
        row: menu.row,
        tab: menu.tab,
        table: itemTable(menu.row, menu.tab),
        name: itemName(menu.row),
        key: rowKey(menu.row, menu.tab),
        canToggle: canToggleRow(menu.row, menu.tab),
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

  const reportContextFor = (row: AnalysisRow) => {
    const key = String(row.__key ?? "");
    let reportId = String(row.report_id ?? row.id ?? "");
    let pageId = "";
    let visualId = "";
    if (key.startsWith("page:")) pageId = key.slice("page:".length);
    if (key.startsWith("visual:")) {
      const parts = key.split(":");
      pageId = parts[1] ?? "";
      visualId = parts[2] ?? "";
    }
    if (!reportId && pageId) {
      const entry = Object.entries(reportDetails).find(([, detail]) =>
        (detail.pages ?? []).some((page) => page.page_id === pageId),
      );
      reportId = entry?.[0] ?? "";
    }
    if (!reportId) {
      const name = String(row.table ?? "");
      const report = (result?.reports ?? []).find(
        (item) => String(item.report_name ?? "") === name,
      );
      reportId = String(report?.report_id ?? "");
    }
    return { reportId, pageId, visualId };
  };

  const showJson = (title: string, value: unknown) => {
    setExpression({
      title,
      text: JSON.stringify(value, null, 2),
      subtitle: "JSON",
    });
  };

  const dependenciesSubmenu = (kind: MenuKind): MenuEntry[] => {
    if (kind === "function") {
      return [
        { action: "item-dependencies:all", label: "View all impacted items", icon: "graph" },
        { action: "item-dependencies:model", label: "View all artifact dependencies", icon: "details" },
        { action: "item-dependencies:visual", label: "View all visual dependencies", icon: "graph" },
        {
          action: "item-dependencies:visual_filters",
          label: "View all visual level filters dependencies",
          icon: "filter",
        },
      ];
    }
    if (kind === "hierarchy") {
      return [
        { action: "item-dependencies:all", label: "View all impacted items", icon: "graph" },
        { action: "item-dependencies:visual", label: "View all visual dependencies", icon: "graph" },
        {
          action: "item-dependencies:visual_filters",
          label: "View all visual level filters dependencies",
          icon: "filter",
        },
      ];
    }
    return LINEAGE_CATEGORIES.map(([category, label]) => ({
      action: `lineage-graph:${category}`,
      label,
      icon: "graph" as const,
    }));
  };

  const modelSubmenu: MenuEntry[] = [
    { action: "model-details", label: "Model details", icon: "details" },
    { action: "model-copy", label: "Copy model name", icon: "copy" },
    { action: "model-rerun", label: "Run analysis again", icon: "refresh" },
    { action: "model-settings", label: "Open settings", icon: "settings" },
  ];

  const mdxSubmenu: MenuEntry[] = [
    { action: "mdx-options:enabled", label: "isAvailableInMdx enabled table", icon: "table" },
    { action: "mdx-options:copy", label: "Copy isAvailableInMdx columns", icon: "copy" },
  ];

  const tableSubmenu: MenuEntry[] = [
    { action: "table-details", label: "Table details", icon: "details" },
    { action: "table-lineage", label: "Table lineage", icon: "graph" },
    { action: "table-show", label: "Show in analysis", icon: "table" },
    { action: "table-copy", label: "Copy table name", icon: "copy" },
  ];

  const tableOptionsSubmenu: MenuEntry[] = [
    { action: "view-m-expression", label: "View M expression", icon: "raw" },
    { action: "view-artifacts", label: "View artifacts", icon: "table" },
    { action: "table-details", label: "Table details", icon: "details" },
    { action: "table-raw-metadata", label: "Table raw data", icon: "raw" },
    {
      action: "mdx-options",
      label: "isAvailableInMdx options",
      icon: "settings",
      children: mdxSubmenu,
    },
    {
      action: "model-options",
      label: "Model options",
      icon: "model",
      children: modelSubmenu,
    },
    {
      action: "table-exports",
      label: "Exports",
      icon: "export",
      children: [
        { action: "table-export-object:full", label: "Full export (.json)", icon: "raw" },
        { action: "table-export-object:simple", label: "Simple export (.json)", icon: "raw" },
        {
          action: "table-export-object:no_dax",
          label: "Simple export without DAX expression (.json)",
          icon: "raw",
        },
        { action: "table-export-uses-xlsx", label: "Export uses to Excel (.xlsx)", icon: "excel" },
      ],
    },
  ];

  const exportsSubmenu = (kind: MenuKind): MenuEntry[] => {
    if (kind === "function" || kind === "hierarchy") {
      return [
        { action: "export-object:full", label: "Full export (.json)", icon: "raw" },
        { action: "export-object:simple", label: "Simple export (.json)", icon: "raw" },
        {
          action: "export-object:no_dax",
          label: "Simple export without DAX expression (.json)",
          icon: "raw",
        },
        { action: "export-uses-xlsx", label: "Export uses to Excel (.xlsx)", icon: "excel" },
      ];
    }
    return [
      {
        action: "export-lineage-svg",
        label: "Lineage graph (SVG)",
        icon: "export",
        disabled: true,
        soon: true,
      },
      {
        action: "export-lineage-png",
        label: "Lineage graph (PNG)",
        icon: "export",
        disabled: true,
        soon: true,
      },
      { action: "export-lineage-csv", label: "Lineage nodes & edges (CSV)", icon: "export" },
      { action: "export-lineage-json", label: "Lineage JSON", icon: "raw" },
      {
        action: "copy-lineage-mermaid",
        label: "Copy as Mermaid",
        icon: "copy",
        disabled: true,
        soon: true,
      },
      { action: "export-dependencies-csv", label: "Dependencies (CSV)", icon: "table" },
    ];
  };

  const buildMenuEntries = (target: NonNullable<typeof menuTarget>): MenuEntry[] => {
    const { kind, row, canToggle } = target;
    const head: MenuEntry[] = [
      {
        id: "expand",
        label: "Expand items below",
        icon: "expand",
        disabled: !canToggle,
      },
      {
        id: "collapse",
        label: "Collapse items below",
        icon: "collapse",
        disabled: !canToggle,
      },
      { id: "copy", label: "Copy text", icon: "copy" },
      { divider: true },
    ];
    if (kind === "report") {
      const link = row.workspace_id && row.report_id
        ? `https://app.powerbi.com/groups/${encodeURIComponent(String(row.workspace_id))}/reports/${encodeURIComponent(String(row.report_id))}`
        : "";
      return [
        ...head,
        { id: "report-info", label: "Report info", icon: "report" },
        { id: "report-definition", label: "Report definition", icon: "raw" },
        { id: "plot-visuals", label: "Plot visuals per type", icon: "visual" },
        {
          id: "report-practices",
          label: "Report best practices (5)",
          icon: "check",
          disabled: true,
          soon: true,
        },
        {
          id: "open-service",
          label: "Open report in Power BI Service",
          icon: "report",
          disabled: !link || String(row.report_source ?? "") === "File",
        },
        { id: "broken-visuals", label: "View broken visuals", icon: "filter" },
      ];
    }
    if (kind === "page") {
      return [...head, { id: "page-definition", label: "Page definition", icon: "raw" }];
    }
    if (kind === "bookmark") {
      return [...head, { id: "bookmark-details", label: "Bookmark details", icon: "bookmark" }];
    }
    if (kind === "visual") {
      return [
        ...head,
        { id: "visual-details", label: "Visual details", icon: "visual" },
        {
          id: "locate-visual",
          label: "Locate visual on page (new)",
          icon: "graph",
          disabled: true,
        },
        { id: "visual-definition", label: "Visual definition", icon: "raw" },
        {
          id: "visual-lineage-graph",
          label: "View column lineage graph",
          icon: "graph",
        },
        { id: "visual-filters", label: "Visual filters", icon: "filter" },
      ];
    }
    if (kind === "mtable") {
      return [
        ...head,
        { id: "view-m-expression", label: "View M expression", icon: "raw" },
        { id: "view-artifacts", label: "View artifacts", icon: "table" },
        { id: "table-details", label: "Table details", icon: "details" },
        { id: "table-raw-metadata", label: "Table raw data", icon: "raw" },
        {
          id: "mdx-options",
          label: "isAvailableInMdx options",
          icon: "settings",
          children: mdxSubmenu,
        },
        { id: "model-options", label: "Model options", icon: "model", children: modelSubmenu },
        {
          id: "table-exports",
          label: "Exports",
          icon: "export",
          children: tableOptionsSubmenu.find((entry) => entry.id === "table-exports")?.children,
        },
      ];
    }
    if (kind === "mexpression" || kind === "unloaded") {
      return [
        ...head,
        { id: "unloaded-details", label: "Unloaded table details", icon: "details" },
        { id: "unloaded-m-expression", label: "View M expression", icon: "raw" },
        { id: "model-options", label: "Model options", icon: "model", children: modelSubmenu },
      ];
    }
    if (kind === "relationship") {
      return [
        { id: "copy", label: "Copy text", icon: "copy" },
        { id: "relationship-details", label: "Relationship details", icon: "details" },
      ];
    }
    if (kind === "table") {
      return [
        ...head,
        { id: "view-m-expression", label: "View M expression", icon: "raw" },
        { id: "view-artifacts", label: "View artifacts", icon: "table" },
        { id: "table-details", label: "Table details", icon: "details" },
        { id: "table-lineage", label: "Table lineage", icon: "graph", primary: true },
        { id: "table-show", label: "Show in analysis", icon: "table" },
        { id: "table-copy", label: "Copy table name", icon: "copy" },
        { id: "table-raw-metadata", label: "Table raw data", icon: "raw" },
        {
          id: "mdx-options",
          label: "isAvailableInMdx options",
          icon: "settings",
          children: mdxSubmenu,
        },
        { id: "model-details", label: "Model details", icon: "model" },
        {
          id: "table-exports",
          label: "Exports",
          icon: "export",
          children: tableOptionsSubmenu.find((entry) => entry.id === "table-exports")?.children,
        },
      ];
    }
    if (kind === "function" || kind === "hierarchy") {
      if (kind === "function") {
        return [
          ...head,
          { id: "dax", label: "View DAX expression", icon: "sigma" },
          { id: "details", label: "User-defined function details", icon: "details" },
          {
            id: "raw-metadata",
            label: "User-defined function raw data",
            icon: "raw",
          },
          {
            id: "dependencies",
            label: "View dependencies",
            icon: "dependencies",
            children: dependenciesSubmenu(kind),
          },
          {
            id: "exports",
            label: "Exports",
            icon: "export",
            children: exportsSubmenu(kind),
          },
        ];
      }
      return [
        ...head,
        { id: "details", label: "Hierarchy details", icon: "details" },
        {
          id: "exports",
          label: "Exports",
          icon: "export",
          children: exportsSubmenu(kind),
        },
        {
          id: "dependencies",
          label: "View dependencies",
          icon: "dependencies",
          children: dependenciesSubmenu(kind),
        },
        {
          id: "table-options",
          label: "Table options",
          icon: "table",
          children: tableOptionsSubmenu,
        },
        { id: "model-details", label: "Model details", icon: "model" },
      ];
    }
    if (kind === "filter" || kind === "group") return [];

    const isMeasure = kind === "measure";
    const showDax =
      isMeasure || (kind === "column" && Boolean(String(row.expression ?? "").trim()));
    return [
      ...head,
      ...(showDax
        ? [{ id: "dax", label: "View DAX expression", icon: "sigma" as const }]
        : []),
      { id: "lineage", label: "View column lineage", icon: "lineage" },
      {
        id: "lineage-graph",
        label: "View column lineage graph",
        icon: "graph",
        primary: true,
      },
      {
        id: "details",
        label: isMeasure ? "Measure details" : "Column details",
        icon: "details",
      },
      {
        id: "raw-metadata",
        label: isMeasure ? "Measure raw data" : "Column raw data",
        icon: "raw",
      },
      { id: "preview", label: "Preview values", icon: "query" },
      {
        id: "dependencies",
        label: "View dependencies",
        icon: "dependencies",
        children: dependenciesSubmenu(kind),
      },
      {
        id: "table-options",
        label: "Table options",
        icon: "table",
        children: tableSubmenu,
      },
      {
        id: "model-options",
        label: "Model options",
        icon: "model",
        children: modelSubmenu,
      },
      {
        id: "exports",
        label: "Exports",
        icon: "export",
        children: exportsSubmenu(kind),
      },
    ];
  };

  const menuEntries = menuTarget ? buildMenuEntries(menuTarget) : [];

  const reloadModels = async () => {
    if (!workspaceId) {
      toast("Choose a workspace first");
      return;
    }
    await datasets.refetch();
    toast("Semantic model list reloaded");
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

  const runMenuAction = async (action: string) => {
    const target = menuTarget;
    setMenu(null);
    if (!target || !result) return;
    const { kind, row, table, name, key } = target;
    const tableName =
      kind === "table" || kind === "mtable"
        ? name
        : String(row.table ?? table ?? name);
    const label =
      kind === "table" || kind === "mtable"
        ? name
        : ["column", "measure", "function", "hierarchy"].includes(kind)
          ? itemLabel(kind as AnalysisItemKind, table, name)
          : String(row.report_name ?? row.label ?? row.name ?? name);

    const openDetailsFor = (
      detailKind: AnalysisItemKind,
      detailTable: string,
      detailName: string,
      initialTab: "properties" | "usage" | "dependencies" | "raw",
    ) => {
      setDetail({
        kind: detailKind,
        table: detailTable,
        name: detailName,
        initialTab,
      });
    };

    try {
      if (action === "expand" || action === "collapse") {
        const reportId = key.startsWith("report:") ? key.slice("report:".length) : "";
        setExpanded((current) => {
          const next = new Set(current);
          if (action === "expand") next.add(key);
          else next.delete(key);
          return next;
        });
        if (action === "expand" && reportId) void loadReportDetail(reportId);
        return;
      }
      if (action === "copy" || action === "table-copy") {
        await copyValue(
          action === "table-copy" ? tableName : label,
          action === "table-copy" ? "Table name copied" : "Name copied",
        );
        return;
      }
      if (action === "dax") {
        setExpression({
          title: itemLabel(kind as AnalysisItemKind, table, name),
          text: String(row.expression ?? ""),
        });
        return;
      }
      if (action === "preview" && (kind === "column" || kind === "measure")) {
        setPreview({ kind, table, name });
        return;
      }
      if (action === "lineage" || action === "lineage-graph" || action.startsWith("lineage-graph:")) {
        const category = action.startsWith("lineage-graph:")
          ? action.slice("lineage-graph:".length)
          : "all";
        setLineage({
          kind: kind === "table" ? "table" : (kind as AnalysisItemKind),
          table,
          name,
          view: action === "lineage" ? "outline" : "graph",
          category,
        });
        return;
      }
      if (action === "table-lineage") {
        setLineage({
          kind: "table",
          table: tableName,
          name: tableName,
          view: "graph",
          category: "all",
        });
        return;
      }
      if (action === "table-details") {
        openDetailsFor("table", tableName, tableName, "properties");
        return;
      }
      if (action === "details") {
        openDetailsFor(
          kind === "table" || kind === "mtable" ? "table" : (kind as AnalysisItemKind),
          tableName,
          name,
          "properties",
        );
        return;
      }
      if (action === "table-raw-metadata") {
        openDetailsFor("table", tableName, tableName, "raw");
        return;
      }
      if (action === "raw-metadata") {
        openDetailsFor(
          kind === "table" || kind === "mtable" ? "table" : (kind as AnalysisItemKind),
          tableName,
          name,
          "raw",
        );
        return;
      }
      if (action === "view-artifacts") {
        openDetailsFor("table", tableName, tableName, "usage");
        return;
      }
      if (action.startsWith("item-dependencies:")) {
        openDetailsFor(
          kind as AnalysisItemKind,
          tableName,
          name,
          "dependencies",
        );
        return;
      }
      if (action === "view-m-expression") {
        const expression = mExpressionFor(tableName);
        if (!expression) toast("No M expression found for this table");
        else setExpression({ title: `${tableName} · M query`, text: expression });
        return;
      }
      if (action === "unloaded-m-expression") {
        const expression = String(row.expression ?? "");
        if (!expression) toast("No M expression found for this item");
        else setExpression({ title: `${name} · M query`, text: expression });
        return;
      }
      if (action === "table-show") {
        setTab("all");
        setQuery(tableName);
        setExpanded(new Set());
        return;
      }
      if (action === "model-copy") {
        await copyValue(String(result.dataset.name ?? ""), "Model name copied");
        return;
      }
      if (action === "model-settings") {
        setView("settings");
        return;
      }
      if (action === "model-rerun") {
        void run();
        return;
      }
      if (action === "model-details") {
        setDefinition({
          title: "Model details (TMSL)",
          subtitle: String(result.dataset.name ?? ""),
          path: "/api/analysis/tmsl",
          body: { dataset_id: result.dataset.id },
        });
        return;
      }
      if (action === "mdx-options:enabled" || action === "mdx-options:copy") {
        const rows = (result.columns ?? []).filter(
          (column) =>
            String(column.table ?? "") === tableName &&
            Boolean(column.is_available_in_mdx),
        );
        if (action === "mdx-options:copy") {
          await copyValue(
            rows.map((column) => String(column.name ?? "")).join(", "),
            "isAvailableInMdx columns copied",
          );
        } else {
          showJson(
            `${tableName} · isAvailableInMdx`,
            rows.map((column) => ({
              name: column.name,
              is_available_in_mdx: column.is_available_in_mdx,
            })),
          );
        }
        return;
      }
      if (action === "report-info" || action === "relationship-details" || action === "unloaded-details") {
        showJson(action === "report-info" ? "Report info" : action === "relationship-details" ? "Relationship details" : "Unloaded table details", row);
        return;
      }
      if (action === "bookmark-details") {
        showJson(`Bookmark · ${name}`, row);
        return;
      }
      if (action === "visual-details") {
        showJson(`Visual · ${name}`, row);
        return;
      }
      if (action === "open-service") {
        const link = `https://app.powerbi.com/groups/${encodeURIComponent(String(row.workspace_id ?? ""))}/reports/${encodeURIComponent(String(row.report_id ?? ""))}`;
        window.open(link, "_blank", "noopener,noreferrer");
        return;
      }
      if (
        action === "report-definition" ||
        action === "page-definition" ||
        action === "visual-definition"
      ) {
        const context = reportContextFor(row);
        if (!context.reportId) {
          toast("Report definition is not available for this row");
          return;
        }
        const scope =
          action === "page-definition"
            ? "page"
            : action === "visual-definition"
              ? "visual"
              : "report";
        setDefinition({
          title:
            scope === "page"
              ? `Page definition · ${name}`
              : scope === "visual"
                ? `Visual definition · ${name}`
                : `Report definition · ${name}`,
          subtitle: String(result.dataset.name ?? ""),
          path: "/api/analysis/report-definition",
          body: {
            dataset_id: result.dataset.id,
            report_id: context.reportId,
            scope,
            page_id: context.pageId,
            visual_id: context.visualId,
          },
        });
        return;
      }
      if (action === "broken-visuals" || action === "plot-visuals" || action === "visual-filters") {
        const context = reportContextFor(row);
        const detail = context.reportId ? await ensureReportDetail(context.reportId) : null;
        if (!detail) {
          toast("Report details could not be loaded");
          return;
        }
        if (action === "broken-visuals") {
          showJson("Broken visuals", detail.unresolved ?? []);
          return;
        }
        if (action === "visual-filters") {
          const page = (detail.pages ?? []).find((item) => item.page_id === context.pageId);
          const visual = (page?.visuals ?? []).find(
            (item) => item.visual_id === context.visualId,
          );
          showJson(`Visual filters · ${name}`, visual?.filters ?? []);
          return;
        }
        const counts = new Map<string, number>();
        for (const page of detail.pages ?? []) {
          for (const visual of page.visuals ?? []) {
            const type = String(visual.visual_type ?? "unknown");
            counts.set(type, (counts.get(type) ?? 0) + 1);
          }
        }
        showJson(
          "Visuals per type",
          [...counts.entries()]
            .sort((left, right) => right[1] - left[1])
            .map(([type, count]) => ({ type, count })),
        );
        return;
      }
      if (action === "visual-lineage-graph") {
        const context = reportContextFor(row);
        const detail = context.reportId ? await ensureReportDetail(context.reportId) : null;
        const page = (detail?.pages ?? []).find(
          (item) => item.page_id === context.pageId,
        );
        const visual = (page?.visuals ?? []).find(
          (item) => item.visual_id === context.visualId,
        );
        const fields = visual?.fields ?? [];
        if (!fields.length) {
          toast("This visual has no mapped fields");
          return;
        }
        if (fields.length === 1) {
          const field = fields[0];
          setLineage({
            kind: String(field.kind ?? "").toLowerCase() === "measure" ? "measure" : "column",
            table: field.table,
            name: field.field,
            view: "graph",
            category: "all",
          });
          return;
        }
        setVisualFields({ title: `Field lineage · ${name}`, fields });
        return;
      }
      if (action.startsWith("export-object:")) {
        const mode = action.slice("export-object:".length);
        const data = await exportAnalysisObject({
          dataset_id: result.dataset.id,
          kind,
          table: kind === "table" ? name : tableName,
          name,
          mode,
        });
        toast(`Exported: ${data.path}`);
        return;
      }
      if (action === "table-export-uses-xlsx" || action === "export-uses-xlsx") {
        const isTable = action === "table-export-uses-xlsx" || kind === "table";
        const data = await exportAnalysisUses({
          dataset_id: result.dataset.id,
          kind: isTable ? "table" : kind,
          table: tableName,
          name: isTable ? tableName : name,
        });
        toast(`Exported: ${data.path}`);
        return;
      }
      if (action.startsWith("table-export-object:")) {
        const mode = action.slice("table-export-object:".length);
        const data = await exportAnalysisObject({
          dataset_id: result.dataset.id,
          kind: "table",
          table: tableName,
          name: tableName,
          mode,
        });
        toast(`Exported: ${data.path}`);
        return;
      }
      if (action === "export-lineage-csv" || action === "export-lineage-json") {
        const data = await exportAnalysisLineage({
          dataset_id: result.dataset.id,
          kind,
          table: kind === "table" ? name : tableName,
          name,
          direction: "both",
          category: "all",
          format: action === "export-lineage-csv" ? "csv" : "json",
        });
        toast(
          data.paths.length
            ? `Exported: ${data.paths.join(", ")}`
            : "Export finished",
        );
        return;
      }
      if (action === "export-dependencies-csv") {
        const data = await exportAnalysisDependencies({
          dataset_id: result.dataset.id,
          kind,
          table: kind === "table" ? name : tableName,
          name,
        });
        toast(`Exported: ${data.path}`);
        return;
      }
      toast(`Action is not available: ${action}`);
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  const totals = result?.totals;

  return (
    <section className={s("view analysis-view")}>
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
            <div className={s("source-grid")} data-testid="source-filters">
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
              <label className={s("field")}>
                <span>Semantic model</span>
                <span className={s("row-inline")}>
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
                  <button
                    className={s("button small")}
                    type="button"
                    onClick={() => void reloadModels()}
                    disabled={!workspaceId || datasets.isFetching}
                  >
                    Reload
                  </button>
                </span>
              </label>
            </div>
            <div className={s("check-row")}>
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
            {!includeReports ? (
              <p className={s("helper")}>
                Only applies when report usage is included.
              </p>
            ) : null}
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
                  : "No visual or measure references"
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
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={meta.placeholder}
                  />
                  <Search size={14} aria-hidden="true" />
                </span>
              </label>
              <label className={s("field result-type")}>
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
              <div className={s("tool-actions")}>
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
                  ? `Updated ${formatDateTime(result.analyzed_at)}.`
                  : "Not analyzed yet"}
              </span>
              <span>Read-only mode · no changes to the model</span>
            </div>
          </article>
        </div>
      ) : null}

      {menu && menuTarget ? (
        <AnalysisContextMenu
          x={menu.x}
          y={menu.y}
          entries={menuEntries}
          onClose={() => setMenu(null)}
          onAction={(action) => void runMenuAction(action)}
        />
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
            key={`${lineage.kind}:${lineage.table}:${lineage.name}:${lineage.view}:${lineage.category}`}
            datasetId={result.dataset.id}
            kind={lineage.kind}
            table={lineage.table}
            name={lineage.name}
            initialView={lineage.view}
            initialCategory={lineage.category}
            onClose={() => setLineage(null)}
          />
        </Suspense>
      ) : null}

      {expression ? (
        <Modal
          title={expression.title}
          subtitle={expression.subtitle ?? "Expression"}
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

      {visualFields ? (
        <Modal
          title={visualFields.title}
          subtitle="Choose a field to view its lineage"
          onClose={() => setVisualFields(null)}
          wide
        >
          <div className={s("card-actions")}>
            {visualFields.fields.map((field) => (
              <button
                key={`${field.table}:${field.field}:${field.kind}`}
                className={s("button small")}
                type="button"
                onClick={() => {
                  setLineage({
                    kind:
                      String(field.kind ?? "").toLowerCase() === "measure"
                        ? "measure"
                        : "column",
                    table: field.table,
                    name: field.field,
                    view: "graph",
                    category: "all",
                  });
                  setVisualFields(null);
                }}
              >
                {field.table}[{field.field}]
              </button>
            ))}
          </div>
        </Modal>
      ) : null}

      {definition ? (
        <AnalysisJsonDialog
          title={definition.title}
          subtitle={definition.subtitle}
          path={definition.path}
          body={definition.body}
          onClose={() => setDefinition(null)}
        />
      ) : null}
    </section>
  );
}
