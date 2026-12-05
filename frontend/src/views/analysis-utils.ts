import type {
  AnalysisItemKind,
  AnalysisRow,
} from "../api/types";

export function rowText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return new Intl.NumberFormat("en-US").format(value);
  if (Array.isArray(value)) {
    if (value.length > 4) return `${value.length} item(s)`;
    return value.map((item) => rowText(item)).join(", ");
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.label === "string") return record.label;
    if (typeof record.name === "string") return record.name;
    return JSON.stringify(value).slice(0, 120);
  }
  return String(value);
}

export function itemKind(row: AnalysisRow, tab: string): AnalysisItemKind {
  if (tab === "tables") return "table";
  const type = String(row.type ?? "").toLowerCase();
  if (type.includes("measure")) return "measure";
  if (type.includes("hierarchy")) return "hierarchy";
  if (type.includes("function")) return "function";
  return "column";
}

export function itemTable(row: AnalysisRow, tab: string): string {
  if (tab === "tables") return String(row.name ?? "");
  return String(row.table ?? "");
}

export function itemName(row: AnalysisRow): string {
  return String(row.name ?? "");
}

export function itemKey(row: AnalysisRow, tab: string, index: number): string {
  const table = itemTable(row, tab);
  const name = itemName(row);
  return `${tab}:${String(row.type ?? "")}:${table}:${name}:${index}`;
}

export function rowKey(row: AnalysisRow, tab: string): string {
  return `${tab}:${String(row.type ?? "")}:${itemTable(row, tab)}:${itemName(row)}:${String(row.status ?? "")}`;
}

export function itemLabel(kind: AnalysisItemKind, table: string, name: string): string {
  if (kind === "table") return name;
  if (kind === "function") return `${name}()`;
  return table ? `${table}[${name}]` : name;
}

export function statusTone(status: unknown): string {
  const text = String(status ?? "").toLowerCase();
  if (text === "unused") return "tone-warn";
  if (text === "must keep" || text === "used") return "tone-ok";
  if (text === "needs review") return "tone-warn";
  return "";
}

interface UsageColumn {
  index: number;
  label: string;
}

interface UsageChild {
  name?: string;
  icon?: string;
  cells?: Record<string, string>;
}

export interface UsageGroup {
  label: string;
  icon?: string;
  count: number;
  columns: UsageColumn[];
  rows: UsageChild[];
}

export function usageGroups(row: AnalysisRow): UsageGroup[] {
  const children = row.children;
  if (!Array.isArray(children)) return [];
  return children.filter(
    (group): group is UsageGroup =>
      Boolean(group) &&
      typeof group === "object" &&
      Array.isArray((group as UsageGroup).rows) &&
      Array.isArray((group as UsageGroup).columns),
  );
}

export function dependencyRows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is Record<string, unknown> => Boolean(row) && typeof row === "object",
  );
}
