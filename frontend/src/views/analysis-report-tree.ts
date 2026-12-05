import type {
  AnalysisReportDetail,
  AnalysisReportField,
  AnalysisReportFilter,
  AnalysisReportPage,
  AnalysisReportVisual,
  AnalysisResult,
  AnalysisRow,
} from "../api/types";

function row(
  key: string,
  name: string,
  type: string,
  level: number,
  extra: Record<string, unknown> = {},
): AnalysisRow {
  return {
    __key: key,
    name,
    report_name: name,
    type,
    report_type: type,
    level,
    ...extra,
  };
}

function fieldLabel(field: AnalysisReportField): string {
  return `${field.table}[${field.field}]`;
}

function fieldsGroup(
  key: string,
  fields: AnalysisReportField[],
  level: number,
): AnalysisRow[] {
  if (!fields.length) return [];
  const rows: AnalysisRow[] = [
    row(key, `Fields (${fields.length})`, "Group", level, {
      tree_header: true,
    }),
  ];
  for (const field of fields) {
    rows.push(
      row(`${key}:${field.table}:${field.field}`, fieldLabel(field), field.kind, level + 1, {
        table: field.table,
      }),
    );
  }
  return rows;
}

function filterRows(
  key: string,
  filters: AnalysisReportFilter[],
  level: number,
): AnalysisRow[] {
  if (!filters.length) return [];
  const rows: AnalysisRow[] = [
    row(key, `Filters (${filters.length})`, "Group", level, {
      tree_header: true,
    }),
  ];
  for (const filter of filters) {
    const fields = filter.fields ?? filter.columns ?? [];
    rows.push(
      row(`${key}:${filter.name}`, filter.name, "Filter", level + 1, {
        detail: filter.detail ?? filter.type,
        field_count: fields.length,
      }),
    );
  }
  return rows;
}

function visualRows(
  page: AnalysisReportPage,
  expanded: Set<string>,
  baseLevel: number,
): AnalysisRow[] {
  const visuals = page.visuals ?? [];
  if (!visuals.length) return [];

  const byId = new Map(visuals.map((visual) => [visual.visual_id, visual]));
  const children = new Map<string, AnalysisReportVisual[]>();
  const roots: AnalysisReportVisual[] = [];
  for (const visual of visuals) {
    if (visual.parent_id && byId.has(visual.parent_id)) {
      const list = children.get(visual.parent_id) ?? [];
      list.push(visual);
      children.set(visual.parent_id, list);
    } else {
      roots.push(visual);
    }
  }

  const rows: AnalysisRow[] = [];
  const walk = (visual: AnalysisReportVisual, level: number) => {
    const key = `visual:${page.page_id}:${visual.visual_id}`;
    const nested = children.get(visual.visual_id) ?? [];
    const filters = visual.filters ?? [];
    const fields = visual.fields ?? [];
    const open = expanded.has(`report:${key}`);
    rows.push(
      row(
        key,
        visual.visual_title ||
          `(untitled) ${visual.visual_type} ${visual.visual_id.slice(0, 8)}`,
        visual.visual_type,
        level,
        {
          __has_children: nested.length > 0 || filters.length > 0 || fields.length > 0,
          is_hidden: visual.is_hidden,
          is_broken: visual.is_broken,
          broken_visuals: visual.is_broken ? 1 : 0,
          field_count: fields.length,
          table: page.page_name,
        },
      ),
    );
    if (!open) return;
    for (const child of nested) walk(child, level + 1);
    rows.push(...filterRows(`${key}:filters`, filters, level + 1));
    rows.push(...fieldsGroup(`${key}:fields`, fields, level + 1));
  };

  const groupKey = `visuals:${page.page_id}`;
  rows.push(
    row(groupKey, `Visuals (${visuals.length})`, "Group", baseLevel, {
      tree_header: true,
    }),
  );
  for (const visual of roots) walk(visual, baseLevel + 1);
  return rows;
}

function pageRows(
  reportName: string,
  page: AnalysisReportPage,
  expanded: Set<string>,
  level: number,
): AnalysisRow[] {
  const key = `page:${page.page_id}`;
  const open = expanded.has(`report:${key}`);
  const filters = page.page_filters ?? [];
  const bookmarks = page.bookmarks ?? [];
  const rows: AnalysisRow[] = [
    row(key, page.page_name, "Page", level, {
      __has_children: true,
      is_hidden: page.is_hidden,
      table: reportName,
      visual_count: page.container_count,
      broken_visuals: page.broken_visuals ?? 0,
      field_count: page.field_count,
      page_count: 0,
    }),
  ];
  if (!open) return rows;
  rows.push(...visualRows(page, expanded, level + 1));
  if (filters.length) {
    rows.push(
      row(`page-filters:${page.page_id}`, `Page level filters (${filters.length})`, "Group", level + 1, {
        tree_header: true,
      }),
    );
    for (const filter of filters) {
      const fields = filter.fields ?? filter.columns ?? [];
      rows.push(
        row(
          `page-filter:${page.page_id}:${filter.name}`,
          filter.name,
          "Filter",
          level + 2,
          {
            detail: filter.detail ?? filter.type,
            field_count: fields.length,
          },
        ),
      );
    }
  }
  if (bookmarks.length) {
    rows.push(
      row(`page-bookmarks:${page.page_id}`, `Used in bookmarks (${bookmarks.length})`, "Group", level + 1, {
        tree_header: true,
      }),
    );
    for (const bookmark of bookmarks) {
      rows.push(row(`page-bookmark:${page.page_id}:${bookmark}`, bookmark, "Bookmark", level + 2));
    }
  }
  return rows;
}

export function reportTreeRows(
  result: AnalysisResult,
  details: Record<string, AnalysisReportDetail>,
  expanded: Set<string>,
): AnalysisRow[] {
  const rows: AnalysisRow[] = [];
  for (const report of result.reports) {
    const reportId = String(report.report_id ?? "");
    const key = reportId;
    const reportKey = `report:${reportId}`;
    const detail = details[reportId];
    rows.push({
      ...report,
      __key: key,
      __has_children: true,
      level: 0,
      name: String(report.report_name ?? ""),
      type: String(report.report_type ?? "Report"),
      report_type: String(report.report_type ?? ""),
    });
    if (!expanded.has(reportKey) || !detail) continue;

    const pages = detail.pages ?? [];
    const hidden = pages.filter((page) => page.is_hidden);
    const visible = pages.filter((page) => !page.is_hidden);

    if (hidden.length) {
      rows.push(row(`hidden-pages:${reportId}`, `Hidden pages (${hidden.length})`, "Group", 1, { tree_header: true }));
      for (const page of hidden) rows.push(...pageRows(String(report.report_name ?? ""), page, expanded, 2));
    }
    rows.push(row(`pages:${reportId}`, `Pages (${visible.length})`, "Group", 1, { tree_header: true }));
    for (const page of visible) rows.push(...pageRows(String(report.report_name ?? ""), page, expanded, 2));

    if (detail.bookmarks?.length) {
      rows.push(
        row(`bookmarks:${reportId}`, `Bookmarks (${detail.bookmarks.length})`, "Group", 1, {
          tree_header: true,
        }),
      );
      for (const bookmark of detail.bookmarks) {
        rows.push(
          row(`bookmark:${reportId}:${bookmark.name}`, bookmark.name, "Bookmark", 2, {
            page_name: bookmark.page_name ?? "",
            attributes_count: bookmark.attributes?.length ?? 0,
          }),
        );
      }
    }

    if (detail.report_filters?.length) {
      rows.push(
        row(`report-filters:${reportId}`, `Report level filters (${detail.report_filters.length})`, "Group", 1, {
          tree_header: true,
        }),
      );
      for (const filter of detail.report_filters) {
        const fields = filter.fields ?? filter.columns ?? [];
        rows.push(
          row(`report-filter:${reportId}:${filter.name}`, filter.name, "Filter", 2, {
            detail: filter.detail ?? filter.type,
            field_count: fields.length,
          }),
        );
      }
    }
  }
  return rows;
}
