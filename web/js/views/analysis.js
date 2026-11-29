import { getSelectValue, setSelectOptions } from "../core/combo.js";
import { $, $$, escapeHtml } from "../core/dom.js";
import { fmtInt } from "../core/format.js";
import { highlightCode } from "../core/highlight.js";
import { icon } from "../core/icons.js";
import { state } from "../core/state.js";
import { api, apiReady } from "../core/api.js";
import { toast, setChip } from "../core/ui.js";
import { addLog, startJob, reportError } from "../core/jobs.js";
import { showView } from "../core/nav.js";
export {
  analysisIsOpen,
  analysisNote,
  analysisRowTarget,
  analysisSavePrefs,
  analysisSyncRelView,
  analysisSyncReportOptions,
} from "./analysis-shared.js";
export {
  analysisOpenBpRules,
  analysisOpenHealthRules,
} from "./analysis-rows.js";
export {
  analysisOpenMenu,
  analysisCloseMenu,
  analysisOpenSubmenu,
  analysisOpenSubmenu2,
  analysisCloseSubmenu,
  analysisCloseSubmenu2,
  copyTextValue,
} from "./analysis-menu.js";
export {
  analysisBeginRelNodeDrag,
  analysisMoveRelNode,
  analysisEndRelNodeDrag,
  applyAnalysisZoom,
  analysisSetZoom,
} from "./analysis-graph.js";
export {
  applyAnalysisCellTitles,
  analysisRender,
  analysisSetTab,
  analysisSetSort,
} from "./analysis-table.js";
export {
  analysisExportLineageImage,
  analysisLineageApplyPositions,
  analysisLineageApplySearch,
  analysisLineageApplySelection,
  analysisLineageApplyView,
  analysisLineageApplyZoom,
  analysisLineageArtifactMarkup,
  analysisLineageAutoFit,
  analysisLineageCardText,
  analysisLineageClearHighlight,
  analysisLineageConsumeDragClick,
  analysisLineageContext,
  analysisLineageContextHeads,
  analysisLineageDirectionButtons,
  analysisLineageDragPositions,
  analysisLineageDragScope,
  analysisLineageDragTarget,
  analysisLineageEdgePath,
  analysisLineageEdgeRoutes,
  analysisLineageEdges,
  analysisLineageFetchGraph,
  analysisLineageFit,
  analysisLineageFocusSeed,
  analysisLineageGroupMarkup,
  analysisLineageHeadMembers,
  analysisLineageHeaderMarkup,
  analysisLineageIcon,
  analysisLineageLineageSet,
  analysisLineageMermaid,
  analysisLineageMoveItems,
  analysisLineageNodeMarkup,
  analysisLineageNotice,
  analysisLineageOpen,
  analysisLineageOutlineList,
  analysisLineageOutlineMarkup,
  analysisLineageOutlineSource,
  analysisLineageOutlineUsage,
  analysisLineagePngData,
  analysisLineageRefreshEdges,
  analysisLineageRefreshTreeEdges,
  analysisLineageRender,
  analysisLineageRenderM,
  analysisLineageReroot,
  analysisLineageResizeCanvas,
  analysisLineageSelect,
  analysisLineageSelectMembers,
  analysisLineageShowEmpty,
  analysisLineageStatusClass,
  analysisLineageSubtitle,
  analysisLineageSvgClip,
  analysisLineageSvgDocument,
  analysisLineageSvgPalette,
  analysisLineageTargetMatches,
  analysisLineageTitle,
  analysisLineageTreeEdges,
  analysisLineageTreeMarkup,
  analysisLineageTreePath,
  analysisLineageViewButtons,
  analysisLineageZoomBy,
  analysisLoadLineage,
} from "./analysis-lineage-dialog.js";
import {
  DEPENDENCY_CATEGORY_GROUPS,
  DETAIL_GROUPS,
  MENU_ICONS,
  PROPERTY_HELP,
  UNSUPPORTED_LABELS,
  USAGE_FLAG_LABELS,
  analysisApplyPrefs,
  analysisApplyTabTools,
  analysisFindItem,
  analysisFindReport,
  analysisFmtBytes,
  analysisItemLabel,
  analysisNote,
  analysisPayload,
  analysisReportUrl,
  analysisTargetLabel,
  tStatus,
} from "./analysis-shared.js";
import {
  analysisMQueryForTable,
  analysisReportVisualName,
  analysisTreeGroups,
} from "./analysis-rows.js";
import {
  analysisCloseMenu,
  copyTextValue,
} from "./analysis-menu.js";
import {
  analysisApply,
  analysisLoadReportDetail,
  analysisRender,
  analysisSetTab,
} from "./analysis-table.js";
import {
  analysisExportLineageImage,
  analysisLineageMermaid,
  analysisLineageOpen,
} from "./analysis-lineage-dialog.js";

  export function analysisLoad() {
    if (!apiReady()) return Promise.resolve();
    return api().get("/api/analysis/state").then(function (data) {
      var options = (data.workspaces || []).map(function (item) {
        return { value: item.id, label: item.label, data: item };
      });
      setSelectOptions("wsSelect", options, "Choose a workspace…");
      analysisApplyPrefs(data.settings || {});
      var missing = data.credentials_missing || [];
      setChip(
        $("#spStatus"),
        missing.length ? "warn" : "ok",
        missing.length
          ? "Not signed in"
          : "Signed in"
      );
      $("#modelSelect") && setSelectOptions("modelSelect", [], "Choose a semantic model…");
      analysisApplyTabTools(state.analysisTab, false);
      analysisRender();
      return data;
    }).catch(function (error) {
      addLog("Analysis catalog could not be read: " + error.message, "warn");
    });
  }

  export function analysisLoadDatasets() {
    var workspaceId = getSelectValue("wsSelect");
    state.analysis = null;
    if (!workspaceId || !apiReady()) {
      setSelectOptions("modelSelect", [], "Choose a semantic model…");
      analysisRender();
      return Promise.resolve();
    }
    setSelectOptions("modelSelect", [], "Loading datasets…");
    $("#analyzeSummary").textContent = "Loading semantic models…";
    return api().get(
      "/api/analysis/workspaces/" + encodeURIComponent(workspaceId) + "/datasets"
    ).then(function (data) {
      setSelectOptions("modelSelect", (data.datasets || []).map(function (item) {
        return { value: item.id, label: item.name, data: item };
      }), "Choose a semantic model…");
      $("#analyzeSummary").textContent = "Choose a semantic model to analyze.";
      analysisRender();
      return data;
    }).catch(function (error) {
      setSelectOptions("modelSelect", [], "Choose a semantic model…");
      $("#analyzeSummary").textContent = (error.message);
      reportError(error);
    });
  }


  function analysisSetSubtree(target, open) {
    var item = analysisFindItem(target.kind, target.table, target.name);
    if (!item) return;
    var id = "item:" + target.kind + ":" + item.table + ":" + item.name;
    state.analysisForceOpen = null;
    state.analysisOpen[id] = open;
    (item.children || []).forEach(function (_group, index) {
      state.analysisOpen[id + ":g" + index] = open;
    });
    analysisRender();
  }

  function analysisSetReportRowOpen(target, open) {
    var id = String(target.id || "");
    if (!id) return;
    state.analysisForceOpen = null;
    state.analysisOpen[id] = open;
    Object.keys(state.analysisOpen).forEach(function (key) {
      if (key.indexOf(id + ":") === 0) state.analysisOpen[key] = open;
    });
    analysisCloseMenu(false);
    analysisRender();
  }

  function analysisSetTableSubtree(table, open) {
    var group = analysisTreeGroups().filter(function (item) {
      return item.name === table;
    })[0];
    if (!group) return;
    var id = "tbl:" + table;
    state.analysisForceOpen = null;
    state.analysisOpen[id] = open;
    (group.children || []).forEach(function (_child, index) {
      state.analysisOpen[id + ":g" + index] = open;
    });
    analysisRender();
  }

  export function analysisRunMenuAction(action) {
    var target = state.analysisMenuTarget;
    if (!target) return;
    if (action === "unloaded-details") {
      analysisCloseMenu(false);
      analysisOpenUnloadedDetails(target.name);
      return;
    }
    if (action === "unloaded-m-expression") {
      analysisCloseMenu(false);
      analysisOpenUnloadedMExpression(target.name);
      return;
    }
    if (target.kind === "unloaded") {
      if (action === "expand" || action === "collapse") {
        state.analysisOpen["unloaded:" + target.name] = action === "expand";
        analysisCloseMenu(false);
        analysisRender();
        return;
      }
      if (action === "copy") {
        copyTextValue(target.name);
        analysisCloseMenu(true);
        return;
      }
      if (action === "model-details") {
        analysisCloseMenu(false);
        analysisOpenModelTmsl();
        return;
      }
      analysisCloseMenu(true);
      return;
    }
    var item = analysisFindItem(target.kind, target.table, target.name);
    var reportKinds = ["report", "page", "bookmark", "visual"];
    if (!item && target.kind !== "table" && target.kind !== "relationship" &&
        target.kind !== "mtable" && target.kind !== "mexpression" &&
        reportKinds.indexOf(target.kind) === -1) {
      analysisCloseMenu(false);
      return;
    }
    if (action === "expand" || action === "collapse") {
      if (target.kind === "table") {
        analysisSetTableSubtree(target.table, action === "expand");
        return;
      }
      if (target.kind === "mtable") {
        state.analysisOpen[target.name] = action === "expand";
        analysisCloseMenu(false);
        analysisRender();
        return;
      }
      if (target.kind === "mexpression") {
        state.analysisOpen[target.table] = action === "expand";
        analysisCloseMenu(false);
        analysisRender();
        return;
      }
      if (reportKinds.indexOf(target.kind) !== -1) {
        analysisSetReportRowOpen(target, action === "expand");
        return;
      }
      analysisSetSubtree(target, action === "expand");
      return;
    }
    if (action === "copy") {
      if (target.kind === "relationship") {
        var relationship = analysisFindRelationship(target.name);
        copyTextValue(
          relationship
            ? (relationship.label || relationship.full_name ||
              relationship.relationship_id || target.name)
            : target.name
        );
      } else if (target.kind === "mtable") {
        copyTextValue(target.table);
      } else if (target.kind === "mexpression") {
        copyTextValue(target.name);
      } else if (reportKinds.indexOf(target.kind) !== -1) {
        var visibleName = target.name;
        if (target.kind === "report") {
          var copiedReport = analysisFindReport(target.name) || {};
          visibleName = copiedReport.report_name || target.name;
        }
        if (target.kind === "visual") {
          var copiedVisual = analysisFindReportVisual(
            target.table, target.page, target.name
          );
          if (copiedVisual) {
            visibleName = analysisReportVisualName(copiedVisual.visual);
          }
        }
        copyTextValue(visibleName);
      } else {
        copyTextValue(
          target.kind === "table"
            ? target.table
            : analysisItemLabel(item, target.kind)
        );
      }
      analysisCloseMenu(true);
      return;
    }
    if (action === "relationship-details") {
      analysisCloseMenu(false);
      analysisOpenRelationshipDetails(target);
      return;
    }
    if (action === "report-info") {
      analysisCloseMenu(false);
      analysisOpenReportInfo(target);
      return;
    }
    if (action === "report-definition") {
      analysisCloseMenu(false);
      analysisReportDefinition(target, "report", "Report definition");
      return;
    }
    if (action === "plot-visuals") {
      analysisCloseMenu(false);
      analysisOpenPlotVisuals(target);
      return;
    }
    if (action === "broken-visuals") {
      analysisCloseMenu(false);
      analysisOpenBrokenVisuals(target);
      return;
    }
    if (action === "open-service") {
      analysisCloseMenu(false);
      var linkedReport = analysisFindReport(target.name) || {};
      var serviceUrl = analysisReportUrl(
        linkedReport.workspace_id, linkedReport.report_id || target.name
      );
      if (serviceUrl && linkedReport.report_source !== "File") {
        window.open(serviceUrl, "_blank", "noopener");
      }
      return;
    }
    if (action === "page-definition") {
      analysisCloseMenu(false);
      analysisReportDefinition(target, "page", "Page definition");
      return;
    }
    if (action === "bookmark-details") {
      analysisCloseMenu(false);
      analysisOpenBookmarkDetails(target);
      return;
    }
    if (action === "visual-details") {
      analysisCloseMenu(false);
      analysisOpenVisualDetails(target);
      return;
    }
    if (action === "visual-definition") {
      analysisCloseMenu(false);
      analysisReportDefinition(target, "visual", "Visual definition");
      return;
    }
    if (action === "visual-lineage-graph") {
      analysisCloseMenu(false);
      analysisOpenVisualLineage(target);
      return;
    }
    if (action === "visual-filters") {
      analysisCloseMenu(false);
      analysisOpenVisualFilters(target);
      return;
    }
    if (action === "details") {
      analysisCloseMenu(false);
      analysisOpenItemDetails(target);
      return;
    }
    if (action === "dax") {
      analysisCloseMenu(false);
      analysisOpenDetails(target, "dax");
      return;
    }
    if (action.indexOf("item-dependencies:") === 0) {
      var depCategory = action.slice("item-dependencies:".length);
      analysisCloseMenu(false);
      analysisOpenItemDetails(target, "dependencies", depCategory);
      return;
    }
    if (action.indexOf("export-object:") === 0) {
      analysisCloseMenu(false);
      analysisExportObject(target, action.slice("export-object:".length));
      return;
    }
    if (action === "export-uses-xlsx") {
      analysisCloseMenu(false);
      analysisExportUses(target);
      return;
    }
    if (action.indexOf("table-export-object:") === 0) {
      analysisCloseMenu(false);
      analysisExportObject(
        { kind: "table", table: target.table, name: target.table },
        action.slice("table-export-object:".length)
      );
      return;
    }
    if (action === "table-export-uses-xlsx") {
      analysisCloseMenu(false);
      analysisExportUses({ kind: "table", table: target.table, name: target.table });
      return;
    }
    if (action === "view-m-expression") {
      analysisCloseMenu(false);
      analysisOpenTableMExpression(target);
      return;
    }
    if (action === "view-artifacts") {
      analysisCloseMenu(false);
      analysisOpenTableArtifacts(target);
      return;
    }
    if (action === "table-raw-metadata") {
      analysisCloseMenu(false);
      analysisOpenRawMetadata({
        kind: "table",
        table: target.table,
        name: target.table
      });
      return;
    }
    if (action === "mdx-options:enabled") {
      analysisCloseMenu(false);
      analysisOpenMdxOptions(
        target, "true", "isAvailableInMdx enabled table"
      );
      return;
    }
    if (action === "mdx-options:copy") {
      analysisCloseMenu(false);
      analysisCopyMdxColumns(target);
      return;
    }
    if (action.indexOf("mdx-options:") === 0) {
      analysisCloseMenu(false);
      analysisOpenMdxOptions(target, action.slice("mdx-options:".length));
      return;
    }
    if (action === "model-details") {
      analysisCloseMenu(false);
      analysisOpenModelTmsl();
      return;
    }
    if (action === "lineage" || action === "lineage-graph" ||
        action.indexOf("lineage-graph:") === 0) {
      var category = "all";
      var view = action === "lineage" ? "outline" : "graph";
      if (action.indexOf("lineage-graph:") === 0) {
        category = action.slice("lineage-graph:".length);
      }
      analysisCloseMenu(false);
      analysisLineageOpen(target, view, category);
      return;
    }
    if (action === "raw-metadata") {
      analysisCloseMenu(false);
      analysisOpenRawMetadata(target);
      return;
    }
    if (action === "preview") {
      analysisCloseMenu(false);
      analysisOpenPreview(target);
      return;
    }
    if (action === "table-details" || action === "table-show" ||
        action === "table-copy" || action === "table-lineage") {
      analysisCloseMenu(action === "table-copy");
      if (action === "table-details") analysisOpenTableDetails(target);
      else if (action === "table-show") analysisShowTable(target);
      else if (action === "table-copy") copyTextValue(target.table);
      else {
        analysisLineageOpen(
          { kind: "table", table: target.table, name: target.table },
          "graph",
          "all"
        );
      }
      return;
    }
    if (action === "model-details" || action === "model-copy" ||
        action === "model-rerun" || action === "model-settings") {
      analysisCloseMenu(false);
      if (action === "model-details") analysisOpenModelDetails();
      else if (action === "model-copy") analysisCopyModelName();
      else if (action === "model-rerun") analysisRun();
      else showView("pengaturan");
      return;
    }
    if (action === "export-lineage-svg" || action === "export-lineage-png") {
      analysisCloseMenu(false);
      analysisExportLineageImage(
        target,
        action === "export-lineage-png" ? "png" : "svg"
      );
      return;
    }
    if (action === "export-lineage-csv" || action === "export-lineage-json") {
      analysisCloseMenu(false);
      analysisExportLineage(target, action === "export-lineage-json" ? "json" : "csv");
      return;
    }
    if (action === "copy-lineage-mermaid") {
      analysisCloseMenu(false);
      analysisCopyMermaid(target);
      return;
    }
    if (action === "export-dependencies-csv") {
      analysisCloseMenu(false);
      analysisExportDependencies(target);
      return;
    }
    analysisCloseMenu(true);
  }


  function analysisUnloadedItem(name) {
    return ((state.analysis && state.analysis.unloaded_queries) || [])
      .filter(function (item) { return item.name === name; })[0] || {};
  }

  function analysisOpenUnloadedDetails(name) {
    var item = analysisUnloadedItem(name);
    var rows = [
      ["Name", item.name || name],
      ["Type", item.type || "\u2014"],
      ["Source", item.source || "\u2014"],
      ["Status", item.status || "\u2014"],
      ["# of uses", String(item.uses || 0)]
    ];
    var html = '<div class="detail-grid">' + rows.map(function (row) {
      return analysisDetailRow(row[0], row[1]);
    }).join("") + "</div>";
    var usages = item.usages || [];
    if (usages.length) {
      html += '<h3 class="detail-heading">' +
        escapeHtml("Used in Power Query") + "</h3>" +
        '<div class="detail-grid">' + usages.map(function (usage) {
          return analysisDetailRow(
            usage.name || "\u2014",
            (usage.status || "\u2014") + " \u00b7 " +
              String(usage.uses || 0) + " uses"
          );
        }).join("") + "</div>";
    }
    analysisOpenInfoDialog("Unloaded table details", name, html);
  }

  function analysisOpenUnloadedMExpression(name) {
    var item = analysisUnloadedItem(name);
    var expression = String(item.expression || "");
    var html = expression
      ? analysisExpressionMarkup(expression, "m")
      : '<p class="helper">' + escapeHtml("(no M expression)") + "</p>";
    analysisOpenInfoDialog(
      "M expression", name, html, { copyText: expression }
    );
  }

  function analysisOpenInfoDialog(title, sub, html, options) {
    var dialog = $("#analysisDetailsDialog");
    if (!dialog) return;
    $("#analysisDetailsTitle").textContent = title;
    $("#analysisDetailsSub").textContent = sub || "";
    $("#analysisDetailsBody").innerHTML = html;
    var copyText = options && options.copyText ? String(options.copyText) : "";
    state.analysisDetailsExpression = copyText;
    $("#copyAnalysisExpression").hidden = !copyText;
    if (dialog.open) dialog.close();
    dialog.showModal();
  }

  function analysisOpenTableDetails(target) {
    analysisOpenItemDetails(target, "properties");
  }

  function analysisFindRelationship(name) {
    var wanted = String(name || "");
    return ((state.analysis && state.analysis.relationships) || []).filter(
      function (rel) {
        return String(rel.relationship_id || rel.name || "") === wanted;
      }
    )[0] || null;
  }

  function analysisRelationshipCardinality(rel) {
    var labels = { many: "many", one: "one", none: "none" };
    var from = labels[String(rel.from_cardinality || "").toLowerCase()] || "";
    var to = labels[String(rel.to_cardinality || "").toLowerCase()] || "";
    if (from && to) {
      var text = from + " to " + to;
      return text.charAt(0).toUpperCase() + text.slice(1);
    }
    return rel.cardinality || "\u2014";
  }

  function analysisOpenRelationshipDetails(target) {
    var rel = analysisFindRelationship(target.name);
    if (!rel) {
      toast("Relationship not found");
      return;
    }
    var cardinality = analysisRelationshipCardinality(rel);
    var fromTable = rel.from_table || "\u2014";
    var toTable = rel.to_table || "\u2014";
    var fromColumn = rel.from_column || "\u2014";
    var toColumn = rel.to_column || "\u2014";
    var rows = [
      ["Name", rel.relationship_id || rel.name || "\u2014"],
      ["Type", (rel.is_active ? "Active " : "Inactive ") + cardinality],
      ["Is used", rel.status || "\u2014"],
      ["Columns", fromColumn + " " + (rel.cardinality || "") + " " + toColumn],
      ["Tables", fromTable + " " + (rel.cardinality || "") + " " + toTable],
      ["Table connection", fromTable + "<->" + toTable],
      ["Full name", fromTable + "[" + fromColumn + "]<->" + toTable + "[" + toColumn + "]"],
      ["Is active", rel.is_active ? "Yes" : "No"],
      ["Cross filter", rel.cross || "\u2014"],
      ["Cardinality", cardinality],
      ["Auto created", rel.auto === "Yes" ? "Yes" : "No"],
      ["From column", fromColumn],
      ["From table", fromTable],
      ["To column", toColumn],
      ["To table", toTable],
      ["Removed datetime", rel.removed_datetime || "\u2014"],
      ["Removed by", rel.removed_by || "\u2014"]
    ];
    var html = '<div class="detail-grid">' + rows.map(function (row) {
      return analysisDetailRow(row[0], row[1]);
    }).join("") + "</div>";
    analysisOpenInfoDialog(
      "Relationship details",
      rel.label || rel.relationship_id || "",
      html
    );
  }

  function analysisReportDefinition(target, scope, title) {
    var datasetId = getSelectValue("modelSelect");
    if (!datasetId) {
      toast("Run the analysis first");
      return;
    }
    var reportId = target.table || target.name;
    var pageId = scope === "page"
      ? (target.name || target.page || "")
      : (target.page || "");
    var visualId = scope === "visual" ? target.name : "";
    startJob({
      kind: "analysis-report-definition",
      path: "/api/analysis/report-definition",
      body: {
        dataset_id: datasetId,
        report_id: reportId,
        scope: scope,
        page_id: pageId,
        visual_id: visualId
      },
      label: title,
      onBusy: function () {
        toast("Another job is still running. Try again.");
      },
      onDone: function (snapshot) {
        var result = snapshot.result || {};
        var text = analysisPrettyJson(result.data || {});
        var path = String(result.path || "");
        var html = (path
          ? '<p class="helper">' + escapeHtml(path) + "</p>"
          : "") + '<pre class="detail-code">' +
          highlightCode(text, "json") + "</pre>";
        analysisOpenInfoDialog(title, path, html, { copyText: text });
      }
    });
  }

  function analysisFindReportVisual(reportId, pageId, visualId) {
    var detail = state.reportDetail[reportId] || {};
    var pages = detail.pages || [];
    for (var i = 0; i < pages.length; i += 1) {
      var page = pages[i];
      if (pageId && String(page.page_id || "") !== String(pageId)) continue;
      var visuals = page.visuals || [];
      for (var j = 0; j < visuals.length; j += 1) {
        if (String(visuals[j].visual_id || "") === String(visualId)) {
          return { page: page, visual: visuals[j] };
        }
      }
    }
    return null;
  }

  function analysisFindReportBookmark(reportId, name) {
    var detail = state.reportDetail[reportId] || {};
    return (detail.bookmarks || []).filter(function (bookmark) {
      return String(bookmark.name || "") === String(name || "");
    })[0] || null;
  }

  function analysisOpenReportInfo(target) {
    var reportId = target.name;
    analysisLoadReportDetail(reportId, function (detail) {
      var report = analysisFindReport(reportId) || {};
      var pages = detail.pages || [];
      var rows = [
        ["Name", report.report_name || report.name || reportId],
        ["ID", report.report_id || reportId],
        ["Workspace", report.workspace_name || "\\u2014"],
        ["Type", report.report_type || "\\u2014"],
        ["Format", report.format || "\\u2014"],
        ["Source", report.report_source || "\\u2014"],
        ["Theme", report.theme || "\\u2014"],
        ["Pages", pages.length],
        ["Visuals", detail.container_count || 0],
        ["Broken visuals", detail.broken_visuals || 0],
        ["Modified", report.modified_at || "\\u2014"],
        ["Location", report.source_path || report.report_url || "\\u2014"]
      ];
      var html = '<div class="detail-grid">' + rows.map(function (row) {
        return analysisDetailRow(row[0], row[1]);
      }).join("") + "</div>";
      analysisOpenInfoDialog(
        "Report info",
        report.report_name || reportId,
        html
      );
    });
  }

  function analysisOpenPlotVisuals(target) {
    var reportId = target.name;
    analysisLoadReportDetail(reportId, function (detail) {
      var counts = {};
      (detail.pages || []).forEach(function (page) {
        (page.visuals || []).forEach(function (visual) {
          if (visual.is_group) return;
          var type = String(visual.visual_type || "visual");
          counts[type] = (counts[type] || 0) + 1;
        });
      });
      var rows = Object.keys(counts).sort(function (left, right) {
        return counts[right] - counts[left] ||
          left.localeCompare(right);
      });
      var html = rows.length
        ? '<table class="data"><thead><tr><th>Visual type</th><th>Count</th></tr></thead><tbody>' +
          rows.map(function (type) {
            return "<tr><td>" + escapeHtml(type) + "</td><td>" +
              fmtInt(counts[type]) + "</td></tr>";
          }).join("") + "</tbody></table>"
        : '<p class="helper">' + escapeHtml("No visuals found") + "</p>";
      analysisOpenInfoDialog(
        "Plot visuals per type",
        (analysisFindReport(reportId) || {}).report_name || reportId,
        html
      );
    });
  }

  function analysisOpenBrokenVisuals(target) {
    var reportId = target.name;
    analysisLoadReportDetail(reportId, function (detail) {
      var rows = detail.unresolved || [];
      var html = rows.length
        ? '<div class="table-scroll"><table class="data"><thead><tr>' +
          "<th>Page</th><th>Visual</th><th>Artifact name</th>" +
          "<th>Table name</th><th>Kind</th><th>Description</th>" +
          "</tr></thead><tbody>" +
          rows.map(function (row) {
            return "<tr><td>" + escapeHtml(row.page_name || "\\u2014") +
              "</td><td>" + escapeHtml(row.visual_title || row.visual_id || "\\u2014") +
              "</td><td>" + escapeHtml(row.artifact_name || "\\u2014") +
              "</td><td>" + escapeHtml(row.table_name || "\\u2014") +
              "</td><td>" + escapeHtml(row.kind || "VisualDependency") +
              "</td><td>" + escapeHtml(row.description || "\\u2014") +
              "</td></tr>";
          }).join("") + "</tbody></table></div>"
        : '<p class="helper">' + escapeHtml("No broken visuals detected") + "</p>";
      analysisOpenInfoDialog(
        "View broken visuals",
        (analysisFindReport(reportId) || {}).report_name || reportId,
        html
      );
    });
  }

  function analysisOpenBookmarkDetails(target) {
    var reportId = target.table || "";
    var bookmark = analysisFindReportBookmark(reportId, target.name);
    if (!bookmark) {
      toast("Bookmark not found");
      return;
    }
    var options = bookmark.attributes || bookmark.options || [];
    var rows = [
      ["Name", bookmark.name || "\\u2014"],
      ["Group", bookmark.group || "\\u2014"],
      ["Page", bookmark.page_name || "\\u2014"]
    ];
    options.forEach(function (option) {
      rows.push([option.name || "\\u2014", option.value || "\\u2014"]);
    });
    rows.push(["Affected visuals", (bookmark.visuals || []).length]);
    var html = '<div class="detail-grid">' + rows.map(function (row) {
      return analysisDetailRow(row[0], row[1]);
    }).join("") + "</div>";
    if ((bookmark.visuals || []).length) {
      html += '<h3 class="detail-heading">' + escapeHtml("Affected visuals") +
        "</h3><table class=\"data\"><thead><tr><th>Visual</th><th>Type</th>" +
        "<th>Page</th></tr></thead><tbody>" +
        bookmark.visuals.map(function (visual) {
          return "<tr><td>" + escapeHtml(analysisReportVisualName(visual)) +
            "</td><td>" + escapeHtml(visual.visual_type || "\\u2014") +
            "</td><td>" + escapeHtml(visual.page_name || "\\u2014") +
            "</td></tr>";
        }).join("") + "</tbody></table>";
    }
    analysisOpenInfoDialog(
      "Bookmark details",
      bookmark.name || "",
      html
    );
  }

  function analysisOpenVisualDetails(target) {
    var found = analysisFindReportVisual(target.table, target.page, target.name);
    if (!found) {
      toast("Visual not found");
      return;
    }
    var visual = found.visual;
    var rows = [
      ["Name", analysisReportVisualName(visual)],
      ["ID", visual.visual_id || "\\u2014"],
      ["Type", visual.visual_type || "\\u2014"],
      ["Category", visual.is_group ? "Visual group" : "Visual"],
      ["Parent group", visual.parent_id || "\\u2014"],
      ["X", visual.position_x != null ? visual.position_x : "\\u2014"],
      ["Y", visual.position_y != null ? visual.position_y : "\\u2014"],
      ["Z", visual.position_z != null ? visual.position_z : "\\u2014"],
      ["Width", visual.width != null ? visual.width : "\\u2014"],
      ["Height", visual.height != null ? visual.height : "\\u2014"],
      ["Hidden", visual.is_hidden ? "Yes" : "No"],
      ["Broken", visual.is_broken ? "Yes" : "No"],
      ["Fields", (visual.fields || []).length],
      ["Filters", (visual.filters || []).length]
    ];
    var html = '<div class="detail-grid">' + rows.map(function (row) {
      return analysisDetailRow(row[0], row[1]);
    }).join("") + "</div>";
    analysisOpenInfoDialog(
      "Visual details",
      analysisReportVisualName(visual),
      html
    );
  }

  function analysisOpenVisualFilters(target) {
    var found = analysisFindReportVisual(target.table, target.page, target.name);
    if (!found) {
      toast("Visual not found");
      return;
    }
    var filters = found.visual.filters || [];
    var rows = [];
    filters.forEach(function (entry) {
      (entry.fields || []).forEach(function (field) {
        rows.push([
          entry.name || entry.detail || "Filter",
          entry.type || "Filter",
          field.table || "\\u2014",
          field.field || "\\u2014",
          field.kind || "Column"
        ]);
      });
    });
    var html = rows.length
      ? '<div class="table-scroll"><table class="data"><thead><tr>' +
        "<th>Filter</th><th>Type</th><th>Table name</th>" +
        "<th>Artifact name</th><th>Kind</th></tr></thead><tbody>" +
        rows.map(function (row) {
          return "<tr>" + row.map(function (value) {
            return "<td>" + escapeHtml(value) + "</td>";
          }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>"
      : '<p class="helper">' + escapeHtml("No visual level filters") + "</p>";
    analysisOpenInfoDialog(
      "Visual filters",
      analysisReportVisualName(found.visual),
      html
    );
  }

  function analysisOpenVisualLineage(target) {
    var found = analysisFindReportVisual(target.table, target.page, target.name);
    if (!found) {
      toast("Visual not found");
      return;
    }
    var fields = found.visual.fields || found.visual.artifacts || [];
    if (!fields.length) {
      toast("This visual has no model fields");
      return;
    }
    if (fields.length === 1) {
      var field = fields[0];
      analysisLineageOpen(
        {
          kind: field.kind === "Measure" ? "measure" : "column",
          table: field.table,
          name: field.field
        },
        "graph",
        "all"
      );
      return;
    }
    var html = '<p class="helper">' +
      escapeHtml("Choose a field to open its column lineage graph.") +
      "</p><div class=\"item-flags\">" + fields.map(function (field) {
        return '<button type="button" class="chip chip-idle analysis-link" ' +
          'data-visual-lineage="1" data-lineage-kind="' +
          escapeHtml(field.kind === "Measure" ? "measure" : "column") +
          '" data-lineage-table="' + escapeHtml(field.table || "") +
          '" data-lineage-name="' + escapeHtml(field.field || "") + '">' +
          escapeHtml((field.table || "") + "[" + (field.field || "") + "]") +
          "</button>";
      }).join(" ") + "</div>";
    analysisOpenInfoDialog(
      "Visual columns",
      analysisReportVisualName(found.visual),
      html
    );
    $$("#analysisDetailsBody [data-visual-lineage]").forEach(function (button) {
      button.addEventListener("click", function () {
        analysisLineageOpen(
          {
            kind: button.getAttribute("data-lineage-kind"),
            table: button.getAttribute("data-lineage-table"),
            name: button.getAttribute("data-lineage-name")
          },
          "graph",
          "all"
        );
      });
    });
  }

  function analysisOpenModelDetails() {
    analysisOpenModelTmsl();
  }

  function analysisOpenModelTmsl() {
    var datasetId = getSelectValue("modelSelect");
    if (!datasetId) {
      toast("Run the analysis first");
      return;
    }
    startJob({
      kind: "analysis-tmsl",
      path: "/api/analysis/tmsl",
      body: { dataset_id: datasetId },
      label: "Model details (TMSL)",
      onBusy: function () {
        toast("Another job is still running. Try again.");
      },
      onDone: function (snapshot) {
        var result = snapshot.result || {};
        var text = String(result.tmsl || "");
        var html = '<p class="helper">' +
          escapeHtml(result.model || "") + " \u00b7 " +
          escapeHtml(String(result.bytes || 0)) + " bytes</p>" +
          '<pre class="detail-code">' + escapeHtml(text) + "</pre>";
        analysisOpenInfoDialog(
          "Model details (TMSL)",
          result.model || "",
          html,
          { copyText: text }
        );
      },
      onError: function (_snapshot, message) {
        toast(message || "TMSL could not be loaded");
      }
    });
  }

  function analysisCopyModelName() {
    var result = state.analysis;
    if (!result) {
      toast("Run the analysis first");
      return;
    }
    var dataset = result.dataset || {};
    copyTextValue(
      "'" + (dataset.workspace_name || "") + "' / '" + (dataset.name || "") + "'"
    );
  }

  function analysisShowTable(target) {
    if (!state.analysis) return;
    state.analysisObjectFilter = "all";
    var type = $("#typeAnalyze");
    if (type) type.value = "all";
    $("#unusedOnly").checked = false;
    state.analysisQueries["all"] = target.table;
    analysisSetTab("all");
    var wrap = $("#analyzeTableWrap");
    if (wrap) wrap.scrollIntoView({ block: "nearest" });
  }

  function analysisExportLineage(target, format) {
    if (!apiReady()) return;
    api().post("/api/analysis/lineage/export", {
      dataset_id: getSelectValue("modelSelect"),
      kind: target.kind,
      table: target.table,
      name: target.name,
      direction: "both",
      category: "all",
      format: format === "json" ? "json" : "csv"
    }).then(function (data) {
      var paths = data.paths || [];
      var path = paths.filter(function (item) {
        return format === "json"
          ? /\.json$/i.test(item) : /_nodes\.csv$/i.test(item);
      })[0] || paths[0];
      if (!path) return;
      toast("Export: " + path);
      api().post("/api/files/open", { path: path, mode: "open" }).catch(function () {});
    }).catch(reportError);
  }

  function analysisExportDependencies(target) {
    if (!apiReady()) return;
    api().post("/api/analysis/dependencies/export", {
      dataset_id: getSelectValue("modelSelect"),
      kind: target.kind,
      table: target.table,
      name: target.name
    }).then(function (data) {
      if (!data.path) return;
      if (!data.rows) {
        toast("No dependencies");
        return;
      }
      toast("Export: " + data.path);
      api().post("/api/files/open", { path: data.path, mode: "open" }).catch(function () {});
    }).catch(reportError);
  }

  function analysisExportObject(target, mode) {
    if (!apiReady()) return;
    api().post("/api/analysis/export/object", {
      dataset_id: getSelectValue("modelSelect"),
      kind: target.kind,
      table: target.table,
      name: target.name,
      mode: mode
    }).then(function (data) {
      if (!data.path) return;
      toast("Export: " + data.path);
      api().post("/api/files/open", { path: data.path, mode: "open" }).catch(function () {});
    }).catch(reportError);
  }

  function analysisExportUses(target) {
    if (!apiReady()) return;
    api().post("/api/analysis/export/uses", {
      dataset_id: getSelectValue("modelSelect"),
      kind: target.kind,
      table: target.table,
      name: target.name
    }).then(function (data) {
      if (!data.path) return;
      toast("Export: " + data.path);
      api().post("/api/files/open", { path: data.path, mode: "open" }).catch(function () {});
    }).catch(reportError);
  }

  function analysisOpenTableMExpression(target) {
    var query = analysisMQueryForTable(target.table);
    var expression = String(query.expression || "");
    var html = expression
      ? analysisExpressionMarkup(expression, "m")
      : '<p class="helper">' + escapeHtml("(no M expression)") + "</p>";
    analysisOpenInfoDialog(
      "M expression", "'" + target.table + "'", html, { copyText: expression }
    );
  }

  function analysisOpenTableArtifacts(target) {
    var table = target.table;
    var columns = (state.analysis.columns || []).filter(function (item) {
      return item.table === table;
    });
    var measures = (state.analysis.measures || []).filter(function (item) {
      return item.table === table;
    });
    var hierarchies = (state.analysis.hierarchies || []).filter(function (item) {
      return item.table === table;
    });
    var rows = [];
    columns.forEach(function (item) {
      rows.push(["Column", item.name, item.status + " \u00b7 " +
        String(item.uses || 0) + " uses"]);
    });
    measures.forEach(function (item) {
      rows.push(["Measure", item.name, item.status + " \u00b7 " +
        String(item.uses || 0) + " uses"]);
    });
    hierarchies.forEach(function (item) {
      rows.push(["Hierarchy", item.name, item.status + " \u00b7 " +
        String(item.uses || 0) + " uses"]);
    });
    var html = rows.length
      ? '<div class="detail-grid">' + rows.map(function (row) {
        return analysisDetailRow(row[0] + " \u00b7 " + row[1], row[2]);
      }).join("") + "</div>"
      : '<p class="helper">' + escapeHtml("No artifacts in this table") + "</p>";
    analysisOpenInfoDialog(
      "Table artifacts",
      "'" + table + "' \u00b7 " + rows.length + " items",
      html
    );
  }

  function analysisOpenMdxOptions(target, mode, title) {
    var wanted = String(mode || "all").toLowerCase();
    var columns = (state.analysis.columns || []).filter(function (item) {
      if (item.table !== target.table) return false;
      if (wanted === "true") return item.is_available_in_mdx === true;
      if (wanted === "false") return item.is_available_in_mdx === false;
      return true;
    });
    var rows = columns.map(function (item) {
      return [
        item.name,
        item.is_available_in_mdx ? "Yes" : "No",
        item.data_type || "\u2014",
        item.is_hidden ? "Yes" : "No",
        item.status || ""
      ];
    });
    var html = rows.length
      ? '<div class="detail-grid">' + rows.map(function (row) {
        return analysisDetailRow(row[0], row[1] + " \u00b7 " + row[2] +
          " \u00b7 hidden " + row[3] + " \u00b7 " + row[4]);
      }).join("") + "</div>"
      : '<p class="helper">' + escapeHtml("No columns") + "</p>";
    html += '<p class="helper">' + escapeHtml(
      "Read-only view: isAvailableInMdx is copied from the semantic model."
    ) + "</p>";
    analysisOpenInfoDialog(
      title || "isAvailableInMdx options",
      "'" + target.table + "' \u00b7 " + rows.length + " columns",
      html
    );
  }

  function analysisCopyMdxColumns(target) {
    var names = (state.analysis.columns || []).filter(function (item) {
      return item.table === target.table && item.is_available_in_mdx === true;
    }).map(function (item) {
      return item.name;
    });
    if (!names.length) {
      toast("No isAvailableInMdx columns");
      return;
    }
    copyTextValue(names.join("\n"));
  }









  function analysisCopyMermaid(target) {
    if (!apiReady()) return;
    var datasetId = getSelectValue("modelSelect");
    if (!datasetId) return;
    var path = "/api/analysis/lineage?dataset_id=" + encodeURIComponent(datasetId) +
      "&kind=" + encodeURIComponent(target.kind) +
      "&table=" + encodeURIComponent(target.table) +
      "&name=" + encodeURIComponent(target.name) +
      "&direction=both&category=all&depth=4";
    api().get(path).then(function (graph) {
      copyTextValue(analysisLineageMermaid(graph));
    }).catch(reportError);
  }

  export function analysisResetPreview() {
    state.analysisRawTarget = null;
    $("#analysisRawSub").textContent = "";
    $("#analysisRawStatus").textContent = "";
    $("#analysisRawTableWrap").hidden = true;
    $("#analysisRawQueryWrap").hidden = true;
    $("#analysisRawQuery").textContent = "";
    $("#analysisRawHead").innerHTML = "";
    $("#analysisRawBody").innerHTML = "";
    $("#analysisRawLoad").disabled = false;
  }

  function analysisOpenPreview(target) {
    var dialog = $("#analysisRawDialog");
    if (!dialog) return;
    analysisResetPreview();
    state.analysisRawTarget = {
      kind: target.kind,
      table: target.table,
      name: target.name
    };
    $("#analysisRawSub").textContent = "'" + target.table + "'[" + target.name + "]";
    $("#analysisRawStatus").textContent = "Not loaded";
    if (dialog.open) dialog.close();
    dialog.showModal();
  }

  export function analysisRunPreview() {
    var target = state.analysisRawTarget;
    var datasetId = getSelectValue("modelSelect");
    if (!target || !datasetId) return;
    $("#analysisRawStatus").textContent = "Loading preview…";
    startJob({
      kind: "analysis-preview",
      path: "/api/analysis/preview",
      body: {
        dataset_id: datasetId,
        kind: target.kind,
        table: target.table,
        name: target.name,
        limit: 100
      },
      label: "Preview values",
      button: $("#analysisRawLoad"),
      silent: true,
      onBusy: function () {
        $("#analysisRawStatus").textContent =
          "Another job is still running. Try again.";
      },
      onDone: function (snapshot) {
        if (snapshot.result) analysisRenderPreview(snapshot.result);
      },
      onError: function (_snapshot, message) {
        $("#analysisRawStatus").textContent =
          (message || "Preview could not be loaded");
      }
    });
  }

  function analysisRenderPreview(payload) {
    var rows = payload.rows || [];
    var columns = payload.columns || [];
    $("#analysisRawHead").innerHTML = columns.length
      ? "<tr>" + columns.map(function (column) {
        return "<th>" + escapeHtml(column) + "</th>";
      }).join("") + "</tr>"
      : "";
    $("#analysisRawBody").innerHTML = rows.map(function (row) {
      return "<tr>" + columns.map(function (_column, index) {
        var value = row[index];
        var empty = value === "" || value === null || value === undefined;
        return '<td' + (empty ? ' class="cell-null"' : "") + ">" +
          escapeHtml(empty ? "\u2014" : String(value)) + "</td>";
      }).join("") + "</tr>";
    }).join("");
    $("#analysisRawTableWrap").hidden = rows.length === 0;
    var status = rows.length
      ? rows.length + " " + "rows"
      : "No rows returned";
    if (payload.truncated) {
      status += " \u00b7 " + "first {n} rows".replace("{n}", payload.limit);
    }
    $("#analysisRawStatus").textContent = status;
    $("#analysisRawQueryWrap").hidden = !payload.query;
    $("#analysisRawQuery").textContent = payload.query || "";
  }

  function analysisOpenItemDetails(target, tab, category) {
    var datasetId = getSelectValue("modelSelect");
    var dialog = $("#analysisItemDialog");
    if (!datasetId || !dialog) return;
    state.analysisItemTarget = {
      kind: target.kind,
      table: target.table,
      name: target.name
    };
    state.analysisItem = null;
    state.analysisItemRaw = null;
    state.analysisItemRawError = "";
    state.analysisItemTab = tab || "properties";
    state.analysisItemCategory = category || "all";
    var title = target.kind === "measure" ? "Measure details"
      : (target.kind === "function" ? "User-defined function details"
        : (target.kind === "hierarchy" ? "Hierarchy details"
          : (target.kind === "table" ? "Table details" : "Column details")));
    $("#analysisItemTitle").textContent = title;
    $("#analysisItemSub").textContent = analysisTargetLabel(target);
    $("#analysisItemPane").innerHTML =
      '<p class="helper">' + escapeHtml("Loading details…") + "</p>";
    analysisItemTabs();
    if (dialog.open) dialog.close();
    dialog.showModal();
    var path = "/api/analysis/details?dataset_id=" + encodeURIComponent(datasetId) +
      "&kind=" + encodeURIComponent(target.kind) +
      "&table=" + encodeURIComponent(target.table) +
      "&name=" + encodeURIComponent(target.name);
    api().get(path).then(function (data) {
      state.analysisItem = data.details;
      analysisRenderItemDetails();
    }).catch(function (error) {
      $("#analysisItemPane").innerHTML =
        '<p class="helper">' + escapeHtml((error.message)) + "</p>";
      reportError(error);
    });
  }

  export function analysisItemTabs() {
    $$("#analysisItemTabs [role='tab']").forEach(function (tab) {
      var active = tab.getAttribute("data-item-tab") === state.analysisItemTab;
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.tabIndex = active ? 0 : -1;
    });
  }

  export function analysisRenderItemDetails() {
    var details = state.analysisItem;
    if (!details) return;
    var pane = $("#analysisItemPane");
    if (state.analysisItemTab === "properties") {
      pane.innerHTML = analysisItemPropertiesMarkup(details);
    } else if (state.analysisItemTab === "usage") {
      pane.innerHTML = analysisItemUsageMarkup(details);
    } else if (state.analysisItemTab === "dependencies") {
      pane.innerHTML = analysisItemDependenciesMarkup(
        details, state.analysisItemCategory
      );
    } else if (state.analysisItemRawError) {
      pane.innerHTML = '<p class="helper">' +
        escapeHtml(state.analysisItemRawError) + "</p>" +
        '<p><button class="btn btn-sm" type="button" data-item-raw-retry>' +
        escapeHtml("Reload") + "</button></p>";
    } else if (state.analysisItemRaw) {
      pane.innerHTML = '<pre class="detail-code">' +
        highlightCode(analysisPrettyJson(state.analysisItemRaw), "json") + "</pre>";
    } else {
      pane.innerHTML = '<p class="helper">' +
        escapeHtml("Loading metadata…") + "</p>";
      analysisLoadItemRaw();
    }
  }

  function analysisItemPropertiesMarkup(details) {
    var kind = details.kind || (details.type === "Measure" ? "measure" : "column");
    var rows;
    if (kind === "table") {
      rows = [
        ["Name", details.name],
        ["Model", details.model_name],
        ["Table", details.table_name],
        ["Type", details.type],
        ["Size", details.size],
        ["Data size", analysisFmtBytes(details.size_data)],
        ["Hierarchy size", analysisFmtBytes(details.size_hierarchy)],
        ["Dictionary size", analysisFmtBytes(details.size_dictionary)],
        ["Rows", details.rows],
        ["Columns", details.column_count],
        ["Measures", details.measure_count],
        ["Hierarchies", details.hierarchy_count],
        ["Storage mode", details.storage_mode],
        ["Partitions", details.partition_count],
        ["Hidden", details.is_hidden ? "Yes" : "No"],
        ["Status", details.status],
        ["Reason", details.reason],
        ["Description", details.description],
        ["Lineage tag", details.lineage_tag],
        ["Annotation", details.annotation]
      ];
    } else if (kind === "function") {
      rows = [
        ["Name", details.name],
        ["Model", details.model_name],
        ["Type", details.type],
        ["ID", details.id || "\u2014"],
        ["Hidden", details.is_hidden ? "Yes" : "No"],
        ["Status", tStatus(details.status)],
        ["Reason", (details.reason)],
        ["Description", details.description || "\u2014"],
        ["Lineage tag", details.lineage_tag || "\u2014"]
      ];
    } else if (kind === "hierarchy") {
      rows = [
        ["Name", details.name],
        ["Model", details.model_name],
        ["Table", details.table_name],
        ["Type", details.type],
        ["Levels", details.levels || "\u2014"],
        ["Level count", details.level_count || 0],
        ["Display folder", details.display_folder || "\u2014"],
        ["Hidden", details.is_hidden ? "Yes" : "No"],
        ["Status", tStatus(details.status)],
        ["Reason", (details.reason)],
        ["Description", details.description || "\u2014"],
        ["Lineage tag", details.lineage_tag || "\u2014"]
      ];
    } else {
      var measure = kind === "measure";
      rows = [
        ["Name", details.name],
        ["Model", details.model_name],
        ["Table", details.table_name],
        ["Type", details.type],
        ["Data type", details.data_type_str],
        ["Size", measure ? "\u2014" : analysisFmtBytes(details.size)],
        ["Rows", measure ? "\u2014" : details.rows],
        ["Format string", details.format_string],
        ["Display folder", details.display_folder],
        ["Hidden", details.is_hidden ? "Yes" : "No"],
        ["Status", tStatus(details.status)],
        ["Reason", (details.reason)],
        ["Lineage tag", details.lineage_tag ||
          (state.analysisItemRaw
            ? (state.analysisItemRaw.LineageTag || "\u2014")
            : "See Raw JSON")],
        ["Annotation", details.annotation]
      ];
      if (!measure) {
        rows.splice(6, 0,
          ["Cardinality", details.cardinality ? fmtInt(details.cardinality) : "—"],
          ["Data size", analysisFmtBytes(details.size_data)],
          ["Hierarchy size", analysisFmtBytes(details.size_hierarchy)],
          ["Dictionary size", analysisFmtBytes(details.size_dictionary)]
        );
      }
    }
    var html = '<div class="detail-grid">' + rows.map(function (row) {
      return analysisDetailRow(row[0], row[1]);
    }).join("") + "</div>";
    if (details.expression) {
      html += '<h3 class="detail-heading">' + escapeHtml("Expression") +
        "</h3>" + analysisExpressionMarkup(details.expression, "dax");
    }
    if (kind === "table") {
      var mExpression = String(
        details.m_expression ||
        (analysisMQueryForTable(details.name || details.table_name).expression || "")
      );
      if (mExpression) {
        html += '<h3 class="detail-heading">' + escapeHtml("M query") +
          "</h3>" + analysisExpressionMarkup(mExpression, "m");
      }
    }
    return html;
  }

  function analysisItemUsageMarkup(details) {
    if (details.kind === "table") {
      var tableRows = [
        ["Status", details.status],
        ["Reason", details.reason],
        ["Table uses", details.table_uses],
        ["Used objects", (details.used || 0) + " / " + (details.total || 0)],
        ["Columns", details.column_count],
        ["Measures", details.measure_count],
        ["Hierarchies", details.hierarchy_count],
        ["Rows", details.rows],
        ["Size", details.size],
        ["Storage mode", details.storage_mode],
        ["Partitions", details.partition_count]
      ];
      var tableHtml = '<div class="detail-grid">' + tableRows.map(function (row) {
        return analysisDetailRow(row[0], row[1]);
      }).join("") + "</div>";
      var groups = (details.usage_groups || []).filter(function (group) {
        return group.count > 0 &&
          ["Columns", "Measures", "Hierarchies"].indexOf(group.label) === -1;
      });
      tableHtml += '<h3 class="detail-heading">' +
        escapeHtml("Usage groups") + "</h3>";
      tableHtml += '<div class="item-flags">' + (groups.length
        ? groups.map(function (group) {
          return '<span class="chip chip-idle">' +
            escapeHtml(group.label) + " (" + fmtInt(group.count) + ")" +
            "</span>";
        }).join("")
        : '<span class="helper">' + escapeHtml("No usage detected") + "</span>") +
        "</div>";
      return tableHtml;
    }
    var rows = [
      ["Status", tStatus(details.status)],
      ["Reason", (details.reason)],
      ["Model dependencies", (details.model_dependencies || []).length],
      ["Relationships", (details.relationship_dependencies || []).length],
      ["Visuals", (details.visual_dependencies || []).length],
      ["Page level filters", (details.page_level_filters_dependencies || []).length],
      ["Report level filters", (details.report_level_filters_dependencies || []).length]
    ];
    var flags = Object.keys(USAGE_FLAG_LABELS).filter(function (key) {
      return details[key] === true;
    });
    var html = '<div class="detail-grid">' + rows.map(function (row) {
      return analysisDetailRow(row[0], row[1]);
    }).join("") + "</div>";
    html += '<h3 class="detail-heading">' + escapeHtml("Usage flags") + "</h3>";
    html += '<div class="item-flags">' + (flags.length
      ? flags.map(function (key) {
        return '<span class="chip chip-ok"><span class="dot"></span>' +
          escapeHtml((USAGE_FLAG_LABELS[key])) + "</span>";
      }).join("")
      : '<span class="helper">' + escapeHtml("No usage detected") + "</span>") +
      "</div>";
    if ((details.unsupported || []).length) {
      var unsupported = [];
      (details.unsupported || []).forEach(function (key) {
        var label = (UNSUPPORTED_LABELS[key] || key);
        if (unsupported.indexOf(label) === -1) unsupported.push(label);
      });
      html += '<p class="item-note">' + escapeHtml("Not detected by this tool") +
        ": " + escapeHtml(unsupported.join(", ")) + "</p>";
    }
    return html;
  }

  function analysisItemDependenciesMarkup(details, category) {
    var scope = category || state.analysisItemCategory || "all";
    var allowed = DEPENDENCY_CATEGORY_GROUPS[scope] || [];
    var sections = [];
    DETAIL_GROUPS.forEach(function (group) {
      if (allowed.length && allowed.indexOf(group[0]) === -1) return;
      var rows = details[group[0]];
      if (!rows || !rows.length) return;
      sections.push(
        '<section class="dep-group"><h3>' + escapeHtml((group[1])) +
        "</h3><ul class=\"dep-list\">" + rows.map(function (entry) {
          var text = analysisDependencyText(entry);
          var sub = analysisDependencySub(entry);
          var clickable = Boolean(
            entry.target_kind && entry.target_table && entry.target_name
          );
          var attrs = clickable
            ? ' class="dep-click" data-dep-kind="' + escapeHtml(entry.target_kind) +
              '" data-dep-table="' + escapeHtml(entry.target_table) +
              '" data-dep-name="' + escapeHtml(entry.target_name) +
              '" title="' + escapeHtml("Open lineage") + '"'
            : "";
          return "<li" + attrs + "><span class=\"dep-kind\">" +
            escapeHtml(String(entry.kind || entry.type || "")) + "</span>" +
            escapeHtml(text) +
            (sub ? '<span class="dep-sub">' + escapeHtml(sub) + "</span>" : "") +
            "</li>";
        }).join("") + "</ul></section>"
      );
    });
    return sections.length
      ? sections.join("")
      : '<p class="helper">' + escapeHtml("No dependencies") + "</p>";
  }

  function analysisDependencyText(entry) {
    if (!entry || typeof entry !== "object") return String(entry || "");
    if (entry.table1 || entry.table2) {
      return (entry.table1 || "") + "[" + (entry.column1 || "") + "] \u2192 " +
        (entry.table2 || "") + "[" + (entry.column2 || "") + "]";
    }
    if (entry.object) return entry.object;
    if (entry.report || entry.page || entry.visual) {
      return [entry.report, entry.page, entry.visual].filter(Boolean).join(" \u00b7 ");
    }
    if (entry.table) {
      return entry.table + (entry.column ? "[" + entry.column + "]" : "");
    }
    return analysisPrettyJson(entry);
  }

  function analysisDependencySub(entry) {
    if (!entry || typeof entry !== "object") return "";
    var detail = String(entry.detail || "");
    if (detail && entry.object && detail.indexOf(entry.object) !== -1) {
      detail = "";
    }
    return [
      entry.relationship_type,
      entry.type,
      detail,
      entry.hidden ? "Hidden" : ""
    ].filter(Boolean).join(" \u00b7 ");
  }

  export function analysisPrettyJson(value) {
    try {
      return JSON.stringify(value, null, 2);
    } catch (error) {
      return String(value);
    }
  }

  function analysisLoadItemRaw() {
    var target = state.analysisItemTarget;
    if (!target || state.analysisItemRaw) return;
    state.analysisItemRawError = "";
    analysisFetchRawMetadata(target, function (payload) {
      state.analysisItemRaw = payload.row;
      if (state.analysisItemTab === "raw") analysisRenderItemDetails();
    }, function (message) {
      state.analysisItemRawError = (message);
      if (state.analysisItemTab === "raw") analysisRenderItemDetails();
    });
  }

  export function analysisCopyItemJson() {
    if (!state.analysisItem) return;
    copyTextValue(analysisPrettyJson(state.analysisItem));
  }

  function analysisFetchRawMetadata(target, onDone, onError) {
    var datasetId = getSelectValue("modelSelect");
    if (!datasetId) return;
    startJob({
      kind: "analysis-raw-metadata",
      path: "/api/analysis/raw-metadata",
      body: {
        dataset_id: datasetId,
        kind: target.kind,
        table: target.table,
        name: target.name
      },
      label: "Raw data",
      silent: true,
      onBusy: function () {
        if (onError) onError("Another job is still running. Try again.");
      },
      onDone: function (snapshot) {
        if (snapshot.result) onDone(snapshot.result);
        else if (onError) onError("Metadata could not be loaded");
      },
      onError: function (_snapshot, message) {
        if (onError) onError(message);
      }
    });
  }

  function analysisOpenRawMetadata(target) {
    var dialog = $("#analysisRawMetaDialog");
    if (!dialog) return;
    state.analysisRawMeta = null;
    state.analysisRawMetaTarget = {
      kind: target.kind,
      table: target.table,
      name: target.name
    };
    $("#analysisRawMetaSub").textContent = analysisTargetLabel(target);
    $("#analysisRawMetaStatus").textContent = "Loading metadata…";
    $("#analysisRawMetaJson").textContent = "";
    if (dialog.open) dialog.close();
    dialog.showModal();
    analysisReloadRawMetadata();
  }

  export function analysisReloadRawMetadata() {
    var target = state.analysisRawMetaTarget;
    if (!target) return;
    state.analysisRawMeta = null;
    $("#analysisRawMetaStatus").textContent = "Loading metadata…";
    $("#analysisRawMetaJson").textContent = "";
    analysisFetchRawMetadata(target, function (payload) {
      state.analysisRawMeta = payload.row;
      $("#analysisRawMetaStatus").textContent =
        payload.dmv + " \u00b7 " + payload.table + "[" + payload.name + "]";
      $("#analysisRawMetaJson").textContent =
        analysisPrettyJson(payload.row);
    }, function (message) {
      $("#analysisRawMetaStatus").textContent = (message);
    });
  }

  export function analysisResetRawMetadata() {
    state.analysisRawMeta = null;
    state.analysisRawMetaTarget = null;
    $("#analysisRawMetaSub").textContent = "";
    $("#analysisRawMetaStatus").textContent = "";
    $("#analysisRawMetaJson").textContent = "";
  }

  function analysisExpressionMarkup(expression, language) {
    var copyLabel = escapeHtml("Copy code");
    return '<div class="code-cell detail-code-cell">' +
      '<button type="button" class="code-copy" data-copy-code aria-label="' +
      copyLabel + '" title="' + copyLabel + '">' + MENU_ICONS.copy +
      '</button><pre class="detail-code">' +
      highlightCode(expression, language || "dax") + "</pre></div>";
  }

  function analysisDetailRow(label, value) {
    var text = (value === undefined || value === null || value === "") ?
      "\u2014" : String(value);
    var help = PROPERTY_HELP[label] || "";
    var key = '<span class="detail-key"><span class="detail-key-text">' +
      escapeHtml(label) + "</span>";
    if (help) {
      key += '<button type="button" class="detail-info" data-tooltip="' +
        escapeHtml(help) + '" title="' + escapeHtml(help) +
        '" aria-label="' + escapeHtml(label + ": " + help) +
        '">' + icon("info", "detail-info-icon", 1.8) + "</button>";
    }
    key += "</span>";
    return '<div class="detail-row">' + key + '<span class="detail-value">' +
      escapeHtml(text) + "</span></div>";
  }

  function analysisDetailsMarkup(item, kind) {
    var rows;
    var hasError = item.has_error ? "Yes" : "No";
    if (kind === "measure") {
      rows = [
        ["Table", item.table],
        ["Type", item.is_hidden ? "Measure" + " \u00b7 " + "Hidden" : "Measure"],
        ["Data type", item.data_type],
        ["Format string", item.format_string],
        ["Display folder", item.display_folder],
        ["Status", tStatus(item.status)],
        ["Reason", (item.reason)],
        ["Uses", item.uses],
        ["Reports", item.reports],
        ["Has error", hasError]
      ];
    } else {
      var breakdown = item.size_breakdown || {};
      rows = [
        ["Table", item.table],
        ["Type", item.is_calculated ? "Calculated column" : "Column"],
        ["Data type", item.data_type],
        ["Size", item.size],
        ["Data size", analysisFmtBytes(breakdown.data || 0)],
        ["Hierarchy size", analysisFmtBytes(breakdown.hierarchy || 0)],
        ["Dictionary size", analysisFmtBytes(breakdown.dictionary || 0)],
        ["Rows", item.rows],
        ["Format string", item.format_string],
        ["Display folder", item.display_folder],
        ["Hidden", item.is_hidden ? "Yes" : "No"],
        ["Status", tStatus(item.status)],
        ["Reason", (item.reason)],
        ["Uses", item.uses],
        ["Reports", item.reports],
        ["Has error", hasError]
      ];
    }
    var html = '<div class="detail-grid">' + rows.map(function (row) {
      return analysisDetailRow(row[0], row[1]);
    }).join("") + "</div>";
    if (item.expression) {
      html += '<h3 class="detail-heading">' + escapeHtml("Expression") +
        "</h3>" + analysisExpressionMarkup(item.expression, "dax");
    }
    return html;
  }

  function analysisOpenDetails(target, mode) {
    var item = analysisFindItem(target.kind, target.table, target.name);
    var dialog = $("#analysisDetailsDialog");
    if (!item || !dialog) return;
    var isMeasure = target.kind === "measure";
    $("#analysisDetailsTitle").textContent = mode === "dax"
      ? "DAX expression"
      : (isMeasure ? "Measure details" : "Column details");
    $("#analysisDetailsSub").textContent = analysisItemLabel(item, target.kind);
    state.analysisDetailsExpression = String(item.expression || "");
    if (mode === "dax") {
      $("#analysisDetailsBody").innerHTML = item.expression
        ? analysisExpressionMarkup(item.expression, "dax")
        : '<p class="detail-empty">' + escapeHtml("(no DAX expression)") + "</p>";
    } else {
      $("#analysisDetailsBody").innerHTML = analysisDetailsMarkup(item, target.kind);
    }
    $("#copyAnalysisExpression").hidden = !item.expression;
    if (dialog.open) dialog.close();
    dialog.showModal();
  }

  // -- Lineage graph kolom/measure ----------------------------------------




















































  export function analysisHealthOpen(row) {
    var kind = row.getAttribute("data-health-kind") || "";
    var table = row.getAttribute("data-health-table") || "";
    var name = row.getAttribute("data-health-name") || "";
    if (kind === "column" || kind === "measure") {
      if (name) analysisOpenItemDetails({ kind: kind, table: table, name: name });
      return;
    }
    if (kind === "table") {
      var tableName = table || name;
      if (tableName) {
        analysisLineageOpen(
          { kind: "table", table: tableName, name: tableName }, "graph", "all"
        );
      }
      return;
    }
    if (kind === "report") {
      var reportId = row.getAttribute("data-health-report_id") || "";
      state.analysisTab = "report";
      state.analysisForceOpen = null;
      if (reportId) state.analysisOpen["report:" + reportId] = true;
      analysisApplyTabTools("report", true);
      analysisRender();
      return;
    }
    if (kind === "relationship") {
      state.analysisTab = "relationships";
      state.analysisForceOpen = null;
      analysisApplyTabTools("relationships", true);
      analysisRender();
    }
  }













  export function analysisRun() {
    if (!apiReady()) return;
    if (!getSelectValue("wsSelect") || !getSelectValue("modelSelect")) {
      toast("Choose a workspace and semantic model first");
      return;
    }
    state.analysisRunning = true;
    state.analysisTarget = getSelectValue("modelSelect");
    var target = state.analysisTarget;
    $("#stopAnalyze").hidden = false;
    $("#analyzeSummary").textContent = "Analyzing the semantic model…";
    startJob({
      kind: "analysis",
      path: "/api/analysis/run",
      body: analysisPayload(),
      label: "Semantic Model Analysis",
      button: $("#runAnalyze"),
      onDone: function (snapshot) {
        state.analysisRunning = false;
        $("#stopAnalyze").hidden = true;
        var same = target === getSelectValue("modelSelect");
        state.analysisTarget = null;
        if (!same) {
          toast("Analysis finished for a previous model and was not applied.");
          analysisRender();
          return;
        }
        if (snapshot.result) {
          analysisApply(snapshot.result, analysisNote(snapshot.result));
        }
      },
      onError: function () {
        state.analysisRunning = false;
        $("#stopAnalyze").hidden = true;
        state.analysisTarget = null;
        analysisRender();
      }
    });
  }

  export function analysisStop() {
    if (!state.jobId || !apiReady()) return;
    api().post("/api/jobs/" + encodeURIComponent(state.jobId) + "/cancel", {})
      .then(function () { toast("Stop request sent"); })
      .catch(reportError);
  }

  export function analysisExport() {
    if (!apiReady() || !getSelectValue("modelSelect")) {
      toast("Choose a semantic model first");
      return;
    }
    var tab = state.analysisTab || "all";
    if (tab !== "all" && tab !== "tables" && tab !== "report" &&
        tab !== "relationships" && tab !== "dax" && tab !== "m" &&
        tab !== "bestpractice" && tab !== "unloaded" && tab !== "health" &&
        tab !== "roles") {
      toast("Coming soon");
      return;
    }
    api().post("/api/analysis/export", {
      dataset_id: getSelectValue("modelSelect"),
      tab: tab
    }).then(function (data) {
      toast("Export: " + data.path);
      api().post("/api/files/open", { path: data.path, mode: "open" })
        .catch(function () {});
    }).catch(reportError);
  }