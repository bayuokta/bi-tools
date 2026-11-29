/* Kanvas Relationships halaman Analisa: layout pohon per kolom, lane
 * routing, kartu tabel, zoom, dan drag kartu/kanvas. Bergantung pada
 * konstanta bersama dan lookup tabel, bukan pada tabel atau menu. */

import { $, escapeHtml } from "../core/dom.js";
import { state } from "../core/state.js";
import {
  REL_COL_GAP,
  REL_LANE_STEPS,
  REL_NODE_H,
  REL_NODE_W,
  REL_PAD,
  REL_ROW_GAP,
  analysisCoverageSuffix,
  analysisTruncate,
  tStatus,
} from "./analysis-shared.js";
import { analysisFilteredRelationships, analysisTableInfo } from "./analysis-rows.js";

  export function analysisRelPairs(list) {
    var pairs = {};
    list.forEach(function (rel) {
      var key = (rel.from_table || "") + "|" + (rel.to_table || "");
      if (!pairs[key]) {
        pairs[key] = { key: key, from: rel.from_table, to: rel.to_table, rels: [] };
      }
      pairs[key].rels.push(rel);
    });
    return pairs;
  }
  export function analysisPairStatus(pair) {
    var active = pair.rels.filter(function (rel) { return rel.is_active; }).length;
    return { active: active, inactive: pair.rels.length - active };
  }
  export function analysisRelTreeLayout() {
    var tables = (state.analysis && state.analysis.tables) || [];
    var names = tables.map(function (table) { return table.name; });
    var outgoing = {};
    var incoming = {};
    names.forEach(function (name) {
      outgoing[name] = [];
      incoming[name] = [];
    });
    ((state.analysis && state.analysis.relationships) || []).forEach(function (rel) {
      var a = rel.from_table;
      var b = rel.to_table;
      if (!a || !b || a === b) return;
      if (!outgoing[a] || !incoming[b]) return;
      if (outgoing[a].indexOf(b) === -1) outgoing[a].push(b);
      if (incoming[b].indexOf(a) === -1) incoming[b].push(a);
    });

    var level = {};
    names.forEach(function (name) { level[name] = 0; });
    var guard = names.length * 2;
    var changed = true;
    while (changed && guard > 0) {
      changed = false;
      guard -= 1;
      names.forEach(function (name) {
        incoming[name].forEach(function (parent) {
          if (level[parent] + 1 > level[name] && level[parent] + 1 < names.length) {
            level[name] = level[parent] + 1;
            changed = true;
          }
        });
      });
    }

    var columns = [];
    names.forEach(function (name) {
      var index = level[name];
      if (!columns[index]) columns[index] = [];
      columns[index].push(name);
    });

    var maxRows = 1;
    columns.forEach(function (column) { maxRows = Math.max(maxRows, column.length); });
    var contentHeight = maxRows * REL_NODE_H + (maxRows - 1) * REL_ROW_GAP;
    var height = Math.max(340, contentHeight + REL_PAD * 2);
    var width = REL_PAD * 2 + columns.length * REL_NODE_W +
      Math.max(0, columns.length - 1) * REL_COL_GAP;
    var positions = {};

    columns.forEach(function (column, columnIndex) {
      var total = column.length * REL_NODE_H + (column.length - 1) * REL_ROW_GAP;
      var startY = (height - total) / 2;
      column.forEach(function (name, rowIndex) {
        positions[name] = {
          level: columnIndex,
          x: REL_PAD + columnIndex * (REL_NODE_W + REL_COL_GAP),
          y: startY + rowIndex * (REL_NODE_H + REL_ROW_GAP)
        };
      });
    });

    var offsets = state.relNodeOffset || {};
    var right = width;
    var bottom = height;
    Object.keys(positions).forEach(function (name) {
      var offset = offsets[name];
      if (!offset) return;
      positions[name].x += offset.dx || 0;
      positions[name].y += offset.dy || 0;
      right = Math.max(right, positions[name].x + REL_NODE_W + REL_PAD);
      bottom = Math.max(bottom, positions[name].y + REL_NODE_H + REL_PAD);
    });

    return { positions: positions, width: right, height: bottom, names: names };
  }
  export function analysisBeginRelNodeDrag(name, rect) {
    var offsets = state.relNodeOffset || (state.relNodeOffset = {});
    var offset = offsets[name] || { dx: 0, dy: 0 };
    var dx = offset.dx || 0;
    var dy = offset.dy || 0;
    state.relNodeDrag = {
      name: name,
      baseDx: dx,
      baseDy: dy,
      baseX: ((rect && rect.x) || 0) - dx,
      baseY: ((rect && rect.y) || 0) - dy
    };
  }
  export function analysisMoveRelNode(name, dx, dy) {
    var drag = state.relNodeDrag;
    if (!drag || drag.name !== name) return;
    var offsets = state.relNodeOffset || (state.relNodeOffset = {});
    var nextX = drag.baseDx + dx;
    var nextY = drag.baseDy + dy;
    if (drag.baseX + nextX < REL_PAD) nextX = REL_PAD - drag.baseX;
    if (drag.baseY + nextY < REL_PAD) nextY = REL_PAD - drag.baseY;
    offsets[name] = {
      dx: Math.min(nextX, 2400),
      dy: Math.min(nextY, 2400)
    };
    if (!state.relDragFrame) {
      state.relDragFrame = window.requestAnimationFrame(function () {
        state.relDragFrame = 0;
        if (state.analysisTab === "relationships") analysisRenderGraph(true);
      });
    }
  }
  export function analysisEndRelNodeDrag() {
    state.relNodeDrag = null;
    if (state.relDragFrame) {
      window.cancelAnimationFrame(state.relDragFrame);
      state.relDragFrame = 0;
    }
  }
  export function analysisRelRoutePath(x1, y1, x2, y2, laneY) {
    var g1 = x1 + REL_COL_GAP / 2;
    var g2 = x2 - REL_COL_GAP / 2;
    return "M" + x1 + " " + y1 +
      "C" + (x1 + (g1 - x1) * 0.7) + " " + y1 + ", " + (g1 - 12) + " " + laneY +
      ", " + g1 + " " + laneY +
      "L" + g2 + " " + laneY +
      "C" + (g2 + 12) + " " + laneY + ", " + (g2 + (x2 - g2) * 0.4) + " " + y2 +
      ", " + x2 + " " + y2;
  }
  export function analysisLaneClear(positions, from, to, y) {
    for (var column = from.level + 1; column < to.level; column += 1) {
      var blocked = Object.keys(positions).some(function (name) {
        var pos = positions[name];
        return pos.level === column && y > pos.y - 8 && y < pos.y + REL_NODE_H + 8;
      });
      if (blocked) return false;
    }
    return true;
  }
  export function analysisLaneY(positions, from, to, y2, usedLanes, limit) {
    for (var i = 0; i < REL_LANE_STEPS.length; i += 1) {
      var candidate = y2 + REL_LANE_STEPS[i];
      if (candidate < 12 || candidate > limit - 12) continue;
      if (!analysisLaneClear(positions, from, to, candidate)) continue;
      var taken = usedLanes.some(function (value) {
        return Math.abs(value - candidate) < 7;
      });
      if (taken) continue;
      return candidate;
    }
    return 16;
  }
  export function analysisGraphStat(label, value) {
    return '<div class="rel-side-stat"><b>' + escapeHtml(String(value)) +
      "</b><span>" + escapeHtml(label) + "</span></div>";
  }
  export function analysisRelChip(label, cls) {
    return '<span class="chip ' + (cls || "chip-idle") + '">' + escapeHtml(label) + "</span>";
  }
  export function analysisPairCard(rel) {
    return '<div class="rel-side-rel"><code>' +
      escapeHtml((rel.from_table || "") + "[" + (rel.from_column || "") + "]") + " → " +
      escapeHtml((rel.to_table || "") + "[" + (rel.to_column || "") + "]") + "</code>" +
      '<div class="rel-meta">' +
      analysisRelChip(tStatus(rel.status || "Used"), rel.is_active ? "chip-ok" : "chip-idle") +
      analysisRelChip(rel.type || "") +
      analysisRelChip(rel.cross || "") +
      analysisRelChip(rel.cardinality || "") +
      analysisRelChip("auto: " + (rel.auto || "No")) +
      "</div></div>";
  }
  export function analysisGraphSide(selected, allPairs, visiblePairs, names) {
    var side = $("#relGraphSide");
    if (selected && selected.kind === "pair") {
      var pair = allPairs[selected.value];
      if (!pair) {
        side.innerHTML = '<p class="helper">' +
        "No relationships match the current filter." + "</p>";
        return;
      }
      var status = analysisPairStatus(pair);
      side.innerHTML =
        '<p class="rel-side-title">' + escapeHtml(pair.from) + " → " +
        escapeHtml(pair.to) + "</p>" +
        '<p class="rel-side-sub">' + pair.rels.length + " relationships · " +
        status.active + " active · " + status.inactive + " inactive</p>" +
        '<div class="rel-side-list">' + pair.rels.map(analysisPairCard).join("") + "</div>" +
        '<button class="btn btn-sm rel-side-back" type="button" data-rel-back="' +
        escapeHtml(pair.from) + '">' + "View all relationships " + escapeHtml(pair.from) + "</button>";
      return;
    }
    if (selected && selected.kind === "table") {
      var name = selected.value;
      var info = analysisTableInfo(name);
      var keys = Object.keys(visiblePairs).filter(function (key) {
        return visiblePairs[key].from === name || visiblePairs[key].to === name;
      });
      var rels = [];
      keys.forEach(function (key) { rels = rels.concat(visiblePairs[key].rels); });
      var active = rels.filter(function (rel) { return rel.is_active; }).length;
      side.innerHTML =
        '<p class="rel-side-title">' + escapeHtml(name) + "</p>" +
        '<p class="rel-side-sub">Table · ' + info.column_count + " columns · " +
        info.measure_count + " measures · " + (info.rows || 0) + " rows</p>" +
        '<div class="rel-side-stats">' +
        analysisGraphStat("Relationships", rels.length) +
        analysisGraphStat("Active", active) +
        analysisGraphStat("Inactive", rels.length - active) +
        analysisGraphStat("Related tables", keys.length) +
        "</div>" +
        (keys.length
          ? '<div class="rel-side-list">' + keys.map(function (key) {
            var pair = visiblePairs[key];
            var target = pair.from === name ? pair.to : pair.from;
            var pairStatus = analysisPairStatus(pair);
            return '<button type="button" class="rel-side-item" data-rel-pair="' +
              escapeHtml(key) + '"><strong>' + escapeHtml(target) + "</strong><span>" +
              pair.rels.length + " relationships · " + pairStatus.inactive +
              " inactive</span></button>";
          }).join("") + "</div>"
          : '<p class="rel-side-note">' + "No relationships match the current filter." + "</p>") +
        '<p class="rel-side-note">' + "Click a line in the graph to see the relationship columns." + "</p>";
      return;
    }
    side.innerHTML = '<p class="rel-side-title">' + "Relationship graph" + "</p>" +
      '<p class="rel-side-sub">' + names.length + " tables · " +
      Object.keys(visiblePairs).length + " table pairs in this filter.</p>" +
      '<p class="rel-side-note">' +
      "Click a table or line to see relationship details." + "</p>";
  }
  export function applyAnalysisZoom() {
    var svg = $("#relGraphSvg");
    if (!svg) return;
    var baseWidth = state.relGraphBaseWidth || 760;
    var baseHeight = state.relGraphBaseHeight || 500;
    var zoom = state.relZoom || 1;
    var width = baseWidth / zoom;
    var height = baseHeight / zoom;
    var x = (baseWidth - width) / 2 + (state.relPanX || 0);
    var y = (baseHeight - height) / 2 + (state.relPanY || 0);
    svg.setAttribute(
      "viewBox",
      x + " " + y + " " + width + " " + height
    );
    var label = $("#relZoomValue");
    if (label) label.textContent = Math.round(zoom * 100) + "%";
    var out = $("#relZoomOut");
    var inn = $("#relZoomIn");
    if (out) out.disabled = zoom <= 0.6;
    if (inn) inn.disabled = zoom >= 2.5;
  }
  export function analysisSetZoom(value) {
    state.relZoom = Math.max(0.6, Math.min(2.5, value));
    applyAnalysisZoom();
  }
  export function analysisRenderGraph(keepSide) {
    var layer = $("#relGraphLayer");
    var relations = analysisFilteredRelationships();
    var allPairs = analysisRelPairs((state.analysis && state.analysis.relationships) || []);
    var visiblePairs = analysisRelPairs(relations);
    var tree = analysisRelTreeLayout();
    $("#relGraph").hidden = false;
    $("#analyzeSummary").textContent = relations.length + " relationships · " +
      Object.keys(visiblePairs).length + " table pairs" +
      analysisCoverageSuffix(state.analysis);
    if (!relations.length) {
      layer.innerHTML = "";
      state.relGraphBaseWidth = 760;
      state.relGraphBaseHeight = 220;
      state.relPanX = 0;
      state.relPanY = 0;
      analysisSetZoom(1);
      $("#relGraphSide").innerHTML =
        '<div class="empty" style="padding:18px 8px"><div class="empty-title">' +
        "No relationships" + "</div>" +
        '<p class="empty-text">' +
        "Change the keyword or status filter to see other relationships." +
        "</p></div>";
      return;
    }

    var names = tree.names;
    var selected = state.relSelected;
    if (selected && selected.kind === "table" && !tree.positions[selected.value]) {
      selected = null;
    }
    if (selected && selected.kind === "pair" && !visiblePairs[selected.value]) {
      selected = null;
    }
    if (!selected) {
      selected = { kind: "table", value: names[0] };
    }
    state.relSelected = selected;
    var selectedPair = selected.kind === "pair" ? selected.value : "";
    var selectedTable = selected.kind === "table" ? selected.value : "";

    var parts = [];
    var usedLanes = [];
    Object.keys(visiblePairs).forEach(function (key) {
      var pair = visiblePairs[key];
      var from = tree.positions[pair.from];
      var to = tree.positions[pair.to];
      if (!from || !to) return;
      var x1 = from.x + REL_NODE_W;
      var y1 = from.y + REL_NODE_H / 2;
      var x2 = to.x;
      var y2 = to.y + REL_NODE_H / 2;
      if (x2 <= x1 + 6) {
        x1 = from.x;
        x2 = to.x + REL_NODE_W;
      }
      var path;
      var badgeX;
      var badgeY;
      if (to.level - from.level > 1) {
        var laneY = analysisLaneY(tree.positions, from, to, y2, usedLanes, tree.height);
        usedLanes.push(laneY);
        path = analysisRelRoutePath(x1, y1, x2, y2, laneY);
        badgeX = (x1 + x2) / 2;
        badgeY = laneY;
      } else {
        var mid = x1 + (x2 - x1) / 2;
        path = "M" + x1 + " " + y1 + "C" + mid + " " + y1 + ", " + mid + " " +
          y2 + ", " + x2 + " " + y2;
        badgeX = (x1 + x2) / 2;
        badgeY = (y1 + y2) / 2;
      }
      var status = analysisPairStatus(pair);
      var isSelected = selectedPair === key;
      var hot = isSelected ||
        (selectedTable && (pair.from === selectedTable || pair.to === selectedTable));
      var dim = !hot;
      var cls = "rel-edge" + (status.active ? "" : " is-inactive") +
        (hot ? " is-selected" : "");
      parts.push('<path class="' + cls + '" d="' + path + '"' +
        (dim ? ' opacity=".45"' : "") + ' marker-end="url(#' +
        (hot ? "relArrowActive" : "relArrow") + ')" data-rel-pair="' +
        escapeHtml(key) + '"><title>' + escapeHtml(pair.from + " → " + pair.to +
          " · " + pair.rels.length + " relationships") + "</title></path>");
      parts.push('<path class="rel-edge-hit" d="' + path + '" data-rel-pair="' +
        escapeHtml(key) + '"></path>');
      if (pair.rels.length > 1) {
        parts.push('<g class="rel-edge-badge" aria-hidden="true">' +
          '<rect x="' + (badgeX - 10) + '" y="' + (badgeY - 8) +
          '" width="20" height="16" rx="8"></rect>' +
          '<text x="' + badgeX + '" y="' + (badgeY + 3) + '">' +
          pair.rels.length + "</text></g>");
      }
    });

    Object.keys(tree.positions).forEach(function (name) {
      var pos = tree.positions[name];
      var info = analysisTableInfo(name);
      var touches = Object.keys(visiblePairs).some(function (key) {
        return visiblePairs[key].from === name || visiblePairs[key].to === name;
      });
      var isSelected = selectedTable === name;
      var cls = "node rel-node" + (touches ? "" : " is-dim");
      parts.push('<g class="' + cls + '" tabindex="0" role="button" data-rel-table="' +
        escapeHtml(name) + '" aria-label="' + "Table " + escapeHtml(name) +
        (touches ? ", has relationships" : ", no relationships") + '" aria-current="' +
        (isSelected ? "true" : "false") + '">' +
        '<rect class="node-box' + (isSelected ? " sel" : "") + '" x="' + pos.x +
        '" y="' + pos.y + '" width="' + REL_NODE_W + '" height="' + REL_NODE_H +
        '" rx="6"></rect>' +
        '<text class="node-type" x="' + (pos.x + 11) + '" y="' + (pos.y + 16) +
        '">' + "Table" + "</text>" +
        '<text class="node-name" x="' + (pos.x + 11) + '" y="' + (pos.y + 33) +
        '">' + escapeHtml(analysisTruncate(name, 20)) + "</text>" +
        '<text class="rel-node-meta" x="' + (pos.x + 11) + '" y="' + (pos.y + 48) +
        '">' + info.column_count + " columns · " + info.measure_count +
        " measures</text></g>");
    });

    layer.innerHTML = parts.join("");
    if (!keepSide) {
      state.relGraphBaseWidth = tree.width;
      state.relGraphBaseHeight = tree.height;
    }
    applyAnalysisZoom();
    if (!keepSide) {
      analysisGraphSide(selected, allPairs, visiblePairs, names);
    }
  }
