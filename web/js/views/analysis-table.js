/* Tabel hasil Analisa: ringkasan, header, render baris semua tab, kartu
 * statistik, sinkronisasi tab/sort, dan detail report lazy. Modul ini
 * memakai baris tabel, menu, dan kanvas Relationships tanpa siklus. */

import { getSelectValue } from "../core/combo.js";
import { $, $$, escapeHtml } from "../core/dom.js";
import { highlightCode } from "../core/highlight.js";
import { state } from "../core/state.js";
import { api, apiReady } from "../core/api.js";
import { setChip } from "../core/ui.js";
import { addLog } from "../core/jobs.js";
import {
  ANALYSIS_TABS,
  MENU_ICONS,
  analysisApplyTabTools,
  analysisCoverageSuffix,
  analysisExportState,
  analysisFmtBytes,
  analysisIsOpen,
  analysisNameCell,
  analysisReportUrl,
  analysisSavePrefs,
  analysisTabCounts,
} from "./analysis-shared.js";
import {
  analysisBestPracticeRows,
  analysisDaxRows,
  analysisFlatRows,
  analysisHealthRows,
  analysisMRows,
  analysisPracticeTitle,
  analysisRelationshipRows,
  analysisRenderBestPracticeSummary,
  analysisReportBookmarkRows,
  analysisReportCells,
  analysisReportCustomVisualRows,
  analysisReportFilterRows,
  analysisReportGroupRow,
  analysisReportMeasureRows,
  analysisReportPageRows,
  analysisRoleRows,
  analysisTreeView,
  analysisUnloadedRows,
} from "./analysis-rows.js";
import {
  analysisCloseMenu,
} from "./analysis-menu.js";
import { analysisSourcesRender } from "./analysis-sources.js";
import {
  analysisRenderGraph,
} from "./analysis-graph.js";

  export function analysisHead(headers) {
    return "<tr>" + headers.map(function (header) {
      var cls = header.num ? ' class="num"' : "";
      var sort = header.key ? ' data-analysis-sort="' + escapeHtml(header.key) + '"' : "";
      var arrow = header.key && state.analysisSort === header.key
        ? (state.analysisSortDesc ? " \u25bc" : " \u25b2") : "";
      return "<th scope=\"col\"" + cls + sort + ' title="' +
        escapeHtml(header.hint || header.label) + '">' + header.label + arrow + "</th>";
    }).join("") + "</tr>";
  }
  export function analysisBody(headers, rows) {
    return rows.map(function (row) {
      if (row.kind === "subhead") {
        return '<tr class="subhead-row">' + headers.map(function (header, index) {
          var label = row.labels && row.labels[index] ? row.labels[index] : "";
          return "<td>" + escapeHtml(label) + "</td>";
        }).join("") + "</tr>";
      }
      if (row.kind === "detail") {
        return '<tr class="detail-row"><td colspan="' + headers.length + '">' +
          escapeHtml(row.text) + "</td></tr>";
      }
      if (row.kind === "code") {
        var codeHtml = row.language === "plain"
          ? escapeHtml(row.code)
          : highlightCode(row.code, row.language || "dax");
        var copyLabel = escapeHtml("Copy code");
        return '<tr class="code-row"><td colspan="' + headers.length +
          '"><div class="code-cell"><button type="button" class="code-copy" data-copy-code aria-label="' +
          copyLabel + '" title="' + copyLabel + '">' + MENU_ICONS.copy +
          "</button><pre>" + codeHtml + "</pre></div></td></tr>";
      }
      if (row.kind === "html") {
        return '<tr class="' + (row.cls || "analysis-sub") + '"><td colspan="' +
          headers.length + '">' + row.html + "</td></tr>";
      }
      var numeric = row.numCols || [];
      var level = row.level || 0;
      var classes = [];
      if (row.group) classes.push("group-row");
      if (row.itemRow) classes.push("item-row");
      if (row.cls) classes.push(row.cls);
      var attrs = classes.length ? ' class="' + classes.join(" ") + '"' : "";
      if (row.group) attrs += ' data-level="' + level + '"';
      if (row.item) {
        attrs += ' data-item-kind="' + escapeHtml(row.item.kind) +
          '" data-item-table="' + escapeHtml(row.item.table) +
          '" data-item-name="' + escapeHtml(row.item.name) + '"';
        if (row.item.page) {
          attrs += ' data-item-page="' + escapeHtml(row.item.page) + '"';
        }
        if (row.item.id) {
          attrs += ' data-item-id="' + escapeHtml(row.item.id) + '"';
        }
        if (row.item.report) {
          attrs += ' data-item-report="' + escapeHtml(row.item.report) + '"';
        }
      }
      if (row.healthTarget) {
        Object.keys(row.healthTarget).forEach(function (key) {
          var value = row.healthTarget[key];
          if (value == null || value === "") return;
          attrs += " data-health-" + escapeHtml(key) + '="' +
            escapeHtml(value) + '"';
        });
      }
      var html = row.cells.map(function (cell, index) {
        var tdClasses = [];
        if (index === 0) tdClasses.push("cell-name");
        if (numeric.indexOf(index) !== -1) tdClasses.push("num");
        var style = index === 0 ? ' style="--depth:' + level + '"' : "";
        var cls = tdClasses.length ? ' class="' + tdClasses.join(" ") + '"' : "";
        return "<td" + cls + style + ">" + cell + "</td>";
      }).join("");
      return "<tr" + attrs + ">" + html + "</tr>";
    }).join("");
  }
  export function applyAnalysisCellTitles() {
    $$("#analyzeBody td").forEach(function (cell) {
      var nameText = cell.querySelector(".name-text");
      var clipped = cell.scrollWidth > cell.clientWidth + 1;
      var nameClipped = Boolean(
        nameText && nameText.scrollWidth > nameText.clientWidth + 1
      );
      if (nameClipped) {
        var longName = (nameText.textContent || "").trim();
        if (longName) cell.title = longName;
      } else if (clipped) {
        var text = (cell.innerText || "").trim();
        if (text) cell.title = text;
      } else if (cell.title) {
        cell.removeAttribute("title");
      }
    });
  }
  export function analysisReportRows() {
    var result = state.analysis;
    var query = ($("#searchAnalyze").value || "").trim().toLowerCase();
    var type = getSelectValue("typeAnalyze") || "all";
    var rows = [];
    var reportCount = 0;
    var pageTotal = 0;
    var visualTotal = 0;
    var fieldTotal = 0;

    function matches(label) {
      return !query || label.toLowerCase().indexOf(query) !== -1;
    }

    ((result && result.reports) || []).forEach(function (report, index) {
      var reportId = report.report_id || String(index);
      var reportName = report.report_name || report.report_id || "(report)";
      var isApp = /\[App\]/i.test(reportName);
      var reportType = report.report_type || (isApp ? "Apps" : "Local report");
      var reportSource = report.report_source || report.format || "—";
      var rootMatch = !query || [
        reportName, report.workspace_name, report.status, report.format,
        reportType, reportSource
      ].join(" ").toLowerCase().indexOf(query) !== -1;
      var rootId = "report:" + reportId;
      var rootOpen = analysisIsOpen(rootId, false, false);
      var practiceScore = report.practice_total
        ? report.practice_score : report.health_score;
      var practiceTitle = report.practice_label
        ? "PBI Inspector: " + report.practice_score + " (" + report.practice_label +
          ") — " + (report.practice_passed || 0) + "/" +
          (report.practice_total || 0) + " rules passed"
        : analysisPracticeTitle(report);
      reportCount += 1;
      rows.push({
        level: 0,
        group: true,
        item: {
          kind: "report", table: reportId, name: reportId, id: rootId
        },
        cells: analysisReportCells(
          analysisNameCell(reportName, "report", {
            level: 0, toggleId: rootId, open: rootOpen, menu: true,
            href: analysisReportUrl(report.workspace_id, report.report_id)
          }),
          reportType,
          reportSource,
          report.container_count != null
            ? report.container_count : (report.visual_count || 0),
          report.page_count || 0,
          report.theme || "",
          undefined,
          {
            broken: report.status === "ok" ? report.broken_visuals : null,
            score: practiceScore,
            scoreTitle: practiceTitle
          }
        )
      });
      if (!rootOpen) return;
      analysisLoadReportDetail(report.report_id);
      var detail = state.reportDetail[report.report_id];
      if (!detail) {
        rows.push({
          kind: "html",
          cls: "analysis-sub",
          html: '<span class="helper">' +
            (state.reportLoading[report.report_id]
              ? "Loading report details…" : "Details are not available yet.") +
            "</span>"
        });
        return;
      }
      var pages = (detail.pages || []).filter(function (page) {
        if (type === "used" && !(page.field_count > 0)) return false;
        if (type === "unused" && page.field_count > 0) return false;
        if (!query || rootMatch || matches("Hidden pages") || matches("Pages")) {
          return true;
        }
        return String(page.page_name || "").toLowerCase().indexOf(query) !== -1;
      });
      var hiddenPages = pages.filter(function (page) {
        return Boolean(page.is_hidden);
      });
      var visiblePages = pages.filter(function (page) {
        return !page.is_hidden;
      });
      var addPages = function (label, items, groupId) {
        if (!items.length) return;
        pageTotal += items.length;
        visualTotal += items.reduce(function (sum, page) {
          return sum + (page.container_count != null
            ? page.container_count : (page.visual_count || 0));
        }, 0);
        fieldTotal += items.reduce(function (sum, page) {
          return sum + (page.field_count || 0);
        }, 0);
        var group = analysisReportGroupRow(
          label, label === "Hidden pages" ? "hidden" : "page",
          "Type", "Source", 1, rootId + ":" + groupId,
          {
            visuals: items.reduce(function (sum, page) {
              return sum + (page.container_count != null
                ? page.container_count : (page.visual_count || 0));
            }, 0),
            pages: items.length
          }
        );
        rows.push(group.row);
        if (!group.open) return;
        items.forEach(function (page) {
          rows = rows.concat(
            analysisReportPageRows(page, reportName, 2, rootId + ":" + groupId, reportId)
          );
        });
      };
      addPages("Hidden pages", hiddenPages, "hidden-pages");
      addPages("Pages", visiblePages, "pages");

      var bookmarks = (detail.bookmarks || []).filter(function (bookmark) {
        return !query || rootMatch || matches(bookmark.name || "") ||
          matches("Bookmarks");
      });
      if (bookmarks.length) {
        var bookmarkGroup = analysisReportGroupRow(
          "Bookmarks", "group", "Type", "Group",
          1, rootId + ":bookmarks"
        );
        rows.push(bookmarkGroup.row);
        if (bookmarkGroup.open) {
          bookmarks.forEach(function (bookmark) {
            rows = rows.concat(
              analysisReportBookmarkRows(bookmark, 2, rootId + ":bookmarks", true, reportId)
            );
          });
        }
      }

      var reportMeasures = (detail.report_measures || []).filter(function (measure) {
        return !query || rootMatch || matches(measure.name || "") ||
          matches("Report level measures");
      });
      if (reportMeasures.length) {
        var measureGroup = analysisReportGroupRow(
          "Report level measures", "measure", "Type", "Source",
          1, rootId + ":report-measures"
        );
        rows.push(measureGroup.row);
        if (measureGroup.open) {
          rows = rows.concat(
            analysisReportMeasureRows(
              reportMeasures, 2, reportId
            )
          );
        }
      }

      var customVisuals = (detail.custom_visuals || []).filter(function (item) {
        return !query || rootMatch || matches(item.name || item.guid || "") ||
          matches(item.publisher || "") || matches("Custom visuals");
      });
      if (customVisuals.length) {
        var customGroup = analysisReportGroupRow(
          "Custom visuals", "visual", "Type", "Publisher",
          1, rootId + ":custom-visuals"
        );
        rows.push(customGroup.row);
        if (customGroup.open) {
          rows = rows.concat(
            analysisReportCustomVisualRows(customVisuals, 2)
          );
        }
      }

      var reportFilters = (detail.report_filters || []).filter(function (entry) {
        return !query || rootMatch || matches(entry.name || entry.detail || "") ||
          matches("Report level filters");
      });
      if (reportFilters.length) {
        var filterGroup = analysisReportGroupRow(
          "Report level filters", "filter", "Type", "Source",
          1, rootId + ":report-filters"
        );
        rows.push(filterGroup.row);
        if (filterGroup.open) {
          reportFilters.forEach(function (entry, index) {
            rows = rows.concat(
              analysisReportFilterRows(
                entry, 2, rootId + ":rf" + index, reportName
              )
            );
          });
        }
      }
      if (!hiddenPages.length && !visiblePages.length &&
          !bookmarks.length && !reportFilters.length &&
          !reportMeasures.length && !customVisuals.length) {
        rows.push({
          kind: "html",
          cls: "analysis-sub",
          html: '<span class="helper">' +
            "No pages could be read from this report." + "</span>"
        });
      }
    });

    return {
      headers: [
        { label: "Name" }, { label: "Type" }, { label: "Source" },
        { label: "Visuals", num: true }, { label: "Broken visuals", num: true },
        { label: "Views", num: true }, { label: "Pages", num: true },
        { label: "Theme" }, { label: "Practice score" }
      ],
      widths: ["30%", "10%", "17%", "7%", "8%", "6%", "7%", "6%", "9%"],
      rows: rows,
      summary: reportCount + " reports · " + pageTotal + " pages · " +
        visualTotal + " visuals · " + fieldTotal + " fields" +
        analysisCoverageSuffix(result)
    };
  }








  export function analysisLoadReportDetail(reportId, onDone) {
    if (!reportId) return;
    if (state.reportDetail[reportId]) {
      if (onDone) onDone(state.reportDetail[reportId]);
      return;
    }
    if (state.reportLoading[reportId]) return;
    var datasetId = getSelectValue("modelSelect");
    if (!datasetId || !apiReady()) return;
    state.reportLoading[reportId] = true;
    api().get(
      "/api/analysis/report-detail?dataset_id=" + encodeURIComponent(datasetId) +
      "&report_id=" + encodeURIComponent(reportId)
    ).then(function (data) {
      state.reportDetail[reportId] = data;
      state.reportLoading[reportId] = false;
      if (onDone) onDone(data);
      else analysisRender();
    }).catch(function (error) {
      state.reportLoading[reportId] = false;
      addLog("Report details could not be loaded: " + error.message, "warn");
      if (!onDone) analysisRender();
    });
  }















  export function analysisApply(result, note) {
    state.analysis = result;
    state.analysisNote = note || "";
    state.analysisOpen = {};
    state.analysisQueries = {};
    state.analysisObjectFilter = "all";
    $("#searchAnalyze").value = "";
    state.relNodeOffset = {};
    state.relNodeDrag = null;
    state.reportDetail = {};
    state.reportLoading = {};
    (result.tables || []).forEach(function (table) {
      state.analysisOpen["tbl:" + table.name] = true;
      state.analysisOpen["tbl:" + table.name + ":m"] = true;
      state.analysisOpen["tbl:" + table.name + ":c"] = true;
    });
    state.analysisForceOpen = null;
    state.relSelected = null;
    var totals = result.totals || {};
    $("#metricSize").textContent = analysisFmtBytes(totals.model_bytes);
    var sizeNote = (totals.tables || 0) + " tables in the model";
    $("#metricSizeNote").textContent = sizeNote;
    $("#metricSizeNote").title =
      "data " + analysisFmtBytes(totals.data_bytes) +
      " · hierarchy " + analysisFmtBytes(totals.hierarchy_bytes) +
      " · dictionary " + analysisFmtBytes(totals.dictionary_bytes);
    $("#metricColumns").textContent = (totals.columns || 0);
    $("#metricColumnsNote").textContent = (totals.hidden_columns || 0) + " hidden columns";
    $("#metricMeasures").textContent = (totals.measures || 0);
    $("#metricMeasuresNote").textContent = totals.helper_measures
      ? totals.helper_measures + " stored in _Measures"
      : "measures in the model";
    $("#metricUnusedColumns").textContent = (totals.unused_columns || 0);
    var pct = totals.model_bytes
      ? Math.round((totals.unused_bytes || 0) / totals.model_bytes * 100)
      : 0;
    var unusedNote = analysisFmtBytes(totals.unused_bytes) + " · " + pct + "% dataset";
    $("#metricUnusedColumnsNote").textContent = unusedNote;
    $("#metricUnusedColumnsNote").title = unusedNote;
    $("#metricUnusedMeasures").textContent = (totals.unused_measures || 0);
    $("#metricUnusedMeasuresNote").textContent = totals.measures
      ? Math.round((totals.unused_measures || 0) / totals.measures * 100) + "% of total measures"
      : "not referenced";
    if (result.reports_included === false) {
      $("#metricReport").textContent = "—";
      $("#metricReportNote").textContent = "Report usage not included";
    } else {
      $("#metricReport").textContent = (totals.reports || 0) + " reports";
      var reportNote = (totals.pages || 0) + " pages · " +
        (totals.visuals || 0) + " visuals";
      $("#metricReportNote").textContent = reportNote;
      $("#metricReportNote").title = result.coverage || "";
    }
    setChip(
      $("#spStatus"),
      result.coverage_complete ? "ok" : "warn",
      result.coverage_complete
        ? "Full coverage"
        : (result.reports_included === false
          ? "Model only — report usage not included"
          : "Partial coverage")
    );
    analysisApplyTabTools(state.analysisTab, true);
    analysisRender();
  }

  // -- Menu konteks baris analisa -----------------------------------------











  export function analysisSetTab(name) {
    if (!ANALYSIS_TABS[name]) return;
    var previous = state.analysisTab;
    if (previous && previous !== name) {
      state.analysisQueries[previous] = $("#searchAnalyze").value || "";
    }
    state.analysisTab = name;
    $("#searchAnalyze").value = state.analysisQueries[name] || "";
    state.analysisForceOpen = null;
    state.analysisOpen = {};
    state.relSelected = null;
    analysisApplyTabTools(name, true);
    analysisRender();
  }
  export function analysisSetSort(key) {
    if (!key) return;
    if (key === state.analysisSort) {
      state.analysisSortDesc = !state.analysisSortDesc;
    } else {
      state.analysisSort = key;
      state.analysisSortDesc = ["size", "uses", "has_error", "pages", "visuals",
        "fields", "unresolved", "is_active", "used"].includes(key);
    }
    analysisSavePrefs();
    analysisRender();
  }
  export function analysisRender() {
    analysisCloseMenu(false);
    var result = state.analysis;
    analysisTabCounts();
    $$("#analyzeTabs [role='tab']").forEach(function (tab) {
      var active = tab.getAttribute("data-analysis-tab") === state.analysisTab;
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
    });
    analysisExportState();
    var tableWrap = $("#analyzeTableWrap");
    var graph = $("#relGraph");
    var empty = $("#analyzeEmpty");
    var bpSummary = $("#bpSummary");
    var sourcePanel = $("#tableSourcesPanel");
    if (sourcePanel) sourcePanel.hidden = state.analysisTab !== "sources";
    if (state.analysisTab === "sources") {
      analysisSourcesRender();
      return;
    }
    if (!result) {
      tableWrap.hidden = true;
      graph.hidden = true;
      if (bpSummary) bpSummary.hidden = true;
      empty.hidden = false;
      var hasModel = Boolean(getSelectValue("modelSelect"));
      $("#analyzeSummary").textContent = hasModel
        ? "Ready to analyze" : "Not analyzed yet";
      $("#analyzeEmptyTitle").textContent = hasModel
        ? "Ready to analyze" : "No analysis results yet";
      $("#analyzeEmptyText").textContent = hasModel
        ? "Press Analyze now or Analysis to start. Only reads the model."
        : "Choose a workspace and semantic model, then press Analyze now.";
      $("#analyzeFromEmpty").hidden = !hasModel;
      return;
    }
    var tab = state.analysisTab;
    if (bpSummary) bpSummary.hidden = tab !== "bestpractice";
    if (tab === "bestpractice") analysisRenderBestPracticeSummary();
    if (tab === "relationships" && state.relView === "graph") {
      tableWrap.hidden = true;
      $("#analyzeHead").innerHTML = "";
      $("#analyzeBody").innerHTML = "";
      analysisRenderGraph();
      empty.hidden = true;
      return;
    }
    graph.hidden = true;
    var view;
    if (tab === "all") view = analysisFlatRows();
    else if (tab === "tables") view = analysisTreeView();
    else if (tab === "relationships") view = analysisRelationshipRows();
    else if (tab === "roles") view = analysisRoleRows();
    else if (tab === "report") view = analysisReportRows();
    else if (tab === "dax") view = analysisDaxRows();
    else if (tab === "m") view = analysisMRows();
    else if (tab === "unloaded") view = analysisUnloadedRows();
    else if (tab === "health") view = analysisHealthRows();
    else if (tab === "bestpractice") view = analysisBestPracticeRows();
    else view = analysisFlatRows();
    $("#analyzeCols").innerHTML = (view.widths || []).map(function (width) {
      return '<col style="width:' + width + '">';
    }).join("");
    $("#analyzeHead").innerHTML = analysisHead(view.headers);
    $("#analyzeBody").innerHTML = analysisBody(view.headers, view.rows);
    $("#analyzeSummary").textContent = view.summary;
    if (!view.rows.length) {
      tableWrap.hidden = true;
      empty.hidden = false;
      if (tab === "report" && result.reports_included === false) {
        $("#analyzeEmptyTitle").textContent = "Report usage not included";
        $("#analyzeEmptyText").textContent = "Enable “Include report usage” and run the analysis again to see pages, visuals, and filters.";
      } else if (tab === "bestpractice") {
        if (result.best_practice && result.best_practice.available === false) {
          $("#analyzeEmptyTitle").textContent = "Catalog unavailable";
          $("#analyzeEmptyText").textContent =
            (result.best_practice.error || "");
        } else {
          $("#analyzeEmptyTitle").textContent = "No best practice violations";
          $("#analyzeEmptyText").textContent = "Every evaluated rule passed. Open Rules to review the full catalog and unsupported rules.";
        }
      } else {
        $("#analyzeEmptyTitle").textContent = "No matching items";
        $("#analyzeEmptyText").textContent =
          "Change the keyword or filter to see other items in this tab.";
      }
      $("#analyzeFromEmpty").hidden = true;
    } else {
      tableWrap.hidden = false;
      empty.hidden = true;
    }
    if (!tableWrap.hidden) {
      window.requestAnimationFrame(applyAnalysisCellTitles);
    }
  }
