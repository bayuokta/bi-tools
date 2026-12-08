/* Menu konteks tabel Analisa: daftar item, submenu bertingkat, posisi
 * popup, dan status buka/tutup. Modul ini hanya membersihkan payload menjadi
 * markup; aksi menu dijalankan analysisRunMenuAction di analysis.js. */

import { $, $$, escapeHtml } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { state } from "../core/state.js";
import { toast } from "../core/ui.js";
import {
  LINEAGE_CATEGORIES,
  MENU_ICONS,
  analysisFindItem,
  analysisFindReport,
  analysisReportUrl,
} from "./analysis-shared.js";
import { analysisTreeGroups } from "./analysis-rows.js";

  // -- Menu konteks baris analisa -----------------------------------------
  export function analysisMenuEntries(target) {
    if (target.kind === "report") {
      var report = analysisFindReport(target.name) || {};
      var reportLink = analysisReportUrl(
        report.workspace_id, report.report_id || target.name
      );
      return [
        { id: "expand", label: "Expand items below", icon: "expand" },
        { id: "collapse", label: "Collapse items below", icon: "collapse" },
        { id: "copy", label: "Copy text", icon: "copy" },
        { divider: true },
        { id: "report-info", label: "Report info", icon: "report" },
        {
          id: "report-definition",
          label: "Report definition",
          icon: "raw"
        },
        {
          id: "plot-visuals",
          label: "Plot visuals per type",
          icon: "visual"
        },
        {
          id: "report-practices",
          label: "Report best practices (5)",
          icon: "check",
          disabled: true,
          soon: true
        },
        {
          id: "open-service",
          label: "Open report in Power BI Service",
          icon: "report",
          disabled: !reportLink || report.report_source === "File"
        },
        {
          id: "broken-visuals",
          label: "View broken visuals",
          icon: "filter"
        }
      ];
    }
    if (target.kind === "page") {
      return [
        { id: "expand", label: "Expand items below", icon: "expand" },
        { id: "collapse", label: "Collapse items below", icon: "collapse" },
        { id: "copy", label: "Copy text", icon: "copy" },
        { divider: true },
        { id: "page-definition", label: "Page definition", icon: "raw" }
      ];
    }
    if (target.kind === "bookmark") {
      return [
        { id: "expand", label: "Expand items below", icon: "expand" },
        { id: "collapse", label: "Collapse items below", icon: "collapse" },
        { id: "copy", label: "Copy text", icon: "copy" },
        { divider: true },
        { id: "bookmark-details", label: "Bookmark details", icon: "bookmark" }
      ];
    }
    if (target.kind === "visual") {
      return [
        { id: "expand", label: "Expand items below", icon: "expand" },
        { id: "collapse", label: "Collapse items below", icon: "collapse" },
        { id: "copy", label: "Copy text", icon: "copy" },
        { divider: true },
        { id: "visual-details", label: "Visual details", icon: "visual" },
        {
          id: "locate-visual",
          label: "Locate visual on page (new)",
          icon: "graph",
          disabled: true
        },
        { id: "visual-definition", label: "Visual definition", icon: "raw" },
        {
          id: "visual-lineage-graph",
          label: "View column lineage graph",
          icon: "graph"
        },
        { id: "visual-filters", label: "Visual filters", icon: "filter" }
      ];
    }
    if (target.kind === "mtable") {
      return [
        { id: "expand", label: "Expand items below", icon: "expand" },
        { id: "collapse", label: "Collapse items below", icon: "collapse" },
        { id: "copy", label: "Copy text", icon: "copy" },
        { divider: true },
        { id: "view-m-expression", label: "View M expression", icon: "raw" },
        { id: "view-artifacts", label: "View artifacts", icon: "table" },
        { id: "table-details", label: "Table details", icon: "details" },
        { id: "table-raw-metadata", label: "Table raw data", icon: "raw" },
        {
          id: "mdx-options",
          label: "isAvailableInMdx options",
          icon: "settings",
          submenu: "mdx-options"
        },
        {
          id: "model-options",
          label: "Model options",
          icon: "model",
          submenu: "model"
        },
        {
          id: "table-exports",
          label: "Exports",
          icon: "export",
          submenu: "table-exports"
        }
      ];
    }
    if (target.kind === "mexpression") {
      var mItem = ((state.analysis && state.analysis.unloaded_queries) || [])
        .filter(function (item) { return item.name === target.name; })[0] || {};
      var mCanToggle = Boolean((mItem.usages || []).length);
      return [
        {
          id: "expand",
          label: "Expand items below",
          icon: "expand",
          disabled: !mCanToggle
        },
        {
          id: "collapse",
          label: "Collapse items below",
          icon: "collapse",
          disabled: !mCanToggle
        },
        { id: "copy", label: "Copy text", icon: "copy" },
        { divider: true },
        {
          id: "unloaded-details",
          label: "Unloaded table details",
          icon: "details"
        },
        { id: "unloaded-m-expression", label: "View M expression", icon: "raw" },
        {
          id: "model-options",
          label: "Model options",
          icon: "model",
          submenu: "model"
        }
      ];
    }
    if (target.kind === "unloaded") {
      var unloaded = ((state.analysis && state.analysis.unloaded_queries) || [])
        .filter(function (item) { return item.name === target.name; })[0] || {};
      var canToggle = Boolean((unloaded.usages || []).length);
      return [
        {
          id: "expand",
          label: "Expand items below",
          icon: "expand",
          disabled: !canToggle
        },
        {
          id: "collapse",
          label: "Collapse items below",
          icon: "collapse",
          disabled: !canToggle
        },
        { id: "copy", label: "Copy text", icon: "copy" },
        { divider: true },
        {
          id: "unloaded-details",
          label: "Unloaded table details",
          icon: "details"
        },
        { id: "unloaded-m-expression", label: "View M expression", icon: "raw" },
        {
          id: "model-options",
          label: "Model options",
          icon: "model",
          submenu: "model"
        }
      ];
    }
    if (target.kind === "relationship") {
      return [
        { id: "copy", label: "Copy text", icon: "copy" },
        { id: "relationship-details", label: "Relationship details", icon: "details" }
      ];
    }
    if (target.kind === "table") {
      var tableGroup = analysisTreeGroups().filter(function (group) {
        return group.name === target.table;
      })[0];
      var canToggle = Boolean(tableGroup && (tableGroup.children || []).length);
      return [
        {
          id: "expand",
          label: "Expand items below",
          icon: "expand",
          disabled: !canToggle
        },
        {
          id: "collapse",
          label: "Collapse items below",
          icon: "collapse",
          disabled: !canToggle
        },
        { id: "copy", label: "Copy text", icon: "copy" },
        { divider: true },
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
          submenu: "mdx-options"
        },
        { id: "model-details", label: "Model details", icon: "model" },
        {
          id: "table-exports",
          label: "Exports",
          icon: "export",
          submenu: "table-exports"
        }
      ];
    }
    if (target.kind === "function" || target.kind === "hierarchy") {
      var obj = analysisFindItem(target.kind, target.table, target.name, target.report || "");
      var canToggle = Boolean(obj && (obj.children || []).length);
      var entries = [
        {
          id: "expand",
          label: "Expand items below",
          icon: "expand",
          disabled: !canToggle
        },
        {
          id: "collapse",
          label: "Collapse items below",
          icon: "collapse",
          disabled: !canToggle
        },
        { id: "copy", label: "Copy text", icon: "copy" },
        { divider: true }
      ];
      if (target.kind === "function") {
        entries.push(
          { id: "dax", label: "View DAX expression", icon: "sigma" },
          {
            id: "details",
            label: "User-defined function details",
            icon: "details"
          },
          {
            id: "raw-metadata",
            label: "User-defined function raw data",
            icon: "raw"
          },
          {
            id: "dependencies",
            label: "View dependencies",
            icon: "dependencies",
            submenu: "dependencies"
          },
          {
            id: "exports",
            label: "Exports",
            icon: "export",
            submenu: "exports"
          }
        );
        return entries;
      }
      entries.push(
        { id: "details", label: "Hierarchy details", icon: "details" },
        {
          id: "exports",
          label: "Exports",
          icon: "export",
          submenu: "exports"
        },
        {
          id: "dependencies",
          label: "View dependencies",
          icon: "dependencies",
          submenu: "dependencies"
        },
        {
          id: "table-options",
          label: "Table options",
          icon: "table",
          submenu: "table-options"
        },
        { id: "model-details", label: "Model details", icon: "model" }
      );
      return entries;
    }
    if (target.kind === "report-measure") {
      return [
        { id: "copy", label: "Copy text", icon: "copy" },
        { id: "dax", label: "View DAX expression", icon: "sigma" },
        { id: "lineage", label: "View lineage", icon: "lineage" },
        {
          id: "lineage-graph",
          label: "View lineage graph",
          icon: "graph",
          primary: true
        },
        { id: "details", label: "Report measure details", icon: "details" }
      ];
    }
    var item = analysisFindItem(target.kind, target.table, target.name, target.report || "");
    var isMeasure = target.kind === "measure";
    var hasChildren = Boolean(item && (item.children || []).length);
    var canToggle = hasChildren && state.analysisTab === "all";
    var entries = [
      {
        id: "expand",
        label: "Expand items below",
        icon: "expand",
        disabled: !canToggle
      },
      {
        id: "collapse",
        label: "Collapse items below",
        icon: "collapse",
        disabled: !canToggle
      },
      { id: "copy", label: "Copy text", icon: "copy" },
      { divider: true }
    ];
    var showDax = isMeasure || (
      target.kind === "column" &&
      state.analysisTab === "dax" &&
      Boolean(item && item.expression)
    );
    if (showDax) {
      entries.push({ id: "dax", label: "View DAX expression", icon: "sigma" });
    }
    entries.push(
      { id: "lineage", label: "View column lineage", icon: "lineage" },
      {
        id: "lineage-graph",
        label: "View column lineage graph",
        icon: "graph",
        primary: true
      },
      {
        id: "details",
        label: isMeasure ? "Measure details" : "Column details",
        icon: "details"
      },
      {
        id: "raw-metadata",
        label: isMeasure ? "Measure raw data" : "Column raw data",
        icon: "raw"
      },
      {
        id: "preview",
        label: "Preview values",
        icon: "query"
      },
      {
        id: "dependencies",
        label: "View dependencies",
        icon: "dependencies",
        submenu: "dependencies"
      },
      {
        id: "table-options",
        label: "Table options",
        icon: "table",
        submenu: "table"
      },
      {
        id: "model-options",
        label: "Model options",
        icon: "model",
        submenu: "model"
      },
      {
        id: "exports",
        label: "Exports",
        icon: "export",
        submenu: "exports"
      }
    );
    return entries;
  }
  export function analysisMenuMarkup(entries) {
    return entries.map(function (entry) {
      if (entry.divider) {
        return '<div class="menu-divider" role="separator"></div>';
      }
      var classes = ["menu-item"];
      var disabled = Boolean(entry.soon || entry.disabled);
      if (entry.primary) classes.push("is-primary");
      if (disabled) classes.push("is-disabled");
      var attrs = ' role="menuitem" tabindex="-1" data-menu-action="' +
        escapeHtml(entry.id) + '"';
      if (entry.submenu) {
        attrs += ' data-menu-submenu="' + escapeHtml(entry.submenu) + '"';
      }
      if (disabled) attrs += ' aria-disabled="true"';
      var icon = MENU_ICONS[entry.icon] || "";
      var badge = entry.soon
        ? '<span class="menu-badge">' + escapeHtml("Soon") + "</span>"
        : "";
      var arrow = entry.submenu
        ? '<span class="menu-arrow">' + MENU_ICONS.chevron + "</span>"
        : "";
      return '<div class="' + classes.join(" ") + '"' + attrs + ">" +
        '<span class="menu-icon">' + icon + "</span>" +
        '<span class="menu-label">' + escapeHtml(entry.label) + "</span>" +
        badge + arrow + "</div>";
    }).join("");
  }
  export function analysisSubmenuEntries(action) {
    var target = state.analysisMenuTarget || {};
    if (action === "dependencies") {
      if (target.kind === "function") {
        return [
          { action: "item-dependencies:all", label: "View all impacted items", icon: "graph" },
          { action: "item-dependencies:model", label: "View all artifact dependencies", icon: "details" },
          { action: "item-dependencies:visual", label: "View all visual dependencies", icon: "graph" },
          { action: "item-dependencies:visual_filters", label: "View all visual level filters dependencies", icon: "filter" }
        ];
      }
      if (target.kind === "hierarchy") {
        return [
          { action: "item-dependencies:all", label: "View all impacted items", icon: "graph" },
          { action: "item-dependencies:visual", label: "View all visual dependencies", icon: "graph" },
          { action: "item-dependencies:visual_filters", label: "View all visual level filters dependencies", icon: "filter" }
        ];
      }
      return LINEAGE_CATEGORIES.map(function (item) {
        return {
          action: "lineage-graph:" + item[0],
          label: item[1],
          icon: "graph"
        };
      });
    }
    if (action === "table") {
      return [
        { action: "table-details", label: "Table details", icon: "details" },
        { action: "table-lineage", label: "Table lineage", icon: "graph" },
        { action: "table-show", label: "Show in analysis", icon: "table" },
        { action: "table-copy", label: "Copy table name", icon: "copy" }
      ];
    }
    if (action === "table-options") {
      return [
        { action: "view-m-expression", label: "View M expression", icon: "raw" },
        { action: "view-artifacts", label: "View artifacts", icon: "table" },
        { action: "table-details", label: "Table details", icon: "details" },
        { action: "table-raw-metadata", label: "Table raw data", icon: "raw" },
        { action: "mdx-options", label: "isAvailableInMdx options", icon: "settings", submenu: "mdx-options" },
        { action: "model-options", label: "Model options", icon: "model", submenu: "model" },
        { action: "table-exports", label: "Exports", icon: "export", submenu: "table-exports" }
      ];
    }
    if (action === "mdx-options") {
      return [
        {
          action: "mdx-options:enabled",
          label: "isAvailableInMdx enabled table",
          icon: "table"
        },
        {
          action: "mdx-options:copy",
          label: "Copy isAvailableInMdx columns",
          icon: "copy"
        }
      ];
    }
    if (action === "model") {
      return [
        { action: "model-details", label: "Model details", icon: "details" },
        { action: "model-copy", label: "Copy model name", icon: "copy" },
        { action: "model-rerun", label: "Run analysis again", icon: "refresh" },
        { action: "model-settings", label: "Open settings", icon: "settings" }
      ];
    }
    if (action === "table-exports") {
      return [
        { action: "table-export-object:full", label: "Full export (.json)", icon: "raw" },
        { action: "table-export-object:simple", label: "Simple export (.json)", icon: "raw" },
        { action: "table-export-object:no_dax", label: "Simple export without DAX expression (.json)", icon: "raw" },
        { action: "table-export-uses-xlsx", label: "Export uses to Excel (.xlsx)", icon: "excel" }
      ];
    }
    if (action === "exports") {
      if (target.kind === "function" || target.kind === "hierarchy") {
        return [
          { action: "export-object:full", label: "Full export (.json)", icon: "raw" },
          { action: "export-object:simple", label: "Simple export (.json)", icon: "raw" },
          { action: "export-object:no_dax", label: "Simple export without DAX expression (.json)", icon: "raw" },
          { action: "export-uses-xlsx", label: "Export uses to Excel (.xlsx)", icon: "excel" }
        ];
      }
      return [
        {
          action: "export-lineage-svg",
          label: "Lineage graph (SVG)",
          icon: "export"
        },
        {
          action: "export-lineage-png",
          label: "Lineage graph (PNG)",
          icon: "export"
        },
        {
          action: "export-lineage-csv",
          label: "Lineage nodes & edges (CSV)",
          icon: "export"
        },
        {
          action: "export-lineage-json",
          label: "Lineage JSON",
          icon: "code"
        },
        {
          action: "copy-lineage-mermaid",
          label: "Copy as Mermaid",
          icon: "copy"
        },
        {
          action: "export-dependencies-csv",
          label: "Dependencies (CSV)",
          icon: "table"
        }
      ];
    }
    return [];
  }
  export function analysisSubmenuMarkup(action) {
    return analysisSubmenuEntries(action).map(function (entry) {
      var attrs = ' role="menuitem" tabindex="-1" data-menu-action="' +
        escapeHtml(entry.action) + '"';
      if (entry.submenu) {
        attrs += ' data-menu-submenu="' + escapeHtml(entry.submenu) + '"';
      }
      var arrow = entry.submenu
        ? '<span class="menu-arrow">' + MENU_ICONS.chevron + "</span>"
        : "";
      return '<div class="menu-item"' + attrs + ">" +
        '<span class="menu-icon">' + (MENU_ICONS[entry.icon] || "") + "</span>" +
        '<span class="menu-label">' + escapeHtml((entry.label)) + "</span>" +
        arrow + "</div>";
    }).join("");
  }
  export function analysisSubmenuPlace(submenu, anchorEl) {
    if (!submenu) return;
    var anchor = anchorEl.getBoundingClientRect();
    submenu.hidden = false;
    submenu.style.visibility = "hidden";
    submenu.style.left = "0px";
    submenu.style.top = "0px";
    var rect = submenu.getBoundingClientRect();
    var left = anchor.right - 4;
    if (left + rect.width > window.innerWidth - 8) {
      left = anchor.left - rect.width + 4;
    }
    var top = anchor.top - 6;
    left = Math.max(8, left);
    top = Math.min(Math.max(8, top), window.innerHeight - rect.height - 8);
    submenu.style.left = left + "px";
    submenu.style.top = top + "px";
    submenu.style.visibility = "";
  }
  export function analysisOpenSubmenu(action, anchorEl) {
    var submenu = $("#analysisSubmenu");
    if (!submenu || !analysisSubmenuEntries(action).length || !anchorEl) {
      return;
    }
    analysisCloseSubmenu2(false);
    state.analysisSubmenuTarget = action;
    state.analysisSubmenuAnchor = anchorEl;
    submenu.innerHTML = analysisSubmenuMarkup(action);
    analysisSubmenuPlace(submenu, anchorEl);
    var first = submenu.querySelector("[role='menuitem']");
    if (first) first.focus({ preventScroll: true });
  }
  export function analysisOpenSubmenu2(action, anchorEl) {
    var submenu = $("#analysisSubmenu2");
    if (!submenu || !analysisSubmenuEntries(action).length || !anchorEl) {
      return;
    }
    state.analysisSubmenu2Target = action;
    state.analysisSubmenu2Anchor = anchorEl;
    submenu.innerHTML = analysisSubmenuMarkup(action);
    analysisSubmenuPlace(submenu, anchorEl);
    var first = submenu.querySelector("[role='menuitem']");
    if (first) first.focus({ preventScroll: true });
  }
  export function analysisCloseSubmenu2(restoreFocus) {
    var submenu = $("#analysisSubmenu2");
    var anchor = state.analysisSubmenu2Anchor;
    state.analysisSubmenu2Anchor = null;
    state.analysisSubmenu2Target = null;
    if (!submenu || submenu.hidden) return;
    submenu.hidden = true;
    submenu.innerHTML = "";
    if (restoreFocus && anchor && document.contains(anchor)) {
      anchor.focus({ preventScroll: true });
    }
  }
  export function analysisCloseSubmenu(restoreFocus) {
    analysisCloseSubmenu2(false);
    var submenu = $("#analysisSubmenu");
    var anchor = state.analysisSubmenuAnchor;
    state.analysisSubmenuAnchor = null;
    if (!submenu || submenu.hidden) return;
    submenu.hidden = true;
    submenu.innerHTML = "";
    state.analysisSubmenuTarget = null;
    if (restoreFocus && anchor && document.contains(anchor)) {
      anchor.focus({ preventScroll: true });
    }
  }
  export function analysisMenuPlace(anchor) {
    var menu = $("#analysisMenu");
    if (!menu) return;
    menu.hidden = false;
    menu.style.visibility = "hidden";
    menu.style.left = "0px";
    menu.style.top = "0px";
    var rect = menu.getBoundingClientRect();
    var left = anchor.x;
    var top = anchor.y;
    if (anchor.above != null && top + rect.height > window.innerHeight - 8) {
      top = anchor.above - rect.height;
    }
    left = Math.min(Math.max(8, left), window.innerWidth - rect.width - 8);
    top = Math.min(Math.max(8, top), window.innerHeight - rect.height - 8);
    menu.style.left = left + "px";
    menu.style.top = top + "px";
    menu.style.visibility = "";
  }
  export function analysisOpenMenu(target, anchor) {
    var menu = $("#analysisMenu");
    if (!menu) return;
    var item = analysisFindItem(target.kind, target.table, target.name, target.report || "");
    var reportKinds = ["report", "page", "bookmark", "visual"];
    if (target.kind !== "table" && target.kind !== "unloaded" &&
        target.kind !== "relationship" && target.kind !== "mtable" &&
        target.kind !== "mexpression" &&
        reportKinds.indexOf(target.kind) === -1 && !item) return;
    var direct = target.kind === "table" || target.kind === "unloaded" ||
      target.kind === "relationship" || target.kind === "mtable" ||
      target.kind === "mexpression" || reportKinds.indexOf(target.kind) !== -1;
    state.analysisMenuTarget = {
      kind: target.kind,
      table: direct ? (target.table || "") : item.table,
      name: direct ? (target.name || "") : item.name,
      page: target.page || "",
      id: target.id || "",
      report: target.report || (item ? (item.report_id || "") : "")
    };
    if (!state.analysisMenuFocus || !document.contains(state.analysisMenuFocus)) {
      state.analysisMenuFocus = document.activeElement;
    }
    menu.innerHTML = analysisMenuMarkup(analysisMenuEntries(target));
    analysisMenuPlace(anchor || { x: 24, y: 24 });
    if (anchor && anchor.row) {
      anchor.row.classList.add("is-menu-open");
      var button = anchor.row.querySelector("[data-analysis-menu]");
      if (button) button.setAttribute("aria-expanded", "true");
    }
    var first = menu.querySelector("[role='menuitem']:not([aria-disabled='true'])");
    if (first) first.focus({ preventScroll: true });
  }
  export function analysisCloseMenu(restoreFocus) {
    analysisCloseSubmenu(false);
    var menu = $("#analysisMenu");
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    menu.innerHTML = "";
    $$("tr.is-menu-open").forEach(function (row) {
      row.classList.remove("is-menu-open");
      var button = row.querySelector("[data-analysis-menu]");
      if (button) button.setAttribute("aria-expanded", "false");
    });
    state.analysisMenuTarget = null;
    var focus = state.analysisMenuFocus;
    state.analysisMenuFocus = null;
    if (restoreFocus && focus && document.contains(focus)) {
      var target = focus.tagName === "TR" ?
        focus.querySelector("[data-analysis-menu]") : focus;
      if (target) target.focus({ preventScroll: true });
    }
  }
  export function copyTextValue(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        toast("Copied to clipboard");
      }).catch(function () {
        toast("Copy failed");
      });
      return;
    }
    try {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      var copied = document.execCommand("copy");
      document.body.removeChild(area);
      toast(copied ? "Copied to clipboard" : "Copy failed");
    } catch (error) {
      toast("Copy failed");
    }
  }
