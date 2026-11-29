/* Dialog lineage halaman Analisa: muat graph dari server, render artifact/
 * grup/kartu/edge, outline, zoom, pan, drag, sorot, re-root, dan
 * ekspor SVG/PNG. Tata letak tetap dari server; JS hanya menggeser
 * koordinat saat drag. */

import { getSelectValue } from "../core/combo.js";
import { $, $$, escapeHtml } from "../core/dom.js";
import { icon } from "../core/icons.js";
import { state } from "../core/state.js";
import { api, apiReady } from "../core/api.js";
import { toast } from "../core/ui.js";
import { reportError } from "../core/jobs.js";
import {
  ANALYSIS_ICONS,
  LINEAGE_CATEGORIES,
  LINEAGE_KIND_ICONS,
  LINEAGE_KIND_LABELS,
  LINEAGE_ORIGIN_LABELS,
  tStatus,
} from "./analysis-shared.js";

  export function analysisLineageSvgPalette() {
    function css(name, fallback) {
      var value = getComputedStyle(document.documentElement)
        .getPropertyValue(name);
      return String(value || "").trim() || fallback;
    }
    return {
      background: css("--surface-2", "#1b212b"),
      surface: css("--surface", "#151a22"),
      surface3: css("--surface-3", "#222a36"),
      border: css("--border", "#28303d"),
      borderStrong: css("--border-strong", "#3a4556"),
      text: css("--text", "#e9edf3"),
      text3: css("--text-3", "#7f8b9c"),
      accent: css("--accent", "#f2c811"),
      warn: css("--warn", "#f0b44c"),
      groups: {
        mquery: css("--node-flow", "#b49bff"),
        model: css("--node-model", "#8fb3ff"),
        report: css("--node-report", "#63ce9b"),
        page: css("--node-table", "#79c9ec"),
        usage: css("--node-neutral", "#b6c1d1"),
        more: css("--text-3", "#7f8b9c"),
        datasource: css("--node-flow", "#b49bff"),
        selected: css("--accent", "#f2c811")
      },
      edges: {
        usage: css("--node-report", "#63ce9b"),
        page: css("--node-report", "#63ce9b"),
        visual: css("--node-report", "#63ce9b"),
        filter: css("--warn", "#f0b44c"),
        sort: css("--node-table", "#79c9ec")
      }
    };
  }
  export function analysisLineageSvgClip(value, maxChars) {
    var text = String(value == null ? "" : value);
    if (text.length <= maxChars) return text;
    return text.slice(0, Math.max(1, maxChars - 1)) + "\u2026";
  }
  export function analysisLineageSvgDocument(graph) {
    var palette = analysisLineageSvgPalette();
    var width = Math.max(1, Number(graph.width) || 1);
    var height = Math.max(1, Number(graph.height) || 1);
    var routes = analysisLineageEdgeRoutes(graph);
    var edges = analysisLineageEdges(graph).map(function (edge, index) {
      var path = routes[index];
      if (!path) return "";
      var stroke = palette.edges[edge.kind] || palette.borderStrong;
      var dash = edge.kind === "filter"
        ? ' stroke-dasharray="5 4"'
        : (edge.kind === "sort" ? ' stroke-dasharray="3 3"' : "");
      return '<path d="' + path + '" fill="none" stroke="' + stroke +
        '" stroke-width="1.4"' + dash +
        ' marker-end="url(#lineageExportArrow)"/>';
    }).join("");
    var exportById = {};
    (graph.nodes || []).forEach(function (node) { exportById[node.id] = node; });
    var treeEdges = analysisLineageTreeEdges(graph).map(function (edge) {
      var source = exportById[edge.from];
      var target = exportById[edge.to];
      if (!source || !target) return "";
      return '<path d="' + analysisLineageTreePath(source, target) +
        '" fill="none" stroke="' + palette.borderStrong +
        '" stroke-width="1.1" stroke-opacity="0.7"/>';
    }).join("");
    function header(x, y, meta, color) {
      var title = analysisLineageTitle(meta);
      return '<g transform="translate(' + x + ',' + y + ')">' +
        '<rect width="4" height="18" rx="2" fill="' + color + '"/>' +
        '<text x="12" y="13" font-family="Segoe UI, Arial, sans-serif" ' +
        'font-size="12" font-weight="600" fill="' + palette.text + '">' +
        escapeHtml(analysisLineageSvgClip(title.label, 46)) + '</text>' +
        '<text x="12" y="27" font-family="Segoe UI, Arial, sans-serif" ' +
        'font-size="10" fill="' + palette.text3 + '">' +
        escapeHtml(analysisLineageSvgClip(title.sub, 52)) + '</text></g>';
    }
    var artifacts = (graph.artifacts || []).map(function (artifact) {
      var color = palette.groups[artifact.kind] || palette.borderStrong;
      return '<g><rect x="' + artifact.x + '" y="' + artifact.y +
        '" width="' + artifact.w + '" height="' + artifact.h +
        '" rx="12" fill="' + color + '" fill-opacity="0.06" stroke="' +
        color + '" stroke-opacity="0.45"/>' +
        header(
          artifact.x + 18, artifact.y + 12, artifact,
          color
        ) + "</g>";
    }).join("");
    var groups = (graph.groups || []).map(function (group) {
      var color = palette.groups[group.kind] || palette.borderStrong;
      return '<g><rect x="' + group.x + '" y="' + group.y +
        '" width="' + group.w + '" height="' + group.h +
        '" rx="10" fill="' + color + '" fill-opacity="0.04" stroke="' +
        color + '" stroke-opacity="0.55" stroke-dasharray="5 4"/>' +
        header(
          group.x + 16, group.y + 8, group,
          color
        ) + "</g>";
    }).join("");
    var cards = (graph.nodes || []).filter(function (node) {
      return !node.role || node.role === "card";
    }).map(function (node) {
      var group = node.group || "model";
      var color = palette.groups[group] || palette.borderStrong;
      var seed = node.side === "root";
      var stroke = seed ? palette.accent : palette.border;
      var strokeWidth = seed ? 2 : 1;
      var text = analysisLineageCardText(node);
      var statusColor = text.status === "Unused"
        ? "#c42b1c"
        : text.status === "Must keep"
          ? "#d4a017"
          : text.status === "Needs review"
            ? "#d67500"
            : text.status
              ? "#107c10"
              : "";
      var count = Number(node.count) > 1 ? String(Number(node.count)) : "";
      var step = Number(node.step) > 0
        ? String(Number(node.step)).padStart(2, "0")
        : "";
      var titleChars = Math.max(18, Math.floor((Number(node.w) || 230) / 7.6));
      var title = analysisLineageSvgClip(text.title, titleChars);
      var detail = analysisLineageSvgClip(text.sub, titleChars + 10);
      var note = analysisLineageSvgClip(text.note, titleChars + 10);
      return '<g transform="translate(' + node.x + ',' + node.y + ')">' +
        '<rect width="' + node.w + '" height="' + node.h +
        '" rx="8" fill="' + palette.surface + '" stroke="' + stroke +
        '" stroke-width="' + strokeWidth + '"/>' +
        '<rect width="4" height="' + node.h + '" rx="2" fill="' + color + '"/>' +
        (step
          ? '<rect x="12" y="10" width="24" height="15" rx="7" fill="' +
            palette.surface3 + '"/>' +
            '<text x="24" y="21" text-anchor="middle" ' +
            'font-family="Segoe UI, Arial, sans-serif" font-size="9" ' +
            'font-weight="600" fill="' + palette.text3 + '">' +
            escapeHtml(step) + "</text>"
          : "") +
        '<text x="' + (step ? 44 : 14) + '" y="22" ' +
        'font-family="Segoe UI, Arial, sans-serif" ' +
        'font-size="12.5" font-weight="600" fill="' + palette.text + '">' +
        escapeHtml(title) + '</text>' +
        '<text x="14" y="39" font-family="Segoe UI, Arial, sans-serif" ' +
        'font-size="10.5" fill="' + palette.text3 + '">' +
        escapeHtml(detail) + '</text>' +
        (note
          ? '<text x="14" y="53" font-family="Segoe UI, Arial, sans-serif" ' +
            'font-size="10" fill="' + palette.text3 + '">' +
            escapeHtml(note) + '</text>'
          : "") +
        (statusColor
          ? '<circle cx="' + (node.w - 12) + '" cy="14" r="4" fill="' +
            statusColor + '"/>'
          : "") +
        (count
          ? '<rect x="' + (node.w - 36) + '" y="10" width="20" height="15" ' +
            'rx="7" fill="' + palette.surface3 + '"/>' +
            '<text x="' + (node.w - 26) + '" y="21" text-anchor="middle" ' +
            'font-family="Segoe UI, Arial, sans-serif" font-size="9.5" fill="' +
            palette.text3 + '">' + escapeHtml(count) + '</text>'
          : "") +
        "</g>";
    }).join("");
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width +
      '" height="' + height + '" viewBox="0 0 ' + width + " " + height + '">' +
      '<defs><marker id="lineageExportArrow" viewBox="0 0 8 8" refX="7" ' +
      'refY="4" markerWidth="6" markerHeight="6" orient="auto">' +
      '<path d="M0 0L8 4L0 8z" fill="' + palette.borderStrong + '"/>' +
      "</marker></defs>" +
      '<rect width="' + width + '" height="' + height + '" fill="' +
      palette.background + '"/>' +
      "<g>" + artifacts + groups + "</g><g>" + treeEdges + edges +
      "</g><g>" + cards + "</g></svg>";
  }
  export function analysisLineagePngData(svg) {
    return new Promise(function (resolve, reject) {
      var blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var image = new Image();
      image.onload = function () {
        try {
          var longest = Math.max(image.width, image.height, 1);
          var scale = Math.max(0.5, Math.min(2, 8000 / longest));
          var canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          var context = canvas.getContext("2d");
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(url);
          resolve(canvas.toDataURL("image/png"));
        } catch (error) {
          URL.revokeObjectURL(url);
          reject(error);
        }
      };
      image.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("Image export failed"));
      };
      image.src = url;
    });
  }
  export function analysisLineageTargetMatches(target) {
    var current = state.analysisLineageTarget;
    return Boolean(
      current && state.analysisLineage &&
      current.kind === target.kind &&
      current.table === target.table &&
      current.name === target.name
    );
  }
  export function analysisLineageFetchGraph(target) {
    var datasetId = getSelectValue("modelSelect");
    if (!datasetId || !apiReady()) {
      return Promise.reject(new Error("Run the analysis first"));
    }
    var path = "/api/analysis/lineage?dataset_id=" +
      encodeURIComponent(datasetId) +
      "&kind=" + encodeURIComponent(target.kind) +
      "&table=" + encodeURIComponent(target.table) +
      "&name=" + encodeURIComponent(target.name) +
      "&direction=both&category=all&outline_mode=compact&depth=4";
    return api().get(path);
  }
  export function analysisExportLineageImage(target, format) {
    if (!target) return;
    var graphPromise = analysisLineageTargetMatches(target)
      ? Promise.resolve(state.analysisLineage)
      : analysisLineageFetchGraph(target);
    graphPromise.then(function (graph) {
      var svg = analysisLineageSvgDocument(graph);
      return (format === "png" ? analysisLineagePngData(svg) : Promise.resolve(svg))
        .then(function (content) {
          return api().post("/api/analysis/lineage/image", {
            table: target.table,
            name: target.name || target.table,
            format: format,
            content: content
          });
        });
    }).then(function (data) {
      if (!data || !data.path) return;
      toast("Export: " + data.path);
      api().post("/api/files/open", { path: data.path, mode: "open" })
        .catch(function () {});
    }).catch(reportError);
  }
  export function analysisLineageMermaid(graph) {
    var ids = {};
    var lines = ["flowchart LR"];
    (graph.nodes || []).forEach(function (node, index) {
      var id = "n" + index;
      ids[node.id] = id;
      var label = String(node.label || "");
      var context = analysisLineageContext(node);
      if (context) label += " (" + context + ")";
      lines.push('  ' + id + '["' + label.replace(/"/g, "#quot;") + '"]');
    });
    (graph.edges || []).forEach(function (edge) {
      var from = ids[edge.from];
      var to = ids[edge.to];
      if (from && to) lines.push("  " + from + " --> " + to);
    });
    return lines.join("\n");
  }
  // -- Lineage graph kolom/measure ----------------------------------------
  export function analysisLineageOpen(target, view, category, outlineMode) {
    var dialog = $("#analysisLineageDialog");
    if (!dialog) return;
    state.analysisLineageTarget = {
      kind: target.kind,
      table: target.table,
      name: target.name
    };
    state.analysisLineage = null;
    state.analysisLineageHighlight = null;
    state.analysisLineageItemDrag = null;
    state.analysisLineageSuppressClick = 0;
    state.analysisLineageZoom = 1;
    state.analysisLineageDirection = "both";
    state.analysisLineageView = view === "outline" ? "outline" : "graph";
    state.analysisLineageOutlineMode =
      outlineMode === "full" ? "full" : "compact";
    state.analysisLineageCategory = category || "all";
    $("#analysisLineageSearch").value = "";
    $("#analysisLineageNodes").innerHTML = "";
    $("#analysisLineageEdges").innerHTML = "";
    $("#analysisLineageTreeEdges").innerHTML = "";
    $("#analysisLineageArtifacts").innerHTML = "";
    $("#analysisLineageGroups").innerHTML = "";
    $("#analysisLineageOutline").innerHTML = "";
    $("#analysisLineageNotice").textContent = "";
    $("#analysisLineageM").hidden = true;
    $("#analysisLineageMDetails").hidden = true;
    $("#analysisLineageMList").innerHTML = "";
    $("#analysisLineageSub").textContent = analysisLineageSubtitle();
    analysisLineageDirectionButtons();
    analysisLineageViewButtons();
    analysisLineageApplyView();
    if (dialog.open) dialog.close();
    dialog.showModal();
    analysisLoadLineage();
  }
  export function analysisLineageSubtitle() {
    var target = state.analysisLineageTarget;
    if (!target) return "";
    var text = target.kind === "table"
      ? target.table
      : "'" + target.table + "'[" + target.name + "]";
    if (state.analysisLineageCategory !== "all") {
      var label = "";
      LINEAGE_CATEGORIES.forEach(function (item) {
        if (item[0] === state.analysisLineageCategory) label = item[1];
      });
      if (label) text += " \u00b7 " + (label);
    }
    return text;
  }
  export function analysisLineageViewButtons() {
    $$("#analysisLineageView [data-lineage-view]").forEach(function (button) {
      button.setAttribute(
        "aria-pressed",
        button.getAttribute("data-lineage-view") === state.analysisLineageView
          ? "true" : "false"
      );
    });
    $$("#analysisLineageOutlineMode [data-outline-mode]").forEach(function (button) {
      button.setAttribute(
        "aria-pressed",
        button.getAttribute("data-outline-mode") ===
          state.analysisLineageOutlineMode ? "true" : "false"
      );
    });
  }
  export function analysisLineageApplyView() {
    var outline = state.analysisLineageView === "outline";
    $("#analysisLineageCanvasWrap").hidden = outline;
    $("#analysisLineageOutline").hidden = !outline;
    $("#analysisLineageOutlineMode").hidden = !outline;
    var zoom = $("#analysisLineageZoomOut");
    if (zoom) zoom.closest(".graph-zoom").hidden = outline;
    var exportGroup = $("#analysisLineageExport");
    if (exportGroup) exportGroup.hidden = outline;
    analysisLineageViewButtons();
  }
  export function analysisLineageReroot(kind, table, name) {
    if (kind === "table") {
      if (!table) return;
      state.analysisLineageTarget = { kind: "table", table: table, name: table };
    } else if (kind === "column" || kind === "measure") {
      if (!table || !name) return;
      state.analysisLineageTarget = { kind: kind, table: table, name: name };
    } else {
      return;
    }
    state.analysisLineageHighlight = null;
    $("#analysisLineageSub").textContent = analysisLineageSubtitle();
    analysisLoadLineage();
  }
  export function analysisLineageDirectionButtons() {
    $$("#analysisLineageDirection [data-lineage-direction]").forEach(function (button) {
      button.setAttribute(
        "aria-pressed",
        button.getAttribute("data-lineage-direction") === state.analysisLineageDirection
          ? "true" : "false"
      );
    });
  }
  export function analysisLoadLineage() {
    var target = state.analysisLineageTarget;
    var datasetId = getSelectValue("modelSelect");
    if (!target || !datasetId || !apiReady()) return;
    $("#analysisLineageNodes").innerHTML = "";
    $("#analysisLineageEdges").innerHTML = "";
    $("#analysisLineageTreeEdges").innerHTML = "";
    $("#analysisLineageNotice").textContent = "";
    analysisLineageShowEmpty("Loading lineage…", "");
    var depth = state.analysisLineageView === "outline" ? 6 : 4;
    var path = "/api/analysis/lineage?dataset_id=" + encodeURIComponent(datasetId) +
      "&kind=" + encodeURIComponent(target.kind) +
      "&table=" + encodeURIComponent(target.table) +
      "&name=" + encodeURIComponent(target.name) +
      "&direction=" + encodeURIComponent(state.analysisLineageDirection) +
      "&category=" + encodeURIComponent(state.analysisLineageCategory) +
      "&outline_mode=" + encodeURIComponent(state.analysisLineageOutlineMode) +
      "&depth=" + depth;
    api().get(path).then(function (data) {
      state.analysisLineage = data;
      $("#analysisLineageSub").textContent = analysisLineageSubtitle();
      analysisLineageRender();
    }).catch(function (error) {
      state.analysisLineage = null;
      analysisLineageShowEmpty("Lineage could not be loaded", (error.message));
      reportError(error);
    });
  }
  export function analysisLineageShowEmpty(title, text) {
    $("#analysisLineageEmpty").hidden = false;
    $("#analysisLineageEmptyTitle").textContent = title || "No lineage data";
    $("#analysisLineageEmptyText").textContent = text || "";
  }
  export function analysisLineageEdges(graph) {
    return (graph && (graph.canvas_edges || graph.edges)) || [];
  }
  export function analysisLineageTreeEdges(graph) {
    return (graph && graph.tree_edges) || [];
  }
  export function analysisLineageTreePath(parent, child) {
    var px = Number(parent.x) || 0;
    var py = Number(parent.y) || 0;
    var pw = Number(parent.w) || 0;
    var ph = Number(parent.h) || 0;
    var cx = Number(child.x) || 0;
    var cy = Number(child.y) || 0;
    var cw = Number(child.w) || 0;
    var ch = Number(child.h) || 0;
    var childCenterY = cy + ch / 2;
    var childCenterX = cx + cw / 2;
    if (cy >= py + ph - 1) {
      // Anak di bawah header: spine vertikal di padding grup.
      var spineX = Math.max(4, px - 8);
      return "M" + px + " " + (py + ph / 2) +
        " H" + spineX + " V" + childCenterY + " H" + cx;
    }
    if (cx >= px + pw - 1) {
      // Anak di kanan parent.
      var midX = px + pw + Math.max(10, (cx - px - pw) / 2);
      return "M" + (px + pw) + " " + (py + ph / 2) +
        " H" + midX + " V" + childCenterY + " H" + cx;
    }
    return "M" + (px + pw / 2) + " " + (py + ph / 2) +
      " L" + childCenterX + " " + childCenterY;
  }
  export function analysisLineageTreeMarkup(graph, byId) {
    return analysisLineageTreeEdges(graph).map(function (edge) {
      var source = byId[edge.from];
      var target = byId[edge.to];
      if (!source || !target) return "";
      return '<path class="lineage-tree-edge" data-tree-from="' +
        escapeHtml(edge.from) + '" data-tree-to="' + escapeHtml(edge.to) +
        '" d="' + analysisLineageTreePath(source, target) + '"></path>';
    }).join("");
  }
  export function analysisLineageResizeCanvas() {
    var graph = state.analysisLineage;
    if (!graph) return;
    var width = Math.max(1, Number(graph.width) || 1);
    var height = Math.max(1, Number(graph.height) || 1);
    var canvas = $("#analysisLineageCanvas");
    var svg = $("#analysisLineageSvg");
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    analysisLineageApplyZoom();
  }
  export function analysisLineageRender() {
    var graph = state.analysisLineage;
    if (!graph || !(graph.nodes || []).length) {
      analysisLineageShowEmpty(
        "No lineage data",
        "No dependencies found"
      );
      return;
    }
    $("#analysisLineageEmpty").hidden = true;
    var width = Math.max(1, Number(graph.width) || 1);
    var height = Math.max(1, Number(graph.height) || 1);
    var canvas = $("#analysisLineageCanvas");
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    var svg = $("#analysisLineageSvg");
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    var byId = {};
    (graph.nodes || []).forEach(function (node) {
      byId[node.id] = node;
    });
    var edges = analysisLineageEdges(graph);
    var routes = analysisLineageEdgeRoutes(graph);
    $("#analysisLineageTreeEdges").innerHTML = analysisLineageTreeMarkup(graph, byId);
    $("#analysisLineageEdges").innerHTML = edges.map(function (edge, index) {
      var source = byId[edge.from];
      var target = byId[edge.to];
      if (!source || !target) return "";
      return '<path class="lineage-edge kind-' + escapeHtml(edge.kind || "depend") +
        '" data-edge-from="' + escapeHtml(edge.from) +
        '" data-edge-to="' + escapeHtml(edge.to) +
        '" d="' + (routes[index] || analysisLineageEdgePath(source, target)) +
        '" marker-end="url(#lineageArrow)"></path>';
    }).join("");
    $("#analysisLineageArtifacts").innerHTML = (graph.artifacts || []).map(
      analysisLineageArtifactMarkup
    ).join("");
    $("#analysisLineageGroups").innerHTML = (graph.groups || []).map(
      analysisLineageGroupMarkup
    ).join("");
    $("#analysisLineageNodes").innerHTML = (graph.nodes || [])
      .filter(function (node) {
        return !node.role || node.role === "card";
      })
      .map(analysisLineageNodeMarkup)
      .join("");
    $("#analysisLineageOutline").innerHTML = analysisLineageOutlineMarkup(graph);
    state.analysisLineageZoom = 1;
    state.analysisLineageHighlight = null;
    state.analysisLineageItemDrag = null;
    state.analysisLineageSuppressClick = 0;
    $("#analysisLineageNotice").textContent = analysisLineageNotice(graph);
    analysisLineageRenderM(graph.m_lineage);
    analysisLineageFocusSeed();
    analysisLineageApplyView();
    analysisLineageAutoFit();
  }
  export function analysisLineageAutoFit() {
    if (state.analysisLineageView !== "graph") return;
    var graph = state.analysisLineage;
    var wrap = $("#analysisLineageCanvasWrap");
    if (!graph || !wrap) return;
    var width = Number(graph.width) || 0;
    var height = Number(graph.height) || 0;
    if (
      width > Math.max(240, wrap.clientWidth - 32) ||
      height > Math.max(160, wrap.clientHeight - 32)
    ) {
      analysisLineageFit();
    }
  }
  export function analysisLineageRenderM(meta) {
    var box = $("#analysisLineageM");
    if (!box) return;
    if (!meta || !meta.status) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    var labels = {
      complete: "Complete",
      partial: "Partial",
      unavailable: "Unavailable"
    };
    var classes = {
      complete: "chip-ok",
      partial: "chip-warn",
      unavailable: "chip-danger"
    };
    var chip = $("#analysisLineageMStatus");
    chip.className = "chip " + (classes[meta.status] || "chip-idle");
    chip.textContent = "M lineage" + ": " +
      (labels[meta.status] || meta.status);
    chip.title = (meta.reason || "");
    var source = $("#analysisLineageMSource");
    if (source) {
      var parts = [];
      if (meta.source) parts.push(String(meta.source));
      if (meta.origin) {
        parts.push((LINEAGE_ORIGIN_LABELS[meta.origin] || meta.origin));
      }
      if (meta.native) parts.push("Native query");
      if (meta.params && meta.params.length) {
        parts.push("Parameters" + ": " + meta.params.join(", "));
      }
      if (meta.references && meta.references.length) {
        parts.push("Query refs" + ": " + meta.references.join(", "));
      }
      source.textContent = parts.join(" \u00b7 ");
      source.title = String(meta.detail || "");
      source.hidden = parts.length === 0;
    }
    var warnings = meta.warnings || [];
    $("#analysisLineageMDetails").hidden = warnings.length === 0;
    $("#analysisLineageMSummary").textContent =
      "M warnings" + " (" + warnings.length + ")";
    $("#analysisLineageMList").innerHTML = warnings.map(function (warning) {
      var parts = [];
      if (warning.step) {
        parts.push('<span class="m-warning-step">' +
          escapeHtml(warning.step) + "</span>");
      }
      if (warning.column) parts.push(escapeHtml(warning.column));
      parts.push(escapeHtml((warning.detail || warning.status || "")));
      return "<li>" + parts.join(" \u00b7 ") + "</li>";
    }).join("");
  }
  export function analysisLineageContext(node) {
    var context = String(node.context || "");
    if (!context) return "";
    if (node.kind === "datasource" && LINEAGE_ORIGIN_LABELS[context]) {
      return (LINEAGE_ORIGIN_LABELS[context]);
    }
    return context;
  }
  export function analysisLineageTitle(meta) {
    var label = String(meta.label || "");
    if (!label && meta.label_key) label = (meta.label_key);
    var sub = meta.sub_key ? (meta.sub_key) : "";
    var detail = String(meta.sub || "");
    if (detail && detail === label) detail = "";
    if (detail) sub = sub ? sub + " \u00b7 " + detail : detail;
    return { label: label, sub: sub };
  }
  export function analysisLineageIcon(kind) {
    var iconKey = LINEAGE_KIND_ICONS[kind];
    if (!iconKey) iconKey = kind === "model" ? "table" : "group";
    return ANALYSIS_ICONS[iconKey] || ANALYSIS_ICONS.group;
  }
  export function analysisLineageHeaderMarkup(meta, headId, headKind, className) {
    var title = analysisLineageTitle(meta);
    var head = headId
      ? ' data-node-id="' + escapeHtml(headId) +
        '" data-node-kind="' + escapeHtml(headKind || meta.kind || "") +
        '" data-node-table="' + escapeHtml(meta.label || "") +
        '" data-node-name="' + escapeHtml(title.label) + '"'
      : "";
    return '<div class="' + className + (headId ? " has-node" : "") + '"' + head +
      ' data-search="' + escapeHtml((title.label + " " + title.sub).toLowerCase()) + '">' +
      '<span class="lg-icon">' + analysisLineageIcon(meta.kind) + "</span>" +
      '<span class="lg-text"><span class="lg-title">' + escapeHtml(title.label) +
      '</span><span class="lg-sub">' + escapeHtml(title.sub) + "</span></span></div>";
  }
  export function analysisLineageArtifactMarkup(artifact) {
    return '<div class="lineage-artifact group-' +
      escapeHtml(artifact.kind || "model") + '" data-artifact-id="' +
      escapeHtml(artifact.id || "") + '" style="left:' + artifact.x + "px;top:" +
      artifact.y + "px;width:" + artifact.w + "px;height:" + artifact.h + 'px">' +
      '<div class="la-head" style="left:' + (artifact.head_x - artifact.x) +
      "px;top:" + (artifact.head_y - artifact.y) + "px;width:" + artifact.head_w +
      "px;height:" + artifact.head_h + 'px">' +
      analysisLineageHeaderMarkup(
        artifact, artifact.head_id, artifact.kind, "la-titlebar"
      ) + "</div></div>";
  }
  export function analysisLineageGroupMarkup(group) {
    return '<div class="lineage-group group-' +
      escapeHtml(group.kind || "model") + '" data-group-id="' +
      escapeHtml(group.id || "") + '" style="left:' + group.x + "px;top:" +
      group.y + "px;width:" + group.w + "px;height:" + group.h + 'px">' +
      '<div class="lg-head" style="left:' + (group.head_x - group.x) +
      "px;top:" + (group.head_y - group.y) + "px;width:" + group.head_w +
      "px;height:" + group.head_h + 'px">' +
      analysisLineageHeaderMarkup(
        group, group.head_id, group.kind === "page" ? "page" : group.kind,
        "lg-titlebar"
      ) + "</div></div>";
  }
  export function analysisLineageCardText(node) {
    var kindLabel = (LINEAGE_KIND_LABELS[node.kind] || "Node");
    var context = analysisLineageContext(node);
    var detail = String(node.detail || "").trim();
    var title = String(node.label || "");
    var sub = kindLabel;
    var note = "";
    if (node.kind === "mstep") {
      title = String(node.detail || node.label || "");
      sub = String(node.context || kindLabel);
      note = String(node.label || "");
      if (note === title) note = "";
    } else if (node.kind === "mquery") {
      sub = "M query";
      note = context;
    } else if (node.kind === "datasource") {
      sub = kindLabel;
      note = [context, detail].filter(Boolean).join(" \u00b7 ");
    } else if (node.group === "usage" || node.group === "more") {
      sub = "Used in" + " " + kindLabel.toLowerCase() +
        (detail ? " (" + detail + ")" : "");
    } else if (
      context && (
        node.kind === "column" || node.kind === "measure" ||
        node.kind === "table" || node.kind === "datasource"
      )
    ) {
      note = context;
    } else if (context) {
      sub = kindLabel + " \u00b7 " + context;
    }
    return {
      title: title,
      sub: sub,
      note: note,
      status: String(node.status || "")
    };
  }
  export function analysisLineageStatusClass(status) {
    if (status === "Unused") return "is-unused";
    if (status === "Must keep") return "is-blocker";
    if (status === "Needs review") return "is-check";
    return "is-used";
  }
  export function analysisLineageNodeMarkup(node) {
    var iconKey = LINEAGE_KIND_ICONS[node.kind] || "group";
    var icon = ANALYSIS_ICONS[iconKey] || "";
    var text = analysisLineageCardText(node);
    var status = text.status
      ? '<span class="ln-status ' + analysisLineageStatusClass(text.status) +
        '" title="' + escapeHtml(tStatus(text.status)) + '"></span>'
      : "";
    var count = Number(node.count) > 1
      ? '<span class="ln-count">' + Number(node.count) + "</span>"
      : "";
    var step = Number(node.step) > 0
      ? '<span class="ln-step">' + String(Number(node.step)).padStart(2, "0") + "</span>"
      : "";
    var title = text.title + (node.context ? " \u00b7 " + node.context : "");
    var classes = ["lineage-node", "group-" + (node.group || "model")];
    if (node.side === "root") classes.push("is-seed");
    return '<button type="button" class="' + classes.join(" ") + '"' +
      ' data-node-id="' + escapeHtml(node.id) + '"' +
      ' data-node-kind="' + escapeHtml(node.kind) + '"' +
      ' data-node-table="' + escapeHtml(
        node.kind === "table" ? node.label : (node.context || "")
      ) + '"' +
      ' data-node-name="' + escapeHtml(node.label) + '"' +
      ' style="left:' + node.x + "px;top:" + node.y + "px;width:" + node.w +
      "px;height:" + node.h + 'px"' +
      ' title="' + escapeHtml(title) + '">' +
      step + '<span class="ln-icon">' + icon + "</span>" +
      '<span class="ln-text"><span class="ln-title">' + escapeHtml(text.title) +
      '</span><span class="ln-sub">' + escapeHtml(text.sub) + "</span>" +
      (text.note
        ? '<span class="ln-note">' + escapeHtml(text.note) + "</span>"
        : "") +
      '</span><span class="ln-flags">' + status + count + "</span></button>";
  }
  export function analysisLineageOutlineMarkup(graph) {
    var outline = graph.outline || {};
    var sections = [];
    if ((outline.upstream || []).length) {
      sections.push(
        '<section class="lo-section"><h3>' + "Depends on" + "</h3>" +
        analysisLineageOutlineList(outline.upstream) + "</section>"
      );
    }
    if ((outline.downstream || []).length) {
      sections.push(
        '<section class="lo-section"><h3>' + "Used by" + "</h3>" +
        analysisLineageOutlineList(outline.downstream) + "</section>"
      );
    }
    if (!sections.length) {
      return '<p class="helper">' + "No dependencies found" + "</p>";
    }
    return sections.join("");
  }
  export function analysisLineageOutlineUsage(item) {
    var kind = String(item.usage_kind || "");
    var detail = String(item.detail || "").trim();
    var text = "";
    if (kind === "field") text = "Used in visual";
    else if (kind === "filter-visual") text = "Visual level filter";
    else if (kind === "filter-page") text = "Page level filter";
    else if (kind === "filter-report") text = "Report level filter";
    else if (kind === "filter-query") text = "Visual filter";
    else if (kind === "sort") text = "Sort";
    else if (kind === "format") text = "Formatting";
    if (!text) return "";
    return detail ? text + " (" + detail + ")" : text;
  }
  export function analysisLineageOutlineSource(item) {
    if (item.kind !== "datasource") return "";
    var parts = String(item.detail || "").split(" \u00b7 ");
    var keep = [];
    parts.forEach(function (part) {
      var text = String(part || "").trim();
      if (!text) return;
      if (text.indexOf("ref:") === 0 || text.indexOf("param:") === 0) {
        keep.push(text);
      } else if (text === "native query") {
        keep.push("Native query");
      }
    });
    return keep.join(" \u00b7 ");
  }
  export function analysisLineageOutlineList(items) {
    if (!items || !items.length) return "";
    return '<ul class="lo-list">' + items.map(function (item) {
      var icon = ANALYSIS_ICONS[LINEAGE_KIND_ICONS[item.kind] || "group"] || "";
      var kinds = [(LINEAGE_KIND_LABELS[item.kind] || "Node")];
      var usage = analysisLineageOutlineUsage(item);
      if (usage) kinds.push(usage);
      if (item.visual_title && item.visual_title !== item.label) {
        kinds.push(item.visual_title);
      }
      if (item.visual_type) kinds.push(item.visual_type);
      if (item.hidden) kinds.push("Hidden");
      var context = analysisLineageContext(item);
      if (context) kinds.push(context);
      var source = analysisLineageOutlineSource(item);
      if (source) kinds.push(source);
      var sub = kinds.join(" \u00b7 ");
      var statusClass = item.status
        ? " " + analysisLineageStatusClass(item.status)
        : "";
      var status = item.status
        ? '<span class="lo-status' + statusClass + '">' +
          escapeHtml(tStatus(item.status)) + "</span>"
        : "";
      var count = Number(item.count) > 1
        ? '<span class="lo-count">' + Number(item.count) + "</span>"
        : "";
      var repeat = item.repeat ? '<span class="lo-repeat">\u2026</span>' : "";
      var rowClass = "lo-row" +
        (item.status === "Unused" ? " is-unused" : "");
      var titleText = item.label + (sub ? " \u00b7 " + sub : "");
      if (item.kind === "datasource" && item.detail) {
        titleText += " \u00b7 " + item.detail;
      }
      var row = '<span class="' + rowClass + '" data-node-id="' + escapeHtml(item.id) +
        '" data-node-kind="' + escapeHtml(item.kind) +
        '" data-node-table="' + escapeHtml(
          item.kind === "table" ? item.label : (item.context || "")
        ) +
        '" data-node-name="' + escapeHtml(item.label) +
        '" title="' + escapeHtml(titleText) + '">' +
        '<span class="lo-icon">' + icon + "</span>" +
        '<span class="lo-text"><span class="lo-title">' + escapeHtml(item.label) +
        '</span><span class="lo-sub">' + escapeHtml(sub) +
        "</span></span>" + status + count + repeat + "</span>";
      var children = analysisLineageOutlineList(item.children);
      if (!children) return "<li>" + row + "</li>";
      return '<li><details class="lo-branch" open><summary>' + row +
        "</summary>" + children + "</details></li>";
    }).join("") + "</ul>";
  }
  export function analysisLineageEdgePath(source, target) {
    var x1 = source.x + source.w;
    var y1 = source.y + source.h / 2;
    var x2 = target.x;
    var y2 = target.y + target.h / 2;
    var bend = Math.max(36, Math.abs(x2 - x1) * 0.45);
    return "M" + x1 + " " + y1 +
      " C" + (x1 + bend) + " " + y1 + " " + (x2 - bend) + " " + y2 +
      " " + x2 + " " + y2;
  }
  export function analysisLineageEdgeRoutes(graph) {
    var byId = {};
    (graph.nodes || []).forEach(function (node) {
      byId[node.id] = node;
    });
    var artifacts = graph.artifacts || [];
    var byArtifact = {};
    artifacts.forEach(function (artifact) {
      byArtifact[artifact.id] = artifact;
    });
    var reports = artifacts.filter(function (artifact) {
      return artifact.kind === "report";
    }).slice().sort(function (left, right) {
      return left.x - right.x;
    });
    var reportIndex = {};
    reports.forEach(function (report, index) {
      reportIndex[report.id] = index;
    });
    var topY = reports.length
      ? Math.max(8, Math.min.apply(null, reports.map(function (report) {
        return report.y;
      })) - 18)
      : 8;
    var routes = {};
    analysisLineageEdges(graph).forEach(function (edge, index) {
      var source = byId[edge.from];
      var target = byId[edge.to];
      if (!source || !target) return;
      var targetArtifact = byArtifact[target.container_id];
      var sourceArtifact = byArtifact[source.container_id];
      var targetIsReportHead = target.role === "artifact-head" ||
        target.kind === "report";
      var needsCorridor = targetArtifact && targetArtifact.kind === "report" &&
        (targetIsReportHead || reportIndex[targetArtifact.id] > 0) &&
        (!sourceArtifact || sourceArtifact.id !== targetArtifact.id);
      if (needsCorridor) {
        var x1 = source.x + source.w;
        var y1 = source.y + source.h / 2;
        var x2 = target.x;
        var y2 = target.y + target.h / 2;
        var laneX = x1 + 20;
        var targetLane = targetArtifact.x - 14;
        if (targetLane > laneX) {
          routes[index] = "M" + x1 + " " + y1 +
            " H" + laneX + " V" + topY +
            " H" + targetLane + " V" + y2 + " H" + x2;
          return;
        }
      }
      routes[index] = analysisLineageEdgePath(source, target);
    });
    return routes;
  }
  export function analysisLineageNotice(graph) {
    return (graph.notices || []).map(function (notice) {
      if (notice.code === "reports_excluded") {
        return "Report usage not included";
      }
      if (notice.code === "truncated") {
        return "Truncated: {n} nodes".replace("{n}", String(notice.count || 0));
      }
      if (notice.code === "m_steps_truncated") {
        return "Truncated M steps: {n}".replace(
          "{n}", String(notice.count || 0)
        );
      }
      if (notice.code === "m_columns_truncated") {
        return "M chains limited to {n} columns".replace(
          "{n}", String(notice.count || 0)
        );
      }
      if (notice.code === "edges_collapsed") {
        if (notice.level === "report") {
          return "Graph simplified: edges point to reports";
        }
        return "Graph simplified: edges point to pages";
      }
      if (notice.code === "no_dependencies") {
        return "No dependencies found";
      }
      return "";
    }).filter(Boolean).join(" \u00b7 ");
  }
  export function analysisLineageApplyZoom() {
    var graph = state.analysisLineage;
    var canvas = $("#analysisLineageCanvas");
    var wrap = $("#analysisLineageCanvasWrap");
    if (!graph || !canvas || !wrap) return;
    var scale = state.analysisLineageZoom;
    canvas.style.transform = "scale(" + scale + ")";
    var tailX = Math.max(0, wrap.clientWidth - 230 * scale - 60);
    var tailY = Math.max(0, wrap.clientHeight - 90);
    $("#analysisLineageSizer").style.width =
      (Number(graph.width || 0) * scale + tailX) + "px";
    $("#analysisLineageSizer").style.height =
      (Number(graph.height || 0) * scale + tailY) + "px";
    $("#analysisLineageZoomValue").textContent = Math.round(scale * 100) + "%";
  }
  export function analysisLineageZoomBy(factor) {
    if (!state.analysisLineage) return;
    state.analysisLineageZoom = Math.min(
      2.5, Math.max(0.12, state.analysisLineageZoom * factor)
    );
    analysisLineageApplyZoom();
  }
  export function analysisLineageFit() {
    var graph = state.analysisLineage;
    var wrap = $("#analysisLineageCanvasWrap");
    if (!graph || !wrap) return;
    var availableW = Math.max(240, wrap.clientWidth - 32);
    var availableH = Math.max(160, wrap.clientHeight - 32);
    var scale = Math.min(
      availableW / Math.max(1, Number(graph.width) || 1),
      availableH / Math.max(1, Number(graph.height) || 1),
      1
    );
    state.analysisLineageZoom = Math.max(0.12, scale);
    analysisLineageApplyZoom();
    wrap.scrollLeft = 0;
    wrap.scrollTop = 0;
  }
  export function analysisLineageDragTarget(event) {
    var head = event.target.closest(".lg-head, .la-head");
    if (head) {
      var group = head.closest(".lineage-group");
      if (group) {
        return { type: "group", id: group.getAttribute("data-group-id") };
      }
      var artifact = head.closest(".lineage-artifact");
      if (artifact) {
        return { type: "artifact", id: artifact.getAttribute("data-artifact-id") };
      }
    }
    var card = event.target.closest(".lineage-node");
    if (card) {
      return { type: "card", id: card.getAttribute("data-node-id") };
    }
    var groupBox = event.target.closest(".lineage-group");
    if (groupBox) {
      return { type: "group", id: groupBox.getAttribute("data-group-id") };
    }
    var artifactBox = event.target.closest(".lineage-artifact");
    if (artifactBox) {
      return {
        type: "artifact",
        id: artifactBox.getAttribute("data-artifact-id")
      };
    }
    return null;
  }
  export function analysisLineageDragScope(target) {
    var graph = state.analysisLineage;
    if (!graph) return null;
    var byId = {};
    (graph.nodes || []).forEach(function (node) { byId[node.id] = node; });
    var scope = { nodes: {}, groups: {}, artifacts: {} };
    function addNode(id) {
      var node = byId[id];
      if (node && (!node.role || node.role === "card")) scope.nodes[id] = node;
    }
    function addGroup(group) {
      if (!group) return;
      scope.groups[group.id] = group;
      (group.members || []).forEach(addNode);
    }
    if (target.type === "card") {
      if (!byId[target.id]) return null;
      scope.nodes[target.id] = byId[target.id];
      return scope;
    }
    if (target.type === "group") {
      var group = (graph.groups || []).filter(function (item) {
        return item.id === target.id;
      })[0];
      if (!group) return null;
      addGroup(group);
      return scope;
    }
    var artifact = (graph.artifacts || []).filter(function (item) {
      return item.id === target.id;
    })[0];
    if (!artifact) return null;
    scope.artifacts[artifact.id] = artifact;
    (graph.groups || []).forEach(function (item) {
      if (item.container === artifact.id) addGroup(item);
    });
    (artifact.members || []).forEach(addNode);
    return scope;
  }
  export function analysisLineageDragPositions(scope) {
    var positions = { nodes: {}, groups: {}, artifacts: {} };
    ["nodes", "groups", "artifacts"].forEach(function (key) {
      Object.keys(scope[key]).forEach(function (id) {
        var item = scope[key][id];
        positions[key][id] = {
          x: Number(item.x) || 0,
          y: Number(item.y) || 0,
          headX: Number(item.head_x),
          headY: Number(item.head_y)
        };
      });
    });
    return positions;
  }
  export function analysisLineageMoveItems(drag, dx, dy) {
    var graph = state.analysisLineage;
    if (!graph) return;
    var bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    var first = true;
    function measure(item) {
      var x = Number(item.x) || 0;
      var y = Number(item.y) || 0;
      var w = Number(item.w) || 0;
      var h = Number(item.h) || 0;
      if (first) {
        bounds.minX = x; bounds.minY = y;
        bounds.maxX = x + w; bounds.maxY = y + h;
        first = false;
        return;
      }
      bounds.minX = Math.min(bounds.minX, x);
      bounds.minY = Math.min(bounds.minY, y);
      bounds.maxX = Math.max(bounds.maxX, x + w);
      bounds.maxY = Math.max(bounds.maxY, y + h);
    }
    ["nodes", "groups", "artifacts"].forEach(function (key) {
      Object.keys(drag.scope[key]).forEach(function (id) {
        measure(drag.positions[key][id]);
      });
    });
    var limitX = Math.max(0, Number(graph.width) || 0);
    var limitY = Math.max(0, Number(graph.height) || 0);
    var moveX = Math.max(-bounds.minX, dx);
    var moveY = Math.max(-bounds.minY, dy);
    ["nodes", "groups", "artifacts"].forEach(function (key) {
      Object.keys(drag.scope[key]).forEach(function (id) {
        var item = drag.scope[key][id];
        var base = drag.positions[key][id];
        item.x = Math.round(base.x + moveX);
        item.y = Math.round(base.y + moveY);
      });
    });
    Object.keys(drag.scope.groups).forEach(function (id) {
      var group = drag.scope.groups[id];
      var base = drag.positions.groups[id];
      group.head_x = Math.round(base.headX + moveX);
      group.head_y = Math.round(base.headY + moveY);
    });
    Object.keys(drag.scope.artifacts).forEach(function (id) {
      var artifact = drag.scope.artifacts[id];
      var base = drag.positions.artifacts[id];
      artifact.head_x = Math.round(base.headX + moveX);
      artifact.head_y = Math.round(base.headY + moveY);
    });
    var neededX = 0;
    var neededY = 0;
    ["nodes", "groups", "artifacts"].forEach(function (key) {
      Object.keys(drag.scope[key]).forEach(function (id) {
        var item = drag.scope[key][id];
        neededX = Math.max(neededX, (Number(item.x) || 0) + (Number(item.w) || 0));
        neededY = Math.max(neededY, (Number(item.y) || 0) + (Number(item.h) || 0));
      });
    });
    if (neededX + 48 > limitX || neededY + 48 > limitY) {
      graph.width = Math.max(limitX, Math.ceil(neededX + 48));
      graph.height = Math.max(limitY, Math.ceil(neededY + 48));
      analysisLineageResizeCanvas();
    }
    analysisLineageApplyPositions();
    analysisLineageRefreshEdges();
  }
  export function analysisLineageApplyPositions() {
    var graph = state.analysisLineage;
    if (!graph) return;
    var byId = {};
    (graph.nodes || []).forEach(function (node) { byId[node.id] = node; });
    var groupById = {};
    (graph.groups || []).forEach(function (group) { groupById[group.id] = group; });
    var artifactById = {};
    (graph.artifacts || []).forEach(function (artifact) {
      artifactById[artifact.id] = artifact;
    });
    $$("#analysisLineageNodes .lineage-node").forEach(function (element) {
      var node = byId[element.getAttribute("data-node-id")];
      if (!node) return;
      element.style.left = node.x + "px";
      element.style.top = node.y + "px";
    });
    $$("#analysisLineageGroups .lineage-group").forEach(function (element) {
      var group = groupById[element.getAttribute("data-group-id")];
      if (!group) return;
      element.style.left = group.x + "px";
      element.style.top = group.y + "px";
    });
    $$("#analysisLineageArtifacts .lineage-artifact").forEach(function (element) {
      var artifact = artifactById[element.getAttribute("data-artifact-id")];
      if (!artifact) return;
      element.style.left = artifact.x + "px";
      element.style.top = artifact.y + "px";
    });
  }
  export function analysisLineageRefreshEdges() {
    var graph = state.analysisLineage;
    if (!graph) return;
    var routes = analysisLineageEdgeRoutes(graph);
    $$("#analysisLineageEdges .lineage-edge").forEach(function (element, index) {
      if (routes[index]) element.setAttribute("d", routes[index]);
    });
    analysisLineageRefreshTreeEdges();
  }
  export function analysisLineageRefreshTreeEdges() {
    var graph = state.analysisLineage;
    if (!graph) return;
    var byId = {};
    (graph.nodes || []).forEach(function (node) { byId[node.id] = node; });
    $$("#analysisLineageTreeEdges .lineage-tree-edge").forEach(function (element) {
      var source = byId[element.getAttribute("data-tree-from")];
      var target = byId[element.getAttribute("data-tree-to")];
      if (source && target) {
        element.setAttribute("d", analysisLineageTreePath(source, target));
      }
    });
  }
  export function analysisLineageFocusSeed() {
    var graph = state.analysisLineage;
    var wrap = $("#analysisLineageCanvasWrap");
    if (!graph || !wrap) return;
    var graphWidth = Math.max(1, Number(graph.width) || 1);
    var seed = null;
    var minX = Infinity;
    (graph.nodes || []).forEach(function (node) {
      if (node.side === "root") seed = node;
      if (Number(node.x) < minX) minX = Number(node.x);
    });
    if (!seed || !isFinite(minX)) {
      state.analysisLineageZoom = 0.8;
      analysisLineageApplyZoom();
      return;
    }
    if (graphWidth <= 2200) {
      state.analysisLineageZoom = Math.max(
        0.35,
        Math.min(0.8, (wrap.clientWidth - 40) / graphWidth)
      );
    } else {
      var span = Math.max(1, seed.x + seed.w - minX);
      var fit = (wrap.clientWidth - 40) / span;
      state.analysisLineageZoom = Math.max(0.12, Math.min(0.8, fit));
    }
    analysisLineageApplyZoom();
    wrap.scrollLeft = 0;
    wrap.scrollTop = Math.max(
      0, seed.y * state.analysisLineageZoom - wrap.clientHeight / 2 + seed.h / 2
    );
  }
  export function analysisLineageConsumeDragClick() {
    if (!state.analysisLineageSuppressClick) return false;
    var active = Date.now() <= state.analysisLineageSuppressClick;
    state.analysisLineageSuppressClick = 0;
    return active;
  }
  export function analysisLineageLineageSet(graph, start) {
    var edges = graph.highlight_edges || graph.canvas_edges || graph.edges || [];
    var outgoing = {};
    var incoming = {};
    edges.forEach(function (edge) {
      (outgoing[edge.from] || (outgoing[edge.from] = [])).push(edge.to);
      (incoming[edge.to] || (incoming[edge.to] = [])).push(edge.from);
    });
    var byId = {};
    (graph.nodes || []).forEach(function (node) { byId[node.id] = node; });
    var startNode = byId[start] || {};
    var startKind = String(startNode.kind || "");
    // Kartu pemakaian (visual/filter/sort) hanya menyorot sumbernya, bukan
    // semua visual lain yang memakai measure yang sama.
    var usageLeaf = ["visual", "filter", "sort", "more"].indexOf(startKind) !== -1;
    var keep = {};
    keep[start] = true;
    var stack = [start];
    while (stack.length) {
      var node = stack.pop();
      (incoming[node] || []).forEach(function (previous) {
        if (!keep[previous]) {
          keep[previous] = true;
          stack.push(previous);
        }
      });
    }
    if (!usageLeaf) {
      stack = [start];
      while (stack.length) {
        var current = stack.pop();
        (outgoing[current] || []).forEach(function (next) {
          if (!keep[next]) {
            keep[next] = true;
            stack.push(next);
          }
        });
      }
    }
    return keep;
  }
  export function analysisLineageHeadMembers(graph, nodeId) {
    var group = (graph.groups || []).filter(function (item) {
      return item.head_id === nodeId;
    })[0];
    if (group) return (group.members || []).slice();
    var artifact = (graph.artifacts || []).filter(function (item) {
      return item.head_id === nodeId;
    })[0];
    if (artifact) return (artifact.members || []).slice();
    return null;
  }
  export function analysisLineageContextHeads(graph, keep) {
    var byId = {};
    (graph.nodes || []).forEach(function (node) {
      byId[node.id] = node;
    });
    var changed = true;
    while (changed) {
      changed = false;
      (graph.edges || []).forEach(function (edge) {
        if (!keep[edge.to] || keep[edge.from]) return;
        var source = byId[edge.from];
        if (!source) return;
        if (source.role !== "group-head" && source.role !== "artifact-head") {
          return;
        }
        keep[edge.from] = true;
        changed = true;
      });
    }
  }
  export function analysisLineageApplySelection(keep, selectedId) {
    var graph = state.analysisLineage;
    if (!graph) return;
    analysisLineageContextHeads(graph, keep);
    keep[selectedId] = true;
    $$("#analysisLineageCanvas [data-node-id]").forEach(function (element) {
      var id = element.getAttribute("data-node-id");
      element.classList.toggle("is-muted", !keep[id]);
      element.classList.toggle("is-hot", Boolean(keep[id]) && id !== selectedId);
    });
    var groupMembers = {};
    (graph.groups || []).forEach(function (group) {
      groupMembers[group.id] = group.members || [];
    });
    var artifactMembers = {};
    (graph.artifacts || []).forEach(function (artifact) {
      artifactMembers[artifact.id] = artifact.members || [];
    });
    function anyKept(ids) {
      return (ids || []).some(function (id) { return Boolean(keep[id]); });
    }
    $$("#analysisLineageGroups .lineage-group").forEach(function (element) {
      element.classList.toggle(
        "is-muted",
        !anyKept(groupMembers[element.getAttribute("data-group-id")])
      );
    });
    $$("#analysisLineageArtifacts .lineage-artifact").forEach(function (element) {
      element.classList.toggle(
        "is-muted",
        !anyKept(artifactMembers[element.getAttribute("data-artifact-id")])
      );
    });
    $$("#analysisLineageEdges .lineage-edge").forEach(function (element) {
      var on = Boolean(
        keep[element.getAttribute("data-edge-from")] &&
        keep[element.getAttribute("data-edge-to")]
      );
      element.classList.toggle("is-hot", on);
      element.classList.toggle("is-muted", !on);
      element.setAttribute(
        "marker-end", on ? "url(#lineageArrowHot)" : "url(#lineageArrow)"
      );
    });
    $$("#analysisLineageTreeEdges .lineage-tree-edge").forEach(function (element) {
      var on = Boolean(
        keep[element.getAttribute("data-tree-from")] &&
        keep[element.getAttribute("data-tree-to")]
      );
      element.classList.toggle("is-hot", on);
      element.classList.toggle("is-muted", !on);
    });
  }
  export function analysisLineageSelect(nodeId) {
    var graph = state.analysisLineage;
    if (!graph || !nodeId) {
      analysisLineageClearHighlight();
      return;
    }
    state.analysisLineageHighlight = nodeId;
    var members = analysisLineageHeadMembers(graph, nodeId);
    var starts = members ? members.slice() : [nodeId];
    var keep = {};
    starts.forEach(function (start) {
      var branch = analysisLineageLineageSet(graph, start);
      Object.keys(branch).forEach(function (id) {
        keep[id] = true;
      });
    });
    if (members) {
      members.forEach(function (id) { keep[id] = true; });
    }
    analysisLineageApplySelection(keep, nodeId);
  }
  export function analysisLineageSelectMembers(ids, selectedId) {
    if (!state.analysisLineage) return;
    state.analysisLineageHighlight = selectedId || "";
    var keep = {};
    (ids || []).forEach(function (id) { keep[id] = true; });
    analysisLineageApplySelection(keep, selectedId || "");
  }
  export function analysisLineageClearHighlight() {
    state.analysisLineageHighlight = null;
    $$("#analysisLineageCanvas [data-node-id]").forEach(function (element) {
      element.classList.remove("is-muted", "is-hot");
    });
    $$("#analysisLineageGroups .lineage-group, #analysisLineageArtifacts .lineage-artifact")
      .forEach(function (element) {
        element.classList.remove("is-muted");
      });
    $$("#analysisLineageEdges .lineage-edge").forEach(function (element) {
      element.classList.remove("is-muted", "is-hot");
      element.setAttribute("marker-end", "url(#lineageArrow)");
    });
    $$("#analysisLineageTreeEdges .lineage-tree-edge").forEach(function (element) {
      element.classList.remove("is-muted", "is-hot");
    });
    analysisLineageApplySearch();
  }
  export function analysisLineageApplySearch() {
    var query = ($("#analysisLineageSearch").value || "").trim().toLowerCase();
    $$("#analysisLineageCanvas [data-node-id]").forEach(function (element) {
      element.classList.remove("is-hit", "is-muted");
    });
    $$("#analysisLineageGroups .lineage-group, #analysisLineageArtifacts .lineage-artifact")
      .forEach(function (element) {
        element.classList.remove("is-hit", "is-muted");
      });
    $$("#analysisLineageOutline .lo-row").forEach(function (element) {
      element.classList.remove("is-hit", "is-muted");
    });
    if (!query) {
      if (state.analysisLineageHighlight) {
        analysisLineageSelect(state.analysisLineageHighlight);
      }
      return;
    }
    $$("#analysisLineageCanvas [data-node-id]").forEach(function (element) {
      var text = (
        element.getAttribute("data-node-name") + " " +
        (LINEAGE_KIND_LABELS[element.getAttribute("data-node-kind")] || "")
      ).toLowerCase();
      var hit = text.indexOf(query) !== -1;
      element.classList.toggle("is-hit", hit);
    });
    $$("#analysisLineageArtifacts [data-search], #analysisLineageGroups [data-search]")
      .forEach(function (element) {
        element.classList.toggle(
          "is-hit",
          element.getAttribute("data-search").indexOf(query) !== -1
        );
      });
    $$("#analysisLineageOutline .lo-row").forEach(function (element) {
      var text = (
        element.getAttribute("data-node-name") + " " +
        (LINEAGE_KIND_LABELS[element.getAttribute("data-node-kind")] || "")
      ).toLowerCase();
      var hit = text.indexOf(query) !== -1;
      element.classList.toggle("is-hit", hit);
      element.classList.toggle("is-muted", !hit);
    });
  }
