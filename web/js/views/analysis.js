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
export {
  analysisCopyMermaid,
  analysisExport,
  analysisExportDependencies,
  analysisExportLineage,
  analysisExportObject,
  analysisExportUses,
} from "./analysis-export.js";
import {
  analysisCopyMermaid,
  analysisExportDependencies,
  analysisExportLineage,
  analysisExportObject,
  analysisExportUses,
} from "./analysis-export.js";
export {
  analysisCopyItemJson,
  analysisCopyMdxColumns,
  analysisCopyModelName,
  analysisDependencySub,
  analysisDependencyText,
  analysisDetailRow,
  analysisDetailsMarkup,
  analysisExpressionMarkup,
  analysisFetchRawMetadata,
  analysisFindRelationship,
  analysisFindReportBookmark,
  analysisFindReportVisual,
  analysisHealthOpen,
  analysisItemDependenciesMarkup,
  analysisItemPropertiesMarkup,
  analysisItemTabs,
  analysisItemUsageMarkup,
  analysisLoadItemRaw,
  analysisOpenBookmarkDetails,
  analysisOpenBrokenVisuals,
  analysisOpenDetails,
  analysisOpenInfoDialog,
  analysisOpenItemDetails,
  analysisOpenMdxOptions,
  analysisOpenModelDetails,
  analysisOpenModelTmsl,
  analysisOpenPlotVisuals,
  analysisOpenPreview,
  analysisOpenRawMetadata,
  analysisOpenRelationshipDetails,
  analysisOpenReportInfo,
  analysisOpenTableArtifacts,
  analysisOpenTableDetails,
  analysisOpenTableMExpression,
  analysisOpenUnloadedDetails,
  analysisOpenUnloadedMExpression,
  analysisOpenVisualDetails,
  analysisOpenVisualFilters,
  analysisOpenVisualLineage,
  analysisPrettyJson,
  analysisRelationshipCardinality,
  analysisReloadRawMetadata,
  analysisRenderItemDetails,
  analysisRenderPreview,
  analysisReportDefinition,
  analysisResetPreview,
  analysisResetRawMetadata,
  analysisRunPreview,
  analysisShowTable,
  analysisUnloadedItem,
} from "./analysis-details.js";
import {
  analysisCopyMdxColumns,
  analysisCopyModelName,
  analysisFindRelationship,
  analysisFindReportVisual,
  analysisOpenBookmarkDetails,
  analysisOpenBrokenVisuals,
  analysisOpenDetails,
  analysisOpenItemDetails,
  analysisOpenMdxOptions,
  analysisOpenModelDetails,
  analysisOpenModelTmsl,
  analysisOpenPlotVisuals,
  analysisOpenPreview,
  analysisOpenRawMetadata,
  analysisOpenRelationshipDetails,
  analysisOpenReportInfo,
  analysisOpenTableArtifacts,
  analysisOpenTableDetails,
  analysisOpenTableMExpression,
  analysisOpenUnloadedDetails,
  analysisOpenUnloadedMExpression,
  analysisOpenVisualDetails,
  analysisOpenVisualFilters,
  analysisOpenVisualLineage,
  analysisReportDefinition,
  analysisShowTable,
} from "./analysis-details.js";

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