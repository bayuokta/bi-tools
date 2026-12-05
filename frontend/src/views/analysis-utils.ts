import type {
  AnalysisItemKind,
  AnalysisResult,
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
  const explicit = String(row.kind ?? "").toLowerCase();
  if (explicit === "table") return "table";
  if (explicit === "measure") return "measure";
  if (explicit === "function") return "function";
  if (explicit === "column") return "column";
  const type = String(row.type ?? "").toLowerCase();
  if (type.includes("measure")) return "measure";
  if (type.includes("hierarchy")) return "hierarchy";
  if (type.includes("function")) return "function";
  return "column";
}

export function itemTable(row: AnalysisRow, tab: string): string {
  if (tab === "tables") return String(row.name ?? "");
  if (tab === "report") return String(row.workspace_name ?? row.report_name ?? "");
  return String(row.table ?? "");
}

export function itemName(row: AnalysisRow): string {
  return String(row.name ?? row.report_name ?? row.label ?? row.object ?? "");
}

export function itemKey(row: AnalysisRow, tab: string, index: number): string {
  const table = itemTable(row, tab);
  const name = itemName(row);
  return `${tab}:${String(row.type ?? "")}:${table}:${name}:${index}`;
}

export function rowKey(row: AnalysisRow, tab: string): string {
  if (typeof row.__key === "string" && row.__key) return `${tab}:${row.__key}`;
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

export function daxRows(result: AnalysisResult): AnalysisRow[] {  const source = result.dataset?.name ?? "";
  const rows: AnalysisRow[] = [];

  for (const fn of result.functions) {
    rows.push({
      ...fn,
      __key: `function:${String(fn.name ?? "")}`,
      kind: "function",
      type: "User-defined function",
      table: "",
      has_error: null,
      violations: 0,
      source,
      source_type: "Semantic model",
    });
  }

  for (const measure of result.measures) {
    rows.push({
      ...measure,
      __key: `measure:${String(measure.table ?? "")}:${String(measure.name ?? "")}`,
      kind: "measure",
      type: "Measure",
      violations: 0,
      source,
      source_type: "Semantic model",
    });
  }

  for (const column of result.columns) {
    if (!column.is_calculated) continue;
    rows.push({
      ...column,
      __key: `column:${String(column.table ?? "")}:${String(column.name ?? "")}`,
      kind: "column",
      type: "Calculated Column",
      violations: 0,
      source,
      source_type: "Semantic model",
    });
  }

  for (const table of result.tables) {
    if (!table.is_calculated_table || table.is_calculation_group) continue;
    rows.push({
      ...table,
      __key: `table:${String(table.name ?? "")}`,
      kind: "table",
      type: table.is_field_parameter ? "Field param. table" : "Calculated Table",
      table: "",
      has_error: null,
      violations: 0,
      source,
      source_type: "Semantic model",
    });
  }

  return rows;
}
function roleGroup(
  label: string,
  columns: string[],
  rows: Array<Record<string, unknown>>,
  cells: (row: Record<string, unknown>) => Record<string, string>,
): UsageGroup | null {
  if (!rows.length) return null;
  return {
    label,
    count: rows.length,
    columns: columns.map((column, index) => ({ index, label: column })),
    rows: rows.map((row) => ({ name: String(row.name ?? ""), cells: cells(row) })),
  };
}

export function roleRows(result: AnalysisResult): AnalysisRow[] {
  return result.roles.map((role) => {
    const members = Array.isArray(role.members)
      ? (role.members as Record<string, unknown>[])
      : [];
    const permissions = Array.isArray(role.permissions)
      ? (role.permissions as Record<string, unknown>[])
      : [];
    const name = String(role.name ?? "");
    const groups = [
      roleGroup(
        "Members",
        ["Name", "Member type", "Provider", "Member ID", "Modified"],
        members,
        (member) => ({
          0: String(member.name ?? ""),
          1: String(member.member_type ?? ""),
          2: String(member.provider ?? ""),
          3: String(member.member_id ?? ""),
          4: String(member.modified ?? ""),
        }),
      ),
      roleGroup(
        "Table permissions",
        ["Table", "OLS", "Filter expression"],
        permissions,
        (permission) => ({
          0: String(permission.table ?? ""),
          1: permission.has_ols ? "OLS" : "",
          2: String(permission.expression ?? ""),
        }),
      ),
    ].filter((group): group is UsageGroup => group !== null);

    return {
      ...role,
      __key: `role:${String(role.id ?? name)}`,
      name,
      type: "Role",
      table: "Model",
      source: "RLS",
      data_type: "—",
      size: "—",
      status: members.length || permissions.length ? "Active" : "No members",
      uses: members.length,
      format_string: "—",
      has_error: "—",
      display_folder: String(role.model_permission ?? "—"),
      children: groups,
    };
  });
}
