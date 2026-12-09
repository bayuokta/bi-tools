/* Pembangun baris dan grup tabel halaman Analisa: All results, Tables,
 * Report results, Relationships, DAX, M, Unloaded, Health, Best practice,
 * dan Roles. Modul ini hanya membaca state/payload dan tidak merender DOM
 * tabel, sehingga bisa dipakai menu, tabel, dan ekspor tanpa siklus. */

import { getSelectValue } from "../core/combo.js";
import { $, escapeHtml } from "../core/dom.js";
import { fmtInt, localDateTime } from "../core/format.js";
import { icon } from "../core/icons.js";
import { state } from "../core/state.js";
import {
  BP_STATUS_LABELS,
  HEALTH_RULES,
  HEALTH_RULE_HELP,
  analysisCoverageSuffix,
  analysisDaxObjects,
  analysisFmtBytes,
  analysisIsOpen,
  analysisItemMatches,
  analysisNameCell,
  analysisSortItems,
  analysisStatusCell,
  analysisStatusChip,
  analysisTruncate,
} from "./analysis-shared.js";

  export function analysisTreeGroups() {
    var result = state.analysis;
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var type = getSelectValue("typeAnalyze") || "all";
    var unusedOnly = $("#unusedOnly").checked;
    var ownLabels = { Columns: true, Measures: true, Hierarchies: true };
    var tables = (result.tables || []).slice().sort(function (left, right) {
      return (right.size_bytes || 0) - (left.size_bytes || 0) ||
        String(left.name || "").localeCompare(String(right.name || ""));
    });
    var groups = [];
    tables.forEach(function (table) {
      var tableHit = Boolean(query) &&
        String(table.name || "").toLowerCase().indexOf(query) !== -1;
      var children = [];
      (table.children || []).forEach(function (group) {
        var isOwn = ownLabels[group.label] === true;
        if (unusedOnly && !isOwn) return;
        if (type === "columns" && group.label !== "Columns") return;
        if (type === "measures" && group.label !== "Measures") return;
        if (type === "hierarchies" && group.label !== "Hierarchies") return;
        var rows = (group.rows || []).filter(function (row) {
          if (unusedOnly && row.status !== "Unused") return false;
          if (!query || tableHit) return true;
          var cells = row.cells || {};
          return [row.name, cells["1"], cells["2"], group.label].join(" ")
            .toLowerCase().indexOf(query) !== -1;
        });
        if (!rows.length) return;
        children.push({
          label: group.label,
          icon: group.icon,
          count: rows.length,
          rows: rows
        });
      });
      if (!children.length && !tableHit) return;
      groups.push({ name: table.name, info: table, children: children });
    });
    return groups;
  }
  export function analysisChildGroups(item, itemId, options) {
    options = options || {};
    var rows = [];
    (item.children || []).forEach(function (group, index) {
      var groupId = itemId + ":g" + index;
      var open = analysisIsOpen(groupId, false, true);
      var groupCells = [];
      for (var i = 0; i < 11; i += 1) groupCells.push("");
      groupCells[0] = analysisNameCell(group.label + " (" + group.count + ")", group.icon || "group", {
        level: 1, toggleId: groupId, open: open
      });
      rows.push({ level: 1, group: true, cells: groupCells });
      if (!open) return;
      (group.rows || []).forEach(function (child) {
        var cells = [];
        for (var j = 0; j < 11; j += 1) cells.push("");
        Object.keys(child.cells || {}).forEach(function (key) {
          var column = Number(key);
          cells[column] = column === 6 && options.statusChip && child.status
            ? analysisStatusCell(child.status)
            : escapeHtml(child.cells[key]);
        });
        var nameOptions = {
          level: 2, href: child.href || ""
        };
        if (options.menus && child.item) nameOptions.menu = true;
        cells[0] = analysisNameCell(child.name || "—", child.icon || "group", nameOptions);
        var row = { level: 2, cells: cells };
        if (options.menus && child.item) row.item = child.item;
        rows.push(row);
      });
    });
    return rows;
  }
  export function analysisFlatItems() {
    var result = state.analysis;
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var type = getSelectValue("typeAnalyze") || "all";
    var unusedOnly = $("#unusedOnly").checked;
    var items = [];
    (result.columns || []).forEach(function (column) {
      items.push({ kind: "column", data: column });
    });
    (result.measures || []).forEach(function (measure) {
      items.push({ kind: "measure", data: measure });
    });
    (result.report_measures || []).forEach(function (measure) {
      items.push({ kind: "report-measure", data: measure });
    });
    (result.hierarchies || []).forEach(function (hierarchy) {
      items.push({ kind: "hierarchy", data: hierarchy });
    });
    (result.functions || []).forEach(function (fn) {
      items.push({ kind: "function", data: fn });
    });
    items = items.filter(function (item) {
      return analysisItemMatches(item.data, item.kind, query, type, unusedOnly);
    });
    var kindByData = new Map();
    items.forEach(function (item) {
      kindByData.set(item.data, item.kind);
    });
    if (state.analysisSort && state.analysisSort !== "default") {
      return analysisSortItems(items.map(function (item) {
        return item.data;
      })).map(function (data) {
        return { kind: kindByData.get(data) || "column", data: data };
      });
    }
    var tableOrder = {};
    (result.tables || []).forEach(function (table, index) {
      tableOrder[table.name] = index;
    });
    var kindOrder = { column: 0, hierarchy: 1, measure: 2, "report-measure": 2, function: 3 };
    return items.slice().sort(function (left, right) {
      var a = tableOrder[left.data.table];
      var b = tableOrder[right.data.table];
      if (a == null) a = 9999;
      if (b == null) b = 9999;
      if (a !== b) return a - b;
      if (left.kind !== right.kind) {
        return (kindOrder[left.kind] || 0) - (kindOrder[right.kind] || 0);
      }
      return 0;
    });
  }
  export function analysisFlatRows() {
    var result = state.analysis;
    var items = analysisFlatItems();
    var rows = [];
    var unused = 0;
    var columnCount = 0;
    var measureCount = 0;
    var reportMeasureCount = 0;
    var hierarchyCount = 0;
    var functionCount = 0;
    items.forEach(function (item) {
      if (item.kind === "measure") measureCount += 1;
      else if (item.kind === "report-measure") reportMeasureCount += 1;
      else if (item.kind === "hierarchy") hierarchyCount += 1;
      else if (item.kind === "function") functionCount += 1;
      else columnCount += 1;
      var data = item.data;
      var isReportMeasure = item.kind === "report-measure";
      var id = "item:" + item.kind + ":" + data.table + ":" + data.name +
        (isReportMeasure ? ":" + (data.report_id || "") : "");
      var showExpression = item.kind === "column" && Boolean(data.expression);
      var expandable = showExpression || (data.children || []).length > 0;
      var open = expandable && analysisIsOpen(id, false, true);
      if (data.status === "Unused") unused += 1;
      rows.push({
        level: 0,
        group: true,
        itemRow: true,
        item: {
          kind: item.kind,
          table: data.table || "",
          name: data.name || "",
          report: isReportMeasure ? (data.report_id || "") : ""
        },
        cells: [
          analysisNameCell(data.name, item.kind === "measure" || isReportMeasure
            ? "measure"
            : (item.kind === "hierarchy" ? "hierarchy"
              : (item.kind === "function" ? "function" : "column")), {
            level: 0, toggleId: expandable ? id : "", open: open,
            menu: true
          }),
          isReportMeasure || item.kind === "measure"
            ? "Measure"
            : (item.kind === "hierarchy"
              ? "Hierarchy"
              : (item.kind === "function"
                ? "User-defined function"
                : (data.type === "Field parameter"
                  ? "Field parameter"
                  : "Column"))),
          escapeHtml(data.table || "—"),
          escapeHtml(data.source || "Model"),
          escapeHtml(data.data_type || "—"),
          item.kind === "measure" || isReportMeasure
            ? "0 B"
            : escapeHtml(data.size || "—"),
          analysisStatusChip(data.status),
          fmtInt(data.uses || 0),
          escapeHtml(data.format_string || "—"),
          data.has_error == null ? "—" : (data.has_error ? "Yes" : "No"),
          escapeHtml(data.display_folder || "—")
        ],
        cls: data.status === "Unused" ? "row-unused" : "",
        numCols: [5, 7]
      });
      if (!open) return;
      if (showExpression) rows.push({ kind: "code", code: data.expression, language: "dax" });
      rows = rows.concat(analysisChildGroups(data, id));
    });
    return {
      headers: analysisTreeHeaders(false),
      widths: ["24%", "7%", "9%", "6%", "7%", "7%", "13%", "7%", "8%", "5%", "7%"],
      rows: rows,
      summary: (state.analysisNote ? state.analysisNote + " " : "") + items.length +
        " items · " + columnCount + " columns · " +
        (reportMeasureCount
          ? measureCount + " measures + " + reportMeasureCount + " report measures"
          : measureCount + " measures") +
        " · " + hierarchyCount +
        " hierarchies · " + functionCount +
        " functions · " + unused + " unused" + analysisCoverageSuffix(result)
    };
  }
  export function analysisTableSummary(used, total, statuses) {
    var percent = total ? Math.round(used / total * 100) : 100;
    var cls = used === total ? "chip-ok" : "chip-warn";
    var detail = Object.keys(statuses || {}).map(function (key) {
      return statuses[key] + " " + key;
    }).join(" · ");
    return '<span class="chip ' + cls + '" title="' + escapeHtml(detail) +
      '"><span class="dot"></span>' + percent + "% (" + used + "/" + total +
      ") used</span>";
  }
  export function analysisTreeHeaders(tablesMode) {
    if (tablesMode) {
      return [
        { label: "Name" }, { label: "Type" }, { label: "Table" },
        { label: "Source" }, { label: "Data type" }, { label: "Size", num: true },
        { label: "Status" }, { label: "Uses", num: true },
        { label: "Has error" }, { label: "Mode" },
        { label: "Partitions", num: true }
      ];
    }
    return [
      { label: "Name", key: "name" }, { label: "Type", key: "type" },
      { label: "Table / page", key: "table" }, { label: "Source" },
      { label: "Data type", key: "data_type" },
      { label: "Size", key: "size", num: true },
      { label: "Status", key: "status" },
      { label: "Uses", key: "uses", num: true },
      { label: "Format string", key: "format_string" },
      { label: "Has error", key: "has_error" },
      { label: "Display folder", key: "display_folder" }
    ];
  }
  export function analysisTreeView() {
    var result = state.analysis;
    var groups = analysisTreeGroups();
    var rows = [];
    var itemCount = 0;
    var unused = 0;
    groups.forEach(function (group) {
      var info = group.info || {};
      var totalItems = info.total_items != null ? info.total_items : 0;
      var usedItems = info.used_items != null ? info.used_items : 0;
      var statuses = info.statuses || {};
      (group.children || []).forEach(function (child) {
        if (["Columns", "Measures", "Hierarchies"].indexOf(child.label) === -1) {
          return;
        }
        itemCount += child.rows.length;
        child.rows.forEach(function (row) {
          if (row.status === "Unused") unused += 1;
        });
      });
      var size = info.size || analysisFmtBytes(info.size_bytes || 0);
      var tableId = "tbl:" + group.name;
      var tableOpen = analysisIsOpen(tableId, false);
      rows.push({
        level: 0,
        group: true,
        item: { kind: "table", table: group.name, name: group.name },
        cells: [
          analysisNameCell(group.name, "table", {
            level: 0, toggleId: tableId, open: tableOpen, menu: true
          }),
          escapeHtml(info.type_label || "Table"), "—", "Model", "—",
          escapeHtml(size || "—"),
          analysisTableSummary(usedItems, totalItems, statuses),
          fmtInt(info.table_uses != null ? info.table_uses : usedItems),
          info.has_error ? "Yes" : "No",
          escapeHtml(info.storage_mode || "—"),
          fmtInt(info.partition_count || 0)
        ],
        numCols: [5, 7, 10]
      });
      if (!tableOpen) return;
      rows = rows.concat(analysisChildGroups(group, tableId, {
        statusChip: true,
        menus: true
      }));
    });
    return {
      headers: analysisTreeHeaders(true),
      widths: ["24%", "8%", "7%", "7%", "7%", "6%", "13%", "6%", "7%", "8%", "7%"],
      rows: rows,
      summary: (state.analysisNote ? state.analysisNote + " " : "") +
        itemCount + " items · " + groups.length + " tables · " +
        unused + " unused" + analysisCoverageSuffix(result)
    };
  }
  export function analysisFilteredRelationships() {
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var type = getSelectValue("typeAnalyze") || "all";
    return ((state.analysis && state.analysis.relationships) || []).filter(function (rel) {
      if (type === "active" && !rel.is_active) return false;
      if (type === "inactive" && rel.is_active) return false;
      if (!query) return true;
      return [rel.name, rel.relationship_id, rel.label, rel.from_table,
        rel.from_column, rel.to_table, rel.to_column, rel.type, rel.cross,
        rel.cardinality, rel.auto, rel.status]
        .join(" ").toLowerCase().indexOf(query) !== -1;
    });
  }
  function analysisRelationshipChip(status) {
    var map = {
      "Used": "chip-ok",
      "Used by unused": "chip-warn",
      "Needs review": "chip-warn",
      "Unused": "chip-danger",
      "Must keep": "chip-accent"
    };
    var glyph;
    if (status === "Used") glyph = icon("check", "chip-ico", 1.8);
    else if (status === "Unused") glyph = icon("x", "chip-ico", 1.8);
    else if (status === "Must keep") glyph = icon("lock", "chip-ico", 1.8);
    else if (status === "Used by unused" || status === "Needs review") {
      glyph = icon("triangle-alert", "chip-ico", 1.8);
    } else {
      glyph = '<span class="dot"></span>';
    }
    return '<span class="chip ' + (map[status] || "chip-idle") + '">' + glyph +
      escapeHtml(status || "-") + "</span>";
  }

  export function analysisRelationshipRows() {
    var items = analysisSortItems(analysisFilteredRelationships());
    if (!state.analysisSort || state.analysisSort === "default") {
      items = items.slice().sort(function (left, right) {
        return String(left.label || "").localeCompare(String(right.label || ""));
      });
    }
    var rows = [];
    items.forEach(function (rel) {
      var relationshipId = rel.relationship_id || rel.name || "—";
      var fromText = (rel.from_table || "—") + "[" + (rel.from_column || "—") + "]";
      var toText = (rel.to_table || "—") + "[" + (rel.to_column || "—") + "]";
      var usedIn = rel.used_in || [];
      var status = rel.status || "Unused";
      var rowId = "rel:" + relationshipId;
      var open = analysisIsOpen(rowId, false);
      var warn = status === "Used by unused" || status === "Needs review";
      rows.push({
        level: 0,
        cls: warn ? "row-warn" : (rel.is_active ? "" : "row-unused"),
        item: { kind: "relationship", table: "", name: relationshipId },
        cells: [
          analysisNameCell(rel.label || rel.name || "(relationship)", "link", {
            level: 0, toggleId: usedIn.length ? rowId : "", open: open, menu: true
          }),
          rel.is_active
            ? '<span class="chip chip-ok"><span class="dot"></span>' + "Active" + "</span>"
            : '<span class="chip chip-idle"><span class="dot"></span>' + "Inactive" + "</span>",
          escapeHtml(rel.cross || "—"),
          escapeHtml(rel.cardinality || "—"),
          analysisRelationshipChip(status),
          escapeHtml(rel.auto || "No"),
          fmtInt(rel.used || 0),
          '<span class="mono-trunc" title="' + escapeHtml(fromText) + '">' +
            escapeHtml(fromText) + "</span>",
          '<span class="mono-trunc" title="' + escapeHtml(toText) + '">' +
            escapeHtml(toText) + "</span>"
        ],
        numCols: [6]
      });
      if (!open || !usedIn.length) return;
      var groupId = rowId + ":used";
      var groupOpen = analysisIsOpen(groupId, false);
      var groupCells = [];
      for (var i = 0; i < 9; i += 1) groupCells.push("");
      groupCells[0] = analysisNameCell(
        "Used in artifacts (" + usedIn.length + ")", "group", {
          level: 1, toggleId: groupId, open: groupOpen
        }
      );
      rows.push({ level: 1, group: true, cells: groupCells });
      if (!groupOpen) return;
      usedIn.forEach(function (entry) {
        var childCells = [];
        for (var j = 0; j < 9; j += 1) childCells.push("");
        var childWarn = entry.status === "Used by unused" || entry.status === "Needs review";
        childCells[0] = analysisNameCell(entry.name || "—", "measure", {
          level: 2, menu: true
        });
        childCells[1] = escapeHtml(entry.type || "Measure");
        childCells[2] = escapeHtml(entry.table || "—");
        childCells[4] = analysisRelationshipChip(entry.status || "");
        childCells[6] = String(entry.uses || 0);
        rows.push({
          level: 2,
          item: { kind: "measure", table: entry.table || "", name: entry.name || "" },
          cells: childCells,
          cls: childWarn ? "row-warn" : ""
        });
      });
    });
    var active = items.filter(function (rel) { return rel.is_active; }).length;
    return {
      headers: [
        { label: "Name", key: "label" },
        { label: "Is active", key: "is_active" },
        { label: "Cross filter", key: "cross" },
        { label: "Cardinality", key: "cardinality" },
        { label: "Status", key: "status" },
        {
          label: "Auto created", key: "auto",
          hint: "RelationshipIsAuto or AutoDetected_ name; GUID is not an auto-created marker"
        },
        {
          label: "DAX uses", key: "used", num: true,
          hint: "Number of model objects that depend on the relationship (DMV DISCOVER_CALC_DEPENDENCY)"
        },
        { label: "From column", key: "from_column" },
        { label: "To column", key: "to_column" }
      ],
      widths: ["28%", "7%", "7%", "7%", "9%", "7%", "6%", "12%", "17%"],
      rows: rows,
      summary: items.length + " relationships · " + active + " active · " +
        (items.length - active) + " inactive" + analysisCoverageSuffix(state.analysis)
    };
  }
  export function analysisDaxRows() {
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var type = getSelectValue("typeAnalyze") || "all";
    var rows = analysisDaxObjects();
    if (type !== "all") {
      rows = rows.filter(function (row) { return row.type === type; });
    }
    if (query) {
      rows = rows.filter(function (row) {
        return [row.name, row.table, row.type, row.source, row.source_type,
          row.lineage_tag, row.display_folder, row.description, row.expression]
          .join(" ").toLowerCase().indexOf(query) !== -1;
      });
    }
    var unused = rows.filter(function (row) { return row.status === "Unused"; }).length;
    rows = analysisSortItems(rows);
    var viewRows = [];
    rows.forEach(function (row) {
      var id = "dax:" + row.kind + ":" + row.table + ":" + row.name +
        (row.kind === "report-measure" ? ":" + (row.report_id || "") : "");
      var open = analysisIsOpen(id, false);
      var icon = row.kind === "measure" || row.kind === "report-measure" ? "measure"
        : (row.kind === "function" ? "function"
          : (row.kind === "table"
            ? (row.type === "Field param. table" ? "fieldParameter" : "calculatedTable")
            : "column"));
      var item = row.kind === "table"
        ? { kind: "table", table: row.name, name: row.name }
        : {
          kind: row.kind,
          table: row.kind === "function" ? "" : (row.table || ""),
          name: row.name,
          report: row.kind === "report-measure" ? (row.report_id || "") : ""
        };
      viewRows.push({
        item: item,
        cells: [
          analysisNameCell(row.name, icon, {
            level: 0, toggleId: row.expression ? id : "", open: open,
            menu: true
          }),
          escapeHtml(row.table || "—"),
          escapeHtml(row.type),
          row.has_error === null ? "N/A" : (row.has_error ? "Yes" : "No"),
          fmtInt(row.violations || 0),
          escapeHtml(row.source || "—"),
          escapeHtml(row.source_type || "—"),
          '<span class="mono-trunc" title="' + escapeHtml(row.lineage_tag) + '">' +
            escapeHtml(row.lineage_tag || "—") + "</span>",
          escapeHtml(row.display_folder || "—"),
          escapeHtml(row.description || "—")
        ],
        numCols: [4]
      });
      if (open && row.expression) viewRows.push({ kind: "code", code: row.expression, language: "dax" });
    });
    return {
      headers: [
        { label: "Name", key: "name" },
        { label: "Table", key: "table" },
        { label: "Type", key: "type" },
        { label: "Has error", key: "has_error" },
        { label: "Best practices violations", key: "violations", num: true },
        { label: "Source" },
        { label: "Source type" },
        { label: "Lineage tag", key: "lineage_tag" },
        { label: "Display folder" },
        { label: "Description" }
      ],
      widths: ["15%", "8%", "10%", "6%", "7%", "12%", "8%", "13%", "7%", "14%"],
      rows: viewRows,
      summary: rows.length + " expressions · " + unused + " unused" +
        analysisCoverageSuffix(state.analysis)
    };
  }
  export function analysisMRows() {
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var type = getSelectValue("typeAnalyze") || "all";
    var source = (state.analysis && state.analysis.dataset && state.analysis.dataset.name) || "";
    var items = ((state.analysis && state.analysis.m_queries) || []).filter(function (row) {
      if (type !== "all" && row.kind !== type) return false;
      if (!query) return true;
      return [row.name, row.kind, source, row.warning, row.expression, row.detail]
        .join(" ").toLowerCase().indexOf(query) !== -1;
    });
    items = analysisSortItems(items);
    var viewRows = [];
    items.forEach(function (row, index) {
      var id = "m:" + (row.entry_key || (row.kind + ":" + row.name + ":" + index));
      var open = analysisIsOpen(id, false);
      var warning = row.warning
        ? '<span class="chip chip-warn"><span class="dot"></span>' + escapeHtml(row.warning) + "</span>"
        : "\u2014";
      var item = row.kind === "Table"
        ? { kind: "mtable", table: row.name, name: id }
        : { kind: "mexpression", table: id, name: row.name };
      viewRows.push({
        item: item,
        cells: [
          analysisNameCell(row.name, row.kind === "Table" ? "table"
            : (row.kind === "M Query" ? "mquery"
              : (row.kind === "M Parameter" ? "mparameter" : "function")), {
            level: 0, toggleId: row.expression ? id : "", open: open,
            menu: true
          }),
          escapeHtml(row.kind || "\u2014"),
          escapeHtml(source || "\u2014"),
          warning
        ]
      });
      if (open && row.expression) viewRows.push({ kind: "code", code: row.expression, language: "m" });
    });
    var tableCount = items.filter(function (row) { return row.kind === "Table"; }).length;
    return {
      headers: [
        { label: "Name", key: "name" },
        { label: "Type", key: "kind" },
        { label: "Source" },
        { label: "Warnings", key: "warning" }
      ],
      widths: ["32%", "14%", "32%", "22%"],
      rows: viewRows,
      summary: items.length + " M expressions \u00b7 " + tableCount + " tables" +
        analysisCoverageSuffix(state.analysis)
    };
  }
  export function analysisMPreview(text) {
    var value = String(text || "").replace(/\s+/g, " ").trim();
    return value.length > 160 ? value.slice(0, 159) + "\u2026" : value;
  }
  export function analysisMQueryForTable(table) {
    var rows = ((state.analysis && state.analysis.m_queries) || []).filter(function (item) {
      return item.kind === "Table" && item.name === table;
    });
    return rows.filter(function (item) {
      return Boolean(item.expression);
    })[0] || rows[0] || {};
  }
  export function analysisUnloadedStatus(status) {
    var text = String(status || "");
    var cls = text === "Unused" ? "chip-danger" : "chip-ok";
    return '<span class="chip ' + cls + '"><span class="dot"></span>' +
      escapeHtml(text || "\u2014") + "</span>";
  }
  export function analysisUnloadedRows() {
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var type = getSelectValue("typeAnalyze") || "all";
    var items = ((state.analysis && state.analysis.unloaded_queries) || [])
      .filter(function (item) {
        if (type !== "all" && item.type !== type) return false;
        if (!query) return true;
        return [item.name, item.type, item.source, item.status, item.expression]
          .concat((item.usages || []).map(function (usage) {
            return [usage.name, usage.status];
          }).join(" "))
          .join(" ").toLowerCase().indexOf(query) !== -1;
      });
    items = analysisSortItems(items);
    var rows = [];
    items.forEach(function (item) {
      var id = "unloaded:" + item.name;
      var open = analysisIsOpen(id, false);
      var canExpand = Boolean((item.usages || []).length);
      rows.push({
        cells: [
          analysisNameCell(
            item.name,
            item.type === "M Query" ? "mquery"
              : (item.type === "M Parameter" ? "mparameter" : "function"),
            {
              level: 0, toggleId: canExpand ? id : "", open: open,
              menu: true
            }
          ),
          escapeHtml(item.type || "\u2014"),
          escapeHtml(item.source || "\u2014"),
          analysisUnloadedStatus(item.status),
          fmtInt(item.uses || 0)
        ],
        numCols: [4],
        item: { kind: "unloaded", table: "", name: item.name }
      });
      if (!open || !canExpand) return;
      rows.push({
        level: 1,
        cells: [
          analysisNameCell("Used in Power Query", "group", { level: 1 }),
          "",
          "",
          "",
          ""
        ]
      });
      (item.usages || []).forEach(function (usage) {
        rows.push({
          level: 2,
          cells: [
            analysisNameCell(usage.name, "table", { level: 2 }),
            escapeHtml(usage.type || "Table"),
            escapeHtml(usage.source || "\u2014"),
            analysisUnloadedStatus(usage.status),
            fmtInt(usage.uses || 0)
          ],
          numCols: [4],
          item: { kind: "table", table: usage.name, name: usage.name }
        });
      });
    });
    var unused = items.filter(function (item) {
      return item.status === "Unused";
    }).length;
    return {
      headers: [
        { label: "Name", key: "name" },
        { label: "Type", key: "type" },
        { label: "Source" },
        { label: "Status", key: "status" },
        { label: "# of uses", key: "uses", num: true }
      ],
      widths: ["40%", "14%", "24%", "14%", "8%"],
      rows: rows,
      summary: items.length + " unloaded expressions \u00b7 " +
        unused + " unused" + analysisCoverageSuffix(state.analysis)
    };
  }
  export function analysisHealthDetail(item) {
    var metrics = item.metrics || {};
    var parts = [];
    if (item.detail) parts.push(item.detail);
    if (item.rule === "unused_table" || item.rule === "isolated_table") {
      parts.push(fmtInt(metrics.columns || 0) + " " + "columns" +
        " · " + fmtInt(metrics.measures || 0) + " " + "measures");
    } else if (item.rule === "large_dictionary") {
      parts.push("dictionary" + " " +
        Math.round(Number(metrics.share || 0) * 100) + "% · " +
        analysisFmtBytes(metrics.dictionary || 0));
    } else if (item.rule === "hidden_page_with_visuals") {
      parts.push(fmtInt(metrics.visuals || 0) + " " + "visuals");
    } else if (item.rule === "broken_visual") {
      parts.push(fmtInt(metrics.unresolved || 0) + " " + "unmapped fields");
    }
    return parts.filter(Boolean).join(" · ") || "—";
  }
  export function analysisHealthRows() {
    var health = ((state.analysis && state.analysis.health) || {});
    var items = health.items || [];
    var counts = health.counts || {};
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var severity = getSelectValue("typeAnalyze") || "all";
    items = items.filter(function (item) {
      if (severity !== "all" && item.severity !== severity) return false;
      if (!query) return true;
      return [
        item.rule, analysisHealthRuleLabel(item.rule), item.object, item.detail,
        item.report_name, item.page_name, item.table, item.name
      ].join(" ").toLowerCase().indexOf(query) !== -1;
    });
    items = analysisSortItems(items);
    var viewRows = items.map(function (item) {
      var severityClass = item.severity === "critical" ? "chip-danger"
        : (item.severity === "warning" ? "chip-warn" : "chip-info");
      var severityLabel = item.severity === "critical" ? "Critical"
        : (item.severity === "warning" ? "Warning" : "Info");
      var icons = {
        column: "column", measure: "measure", table: "table", report: "report",
        page: "page", visual: "visual", relationship: "relationship",
        function: "function", hierarchy: "hierarchy"
      };
      var isModelItem = item.kind === "column" || item.kind === "measure" ||
        item.kind === "table";
      var isTable = item.kind === "table";
      var row = {
        level: 0,
        cells: [
          '<span class="chip ' + severityClass + '"><span class="dot"></span>' +
            escapeHtml((severityLabel)) + "</span>",
          escapeHtml((item.area === "report" ? "Report" : "Model")),
          '<span class="health-rule-cell">' +
            escapeHtml(analysisHealthRuleLabel(item.rule)) +
            '<button type="button" class="health-rule-info" data-health-rule-info="' +
            escapeHtml(item.rule) + '" title="' + escapeHtml("About this rule") +
            '" aria-label="' + escapeHtml("About this rule") + '">i</button>' +
          "</span>",
          analysisNameCell(item.object || "—", icons[item.kind] || "group", {
            level: 0, menu: isModelItem
          }),
          escapeHtml(analysisHealthDetail(item)),
          item.size_bytes
            ? '<span title="' + escapeHtml(analysisFmtBytes(item.size_bytes)) + '">' +
              escapeHtml(analysisFmtBytes(item.size_bytes)) + "</span>"
            : "—"
        ],
        healthTarget: item.target || {},
        severity_rank: item.severity_rank,
        size_bytes: item.size_bytes || 0,
        rule: item.rule,
        area: item.area,
        object_name: item.object || ""
      };
      if (isModelItem) {
        row.item = {
          kind: item.kind,
          table: item.table || "",
          name: isTable ? item.table : (item.name || "")
        };
      }
      return row;
    });
    return {
      headers: [
        { label: "Severity", key: "severity" },
        { label: "Area", key: "area" },
        { label: "Rule", key: "rule" },
        { label: "Object", key: "object_name" },
        { label: "Detail" },
        { label: "Size", key: "size", num: true }
      ],
      widths: ["10%", "9%", "21%", "25%", "27%", "8%"],
      rows: viewRows,
      summary: "{n} findings · {c} critical · {w} warning · {i} info"
        .replace("{n}", fmtInt(items.length))
        .replace("{c}", fmtInt(counts.critical || 0))
        .replace("{w}", fmtInt(counts.warning || 0))
        .replace("{i}", fmtInt(counts.info || 0)) +
        analysisCoverageSuffix(state.analysis)
    };
  }
  export function analysisHealthRuleLabel(rule) {
    return (HEALTH_RULES[rule] || rule);
  }
  export function analysisHealthRulesMarkup() {
    var groups = [
      ["critical", "Critical"],
      ["warning", "Warning"],
      ["info", "Info"]
    ];
    var parts = [];
    groups.forEach(function (group) {
      var items = HEALTH_RULE_HELP.filter(function (item) {
        return item.severity === group[0];
      });
      if (!items.length) return;
      var chipClass = group[0] === "critical" ? "chip-danger"
        : (group[0] === "warning" ? "chip-warn" : "chip-info");
      parts.push(
        '<section class="health-rule-group"><h3 class="health-rule-group-title">' +
        '<span class="chip ' + chipClass + '"><span class="dot"></span>' +
        escapeHtml((group[1])) + "</span>" +
        '<span class="helper">' + fmtInt(items.length) + " " + "rules" +
        "</span></h3>"
      );
      items.forEach(function (item) {
        parts.push(
          '<article class="health-rule" id="healthRule-' + escapeHtml(item.rule) +
          '"><div class="health-rule-head"><h4>' +
          escapeHtml(analysisHealthRuleLabel(item.rule)) + "</h4></div>" +
          '<p class="health-rule-desc">' + escapeHtml((item.description)) + "</p>" +
          '<dl class="health-rule-meta">' +
          "<dt>" + escapeHtml("Source") + "</dt><dd>" +
          escapeHtml((item.source)) + "</dd>" +
          (item.threshold
            ? "<dt>" + escapeHtml("Threshold") + "</dt><dd>" +
              escapeHtml((item.threshold)) + "</dd>"
            : "") +
          "<dt>" + escapeHtml("Suggested action") + "</dt><dd>" +
          escapeHtml((item.action)) + "</dd></dl></article>"
        );
      });
      parts.push("</section>");
    });
    parts.push(
      '<section class="health-rule-group health-rule-group--score">' +
      '<h3 class="health-rule-group-title"><span class="chip chip-accent">' +
      escapeHtml("Practice score") + "</span></h3>" +
      '<p class="health-rule-desc">' +
      escapeHtml("Score starts at 100 for reports with status ok and subtracts:") +
      "</p><ul class=\"health-rule-formula\">" +
      "<li>" + escapeHtml("5 points per visual with unmapped fields (max 30).") + "</li>" +
      "<li>" + escapeHtml("3 points per page without visuals (max 15).") + "</li>" +
      "<li>" + escapeHtml("1 point per unmapped field (max 20).") + "</li>" +
      "</ul><p class=\"health-rule-desc\">" +
      escapeHtml("Theme and hidden pages do not reduce the score because both can be intentional.") +
      "</p></section>"
    );
    return parts.join("");
  }
  export function analysisOpenHealthRules(rule) {
    var dialog = $("#analysisHealthRulesDialog");
    if (!dialog) return;
    $("#analysisHealthRulesBody").innerHTML = analysisHealthRulesMarkup();
    var target = rule ? $("#healthRule-" + rule) : null;
    if (target) {
      target.classList.add("is-highlight");
      target.scrollIntoView({ block: "start" });
    }
    if (dialog.open) dialog.close();
    dialog.showModal();
    if (target) {
      window.setTimeout(function () { target.scrollIntoView({ block: "start" }); }, 0);
    }
  }
  export function analysisBestPracticeIcon(kind) {
    var icons = {
      column: "column", measure: "measure", table: "table", relationship: "relationship",
      expression: "code", model: "model"
    };
    return icons[kind] || "group";
  }
  export function analysisBestPracticeSeverity(severity) {
    var value = Number(severity) || 1;
    var cls = value >= 3 ? "chip-danger" : (value === 2 ? "chip-warn" : "chip-info");
    var label = value >= 3 ? "High" : (value === 2 ? "Medium" : "Low");
    return '<span class="chip ' + cls + '"><span class="dot"></span>' +
      escapeHtml((label)) + "</span>";
  }
  export function analysisRenderBestPracticeSummary() {
    var bp = ((state.analysis && state.analysis.best_practice) || {});
    if (!$("#bpSummary")) return;
    $("#bpScore").textContent = bp.available === false
      ? "—" : fmtInt(bp.score || 0);
    var verdict = $("#bpVerdict");
    verdict.setAttribute("data-verdict", bp.verdict_key || "pro");
    $("#bpVerdictText").textContent = bp.available === false
      ? "Catalog unavailable" : (bp.verdict || "—");
    var counts = bp.counts || {};
    $("#bpMeta").textContent = bp.available === false
      ? (bp.error || "")
      : "{v} violations · {r} rules with findings · {e}/{n} evaluated · {u} not evaluated"
        .replace("{v}", fmtInt(counts.violations || 0))
        .replace("{r}", fmtInt(counts.rules || 0))
        .replace("{e}", fmtInt(bp.evaluated || 0))
        .replace("{n}", fmtInt(bp.rule_count || 0))
        .replace("{u}", fmtInt(bp.not_evaluated || 0));
  }
  export function analysisBestPracticeRows() {
    var bp = ((state.analysis && state.analysis.best_practice) || {});
    var items = bp.items || [];
    if (bp.available === false) {
      return { headers: [], widths: [], rows: [], summary: (bp.error || "") };
    }
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var category = getSelectValue("typeAnalyze") || "all";
    items = items.filter(function (item) {
      if (category !== "all" && item.category !== category) return false;
      if (!query) return true;
      var haystack = [
        item.rule_name, item.object, item.detail, item.category, item.table,
        item.name
      ].join(" ").toLowerCase();
      return haystack.indexOf(query) !== -1;
    });
    if (state.analysisSort && state.analysisSort !== "default") {
      items = analysisSortItems(items);
    } else {
      items.sort(function (left, right) {
        return (Number(right.rule_score) || 0) - (Number(left.rule_score) || 0) ||
          String(left.rule_name || "").localeCompare(String(right.rule_name || "")) ||
          String(left.object || "").localeCompare(String(right.object || ""));
      });
    }
    var rows = items.map(function (item) {
      var isModel = item.kind === "column" || item.kind === "measure" ||
        item.kind === "table";
      var objectCell = analysisNameCell(
        item.object || "\u2014", analysisBestPracticeIcon(item.kind)
      );
      if (item.detail) {
        objectCell += ' <span class="helper">' + escapeHtml(item.detail) + "</span>";
      }
      var row = {
        cells: [
          escapeHtml(item.rule_name || "\u2014"),
          fmtInt(Number(item.rule_score) || 0),
          fmtInt(Number(item.severity) || 1),
          objectCell
        ],
        numCols: [1, 2],
        healthTarget: item.target || {}
      };
      if (isModel) {
        row.item = {
          kind: item.kind,
          table: item.table || "",
          name: item.kind === "table" ? (item.table || "") : (item.name || "")
        };
      }
      return row;
    });
    return {
      headers: [
        { label: "Rule", key: "rule_name" },
        { label: "Violation Score", key: "rule_score", num: true },
        { label: "Severity", key: "severity", num: true },
        { label: "Object", key: "object" }
      ],
      widths: ["38%", "12%", "10%", "40%"],
      rows: rows,
      summary: "{v} violations \u00b7 {r} rules with findings \u00b7 {e}/{n} evaluated \u00b7 {u} not evaluated"
        .replace("{v}", fmtInt((bp.counts || {}).violations || 0))
        .replace("{r}", fmtInt((bp.counts || {}).rules || 0))
        .replace("{e}", fmtInt(bp.evaluated || 0))
        .replace("{n}", fmtInt(bp.rule_count || 0))
        .replace("{u}", fmtInt(bp.not_evaluated || 0))
    };
  }

  export function analysisBpRulesMarkup() {
    var bp = ((state.analysis && state.analysis.best_practice) || {});
    var rules = bp.rules || [];
    var categories = [];
    rules.forEach(function (rule) {
      if (categories.indexOf(rule.category) === -1) categories.push(rule.category);
    });
    categories.sort();
    var parts = [];
    categories.forEach(function (category) {
      var groupRows = rules.filter(function (rule) {
        return rule.category === category;
      }).sort(function (left, right) {
        return (right.score || 0) - (left.score || 0) ||
          String(left.name).localeCompare(String(right.name));
      });
      parts.push(
        '<section class="health-rule-group"><h3 class="health-rule-group-title">' +
        '<span class="chip chip-idle">' + escapeHtml((category)) + "</span>" +
        '<span class="helper">' + fmtInt(groupRows.length) + " " + "rules" +
        "</span></h3>"
      );
      groupRows.forEach(function (rule) {
        var status = String(rule.status || "");
        var cls = status === "violation" ? "chip-danger"
          : (status === "pass" ? "chip-ok" : "chip-idle");
        parts.push(
          '<article class="health-rule"><div class="health-rule-head"><h4>' +
          escapeHtml(rule.name) + "</h4>" +
          '<span class="chip ' + cls + '"><span class="dot"></span>' +
          escapeHtml((BP_STATUS_LABELS[status] || status)) + "</span>" +
          '<span class="helper">' + fmtInt(rule.score || 0) + "</span></div>" +
          '<p class="health-rule-desc">' + escapeHtml(rule.description || "") + "</p>" +
          '<dl class="health-rule-meta">' +
          "<dt>" + escapeHtml("Severity") + "</dt><dd>" +
          escapeHtml((rule.severity_label || "")) + "</dd>" +
          (rule.expression
            ? "<dt>" + escapeHtml("Expression") + "</dt><dd><code>" +
              escapeHtml(rule.expression) + "</code></dd>"
            : "") +
          (rule.fix_expression
            ? "<dt>" + escapeHtml("Suggested fix") + "</dt><dd><code>" +
              escapeHtml(rule.fix_expression) + "</code></dd>"
            : "") +
          (rule.reason
            ? "<dt>" + escapeHtml("Reason") + "</dt><dd>" +
              escapeHtml((rule.reason)) + "</dd>"
            : "") +
          "</dl></article>"
        );
      });
      parts.push("</section>");
    });
    return parts.join("");
  }
  export function analysisOpenBpRules() {
    var dialog = $("#analysisBpRulesDialog");
    if (!dialog) return;
    $("#analysisBpRulesBody").innerHTML = analysisBpRulesMarkup();
    if (dialog.open) dialog.close();
    dialog.showModal();
  }
  export function analysisPracticeTitle(report) {
    var practice = ((state.analysis && state.analysis.health) || {}).practice || {};
    var entry = report && report.report_id ? practice[report.report_id] : null;
    if (!entry || !entry.checks || !entry.checks.length) return "";
    return entry.checks.map(function (check) {
      return analysisHealthRuleLabel(check.rule) + ": " + check.count +
        " (-" + check.points + ")";
    }).join(" · ");
  }
  export function analysisReportStatus(status) {
    var map = {
      ok: ["chip-ok", "Succeeded"],
      failed: ["chip-danger", "Failed"],
      skipped: ["chip-idle", "Skipped"],
      cached: ["chip-idle", "From cache"],
      unsupported: ["chip-idle", "Unsupported"],
      inaccessible: ["chip-warn", "Inaccessible"],
      personal: ["chip-warn", "Personal"],
      app: ["chip-warn", "App"]
    };
    var item = map[status] || ["chip-idle", status || "—"];
    return '<span class="chip ' + item[0] + '"><span class="dot"></span>' +
      escapeHtml(item[1]) + "</span>";
  }
  function numericCell(text) {
    var value = String(text == null ? "" : text);
    if (!value || value === "-") return value;
    return '<span class="cell-num">' + escapeHtml(value) + "</span>";
  }
  export function analysisReportCells(
    nameHtml, type, source, visual, pages, theme, hidden, extra
  ) {
    extra = extra || {};
    var broken = extra.broken == null || extra.broken === ""
      ? "-" : fmtInt(extra.broken);
    var score = "-";
    if (extra.score != null) {
      var scoreClass = extra.score >= 80 ? "is-good"
        : (extra.score >= 50 ? "is-warn" : "is-low");
      var title = extra.scoreTitle
        ? ' title="' + escapeHtml(extra.scoreTitle) + '"' : "";
      score = '<span class="health-score ' + scoreClass + '"' + title + ">" +
        fmtInt(extra.score) + "</span>";
    }
    var visualText = visual == null || visual === "" ? "" : fmtInt(visual);
    var pagesText = pages == null || pages === "" ? "-" : fmtInt(pages);
    return [
      nameHtml,
      escapeHtml(type || "") +
        (hidden ? ' <span class="chip chip-idle">Hidden</span>' : ""),
      escapeHtml(source || ""),
      numericCell(visualText),
      numericCell(broken),
      "-",
      numericCell(pagesText),
      theme ? '<span title="' + escapeHtml(theme) + '">' + escapeHtml(theme) + "</span>" : "-",
      score
    ];
  }
  export function analysisReportVisualName(visual) {
    var title = String(visual.visual_title || "").trim();
    var type = String(visual.visual_type || "visual");
    if (visual.is_group || type === "visualGroup") return title || "visualGroup";
    if (title.indexOf("(untitled) ") === 0) return type || "visual";
    return title ? "'" + title + "'" : (type || "visual");
  }
  export function analysisReportGroupRow(name, icon, type, source, level, id, options) {
    options = options || {};
    var hasChildren = options.hasChildren !== false;
    var open = analysisIsOpen(id, options.defaultOpen !== false, true);
    return {
      open: open,
      row: {
        level: level,
        group: hasChildren,
        cells: analysisReportCells(
          analysisNameCell(name, icon || "group", {
            level: level,
            toggleId: hasChildren ? id : "",
            open: open
          }),
          type || "Type",
          source || "Source",
          options.visuals == null ? null : options.visuals,
          options.pages == null ? null : options.pages,
          null,
          false,
          { broken: options.broken == null ? 0 : options.broken }
        )
      }
    };
  }
  export function analysisReportFieldRows(fields, level, baseId) {
    var rows = [];
    (fields || []).forEach(function (field) {
      rows.push({
        level: level,
        cells: analysisReportCells(
          analysisNameCell(
            field.field || field.name || "",
            field.kind === "Measure" ? "measure"
              : (field.kind === "Aggregation" ? "aggregation"
                : (field.kind === "HierarchyLevel" ? "hierarchy"
                  : (field.kind === "VisualCalculation" ? "calculation" : "column"))),
            { level: level }
          ),
          field.kind || "Column",
          field.table || "",
          null, null, null, false
        )
      });
    });
    return rows;
  }
  export function analysisReportFilterRows(entry, level, baseId, source) {
    var fields = entry.fields || entry.columns || [];
    var id = baseId + ":filter:" + (entry.name || entry.detail || "filter");
    var open = analysisIsOpen(id, false, true);
    var rows = [{
      level: level,
      group: fields.length > 0,
      cells: analysisReportCells(
        analysisNameCell(entry.name || entry.detail || "Filter", "filter", {
          level: level, toggleId: fields.length ? id : "", open: open
        }),
        entry.type || "Filter",
        source,
        null, null, null, false
      )
    }];
    if (!open || !fields.length) return rows;
    var group = analysisReportGroupRow(
      "Columns used", "column", "Type", "Table", level + 1, id + ":cols",
      { defaultOpen: true }
    );
    rows.push(group.row);
    if (group.open) {
      rows = rows.concat(
        analysisReportFieldRows(fields, level + 2, id + ":cols")
      );
    }
    return rows;
  }
  export function analysisReportBookmarkOptionRows(bookmark, level, baseId) {
    var options = (bookmark.attributes || bookmark.options || []).slice();
    var order = {
      "Data": 0,
      "Display": 1,
      "Current page": 2,
      "All visuals": 3,
      "Selected visuals": 4
    };
    options.sort(function (left, right) {
      var l = order[left.name] == null ? 99 : order[left.name];
      var r = order[right.name] == null ? 99 : order[right.name];
      return l - r;
    });
    var group = analysisReportGroupRow(
      "Options", "group", "Enabled", "", level, baseId + ":options",
      { hasChildren: options.length > 0, defaultOpen: true }
    );
    var rows = [group.row];
    if (!group.open) return rows;
    options.forEach(function (option) {
      rows.push({
        level: level + 1,
        cells: analysisReportCells(
          analysisNameCell(option.name || "", "group", { level: level + 1 }),
          option.value || "",
          "",
          null, null, null, false,
          { broken: 0 }
        )
      });
    });
    return rows;
  }
  export function analysisReportBookmarkVisualRows(bookmark, level, baseId) {
    var visuals = bookmark.visuals || [];
    var group = analysisReportGroupRow(
      "Affected visuals", "visual", "Type", "Page", level, baseId + ":visuals",
      { visuals: visuals.length, hasChildren: visuals.length > 0, defaultOpen: true }
    );
    var rows = [group.row];
    if (!group.open) return rows;
    visuals.forEach(function (visual) {
      rows.push({
        level: level + 1,
        cells: analysisReportCells(
          analysisNameCell(
            analysisReportVisualName(visual), "visual", { level: level + 1 }
          ),
          visual.visual_type || "visual",
          visual.page_name || "",
          null, null, null, false,
          { broken: visual.is_broken ? 1 : 0 }
        )
      });
    });
    return rows;
  }
  export function analysisReportBookmarkPageRows(bookmark, level, baseId) {
    if (!bookmark.page_name) return [];
    var group = analysisReportGroupRow(
      "Affected page", "page", "Type", "Page", level, baseId + ":page",
      { defaultOpen: true }
    );
    var rows = [group.row];
    if (!group.open) return rows;
    rows.push({
      level: level + 1,
      cells: analysisReportCells(
        analysisNameCell(bookmark.page_name, "page", { level: level + 1 }),
        "Page",
        bookmark.page_name,
        null, null, null, false,
        { broken: 0 }
      )
    });
    return rows;
  }
  export function analysisReportBookmarkRows(bookmark, level, baseId, full, reportId) {
    var id = baseId + ":bookmark:" + (bookmark.name || "bookmark");
    var open = analysisIsOpen(id, false, true);
    var rows = [{
      level: level,
      group: true,
      item: {
        kind: "bookmark", table: reportId || "", name: bookmark.name || "",
        id: id
      },
      cells: analysisReportCells(
        analysisNameCell(bookmark.name || "Bookmark", "group", {
          level: level, toggleId: id, open: open, menu: true
        }),
        "Bookmark",
        bookmark.group || "Group",
        null, null, null, false,
        { broken: 0 }
      )
    }];
    if (!open) return rows;
    if (full) {
      rows = rows.concat(
        analysisReportBookmarkVisualRows(bookmark, level + 1, id)
      );
    }
    rows = rows.concat(
      analysisReportBookmarkOptionRows(bookmark, level + 1, id)
    );
    if (full) {
      rows = rows.concat(
        analysisReportBookmarkPageRows(bookmark, level + 1, id)
      );
    }
    return rows;
  }
  export function analysisReportVisualRows(page, parentId, level, baseId, reportId) {
    var rows = [];
    var visuals = (page.visuals || []).filter(function (visual) {
      return String(visual.parent_id || "") === parentId;
    }).sort(function (left, right) {
      return (left.order_index || 0) - (right.order_index || 0);
    });
    visuals.forEach(function (visual) {
      var visualId = String(visual.visual_id || visual.visual_title || "");
      var id = baseId + ":v:" + visualId;
      var children = (page.visuals || []).filter(function (item) {
        return String(item.parent_id || "") === visualId;
      });
      var fields = visual.fields || visual.artifacts || [];
      var filters = visual.filters || [];
      var bookmarks = visual.bookmarks || [];
      var expandable = children.length > 0 || fields.length > 0 ||
        filters.length > 0 || bookmarks.length > 0;
      var open = analysisIsOpen(id, false, true);
      var broken = visual.is_group ? 0 : (visual.is_broken ? 1 : 0);
      rows.push({
        level: level,
        group: expandable,
        item: {
          kind: "visual", table: reportId || "", name: visualId,
          page: String(page.page_id || ""), id: id
        },
        cells: analysisReportCells(
          analysisNameCell(analysisReportVisualName(visual), "visual", {
            level: level, toggleId: expandable ? id : "", open: open,
            hidden: Boolean(visual.is_hidden), menu: true
          }),
          visual.is_group ? "visualGroup" : (visual.visual_type || "visual"),
          page.page_name || "",
          null, null, null, Boolean(visual.is_hidden),
          { broken: broken }
        )
      });
      if (!expandable || !open) return;
      if (children.length) {
        var childGroup = analysisReportGroupRow(
          "Visuals", "visual", "Type", "Visual", level + 1, id + ":children",
          { defaultOpen: true }
        );
        rows.push(childGroup.row);
        if (childGroup.open) {
          rows = rows.concat(
            analysisReportVisualRows(page, visualId, level + 2, id + ":children", reportId)
          );
        }
      }
      if (bookmarks.length) {
        var bookmarkGroup = analysisReportGroupRow(
          "Used in bookmarks", "bookmark", "Type", "Group",
          level + 1, id + ":bookmarks", { defaultOpen: true }
        );
        rows.push(bookmarkGroup.row);
        if (bookmarkGroup.open) {
          bookmarks.forEach(function (bookmark) {
            rows = rows.concat(
              analysisReportBookmarkRows(
                bookmark, level + 2, id + ":bookmarks", false, reportId
              )
            );
          });
        }
      }
      if (fields.length) {
        var fieldGroup = analysisReportGroupRow(
          "Artifacts used", "box", "Type", "Table",
          level + 1, id + ":artifacts", { defaultOpen: true }
        );
        rows.push(fieldGroup.row);
        if (fieldGroup.open) {
          rows = rows.concat(
            analysisReportFieldRows(fields, level + 2, id + ":artifacts")
          );
        }
      }
      filters.forEach(function (entry, index) {
        rows = rows.concat(
          analysisReportFilterRows(entry, level + 1, id + ":filter" + index, "")
        );
      });
    });
    return rows;
  }
  export function analysisReportPageRows(page, reportName, level, baseId, reportId) {
    var id = baseId + ":p:" + (page.page_id || page.page_name);
    var open = analysisIsOpen(id, false, true);
    var visuals = page.container_count != null
      ? page.container_count : (page.visual_count || 0);
    var rows = [{
      level: level,
      group: true,
      item: {
        kind: "page", table: reportId || "", name: String(page.page_id || page.page_name || ""),
        page: String(page.page_id || ""), id: id
      },
      cells: analysisReportCells(
        analysisNameCell(page.page_name || page.page_id || "(page)", "page", {
          level: level, toggleId: id, open: open,
          hidden: Boolean(page.is_hidden), menu: true
        }),
        "Page",
        reportName,
        visuals,
        null, null, Boolean(page.is_hidden),
        { broken: page.broken_visuals || 0 }
      )
    }];
    if (!open) return rows;
    var roots = (page.visuals || []).filter(function (visual) {
      return !String(visual.parent_id || "");
    });
    if (roots.length) {
      var visualGroup = analysisReportGroupRow(
        "Visuals", "visual", "Type", "Page", level + 1, id + ":visuals",
        { visuals: visuals, defaultOpen: true }
      );
      rows.push(visualGroup.row);
      if (visualGroup.open) {
        rows = rows.concat(
          analysisReportVisualRows(page, "", level + 2, id + ":visuals", reportId)
        );
      }
    }
    var bookmarks = page.bookmarks || [];
    if (bookmarks.length) {
      var bookmarkGroup = analysisReportGroupRow(
        "Used in bookmarks", "group", "Type", "Group",
        level + 1, id + ":bookmarks", { defaultOpen: true }
      );
      rows.push(bookmarkGroup.row);
      if (bookmarkGroup.open) {
        bookmarks.forEach(function (bookmark) {
          rows = rows.concat(
            analysisReportBookmarkRows(
              bookmark, level + 2, id + ":bookmarks", false, reportId
            )
          );
        });
      }
    }
    var pageFilters = page.page_filters || [];
    if (pageFilters.length) {
      var filterGroup = analysisReportGroupRow(
        "Page level filters", "filter", "Type", "Page",
        level + 1, id + ":page-filters", { defaultOpen: true }
      );
      rows.push(filterGroup.row);
      if (filterGroup.open) {
        pageFilters.forEach(function (entry, index) {
          rows = rows.concat(
            analysisReportFilterRows(
              entry, level + 2, id + ":pf" + index,
              page.page_name || reportName
            )
          );
        });
      }
    }
    return rows;
  }

  export function analysisReportMeasureRows(measures, level, reportId) {
    return (measures || []).map(function (measure) {
      var name = String(measure.name || measure.measure_name || "");
      var report = String(measure.report_id || reportId || "");
      return {
        level: level,
        item: {
          kind: "report-measure",
          table: "Report level measures",
          name: name,
          report: report
        },
        cells: analysisReportCells(
          analysisNameCell(name, "measure", { level: level, menu: true }),
          "Report level measure",
          String(measure.entity || ""),
          measure.visual_count == null ? null : measure.visual_count,
          null, null, false
        )
      };
    });
  }

  function analysisCustomVisualType(item) {
    var source = String(item.source || "");
    if (source === "Organizational") {
      return item.certified === true
        ? "Organizational Visual (Certified)"
        : "Organizational Visual";
    }
    if (source === "Private") return "Private Visual";
    return item.certified === true
      ? "AppSource Visual (Certified)"
      : "AppSource Visual";
  }

  export function analysisReportCustomVisualRows(visuals, level) {
    return (visuals || []).map(function (item) {
      var name = String(item.name || item.guid || "");
      var publisher = String(item.publisher || "");
      var email = String(item.publisher_email || "");
      var source = publisher
        ? (email ? publisher + " (" + email + ")" : publisher)
        : "\u2014";
      var nameHtml = analysisNameCell(name, "visual", { level: level });
      var tip = [item.version, item.appsource_url].filter(Boolean).join(" \u00b7 ");
      if (tip) {
        nameHtml = '<span title="' + escapeHtml(tip) + '">' + nameHtml + "</span>";
      }
      return {
        level: level,
        cells: analysisReportCells(
          nameHtml,
          analysisCustomVisualType(item),
          source,
          item.visual_count == null ? null : item.visual_count,
          null, null, false
        )
      };
    });
  }

  export function analysisRoleRows() {
    var result = state.analysis || {};
    var roles = result.roles || [];
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var typeFilter = getSelectValue("typeAnalyze") || "all";
    var rows = [];
    var memberCount = 0;
    var permissionCount = 0;

    function roleMatches(role) {
      if (typeFilter === "Member") return false;
      return !query || (role.name + " " + (role.model_permission || "")).toLowerCase().indexOf(query) !== -1;
    }

    function memberMatches(role, member) {
      if (typeFilter === "Role") return false;
      return !query || (
        member.name + " " + (member.member_id || "") + " " + (member.provider || "")
      ).toLowerCase().indexOf(query) !== -1 ||
        (role.name + " " + (role.id || "")).toLowerCase().indexOf(query) !== -1;
    }

    roles.forEach(function (role) {
      var members = (role.members || []).filter(function (member) {
        return memberMatches(role, member);
      });
      if (!roleMatches(role) && !members.length) return;
      var groupId = "role:" + (role.id || role.name);
      var open = analysisIsOpen(groupId, false);
      var status = (role.members || []).length || (role.permissions || []).length
        ? "Active" : "No members";
      rows.push({
        id: groupId,
        level: 0,
        group: true,
        numCols: [7],
        cells: [
          analysisNameCell(role.name, "role", {
            toggleId: groupId,
            open: open,
            level: 0
          }),
          "Role",
          "Model",
          "RLS",
          "—",
          "—",
          status,
          fmtInt((role.members || []).length),
          "—",
          "—",
          escapeHtml(role.model_permission || "—")
        ]
      });
      if (!open) return;
      members.forEach(function (member) {
        memberCount += 1;
        rows.push({
          id: groupId + ":member:" + (member.member_id || member.name),
          level: 1,
          cells: [
            analysisNameCell(member.name, "member", { level: 1 }),
            "Member",
            "Role " + role.name,
            escapeHtml(member.provider || "—"),
            escapeHtml(member.member_type || "—"),
            "—",
            "—",
            "—",
            escapeHtml(member.member_id || "—"),
            "—",
            escapeHtml(localDateTime(member.modified) || "—")
          ]
        });
      });
      (role.permissions || []).forEach(function (permission) {
        permissionCount += 1;
        rows.push({
          id: groupId + ":permission:" + (permission.table || ""),
          level: 1,
          cells: [
            analysisNameCell(permission.table || "—", "permission", { level: 1 }),
            "Table permission",
            "Role " + role.name,
            "RLS",
            "—",
            "—",
            permission.has_ols ? "OLS" : "—",
            "—",
            escapeHtml(analysisTruncate(permission.expression || "—", 90)),
            "—",
            "—"
          ]
        });
      });
    });

    return {
      headers: analysisTreeHeaders(false),
      widths: ["24%", "7%", "9%", "6%", "7%", "7%", "13%", "7%", "8%", "5%", "7%"],
      rows: rows,
      summary: fmtInt(roles.length) + " " + "roles" + " · " +
        fmtInt(memberCount) + " " + "members shown" + " · " +
        fmtInt(permissionCount) + " " + "table permissions"
    };
  }

  export function analysisTableInfo(name) {
    var tables = (state.analysis && state.analysis.tables) || [];
    return tables.filter(function (table) { return table.name === name; })[0] || {
      name: name, column_count: 0, measure_count: 0, size_bytes: 0,
      storage_mode: "", partition_count: 0, total_items: 0
    };
  }
