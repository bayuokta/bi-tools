/* Konstanta, label, dan helper bersama untuk halaman Analisa.
 * Modul ini tidak bergantung pada modul analisa lain: seluruh isinya boleh
 * dipakai tabel, menu, detail, dialog lineage, dan ekspor tanpa siklus impor. */

import { api, apiReady } from "../core/api.js";
import { getSelectValue, setSelectOptions, setSelectValue } from "../core/combo.js";
import { $, $$, escapeHtml } from "../core/dom.js";
import { decimalText, fmtInt, localDateTime } from "../core/format.js";
import { icon } from "../core/icons.js";
import { state } from "../core/state.js";

  export var ANALYSIS_CHEVRON = icon("chevron-right", "od-icon", 2);
  export var ANALYSIS_ICONS = {
    table: icon("table", "row-ico", 1.6),
    group: icon("rows-3", "row-ico", 1.6),
    column: icon("columns-2", "row-ico", 1.6),
    measure: icon("sigma", "row-ico", 1.7),
    aggregation: icon("sigma", "row-ico", 1.7),
    function: icon("square-function", "row-ico", 1.7),
    hierarchy: icon("network", "row-ico", 1.6),
    fieldParameter: icon("sliders-horizontal", "row-ico", 1.6),
    calculatedTable: icon("table-2", "row-ico", 1.6),
    calculationGroup: icon("layers", "row-ico", 1.6),
    calculation: icon("square-function", "row-ico", 1.7),
    kpi: icon("chart-line", "row-ico", 1.6),
    link: icon("link-2", "row-ico", 1.6),
    relationship: icon("link-2", "row-ico", 1.6),
    code: icon("code-xml", "row-ico", 1.7),
    query: icon("database", "row-ico", 1.6),
    datasource: icon("database", "row-ico", 1.6),
    mquery: icon("workflow", "row-ico", 1.6),
    mparameter: icon("sliders-horizontal", "row-ico", 1.6),
    mstep: icon("git-branch", "row-ico", 1.6),
    page: icon("file-text", "row-ico", 1.6),
    report: icon("file-chart-column", "row-ico is-accent", 1.6),
    visual: icon("chart-column", "row-ico", 1.6),
    filter: icon("filter", "row-ico", 1.6),
    hidden: icon("eye-off", "row-ico is-hidden", 1.6),
    bookmark: icon("bookmark", "row-ico", 1.6),
    role: icon("users", "row-ico", 1.6),
    member: icon("users", "row-ico", 1.6),
    permission: icon("lock", "row-ico", 1.6),
    security: icon("lock", "row-ico", 1.6),
    sort: icon("arrow-left-right", "row-ico", 1.6),
    model: icon("box", "row-ico", 1.6),
    usage: icon("chart-column", "row-ico", 1.6),
    indirect: icon("git-fork", "row-ico", 1.6),
    dependencies: icon("git-fork", "row-ico", 1.6)
  };
  export var MENU_ICONS = {
    more: icon("ellipsis-vertical", "", 2),
    expand: icon("chevron-down", "", 1.8),
    collapse: icon("chevron-up", "", 1.8),
    copy: icon("copy", "", 1.7),
    sigma: icon("square-function", "", 1.8),
    lineage: icon("git-branch", "", 1.6),
    graph: icon("network", "", 1.6),
    details: icon("table-properties", "", 1.6),
    raw: icon("braces", "", 1.7),
    filter: icon("filter", "", 1.6),
    dependencies: icon("git-fork", "", 1.6),
    table: icon("table", "", 1.6),
    model: icon("box", "", 1.6),
    report: icon("file-chart-column", "", 1.6),
    page: icon("file", "", 1.6),
    bookmark: icon("bookmark", "", 1.6),
    visual: icon("chart-column", "", 1.6),
    export: icon("download", "", 1.7),
    excel: icon("file-spreadsheet", "", 1.7),
    refresh: icon("refresh-cw", "", 1.7),
    settings: icon("settings", "", 1.6),
    check: icon("check", "", 1.8),
    hidden: icon("eye-off", "", 1.6),
    chevron: icon("chevron-right", "", 1.8)
  };
  export var LINEAGE_KIND_LABELS = {
    column: "Column",
    measure: "Measure",
    table: "Table",
    report: "Report",
    page: "Page",
    visual: "Visual",
    filter: "Filter",
    sort: "Sort",
    relationship: "Relationship",
    hierarchy: "Hierarchy",
    security: "Security",
    "field-parameter": "Field parameter",
    calculation: "Calculation",
    kpi: "KPI",
    mquery: "M query",
    mstep: "M step",
    datasource: "Datasource",
    more: "More",
    usage: "Usage"
  };
  export var LINEAGE_KIND_ICONS = {
    column: "column",
    measure: "measure",
    table: "table",
    report: "report",
    page: "page",
    visual: "visual",
    filter: "filter",
    sort: "sort",
    relationship: "relationship",
    hierarchy: "hierarchy",
    security: "security",
    "field-parameter": "fieldParameter",
    calculation: "calculation",
    kpi: "kpi",
    mquery: "mquery",
    mstep: "mstep",
    datasource: "datasource",
    more: "group",
    usage: "usage"
  };
  export var LINEAGE_CATEGORIES = [
    ["all", "All dependencies"],
    ["measures", "Measures"],
    ["columns", "Columns"],
    ["relationships", "Relationships"],
    ["sorting", "Sorting"],
    ["security", "Security"],
    ["field-parameters", "Field parameters"],
    ["reports", "Reports & visuals"],
    ["calculations", "Calculations"]
  ];
  export var LINEAGE_ORIGIN_LABELS = {
    sql: "SQL Server",
    "analysis services": "Analysis Services",
    bigquery: "BigQuery",
    snowflake: "Snowflake",
    postgresql: "PostgreSQL",
    mysql: "MySQL",
    oracle: "Oracle",
    teradata: "Teradata",
    db2: "DB2",
    "sap hana": "SAP HANA",
    "sap bw": "SAP BW",
    sybase: "Sybase",
    informix: "Informix",
    odbc: "ODBC",
    dataverse: "Dataverse",
    dataflow: "Power BI Dataflow",
    dataset: "Dataset",
    "usage metrics": "Usage Metrics",
    file: "File",
    googlesheets: "Google Sheets",
    "azure storage": "Azure Storage",
    web: "Web",
    odata: "OData",
    sharepoint: "SharePoint",
    inline: "Inline table",
    table: "Table"
  };
  export var DETAIL_GROUPS = [
    ["model_dependencies", "Model dependencies"],
    ["relationship_dependencies", "Relationships"],
    ["sorting_dependencies", "Sorting"],
    ["sort_dependencies", "Sort usage"],
    ["hierarchy_dependencies", "Hierarchy"],
    ["field_parameter_dependencies", "Field parameters"],
    ["calculation_item_dependencies", "Calculation items"],
    ["calc_table_dependencies", "Calculated tables"],
    ["calc_table_column_dependencies", "Calculated table columns"],
    ["row_level_security_dependencies", "Row level security"],
    ["key_column_dependencies", "Key columns"],
    ["kpi_dependencies", "KPIs"],
    ["power_query_dependencies", "Power Query"],
    ["visual_dependencies", "Visuals"],
    ["visual_level_filters_dependencies", "Visual level filters"],
    ["page_level_filters_dependencies", "Page level filters"],
    ["report_level_filters_dependencies", "Report level filters"]
  ];
  export var USAGE_FLAG_LABELS = {
    is_used_model: "Model",
    is_used_relationships: "Relationships",
    is_used_sorting: "Sorting",
    is_used_calc_tables: "Calc tables",
    is_used_hierarchy: "Hierarchy",
    is_used_field_parameters: "Field parameters",
    is_used_calculation_items: "Calculation items",
    is_used_visuals: "Visuals",
    is_used_visual_level_filters: "Visual filters",
    is_used_page_level_filters: "Page filters",
    is_used_report_level_filters: "Report filters",
    is_used_row_level_security: "Row level security",
    is_used_kpis: "KPIs",
    is_used_power_query: "Power Query",
    is_used_key: "Key column"
  };
  export var UNSUPPORTED_LABELS = {
    is_used_default_label: "Default label",
    is_used_visual_calculations: "Visual calculations",
    is_used_mobile: "Mobile layout",
    is_used_paginated: "Paginated reports",
    is_used_excel: "Excel",
    is_used_dynamic_param: "Dynamic parameters",
    is_used_change_detection: "Change detection",
    is_used_udf: "User-defined functions",
    is_used_calendars: "Calendars",
    is_used_group_by_columns: "Group-by columns",
    is_used_model_extension: "Model extension",
    ignored_in_build_dependencies: "Build dependency ignore",
    default_label_dependencies: "Default label",
    mobile_layout_dependencies: "Mobile layout",
    visual_calculations_dependencies: "Visual calculations",
    dynamic_param_dependencies: "Dynamic parameters",
    change_detection_dependencies: "Change detection",
    udf_dependencies: "User-defined functions",
    calendar_dependencies: "Calendars",
    group_by_columns_dependencies: "Group-by columns",
    model_extension_dependencies: "Model extension"
  };
  export var ANALYSIS_TABS = {
    all: {
      placeholder: "Column, measure, or table name",
      filters: [["all", "All types"], ["columns", "Columns"], ["measures", "Measure"], ["hierarchies", "Hierarchies"], ["functions", "Functions"]],
      unused: true,
      expandable: true
    },
    tables: {
      placeholder: "Table, column, or measure name",
      filters: [["all", "All types"], ["columns", "Columns"], ["measures", "Measure"]],
      unused: true,
      expandable: true
    },
    relationships: {
      placeholder: "Relationship or column name",
      filters: [["all", "All statuses"], ["active", "Active"], ["inactive", "Inactive"]],
      unused: false,
      expandable: false
    },
    roles: {
      placeholder: "Role or member name",
      filters: [["all", "All types"], ["Role", "Role"], ["Member", "Member"]],
      unused: false,
      expandable: true
    },
    report: {
      placeholder: "Report, page, or workspace name",
      filters: [["all", "All statuses"], ["used", "Used"], ["unused", "Unused"]],
      unused: false,
      expandable: true
    },
    dax: {
      placeholder: "Measure, calculated column/table, function, or DAX expression",
      filters: [
        ["all", "All types"],
        ["Measure", "Measure"],
        ["Calculated Column", "Calculated Column"],
        ["Calculated Table", "Calculated Table"],
        ["Field param. table", "Field param. table"],
        ["User-defined function", "User-defined function"]
      ],
      unused: false,
      expandable: true
    },
    m: {
      placeholder: "Table, M query, parameter, or expression",
      filters: [["all", "All types"], ["Table", "Table"], ["M Query", "M Query"], ["M Parameter", "M Parameter"], ["M Function", "M Function"]],
      unused: false,
      expandable: true
    },
    unloaded: {
      placeholder: "Unloaded query or parameter",
      filters: [["all", "All types"], ["M Query", "M Query"], ["M Parameter", "M Parameter"], ["M Function", "M Function"]],
      unused: false,
      expandable: true
    },
    health: {
      placeholder: "Rule, object, or report name",
      filters: [
        ["all", "All severities"],
        ["critical", "Critical"],
        ["warning", "Warning"],
        ["info", "Info"]
      ],
      unused: false,
      expandable: false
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
        ["Naming Conventions", "Naming Conventions"]
      ],
      unused: false,
      expandable: true
    },
    sources: {
      placeholder: "Workspace, model, Power BI table, or source table",
      filters: [["all", "All types"]],
      unused: false,
      expandable: false
    }
  };
  export var ANALYSIS_STATUS_ORDER = {
    "Unused": 0,
    "Needs review": 1,
    "Used": 2,
    "Must keep": 3
  };

  export function analysisPayload() {
    return {
      workspace_id: getSelectValue("wsSelect"),
      dataset_id: getSelectValue("modelSelect"),
      include_reports: $("#includeReports").checked,
      include_other_workspaces: $("#includeOther").checked,
      include_personal: $("#includePersonal").checked
    };
  }

  export function analysisFmtBytes(bytes) {
    var value = Number(bytes || 0);
    if (!value) return "0 B";
    var mb = value / 1048576;
    if (mb >= 1024) return decimalText((mb / 1024).toFixed(2)) + " GB";
    if (mb >= 1) return decimalText(mb.toFixed(1)) + " MB";
    return (value / 1024).toFixed(0) + " KB";
  }

  export var ANALYSIS_STATUS_LABELS = {
    "Unused": "Unused",
    "Needs review": "Needs review",
    "Used": "Used",
    "Must keep": "Must keep"
  };

  export function tStatus(status) {
    var english = ANALYSIS_STATUS_LABELS[status];
    return english ? (english) : status;
  }

  export function analysisStatusChip(status) {
    var map = {
      "Unused": "chip-danger",
      "Needs review": "chip-warn",
      "Used": "chip-ok",
      "Must keep": "chip-accent"
    };
    return '<span class="chip ' + (map[status] || "chip-idle") +
      '"><span class="dot"></span>' + escapeHtml(tStatus(status) || "-") + "</span>";
  }

  export function analysisStatusCell(status) {
    if (["Unused", "Needs review", "Used", "Must keep"].indexOf(status) !== -1) {
      return analysisStatusChip(status);
    }
    return escapeHtml(status || "");
  }

  export function analysisReportUrl(workspaceId, reportId) {
    if (!workspaceId || !reportId) return "";
    return "https://app.powerbi.com/groups/" + encodeURIComponent(workspaceId) +
      "/reports/" + encodeURIComponent(reportId);
  }

  export function analysisCoverageSuffix(result) {
    if (!result) return "";
    if (result.coverage_complete) return " · full coverage";
    return result.coverage ? " · " + result.coverage : " · partial coverage";
  }

  export function analysisTabConfig(name) {
    return ANALYSIS_TABS[name] || ANALYSIS_TABS.all;
  }

  export function analysisApplyPrefs(settings) {
    state.analysisSettings = settings || {};
    state.analysisObjectFilter = settings.object_filter || "all";
    $("#unusedOnly").checked = Boolean(settings.unused_only);
    $("#includeReports").checked = settings.include_reports !== false;
    $("#includeOther").checked = settings.include_other_workspaces !== false;
    $("#includePersonal").checked = Boolean(settings.include_personal);
    analysisSyncReportOptions();
    state.analysisSort = settings.sort_column || "default";
    state.analysisSortDesc = Boolean(settings.sort_desc);
  }

  export function analysisSyncReportOptions() {
    // Opsi workspace tetap bisa diubah walau pemakaian report dimatikan; server
    // mengabaikannya saat include_reports=False. Hint menjelaskan hal itu.
    $("#includeOther").disabled = false;
    $("#includePersonal").disabled = false;
    var hint = $("#analysisReportHint");
    if (hint) hint.hidden = $("#includeReports").checked;
  }

  export function analysisSavePrefs() {
    if (!apiReady()) return Promise.resolve(null);
    return api().post("/api/analysis/preferences", {
      object_filter: ["all", "columns", "measures", "hierarchies", "functions"].includes(state.analysisObjectFilter)
        ? state.analysisObjectFilter : "all",
      unused_only: $("#unusedOnly").checked,
      include_reports: $("#includeReports").checked,
      include_other_workspaces: $("#includeOther").checked,
      include_personal: $("#includePersonal").checked,
      sort_column: state.analysisSort,
      sort_desc: state.analysisSortDesc
    }).then(function (data) {
      state.analysisSettings = data;
      return data;
    }).catch(function () {
      return null;
    });
  }

  export function analysisNote(result) {
    var stamp = localDateTime(result.analyzed_at);
    var text = "Updated " + (stamp || "-") + ".";
    if (result.reports_included === false) {
      text = "Model only — report usage not included." + " " + text;
    }
    return text;
  }

  export function analysisExportState() {
    var button = $("#exportXlsx");
    if (!button) return;
    var sources = state.analysisTab === "sources";
    var sourceRows = sources && state.tableSources
      ? (state.tableSources.rows || []).length : 0;
    var canExport = sourceRows > 0 || (!sources && (state.analysisTab === "all" ||
      state.analysisTab === "tables" ||
      state.analysisTab === "report" ||
      state.analysisTab === "relationships" ||
      state.analysisTab === "dax" ||
      state.analysisTab === "m" ||
      state.analysisTab === "bestpractice" ||
      state.analysisTab === "unloaded" ||
      state.analysisTab === "health" ||
      state.analysisTab === "roles"));
    var label = "Export Result";
    if (sources) label = "Export table sources";
    else if (state.analysisTab === "tables") label = "Export tables";
    else if (state.analysisTab === "report") label = "Export reports";
    else if (state.analysisTab === "relationships") label = "Export relationships";
    else if (state.analysisTab === "dax") label = "Export DAX expressions";
    else if (state.analysisTab === "m") label = "Export M expressions";
    else if (state.analysisTab === "bestpractice") label = "Export best practice";
    else if (state.analysisTab === "unloaded") label = "Export unloaded power query";
    else if (state.analysisTab === "health") label = "Export health";
    else if (state.analysisTab === "roles") label = "Export roles";
    var hasData = sources ? sourceRows > 0 : Boolean(state.analysis);
    button.disabled = !hasData || !canExport;
    button.textContent = (canExport || sources) ? label : "Export (coming soon)";
    button.title = canExport ? label
      : (sources ? "Build the table mapping first" : "Coming soon");
    button.setAttribute(
      "aria-disabled",
      hasData && canExport ? "false" : "true"
    );
  }

  export function analysisApplyTabTools(name, reset) {
    var config = analysisTabConfig(name);
    $("#searchAnalyze").placeholder = config.placeholder;
    $("#toolTypeWrap").hidden = config.filters.length < 2;
    $("#toolUnusedWrap").hidden = !config.unused;
    $("#expandRows").hidden = !config.expandable;
    $("#collapseRows").hidden = !config.expandable;
    $("#relViewSwitch").hidden = name !== "relationships";
    $("#healthRulesInfo").hidden = name !== "health";
    $("#bpRulesInfo").hidden = name !== "bestpractice";
    analysisExportState();
    if (name === "relationships") analysisSyncRelView();
    var options = config.filters.map(function (pair) {
      return { value: pair[0], label: pair[1] };
    });
    setSelectOptions("typeAnalyze", options, null);
    if (reset) state.analysisObjectFilter = "all";
    var desired = reset ? "all" : (state.analysisObjectFilter || "all");
    var valid = options.some(function (item) { return item.value === desired; });
    setSelectValue("typeAnalyze", valid ? desired : "all");
  }

  export function analysisSyncRelView() {
    $$("#relViewSwitch [data-rel-view]").forEach(function (button) {
      button.setAttribute(
        "aria-pressed",
        button.getAttribute("data-rel-view") === state.relView ? "true" : "false"
      );
    });
  }

  export function analysisCounts() {
    var result = state.analysis;
    var counts = {
      all: 0, tables: 0, relationships: 0, roles: 0, report: 0, dax: 0, m: 0,
      unloaded: 0, health: 0,
      bestpractice: 0
    };
    if (!result) return counts;
    var totals = result.totals || {};
    counts.all = (totals.columns || 0) + (totals.measures || 0) +
      (totals.report_measures || 0) + (totals.hierarchies || 0) +
      (totals.functions || 0);
    counts.tables = (result.tables || []).length;
    counts.relationships = (result.relationships || []).length;
    counts.roles = (result.roles || []).length;
    counts.report = (result.reports || []).length;
    counts.dax = analysisDaxObjects().length;
    counts.m = (result.m_queries || []).length;
    counts.unloaded = (result.unloaded_queries || []).length;
    counts.health = ((result.health && result.health.items) || []).length;
    counts.bestpractice = ((result.best_practice && result.best_practice.items) || []).length;
    return counts;
  }

  export function analysisCalculatedColumns() {
    return ((state.analysis && state.analysis.columns) || []).filter(function (column) {
      return Boolean(column.expression) && Boolean(column.is_calculated);
    });
  }

  export function analysisDaxObjects() {
    var result = state.analysis;
    if (!result) return [];
    var source = (result.dataset && result.dataset.name) || "";
    var rows = [];
    (result.functions || []).forEach(function (fn) {
      rows.push({
        kind: "function", name: fn.name, table: "", type: "User-defined function",
        status: fn.status, uses: fn.uses || 0, has_error: null, violations: 0,
        source: source, source_type: "Semantic model",
        lineage_tag: fn.lineage_tag || "", display_folder: "",
        description: fn.description || "", expression: fn.expression || ""
      });
    });
    (result.measures || []).forEach(function (measure) {
      rows.push({
        kind: "measure", name: measure.name, table: measure.table || "",
        type: "Measure", status: measure.status, uses: measure.uses || 0,
        has_error: Boolean(measure.has_error), violations: 0,
        source: source, source_type: "Semantic model",
        lineage_tag: measure.lineage_tag || "",
        display_folder: measure.display_folder || "",
        description: measure.description || "",
        expression: measure.expression || ""
      });
    });
    (result.report_measures || []).forEach(function (measure) {
      rows.push({
        kind: "report-measure", name: measure.name,
        table: "Report level measures", type: "Measure",
        status: measure.status, uses: measure.uses || 0,
        has_error: null, violations: 0,
        source: measure.report_name || measure.source || "",
        source_type: "Report",
        report_id: measure.report_id || "",
        lineage_tag: "",
        display_folder: measure.display_folder || measure.entity || "",
        description: measure.description || "",
        expression: measure.expression || ""
      });
    });
    analysisCalculatedColumns().forEach(function (column) {
      rows.push({
        kind: "column", name: column.name, table: column.table || "",
        type: "Calculated Column", status: column.status, uses: column.uses || 0,
        has_error: Boolean(column.has_error), violations: 0,
        source: source, source_type: "Semantic model",
        lineage_tag: column.lineage_tag || "",
        display_folder: column.display_folder || "",
        description: column.description || "",
        expression: column.expression || ""
      });
    });
    (result.tables || []).forEach(function (table) {
      if (!table.is_calculated_table || table.is_calculation_group) return;
      rows.push({
        kind: "table", name: table.name, table: "", type: table.is_field_parameter
          ? "Field param. table" : "Calculated Table",
        status: "", uses: 0, has_error: null, violations: 0,
        source: source, source_type: "Semantic model",
        lineage_tag: table.lineage_tag || "", display_folder: "",
        description: table.description || "", expression: table.expression || ""
      });
    });
    return rows;
  }

  export function analysisExpressionPreview(text) {
    var lines = String(text || "").split(/\r?\n/);
    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i].trim();
      if (line) return line;
    }
    return "";
  }

  export function analysisTabCounts() {
    var counts = analysisCounts();
    $("#tabCountAll").textContent = state.analysis ? fmtInt(counts.all) : "";
    $("#tabCountTables").textContent = state.analysis ? fmtInt(counts.tables) : "";
    $("#tabCountRelationships").textContent = state.analysis ? fmtInt(counts.relationships) : "";
    $("#tabCountRoles").textContent = state.analysis ? fmtInt(counts.roles) : "";
    $("#tabCountReport").textContent = state.analysis ? fmtInt(counts.report) : "";
    $("#tabCountDax").textContent = state.analysis ? fmtInt(counts.dax) : "";
    $("#tabCountM").textContent = state.analysis ? fmtInt(counts.m) : "";
    $("#tabCountUnloaded").textContent = state.analysis
      ? fmtInt(counts.unloaded) : "";
    $("#tabCountHealth").textContent = state.analysis ? fmtInt(counts.health) : "";
    $("#tabCountBestPractice").textContent = state.analysis
      ? fmtInt(counts.bestpractice) : "";
    var sourceCount = $("#tabCountSources");
    if (sourceCount) {
      sourceCount.textContent = state.tableSources
        ? fmtInt((state.tableSources.rows || []).length) : "";
    }
  }

  export function analysisNameCell(name, icon, options) {
    options = options || {};
    var html = '<div class="name-cell">';
    if (options.toggleId) {
      html += '<button type="button" class="row-toggle" data-analysis-toggle="' +
        escapeHtml(options.toggleId) + '" aria-expanded="' +
        (options.open ? "true" : "false") + '" aria-label="' +
        (options.open ? "Collapse " : "Expand ") + escapeHtml(name) + '">' +
        ANALYSIS_CHEVRON + "</button>";
    } else if (options.level) {
      html += '<span class="row-toggle" aria-hidden="true"></span>';
    }
    if (icon && ANALYSIS_ICONS[icon]) html += ANALYSIS_ICONS[icon];
    if (options.hidden && ANALYSIS_ICONS.hidden) html += ANALYSIS_ICONS.hidden;
    var label = options.href
      ? '<a class="analysis-link" href="' + escapeHtml(options.href) +
        '" target="_blank" rel="noopener">' + escapeHtml(name) + "</a>"
      : escapeHtml(name);
    html += '<span class="name-text" title="' + escapeHtml(name) + '">' +
      label + "</span>";
    if (options.menu) {
      html += '<button type="button" class="row-menu-btn" data-analysis-menu ' +
        'aria-haspopup="menu" aria-expanded="false" aria-label="' +
        escapeHtml("Item actions") + '" title="' +
        escapeHtml("Item actions") + '">' + MENU_ICONS.more + "</button>";
    }
    html += "</div>";
    return html;
  }

  export function analysisIsOpen(id, defaultOpen, ignoreQuery) {
    // Tombol Expand/Collapse all menang, lalu pilihan eksplisit pengguna pada
    // baris itu. Dengan begitu baris tetap bisa ditutup saat ada kata kunci.
    if (state.analysisForceOpen === true || state.analysisForceOpen === false) {
      return state.analysisForceOpen;
    }
    if (Object.prototype.hasOwnProperty.call(state.analysisOpen, id)) {
      return Boolean(state.analysisOpen[id]);
    }
    var query = ($("#searchAnalyze").value || "").trim();
    if (query && !ignoreQuery) return true;
    return Boolean(defaultOpen);
  }

  // -- Menu konteks baris analisa -----------------------------------------
  export function analysisFindItem(kind, table, name, report) {
    var result = state.analysis;
    if (!result) return null;
    var list;
    if (kind === "function") list = result.functions || [];
    else if (kind === "hierarchy") list = result.hierarchies || [];
    else if (kind === "report-measure") list = result.report_measures || [];
    else list = kind === "measure" ? (result.measures || []) : (result.columns || []);
    var wantTable = String(table || "").toLowerCase();
    var wantName = String(name || "").toLowerCase();
    for (var index = 0; index < list.length; index += 1) {
      var item = list[index];
      if (String(item.name || "").toLowerCase() !== wantName) continue;
      if (kind === "function") return item;
      if (kind === "report-measure") {
        if (!report || String(item.report_id || "") === String(report)) {
          return item;
        }
        continue;
      }
      if (String(item.table || "").toLowerCase() === wantTable) return item;
    }
    return null;
  }

  export function analysisItemLabel(item, kind) {
    if (kind === "function") return String(item.name || "");
    if (kind === "table") return String(item.name || item.table || "");
    if (kind === "report-measure") {
      return "Report level measures[" + item.name + "]";
    }
    if (kind === "hierarchy") {
      return "'" + item.table + "'[" + item.name + "]";
    }
    return "'" + item.table + "'[" + item.name + "]";
  }

  export function analysisTargetLabel(target) {
    return analysisItemLabel(target, target.kind);
  }

  export function analysisRowTarget(node) {
    return {
      kind: node.getAttribute("data-item-kind") || "column",
      table: node.getAttribute("data-item-table") || "",
      name: node.getAttribute("data-item-name") || "",
      page: node.getAttribute("data-item-page") || "",
      id: node.getAttribute("data-item-id") || "",
      report: node.getAttribute("data-item-report") || ""
    };
  }

  export function analysisFindReport(reportId) {
    var wanted = String(reportId || "");
    return ((state.analysis && state.analysis.reports) || []).filter(
      function (report) {
        return String(report.report_id || "") === wanted;
      }
    )[0] || null;
  }

  export var DEPENDENCY_CATEGORY_GROUPS = {
    model: ["model_dependencies"],
    visual: ["visual_dependencies", "artifact_dependencies"],
    visual_filters: ["visual_level_filters_dependencies"],
    filters: [
      "visual_level_filters_dependencies",
      "page_level_filters_dependencies",
      "report_level_filters_dependencies"
    ],
    sort: ["sort_dependencies"]
  };

  export var PROPERTY_HELP = {
    "Name": "Object name as stored in the tabular model (TOM Name).",
    "Model": "Semantic model (Tabular database) that owns this object.",
    "Table": "Table that owns this column, measure, or hierarchy.",
    "Type": "Object type defined by the Tabular Object Model (for example Column, Calculated column, Measure, or Table).",
    "Data type": "Data type defined for the column in the model (TOM DataType).",
    "Size": "Total in-memory size calculated from VertiPaq DMV metadata: data, hierarchy, and dictionary. This is not the .pbix file size.",
    "Cardinality": "Number of distinct values in the column, calculated from the model column statistics.",
    "Data size": "Size of the column data segments reported by the VertiPaq storage engine.",
    "Hierarchy size": "Size of the column attribute hierarchy reported by the VertiPaq storage engine.",
    "Dictionary size": "Size of the column dictionary reported by the VertiPaq storage engine.",
    "Rows": "Number of rows in the table or column reported by the model.",
    "Format string": "Format string used by client tools to display values (TOM FormatString).",
    "Display folder": "Folder used to organize fields in client tools (TOM DisplayFolder).",
    "Hidden": "Whether the object is hidden from client visualization tools (TOM IsHidden).",
    "Status": "Usage verdict from this analysis.",
    "Reason": "Explanation for the usage verdict.",
    "Lineage tag": "Stable lineage identifier used by Power BI to bind objects across semantic models (TOM LineageTag, compatibility level 1540 or higher).",
    "Annotation": "Annotations attached to the object: name/value pairs used to extend the model schema (TOM Annotations).",
    "Description": "Description visible to developers and administrators (TOM Description).",
    "Columns": "Number of columns in the table, excluding internal row-number columns.",
    "Measures": "Number of measures in the table.",
    "Hierarchies": "Number of explicit hierarchies in the table.",
    "Storage mode": "Table storage mode reported by its partitions, such as Import, DirectQuery, Dual, or DirectLake.",
    "Partitions": "Number of partitions that define the table data source.",
    "Table uses": "Number of usage points counted by this analysis.",
    "Used objects": "Number of columns and measures with a used or must-keep verdict.",
    "Levels": "Ordered levels of the hierarchy.",
    "Level count": "Number of levels in the hierarchy.",
    "ID": "Internal object ID reported by the model metadata.",
    "Sort by column": "Column used to sort the values of this column (TOM SortByColumn).",
    "Summarize by": "Default summarization behavior for the column.",
    "Data category": "Data category that tells client tools how to interpret the column (TOM DataCategory).",
    "Has error": "Whether the model reports an error for this object."
  };

  export function analysisItemMatches(item, kind, query, type, unusedOnly) {
    if (type === "columns" && kind !== "column") return false;
    if (
      type === "measures" &&
      kind !== "measure" &&
      kind !== "report-measure"
    ) {
      return false;
    }
    if (type === "hierarchies" && kind !== "hierarchy") return false;
    if (type === "functions" && kind !== "function") return false;
    if (unusedOnly && item.status !== "Unused") return false;
    if (!query) return true;
    return [item.name, item.table, item.source, item.entity, item.data_type,
      item.status, item.reason, item.expression, item.levels, kind]
      .join(" ").toLowerCase().indexOf(query) !== -1;
  }

  export var HEALTH_RULES = {
    column_error: "Column has an error",
    measure_error: "Measure has an error",
    unused_table: "Unused table",
    isolated_table: "Table has no relationship",
    bidirectional_relationship: "Bidirectional relationship",
    many_to_many_relationship: "Many-to-many relationship",
    inactive_relationship: "Inactive relationship",
    auto_relationship: "Auto-detected relationship",
    large_dictionary: "Large column dictionary",
    unused_calculated_column: "Unused calculated column",
    page_without_visuals: "Page has no visuals",
    hidden_page_with_visuals: "Hidden page with visuals",
    missing_theme: "Report has no theme",
    broken_visual: "Visual has unmapped fields"
  };

  export var HEALTH_RULE_HELP = [
    {
      rule: "column_error",
      severity: "critical",
      description: "The model reports an error for this column.",
      source: "TMSCHEMA_COLUMNS (ErrorMessage)",
      action: "Open Column details and fix the DAX or data type error in Power BI Desktop, then run the analysis again."
    },
    {
      rule: "measure_error",
      severity: "critical",
      description: "The model reports an error for this measure.",
      source: "TMSCHEMA_MEASURES (ErrorMessage)",
      action: "Open Measure details and fix the DAX expression in Power BI Desktop, then run the analysis again."
    },
    {
      rule: "unused_table",
      severity: "warning",
      description: "Every column and measure in this table has the status Not used.",
      source: "Column and measure verdicts from this analysis",
      action: "Confirm the table is not needed by any report or model object before removing it."
    },
    {
      rule: "isolated_table",
      severity: "warning",
      description: "This table has no relationship to any other table.",
      source: "TMSCHEMA_RELATIONSHIPS",
      action: "Check whether the table should be connected to the model or is intentionally standalone."
    },
    {
      rule: "bidirectional_relationship",
      severity: "warning",
      description: "This relationship filters in both directions.",
      source: "TMSCHEMA_RELATIONSHIPS (CrossFilteringBehavior)",
      action: "Keep bidirectional filtering only where required; otherwise switch it to a single direction."
    },
    {
      rule: "many_to_many_relationship",
      severity: "warning",
      description: "Both sides of this relationship have many-side cardinality.",
      source: "TMSCHEMA_RELATIONSHIPS (FromCardinality and ToCardinality)",
      action: "Review the model design; many-to-many relationships often need a bridge table."
    },
    {
      rule: "inactive_relationship",
      severity: "info",
      description: "This relationship is inactive.",
      source: "TMSCHEMA_RELATIONSHIPS (IsActive)",
      action: "Confirm it is used with USERELATIONSHIP; remove it if it is no longer needed."
    },
    {
      rule: "auto_relationship",
      severity: "info",
      description: "Power BI created this relationship automatically.",
      source: "RelationshipIsAuto or AutoDetected_ relationship name",
      action: "Review the name, columns, and cardinality; recreate it explicitly if it should be part of the model."
    },
    {
      rule: "large_dictionary",
      severity: "warning",
      description: "The column dictionary takes at least half of the column size.",
      source: "DISCOVER_STORAGE_TABLE_COLUMNS (DICTIONARY_SIZE)",
      threshold: "At least 50% of column size and at least 1 MB.",
      action: "Confirm the column is required; reduce distinct text values, change the data type, or hide it from report authors."
    },
    {
      rule: "unused_calculated_column",
      severity: "info",
      description: "This calculated column is not used and still consumes memory.",
      source: "Column verdict and VertiPaq storage sizes",
      action: "Remove the calculated column if no report, relationship, or model object needs it."
    },
    {
      rule: "page_without_visuals",
      severity: "warning",
      description: "This report page has no visuals.",
      source: "Report definition (usage_page.visual_count)",
      action: "Remove the empty page or add the missing content."
    },
    {
      rule: "hidden_page_with_visuals",
      severity: "info",
      description: "This page is hidden but still contains visuals.",
      source: "Report definition (page visibility)",
      action: "Confirm it is a tooltip or navigation page; otherwise unhide or remove it."
    },
    {
      rule: "missing_theme",
      severity: "info",
      description: "The report does not use a custom theme.",
      source: "Report definition (theme)",
      action: "Optional: apply a theme for consistent formatting. This is informational only."
    },
    {
      rule: "broken_visual",
      severity: "critical",
      description: "The visual references fields that cannot be mapped to the model.",
      source: "Report scan (usage_unresolved)",
      action: "Open Report results, inspect the visual, and fix or remove the broken field references."
    }
  ];

  export var BP_STATUS_LABELS = {
    violation: "Violation",
    pass: "Pass",
    not_evaluated: "Not evaluated",
    needs_coverage: "Needs coverage"
  };

  export function analysisSortItems(items) {
    if (!state.analysisSort || state.analysisSort === "default") return items.slice();
    var key = state.analysisSort;
    var desc = state.analysisSortDesc;
    return items.slice().sort(function (left, right) {
      var a = left[key];
      var b = right[key];
      if (key === "size") {
        a = Number(left.size_bytes || 0);
        b = Number(right.size_bytes || 0);
      } else if (["uses", "pages", "visuals", "fields", "unresolved", "used", "rule_score", "severity"].includes(key)) {
        a = Number(a || 0);
        b = Number(b || 0);
      } else if (key === "status") {
        a = ANALYSIS_STATUS_ORDER[left.status] == null ? 99 : ANALYSIS_STATUS_ORDER[left.status];
        b = ANALYSIS_STATUS_ORDER[right.status] == null ? 99 : ANALYSIS_STATUS_ORDER[right.status];
      } else if (key === "severity") {
        a = Number(left.severity_rank == null ? 99 : left.severity_rank);
        b = Number(right.severity_rank == null ? 99 : right.severity_rank);
      } else if (key === "has_error" || key === "is_active") {
        a = left[key] ? 1 : 0;
        b = right[key] ? 1 : 0;
      } else if (key === "type" && left.type == null) {
        a = "relationship";
        b = "relationship";
      } else {
        a = String(a == null ? "" : a).toLowerCase();
        b = String(b == null ? "" : b).toLowerCase();
      }
      if (a < b) return desc ? 1 : -1;
      if (a > b) return desc ? -1 : 1;
      return 0;
    });
  }

  export function analysisTruncate(text, size) {
    var value = String(text || "");
    return value.length > size ? value.slice(0, size - 1) + "…" : value;
  }

  export var REL_NODE_W = 152;
  export var REL_NODE_H = 58;
  export var REL_COL_GAP = 88;
  export var REL_ROW_GAP = 22;
  export var REL_PAD = 30;
  export var REL_LANE_STEPS = [0, -12, 12, -24, 24, -36, 36, -48, 48, -60, 60, -72, 72, -90, 90, -108, 108, -126, 126];