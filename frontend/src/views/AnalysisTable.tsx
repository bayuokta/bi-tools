import { s } from "../styles/classes";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  BarChart3,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Circle,
  Columns2,
  Copy,
  FileText,
  Filter,
  GitCompare,
  ListTree,
  MoreVertical,
  PanelTop,
  Sigma,
  Table2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";

import type { AnalysisRow } from "../api/types";
import { Tooltip } from "../components/Tooltip";
import { rowKey, usageGroups } from "./analysis-utils";

interface Column {
  key: string;
  label: string;
  num?: boolean;
  width?: string;
  hint?: string;
}

interface DisplayItem {
  kind: "item";
  key: string;
  row: AnalysisRow;
}

interface DisplayGroup {
  kind: "group";
  key: string;
  row: AnalysisRow;
}

interface DisplayCode {
  kind: "code";
  key: string;
  code: string;
  language: "dax" | "m";
}

type DisplayRow = DisplayItem | DisplayGroup | DisplayCode;

function rowExpression(row: AnalysisRow, tab: string): string {
  if (tab !== "dax" && tab !== "m" && tab !== "unloaded") return "";
  const expression = row.expression;
  return typeof expression === "string" ? expression : "";
}

function rowHasDetails(row: AnalysisRow, tab: string): boolean {
  return (
    Boolean(row.__has_children) ||
    usageGroups(row).length > 0 ||
    Boolean(rowExpression(row, tab))
  );
}

function sizeText(value: unknown): string {
  const bytes = Number(value);
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function valueText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return new Intl.NumberFormat("en-US").format(value);
  if (Array.isArray(value)) return value.map(valueText).join(", ");
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.label === "string") return record.label;
    if (typeof record.name === "string") return record.name;
    return JSON.stringify(value).slice(0, 120);
  }
  return String(value);
}

function typeLabel(row: AnalysisRow, tab: string): string {
  if (tab === "tables") return String(row.type_label ?? "Table");
  const raw = String(row.type ?? "").toLowerCase();
  if (raw.includes("measure")) return "Measure";
  if (raw.includes("hierarchy")) return "Hierarchy";
  if (raw.includes("function")) return "User-defined function";
  if (raw.includes("calculated")) return "Calculated Column";
  if (raw.includes("field parameter")) return "Field parameter";
  if (raw.includes("column") || raw === "data") return "Column";
  return String(row.type ?? "-");
}

function statusClass(status: unknown): string {
  const value = String(status ?? "").toLowerCase();
  if (value === "unused" || value === "inactive") return "is-unused";
  if (value === "needs review" || value === "warning" || value === "used by unused") {
    return "is-review";
  }
  if (value === "must keep") return "is-accent";
  if (value === "used" || value === "active") return "is-used";
  if (value === "critical") return "is-critical";
  if (value === "info") return "is-info";
  return "";
}

function rowClass(row: AnalysisRow, tab: string): string {
  const value = String(row.status ?? row.status_label ?? "").toLowerCase();
  if (value === "unused") return "is-unused";
  if (
    tab === "relationships" &&
    (value === "used by unused" || value === "needs review")
  ) {
    return "is-review";
  }
  return "";
}

function typeIcon(row: AnalysisRow, tab: string) {
  const label = typeLabel(row, tab).toLowerCase();
  if (label.includes("measure")) return <Sigma size={13} />;
  if (label.includes("hierarchy")) return <ListTree size={13} />;
  if (label.includes("relationship")) return <GitCompare size={13} />;
  if (label.includes("report")) return <FileText size={13} />;
  if (label.includes("page")) return <PanelTop size={13} />;
  if (label.includes("visual")) return <BarChart3 size={13} />;
  if (label.includes("filter")) return <Filter size={13} />;
  if (label.includes("bookmark")) return <Bookmark size={13} />;
  if (label.includes("table")) return <Table2 size={13} />;
  if (label.includes("column") || label === "column") return <Columns2 size={13} />;
  return <Circle size={11} />;
}

function statusChip(value: unknown) {
  const text = valueText(value);
  return (
    <span className={s(`status-chip ${statusClass(value)}`)}>
      <span className={s("status-dot")} />
      {text}
    </span>
  );
}

function UsageGroups({ row }: { row: AnalysisRow }) {
  const groups = usageGroups(row);
  if (!groups.length) return null;
  return (
    <div className={s("usage-groups")}>
      {groups.map((group) => (
        <section className={s("usage-group")} key={group.label}>
          <h4>
            {group.label} <span className={s("tab-count")}>{group.count}</span>
          </h4>
          <table className={s("mini-table")}>
            <thead>
              <tr>
                {group.columns.map((column) => (
                  <th key={column.index}>{column.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {group.rows.map((child, childIndex) => (
                <tr key={childIndex}>
                  {group.columns.map((column) => (
                    <td
                      key={column.index}
                      title={child.cells?.[String(column.index)] ?? child.name ?? ""}
                    >
                      {column.index === 0
                        ? child.cells?.["0"] ?? child.name ?? "-"
                        : child.cells?.[String(column.index)] ?? "-"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

export function AnalysisTable({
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
  const isTree = tab === "report";
  const [sorting, setSorting] = useState<SortingState>(() => {
    if (isTree) return [];
    const key = columns.some((column) => column.key === "size") ? "size" : columns[0]?.key;
    return key ? [{ id: key, desc: true }] : [];
  });
  const firstKey = columns[0]?.key ?? "name";

  const columnDefs = useMemo<ColumnDef<AnalysisRow>[]>(() => {
    return columns.map((column) => ({
      id: column.key,
      accessorFn: (row) =>
        column.key === "size" && row.size_bytes !== undefined
          ? Number(row.size_bytes)
          : row[column.key],
      header: column.label,
      cell: (info) => {
        const row = info.row.original;
        if (column.key === firstKey) {
          const hasDetails = rowHasDetails(row, tab);
          const key = rowKey(row, tab);
          const isOpen = expanded.has(key);
          const indent = Number(row.level ?? 0);
          return (
            <span
              className={s("row-name")}
              style={indent ? { paddingLeft: `${indent * 16}px` } : undefined}
            >
              {hasDetails ? (
                <button
                  className={s("row-toggle")}
                  data-testid="row-toggle"
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={isOpen ? "Collapse row" : "Expand row"}
                  onClick={() => onToggle(key)}
                >
                  {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
              ) : (
                <span className={s("row-toggle-spacer")} />
              )}
              <span className={s("row-icon")}>{typeIcon(row, tab)}</span>
              <button
                className={s("row-name-button")}
                data-testid="row-name"
                type="button"
                title={valueText(row[column.key])}
                onClick={() => onOpen(row, tab)}
                disabled={!interactive || Boolean(row.tree_header)}
              >
                {valueText(row[column.key])}
              </button>
              <button
                className={s("row-menu-button")}
                data-testid="row-menu"
                type="button"
                aria-label="Row actions"
                title="Row actions"
                onClick={(event) => onMenu(event, row, tab)}
              >
                <MoreVertical size={12} />
              </button>
            </span>
          );
        }
        if (row.tree_header && column.key !== firstKey) {
          return "";
        }
        if (column.key === "type" || column.key === "type_label") {
          return typeLabel(row, tab);
        }
        if (column.key === "status" || column.key === "status_label") {
          return statusChip(info.getValue());
        }
        if (column.key === "severity") {
          return tab === "health"
            ? statusChip(info.getValue())
            : valueText(info.getValue());
        }
        if (column.key === "is_active") {
          return statusChip(row.is_active ? "Active" : "Inactive");
        }
        if (column.key === "from_column" || column.key === "to_column") {
          const side = column.key === "from_column" ? "from" : "to";
          const table = valueText(row[`${side}_table`]);
          const name = valueText(row[column.key]);
          return (
            <span className={s("mono-trunc")} title={`${table}[${name}]`}>
              {table}[{name}]
            </span>
          );
        }
        if (column.key === "source") {
          return valueText(info.getValue() || "Model");
        }
        if (column.key === "has_error") {
          const value = info.getValue();
          if (value === null || value === undefined) return "N/A";
          if (typeof value === "boolean") return value ? "Yes" : "No";
          return valueText(value);
        }
        if (column.key === "size") {
          return valueText(row.size);
        }
        if (column.key === "size_bytes") {
          return sizeText(info.getValue());
        }
        return valueText(info.getValue());
      },
      sortingFn: column.num ? "basic" : "alphanumeric",
    }));
  }, [columns, expanded, firstKey, interactive, onMenu, onOpen, onToggle, tab]);

  const table = useReactTable({
    data: rows,
    columns: columnDefs,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (row) => rowKey(row, tab),
  });

  const tableRows = table.getRowModel().rows;
  const displayRows = useMemo<DisplayRow[]>(() => {
    const output: DisplayRow[] = [];
    for (const row of tableRows) {
      output.push({ kind: "item", key: row.id, row: row.original });
      if (!expanded.has(row.id)) continue;
      if (usageGroups(row.original).length) {
        output.push({ kind: "group", key: `${row.id}:groups`, row: row.original });
      }
      const expression = rowExpression(row.original, tab);
      if (expression) {
        output.push({
          kind: "code",
          key: `${row.id}:code`,
          code: expression,
          language: tab === "dax" ? "dax" : "m",
        });
      }
    }
    return output;
  }, [expanded, tableRows, tab]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: displayRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const item = displayRows[index];
      if (item?.kind === "group") return 190;
      if (item?.kind === "code") return 180;
      return 36;
    },
    overscan: 12,
    initialRect: { width: 1200, height: 430 },
  });
  const virtualItems = virtualizer.getVirtualItems();
  const fallback =
    virtualItems.length === 0 && displayRows.length > 0
      ? displayRows.slice(0, 60).map((_, index) => ({
          index,
          start: 0,
          size: 33,
          end: 33,
          key: index,
          lane: 0,
        }))
      : null;
  const rendered = fallback ?? virtualItems;
  const paddingTop = fallback || !rendered.length ? 0 : rendered[0].start;
  const last = fallback ? null : rendered[rendered.length - 1] ?? null;
  const paddingBottom = last
    ? virtualizer.getTotalSize() - last.end
    : 0;

  return (
    <div className={s("analysis-table-scroll")} ref={scrollRef} data-testid="analysis-table-scroll">
      <table className={s("mini-table analysis-table")} data-testid="analysis-table">
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} style={column.width ? { width: column.width } : undefined} />
          ))}
        </colgroup>
        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                const config = columns.find((item) => item.key === header.column.id);
                const sorted = isTree ? false : header.column.getIsSorted();
                return (
                  <th
                    key={header.id}
                    className={s(config?.num ? "num" : "")}
                    onClick={
                      isTree ? undefined : header.column.getToggleSortingHandler()
                    }
                  >
                    <span className={s("th-label")}>
                      {config?.hint ? (
                        <Tooltip label={config.hint}>
                          <span>{flexRender(header.column.columnDef.header, header.getContext())}</span>
                        </Tooltip>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                      {sorted ? (
                        <span className={s("sort-mark")}>{sorted === "asc" ? "▲" : "▼"}</span>
                      ) : null}
                    </span>
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {paddingTop > 0 ? (
            <tr aria-hidden="true">
              <td colSpan={columns.length} style={{ height: paddingTop, padding: 0 }} />
            </tr>
          ) : null}
          {rendered.map((virtualRow) => {
            const item = displayRows[virtualRow.index];
            if (!item) return null;
            if (item.kind === "group") {
              return (
                <tr
                  key={item.key}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  className={s("analysis-expand-row")}
                >
                  <td colSpan={columns.length}>
                    <UsageGroups row={item.row} />
                  </td>
                </tr>
              );
            }
            if (item.kind === "code") {
              return (
                <tr
                  key={item.key}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  className={s("analysis-expand-row")}
                >
                  <td colSpan={columns.length}>
                    <div className={s(`code-cell analysis-code language-${item.language}`)}>
                      <pre>
                        <code>{item.code}</code>
                      </pre>
                      <button
                        className={s("copy-code")}
                        type="button"
                        title="Copy expression"
                        onClick={() => {
                          void navigator.clipboard?.writeText(item.code);
                        }}
                      >
                        <Copy size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            }
            const tableRow = table.getRowModel().rowsById[item.key];
            if (!tableRow) return null;
            return (
              <tr
                key={item.key}
                data-index={virtualRow.index}
                ref={virtualizer.measureElement}
                className={s(
                  rowClass(tableRow.original, tab),
                  tableRow.original.tree_header ? "is-tree-header" : "",
                  tableRow.original.is_broken ? "is-broken" : "",
                )}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onMenu(event, tableRow.original, tab);
                }}
              >
                {tableRow.getVisibleCells().map((cell) => {
                  const config = columns.find((column) => column.key === cell.column.id);
                  return (
                    <td
                      key={cell.id}
                      className={s(
                        config?.num ? "num" : "",
                        config?.key === firstKey ? "name-cell" : "",
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  );
                })}
              </tr>
            );
          })}
          {paddingBottom > 0 ? (
            <tr aria-hidden="true">
              <td
                colSpan={columns.length}
                style={{ height: paddingBottom, padding: 0 }}
              />
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
