// Halaman Compare model (read-only, definisi TOM/TMDL persis).

import {
  getSelectValue,
  setSelectOptions,
  setSelectValue
} from "../core/combo.js";
import { $, $$, escapeHtml } from "../core/dom.js";
import { fmtInt, localDateTime } from "../core/format.js";
import { compareLanguage, highlightLine } from "../core/highlight.js";
import { icon } from "../core/icons.js";
import { state, store } from "../core/state.js";
import { api, apiReady } from "../core/api.js";
import { toast } from "../core/ui.js";
import { addLog, startJob, reportError } from "../core/jobs.js";

var DEFAULT_OPTIONS = {
  measures: true,
  relationships: true,
  expressions: true,
  roles: false,
  perspectives: false,
  cultures: false,
  partitions: false,
  annotations: false,
  lineage_tag: false,
  tmsl: false,
  measure_dependencies: true
};

var OPTION_IDS = {
  perspectives: "#cmpOptPerspectives",
  cultures: "#cmpOptCultures",
  roles: "#cmpOptRoles",
  tmsl: "#cmpOptTmsl",
  partitions: "#cmpOptPartitions",
  annotations: "#cmpOptAnnotations",
  lineage_tag: "#cmpOptLineage",
  measure_dependencies: "#cmpOptMeasureDeps"
};

var STATUS_LABELS = {
  same: "Same definition",
  different: "Different definition",
  source_only: "Source only",
  target_only: "Target only"
};
var STATUS_CLASSES = {
  same: "is-same",
  different: "is-diff",
  source_only: "is-source",
  target_only: "is-target"
};
var diffScrollLock = false;
var compareDetailCache = {};
var compareDetailOrder = [];
var compareDetailError = {};
var compareDetailLoading = "";
var compareDetailGeneration = 0;
var compareDiffExpanded = false;
var compareSearchTimer = 0;
var MAX_COMPARE_DETAIL_CACHE = 3;
var MAX_DIFF_ROWS = 400;
var MAX_HIGHLIGHT_ROWS = 800;

var TYPE_ICONS = {
  Table: icon("table", "", 1.6),
  Measure: icon("sigma", "", 1.7),
  Relationship: icon("link-2", "", 1.6),
  Expression: icon("braces", "", 1.7),
  Role: icon("users", "", 1.6),
  "Data source": icon("database", "", 1.6),
  Perspective: icon("layers", "", 1.6),
  Culture: icon("globe", "", 1.6),
  "Calculation item": icon("square-function", "", 1.7)
};

function loadOptions() {
  var value = {};
  try {
    value = JSON.parse(store.get("pbi-compare-options", "{}") || "{}");
  } catch (error) {
    value = {};
  }
  var options = Object.assign({}, DEFAULT_OPTIONS, value || {});
  Object.keys(DEFAULT_OPTIONS).forEach(function (key) {
    options[key] = Boolean(options[key]);
  });
  state.compareOptions = options;
}

function saveOptions() {
  store.set("pbi-compare-options", JSON.stringify(state.compareOptions || DEFAULT_OPTIONS));
}

function syncOptionControls() {
  var options = state.compareOptions || DEFAULT_OPTIONS;
  Object.keys(OPTION_IDS).forEach(function (key) {
    var element = $(OPTION_IDS[key]);
    if (element) element.checked = Boolean(options[key]);
  });
}

function readOptionControls() {
  Object.keys(OPTION_IDS).forEach(function (key) {
    var element = $(OPTION_IDS[key]);
    if (element) state.compareOptions[key] = element.checked;
  });
  saveOptions();
}

function statusLabel(status) {
  return (STATUS_LABELS[status] || status || "");
}

function sideType(side) {
  return side === "source" ? state.compareSourceType : state.compareTargetType;
}

function sidePrefix(side) {
  return side === "source" ? "cmpSource" : "cmpTarget";
}

function desktopInstance(port) {
  var items = (state.compareState && state.compareState.instances) || [];
  return items.filter(function (item) {
    return String(item.port) === String(port);
  })[0] || null;
}

function setCompareType(side, type) {
  var next = type === "desktop" ? "desktop" : "dataset";
  if (side === "source") state.compareSourceType = next;
  else state.compareTargetType = next;
  var root = $("[data-cmp-side='" + side + "']");
  if (root) {
    $$("[data-cmp-type]", root).forEach(function (button) {
      button.setAttribute(
        "aria-pressed",
        button.getAttribute("data-cmp-type") === next ? "true" : "false"
      );
    });
  }
  var fields = $("[data-cmp-fields='" + side + "']");
  if (fields) {
    $$("[data-cmp-kind]", fields).forEach(function (field) {
      field.hidden = field.getAttribute("data-cmp-kind") !== next;
    });
  }
  var chip = $(side === "source" ? "#cmpSourceChip" : "#cmpTargetChip");
  if (chip) {
    chip.lastElementChild.textContent = next === "desktop" ? "Desktop" : "Dataset";
  }
}

function fillCompareSide(side, previous) {
  previous = previous || {};
  var prefix = sidePrefix(side);
  var data = state.compareState || {};
  var workspaces = (data.workspaces || []).map(function (item) {
    return { value: item.id, label: item.label || item.name || item.id };
  });
  setSelectOptions(prefix + "Workspace", workspaces, "Choose a workspace…");
  if (previous.workspace) {
    setSelectValue(prefix + "Workspace", previous.workspace);
  }
  var instances = (data.instances || []).map(function (item) {
    return {
      value: String(item.port),
      label: item.file_name
        ? item.file_name + " · localhost:" + item.port
        : item.model_name + " · localhost:" + item.port
    };
  });
  setSelectOptions(prefix + "Desktop", instances, "Choose a Desktop instance…");
  if (previous.desktop) {
    setSelectValue(prefix + "Desktop", previous.desktop);
  }
  if (!instances.length) {
    setSelectOptions(prefix + "Model", [], "Choose a semantic model…");
  }
  if (!previous.workspace || !getSelectValue(prefix + "Workspace")) {
    return Promise.resolve();
  }
  syncCompareModelReload(side);
  return loadCompareDatasets(side).then(function () {
    if (previous.model) {
      setSelectValue(prefix + "Model", previous.model);
    }
    syncCompareModelReload(side);
  });
}

function sideSelection(side) {
  var prefix = sidePrefix(side);
  return {
    type: sideType(side),
    workspace: getSelectValue(prefix + "Workspace"),
    model: getSelectValue(prefix + "Model"),
    desktop: getSelectValue(prefix + "Desktop")
  };
}

function refreshCompareState(button) {
  if (!apiReady()) return Promise.resolve();
  var previous = {
    source: sideSelection("source"),
    target: sideSelection("target")
  };
  var label = button ? button.textContent : "";
  if (button) {
    button.disabled = true;
    button.textContent = "Reloading…";
  }
  return api().get("/api/compare/state?t=" + Date.now()).then(function (data) {
    state.compareState = data;
    return Promise.all([
      fillCompareSide("source", previous.source),
      fillCompareSide("target", previous.target)
    ]).then(function () {
      setCompareType("source", state.compareSourceType);
      setCompareType("target", state.compareTargetType);
      var lost = ["source", "target"].filter(function (side) {
        var prefix = sidePrefix(side);
        return previous[side].desktop &&
          !getSelectValue(prefix + "Desktop");
      });
      var message = "Lists reloaded";
      if (!(data.instances || []).length && data.instance_hint) {
        message = data.instance_hint;
      } else if (lost.length) {
        message = "The selected Desktop instance is no longer open.";
      }
      toast(message);
    });
  }).catch(function (error) {
    reportError(error);
  }).finally(function () {
    if (button) {
      button.disabled = false;
      button.textContent = label;
    }
  });
}

function loadCompareDatasets(side, keep) {
  var prefix = sidePrefix(side);
  var workspace = getSelectValue(prefix + "Workspace");
  syncCompareModelReload(side);
  if (!workspace) {
    setSelectOptions(prefix + "Model", [], "Choose a semantic model…");
    return Promise.resolve();
  }
  return api().get(
    "/api/analysis/workspaces/" + encodeURIComponent(workspace) + "/datasets"
  ).then(function (data) {
    var options = (data.datasets || []).map(function (item) {
      return { value: item.id, label: item.label || item.name || item.id };
    });
    setSelectOptions(prefix + "Model", options, "Choose a semantic model…");
    if (keep) setSelectValue(prefix + "Model", keep);
    return options;
  }).catch(function (error) {
    setSelectOptions(prefix + "Model", [], "Choose a semantic model…");
    reportError(error);
  });
}

function syncCompareModelReload(side) {
  var prefix = sidePrefix(side);
  var button = $("#" + prefix + "ModelReload");
  if (!button) return;
  button.disabled =
    !getSelectValue(prefix + "Workspace") || button.dataset.busy === "true";
}

function refreshCompareModels(side, button) {
  if (!apiReady()) return Promise.resolve();
  var prefix = sidePrefix(side);
  if (!getSelectValue(prefix + "Workspace")) {
    toast("Choose a workspace first");
    return Promise.resolve();
  }
  var current = getSelectValue(prefix + "Model");
  var label = button ? button.textContent : "";
  if (button) {
    button.dataset.busy = "true";
    button.disabled = true;
    button.textContent = "Reloading…";
  }
  return loadCompareDatasets(side, current).then(function () {
    if (current && !getSelectValue(prefix + "Model")) {
      toast("The selected semantic model is no longer available.");
    } else {
      toast("Semantic models reloaded");
    }
  }).finally(function () {
    if (button) {
      button.textContent = label;
      delete button.dataset.busy;
    }
    syncCompareModelReload(side);
  });
}

export function compareLoadState() {
  if (state.compareLoaded || !apiReady()) return Promise.resolve();
  state.compareLoaded = true;
  return api().get("/api/compare/state").then(function (data) {
    state.compareState = data;
    fillCompareSide("source");
    fillCompareSide("target");
    if (data.hint && !(data.workspaces || []).length) toast(data.hint);
    setCompareType("source", state.compareSourceType);
    setCompareType("target", state.compareTargetType);
    return Promise.all([loadCompareDatasets("source"), loadCompareDatasets("target")]);
  }).catch(function (error) {
    state.compareLoaded = false;
    reportError(error);
  });
}

function comparePayload() {
  function sidePayload(side) {
    var prefix = sidePrefix(side);
    if (sideType(side) === "desktop") {
      var instance = desktopInstance(getSelectValue(prefix + "Desktop"));
      return {
        type: "desktop",
        port: instance ? instance.port : 0,
        catalog: instance ? instance.catalog : ""
      };
    }
    return {
      type: "dataset",
      workspace_id: getSelectValue(prefix + "Workspace"),
      dataset_id: getSelectValue(prefix + "Model")
    };
  }
  var options = Object.assign({}, state.compareOptions || DEFAULT_OPTIONS);
  options.measures = $("#cmpOptMeasures").checked;
  options.relationships = $("#cmpOptRelations").checked;
  options.expressions = $("#cmpOptQueries").checked;
  return {
    source: sidePayload("source"),
    target: sidePayload("target"),
    options: options
  };
}

function validateCompareForm(payload) {
  function validSide(side, label) {
    if (side.type === "desktop") {
      if (!side.port || !side.catalog) {
        toast("Choose a Desktop instance for " + label + ".");
        return false;
      }
      return true;
    }
    if (!side.workspace_id || !side.dataset_id) {
      toast("Choose a workspace and semantic model for " + label + ".");
      return false;
    }
    return true;
  }
  if (!validSide(payload.source, "source") || !validSide(payload.target, "target")) {
    return false;
  }
  if (
    payload.source.type === "dataset" &&
    payload.target.type === "dataset" &&
    payload.source.workspace_id === payload.target.workspace_id &&
    payload.source.dataset_id === payload.target.dataset_id
  ) {
    toast("Source and target must be different models.");
    return false;
  }
  if (
    payload.source.type === "desktop" &&
    payload.target.type === "desktop" &&
    String(payload.source.port) === String(payload.target.port) &&
    payload.source.catalog === payload.target.catalog
  ) {
    toast("Source and target must be different models.");
    return false;
  }
  return true;
}

export function applyCompareResult(result) {
  clearCompareDetailCache();
  state.compare = result || null;
  state.compareReady = Boolean(result);
  state.compareValidated = false;
  state.compareActive = null;
  state.compareOpen = {};
  if (result && (result.items || []).length) {
    var first = result.items.filter(function (item) {
      return item.status !== "same";
    })[0] || result.items[0];
    state.compareActive = first ? first.id : null;
  }
  if (result && (result.warnings || []).length) {
    addLog(
      "Measure dependency warnings" + ": " + fmtInt(result.warnings.length),
      "warn"
    );
  }
  renderCompare();
}

export function runCompare() {
  if (state.compareRunning || !apiReady()) return;
  var payload = comparePayload();
  if (!validateCompareForm(payload)) return;
  state.compareRunning = true;
  state.compareReady = false;
  state.compareValidated = false;
  state.compare = null;
  clearCompareDetailCache();
  $("#runCompare").disabled = true;
  $("#compareRun").hidden = false;
  $("#compareBar").style.width = "0%";
  $("#compareRunPct").textContent = "0%";
  $("#compareRunLabel").textContent = "Preparing comparison…";
  renderCompare();
  startJob({
    path: "/api/compare/run",
    body: payload,
    label: "Compare model",
    button: $("#runCompare"),
    onDone: function (snapshot) {
      state.compareRunning = false;
      $("#runCompare").disabled = false;
      $("#compareRun").hidden = true;
      applyCompareResult(snapshot.result || null);
      if (state.compare) toast("Comparison finished");
    },
    onError: function () {
      state.compareRunning = false;
      $("#runCompare").disabled = false;
      $("#compareRun").hidden = true;
      renderCompare();
    }
  });
}

function compareItems() {
  return (state.compare && state.compare.items) || [];
}

function itemMatches(item, query, status, type) {
  if (state.compareOnlyDiff && item.status === "same") return false;
  if (status === "diff" && item.status !== "different") return false;
  if (status === "same" && item.status !== "same") return false;
  if (status === "source" && item.status !== "source_only") return false;
  if (status === "target" && item.status !== "target_only") return false;
  if (type !== "all" && item.type !== type) return false;
  if (!query) return true;
  return (
    (item.name + " " + item.source_name + " " + item.target_name + " " + item.parent + " " + item.type)
      .toLowerCase()
      .indexOf(query) !== -1
  );
}

function compareGroups() {
  var query = ($("#cmpSearch").value || "").trim().toLowerCase();
  var status = $("#cmpStatusFilter").value;
  var type = $("#cmpTypeFilter").value;
  var items = compareItems();
  var tables = items.filter(function (item) { return item.type === "Table"; });
  var consumed = {};
  var groups = [];
  var childrenByParent = {};
  items.forEach(function (item) {
    if (item.type === "Table") return;
    var key = item.parent || "";
    if (!childrenByParent[key]) childrenByParent[key] = [];
    childrenByParent[key].push(item);
  });

  tables.forEach(function (table) {
    var children = childrenByParent[table.name] || [];
    var visibleChildren = children.filter(function (item) {
      return itemMatches(item, query, status, type);
    });
    var tableVisible = itemMatches(table, query, status, type);
    if (!tableVisible && !visibleChildren.length) return;
    consumed[table.id] = true;
    visibleChildren.forEach(function (item) { consumed[item.id] = true; });
    groups.push({
      item: table,
      children: type === "Table" ? [] : visibleChildren
    });
  });

  items.forEach(function (item) {
    if (consumed[item.id] || item.type === "Table") return;
    if (!itemMatches(item, query, status, type)) return;
    groups.push({ item: item, children: [] });
  });
  return groups;
}

function treeRow(item, level, hasChildren, open) {
  var toggle = hasChildren
    ? '<button type="button" class="cmp-tree-toggle" data-compare-toggle="' +
      escapeHtml(item.id) + '" aria-expanded="' + (open ? "true" : "false") +
      '" aria-label="' + escapeHtml(open ? "Collapse " : "Expand ") +
      escapeHtml(item.name) + '">' + icon("chevron-right", "", 2) + "</button>"
    : '<span class="cmp-tree-toggle" aria-hidden="true"></span>';
  var objectIcon = TYPE_ICONS[item.type] || TYPE_ICONS.Expression;
  return '<tr data-id="' + escapeHtml(item.id) + '" tabindex="0"' +
    (state.compareActive === item.id ? ' class="is-current"' : "") + ">" +
    '<td><div class="cmp-object" style="--depth:' + level + '">' + toggle +
      '<span class="cmp-object-icon">' + objectIcon + "</span>" +
      '<span class="cmp-object-name" title="' + escapeHtml(item.name) + '">' +
      escapeHtml(item.name) + "</span></div></td>" +
    '<td class="name" title="' + escapeHtml(item.source_name || "—") + '">' +
      escapeHtml(item.source_name || "—") + "</td>" +
    '<td><span class="cmp-status ' + (STATUS_CLASSES[item.status] || "") + '">' +
      '<span class="dot"></span>' + escapeHtml(statusLabel(item.status)) + "</span></td>" +
    '<td class="name" title="' + escapeHtml(item.target_name || "—") + '">' +
      escapeHtml(item.target_name || "—") + "</td>" +
    "<td>" + escapeHtml((item.action || "Skip")) + "</td></tr>";
}

function renderCompareTable() {
  var groups = compareGroups();
  var wrap = $("#compareTableWrap");
  var empty = $("#cmpEmpty");
  var body = $("#compareBody");
  var html = [];
  groups.forEach(function (group) {
    var item = group.item;
    var hasChildren = group.children.length > 0;
    var open = state.compareOpen[item.id];
    if (open === undefined) {
      open = hasChildren && (item.status !== "same" ||
        group.children.some(function (child) { return child.status !== "same"; }));
    }
    html.push(treeRow(item, 0, hasChildren, open));
    if (open && hasChildren) {
      group.children.forEach(function (child) {
        html.push(treeRow(child, 1, false, false));
      });
    }
  });
  body.innerHTML = html.join("");
  wrap.hidden = !groups.length;
  empty.hidden = Boolean(groups.length);
  if (!groups.length) {
    $("#cmpEmptyTitle").textContent = state.compare
      ? "No matching items"
      : "No comparison yet";
    $("#cmpEmptyText").textContent = state.compare
      ? "Change the keyword or filter to see other items."
      : "Choose source and target, then run the comparison. Results show definition differences in both models.";
    $("#cmpFromEmpty").hidden = Boolean(state.compare);
  }
  $("#cmpSummary").textContent = state.compare
    ? fmtInt(groups.length) + " / " + fmtInt(compareItems().length) + " " +
      "groups shown" + " · " + fmtInt(compareItems().filter(function (item) {
        return item.status !== "same";
      }).length) + " " + "changes"
    : "Not compared yet";
}

function renderCompareMetrics() {
  var stats = (state.compare && state.compare.stats) || {};
  $("#cmpMetricTotal").textContent = state.compare ? fmtInt(stats.total || 0) : "—";
  $("#cmpMetricSame").textContent = state.compare ? fmtInt(stats.same || 0) : "—";
  $("#cmpMetricDiff").textContent = state.compare ? fmtInt(stats.different || 0) : "—";
  $("#cmpMetricSourceOnly").textContent = state.compare ? fmtInt(stats.source_only || 0) : "—";
  $("#cmpMetricTargetOnly").textContent = state.compare ? fmtInt(stats.target_only || 0) : "—";
  var changes = compareItems().filter(function (item) {
    return item.status !== "same";
  }).length;
  $("#cmpMetricSelected").textContent = String(changes);
  $("#cmpStatActions").textContent = String(changes);
  $("#cmpSummaryEmpty").hidden = Boolean(state.compare);
  $("#cmpSummaryBody").hidden = !state.compare;
  if (state.compare) {
    $("#cmpStatSource").textContent = (state.compare.source && state.compare.source.label) || "—";
    $("#cmpStatTarget").textContent = (state.compare.target && state.compare.target.label) || "—";
    $("#cmpStatCompared").textContent = fmtInt(compareItems().length);
    $("#cmpStatTime").textContent = localDateTime(state.compare.generated_at) || "—";
    var warnings = state.compare.warnings || [];
    $("#cmpStatWarnings").textContent = fmtInt(warnings.length);
    $("#cmpStatWarnings").title = warnings.map(function (item) {
      return item.measure + ": " + item.message;
    }).join("\n");
  }
}

function renderCompareDetail() {
  var item = compareItems().filter(function (entry) {
    return entry.id === state.compareActive;
  })[0];
  if (!item) {
    $("#cmpDetail").innerHTML =
      '<p class="helper">' + escapeHtml("Select a row to see status, action, and definitions.") + "</p>";
    return;
  }
  $("#cmpDetail").innerHTML =
    '<div class="cmp-detail-head"><div><h3 class="cmp-detail-name">' +
      escapeHtml(item.name) + '</h3><p class="cmp-detail-sub">' +
      escapeHtml(item.type) + (item.parent ? " · " + escapeHtml(item.parent) : "") +
      " · " + escapeHtml(statusLabel(item.status)) +
      '</p></div><span class="cmp-status ' + (STATUS_CLASSES[item.status] || "") +
      '"><span class="dot"></span>' + escapeHtml(statusLabel(item.status)) + "</span></div>" +
    '<p class="helper">' + escapeHtml("Suggested action") + ": " +
      escapeHtml((item.action || "Skip")) + "</p>";
}

function renderDiffLine(line, row, side, language, blockStart, blockEnd, highlight) {
  if (!line) {
    return '<div class="diff-line is-spacer' +
      (blockStart ? " is-block-start" : "") +
      (blockEnd ? " is-block-end" : "") +
      '"><span class="ln"></span><span class="lt"></span></div>';
  }
  var classes = ["diff-line"];
  if (row.kind === "replace") classes.push("is-replace");
  if (side === "source" && (row.kind === "delete" || row.kind === "replace")) {
    classes.push("is-source");
  }
  if (side === "target" && (row.kind === "insert" || row.kind === "replace")) {
    classes.push("is-target");
  }
  if (blockStart) classes.push("is-block-start");
  if (blockEnd) classes.push("is-block-end");
  var content;
  if (line.segments && line.segments.length) {
    content = line.segments.map(function (segment) {
      var html = highlight === false
        ? escapeHtml(segment.text)
        : highlightLine(segment.text, language);
      if (!segment.changed) return html;
      return '<span class="diff-token is-changed">' + html + "</span>";
    }).join("");
  } else {
    content = highlight === false
      ? escapeHtml(line.text)
      : highlightLine(line.text, language);
  }
  return '<div class="' + classes.join(" ") + '">' +
    '<span class="ln">' + line.number + "</span>" +
    '<span class="lt">' + content + "</span></div>";
}

function clearCompareDetailCache() {
  compareDetailGeneration += 1;
  compareDetailCache = {};
  compareDetailOrder = [];
  compareDetailError = {};
  compareDetailLoading = "";
  compareDiffExpanded = false;
}

function cacheCompareDetail(id, detail) {
  if (!id || !detail) return;
  if (!Object.prototype.hasOwnProperty.call(compareDetailCache, id)) {
    compareDetailOrder.push(id);
  }
  compareDetailCache[id] = detail;
  delete compareDetailError[id];
  while (compareDetailOrder.length > MAX_COMPARE_DETAIL_CACHE) {
    var stale = compareDetailOrder.shift();
    if (stale !== id) delete compareDetailCache[stale];
  }
}

function fetchCompareDetail(id) {
  if (!id || !apiReady()) return;
  if (compareDetailCache[id] || compareDetailError[id] ||
      compareDetailLoading === id) return;
  compareDetailLoading = id;
  var generation = compareDetailGeneration;
  api().get("/api/compare/item?id=" + encodeURIComponent(id)).then(function (detail) {
    if (generation !== compareDetailGeneration) return;
    if (compareDetailLoading === id) compareDetailLoading = "";
    cacheCompareDetail(id, detail);
    if (state.compareActive === id) renderCompareDiff();
  }).catch(function (error) {
    if (generation !== compareDetailGeneration) return;
    if (compareDetailLoading === id) compareDetailLoading = "";
    compareDetailError[id] = error && error.message ? error.message : String(error);
    addLog("Compare detail failed: " + compareDetailError[id], "error", "UI");
    if (state.compareActive === id) renderCompareDiff();
  });
}

function renderDiffMessage(element, message) {
  $(element).innerHTML = '<div class="diff-line"><span class="lt">' +
    escapeHtml(message) + "</span></div>";
}

function renderDiffPane(element, meta, rows, side, language, expanded) {
  var lines = rows.map(function (row) { return row[side]; }).filter(Boolean);
  var changed = rows.filter(function (row) {
    if (side === "source") return row.kind === "delete" || row.kind === "replace";
    return row.kind === "insert" || row.kind === "replace";
  }).length;
  $(meta).textContent = lines.length
    ? fmtInt(lines.length) + " " + "lines" + " · " +
      fmtInt(changed) + " " + "changed"
    : "No definition";
  var limit = expanded ? rows.length : Math.min(rows.length, MAX_DIFF_ROWS);
  var visible = rows.slice(0, limit);
  var highlight = rows.length <= MAX_HIGHLIGHT_ROWS;
  var html = visible.length
    ? visible.map(function (row, index) {
        var blockStart = Boolean(row.block) &&
          (index === 0 || rows[index - 1].block !== row.block);
        var blockEnd = Boolean(row.block) &&
          (index === rows.length - 1 || rows[index + 1].block !== row.block);
        return renderDiffLine(
          row[side], row, side, language, blockStart, blockEnd, highlight
        );
      }).join("")
    : '<div class="diff-line"><span class="lt">' + escapeHtml("No definition") + "</span></div>";
  if (!expanded && rows.length > limit && side === "source") {
    html += '<div class="diff-line diff-more"><span class="lt">' +
      '<button class="btn btn-sm" type="button" data-compare-diff-more="true">' +
      escapeHtml("Show full diff (" + fmtInt(rows.length) + " lines)") +
      "</button></span></div>";
  }
  $(element).innerHTML = html;
}

function renderCompareDiff() {
  var item = compareItems().filter(function (entry) {
    return entry.id === state.compareActive;
  })[0];
  var panel = $("#cmpDiffPanel");
  if (!item) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  $("#cmpDiffName").textContent = item.name;
  var detail = compareDetailCache[item.id];
  if (!detail) {
    var error = compareDetailError[item.id];
    renderDiffMessage(
      "#cmpDiffSource",
      error ? "Could not load definitions: " + error : "Loading definitions..."
    );
    renderDiffMessage(
      "#cmpDiffTarget",
      error ? "Could not load definitions." : "Loading definitions..."
    );
    $("#cmpDiffSourceMeta").textContent = "-";
    $("#cmpDiffTargetMeta").textContent = "-";
    $("#cmpDiffSummary").textContent = "";
    if (!error) fetchCompareDetail(item.id);
    return;
  }
  var diff = detail.diff || { rows: [], stats: {} };
  var rows = diff.rows || [];
  var language = compareLanguage(state.compare && state.compare.options);
  renderDiffPane(
    "#cmpDiffSource", "#cmpDiffSourceMeta", rows, "source", language,
    compareDiffExpanded
  );
  renderDiffPane(
    "#cmpDiffTarget", "#cmpDiffTargetMeta", rows, "target", language,
    compareDiffExpanded
  );
  var sourcePane = $("#cmpDiffSource");
  var targetPane = $("#cmpDiffTarget");
  if (sourcePane) sourcePane.scrollTop = 0;
  if (targetPane) targetPane.scrollTop = 0;
  var stats = diff.stats || {};
  $("#cmpDiffSummary").textContent = rows.length
    ? fmtInt(stats.blocks || 0) + " " + "blocks" + " · +" +
      fmtInt(stats.added || 0) + " −" + fmtInt(stats.removed || 0) + " · " +
      fmtInt(stats.changed || 0) + " " + "changed"
    : "";
}

function syncCompareToolbar() {
  var ready = Boolean(state.compare) && !state.compareRunning;
  var changes = compareItems().filter(function (item) {
    return item.status !== "same";
  }).length;
  $("#cmpValidate").disabled = !ready || !changes;
  $("#cmpScript").disabled = !ready;
  $("#cmpExport").disabled = !ready;
  $("#cmpApply").disabled = true;
  $("#cmpApply").title = "Comparison is read-only. Generate the script and apply it manually.";
}

export function renderCompare() {
  setCompareType("source", state.compareSourceType);
  setCompareType("target", state.compareTargetType);
  renderCompareMetrics();
  renderCompareTable();
  renderCompareDetail();
  renderCompareDiff();
  syncCompareToolbar();
}

export function selectCompareRow(id) {
  state.compareActive = id;
  compareDiffExpanded = false;
  delete compareDetailError[id];
  $$("#compareBody tr").forEach(function (row) {
    row.classList.toggle("is-current", row.getAttribute("data-id") === id);
  });
  renderCompareDetail();
  renderCompareDiff();
}

function validateCompare() {
  if (!state.compare) return;
  var changes = compareItems().filter(function (item) {
    return item.status !== "same";
  });
  state.compareValidated = true;
  addLog(
    "Validation complete" + ": " + fmtInt(changes.length) + " " + "changes ready" + ".",
    "ok"
  );
  toast("Validation complete" + " · " + fmtInt(changes.length));
  syncCompareToolbar();
}

function exportCompare() {
  if (!state.compare || !apiReady()) return;
  api().post("/api/compare/export", {}).then(function (data) {
    toast("CSV: " + data.path);
    api().post("/api/files/open", { path: data.path, mode: "open" }).catch(function () {});
  }).catch(reportError);
}

function generateCompareScript() {
  if (!state.compare || !apiReady()) return;
  api().post("/api/compare/script", {}).then(function (data) {
    toast("Script: " + data.path);
    api().post("/api/files/open", { path: data.path, mode: "open" }).catch(function () {});
  }).catch(reportError);
}

function openOptionsDialog() {
  syncOptionControls();
  var dialog = $("#compareOptionsDialog");
  if (dialog && !dialog.open) dialog.showModal();
}

function closeOptionsDialog() {
  readOptionControls();
  var dialog = $("#compareOptionsDialog");
  if (dialog && dialog.open) dialog.close();
  renderCompare();
}

function bindDiffScroll(first, second) {
  function sync(source, target) {
    source.addEventListener("scroll", function () {
      if (diffScrollLock) return;
      diffScrollLock = true;
      target.scrollTop = source.scrollTop;
      window.requestAnimationFrame(function () {
        diffScrollLock = false;
      });
    }, { passive: true });
  }
  sync(first, second);
  sync(second, first);
}

export function initCompareEvents() {
  if (!state.compareOptions) loadOptions();
  syncOptionControls();
  bindDiffScroll($("#cmpDiffSource"), $("#cmpDiffTarget"));

  $$("[data-cmp-side] [data-cmp-type]").forEach(function (button) {
    button.addEventListener("click", function () {
      var side = button.closest("[data-cmp-side]").getAttribute("data-cmp-side");
      setCompareType(side, button.getAttribute("data-cmp-type"));
    });
  });
  ["source", "target"].forEach(function (side) {
    var prefix = sidePrefix(side);
    var workspace = $("#" + prefix + "Workspace");
    if (workspace) {
      workspace.addEventListener("change", function () {
        loadCompareDatasets(side);
      });
    }
    var modelReload = $("#" + prefix + "ModelReload");
    if (modelReload) {
      modelReload.addEventListener("click", function () {
        refreshCompareModels(side, modelReload);
      });
    }
    syncCompareModelReload(side);
  });
  ["source", "target"].forEach(function (side) {
    var prefix = sidePrefix(side);
    ["WorkspaceReload", "DesktopReload"].forEach(function (suffix) {
      var button = $("#" + prefix + suffix);
      if (!button) return;
      button.addEventListener("click", function () {
        refreshCompareState(button);
      });
    });
  });
  $("#runCompare").addEventListener("click", runCompare);
  $("#cmpFromEmpty").addEventListener("click", runCompare);
  $("#compareOptions").addEventListener("click", openOptionsDialog);
  $("#closeCompareOptions").addEventListener("click", closeOptionsDialog);
  $("#doneCompareOptions").addEventListener("click", closeOptionsDialog);
  $("#resetCompareOptions").addEventListener("click", function () {
    state.compareOptions = Object.assign({}, DEFAULT_OPTIONS);
    syncOptionControls();
    saveOptions();
    toast("Comparison options reset");
  });
  $("#compareOptionsDialog").addEventListener("click", function (event) {
    if (event.target === event.currentTarget) closeOptionsDialog();
  });
  $("#cmpSwap").addEventListener("click", function () {
    var sourceWorkspace = getSelectValue("cmpSourceWorkspace");
    var sourceModel = getSelectValue("cmpSourceModel");
    var sourceDesktop = getSelectValue("cmpSourceDesktop");
    var sourceType = state.compareSourceType;
    setSelectValue("cmpSourceWorkspace", getSelectValue("cmpTargetWorkspace"));
    setSelectValue("cmpTargetWorkspace", sourceWorkspace);
    setSelectValue("cmpSourceModel", getSelectValue("cmpTargetModel"));
    setSelectValue("cmpTargetModel", sourceModel);
    setSelectValue("cmpSourceDesktop", getSelectValue("cmpTargetDesktop"));
    setSelectValue("cmpTargetDesktop", sourceDesktop);
    setCompareType("source", state.compareTargetType);
    setCompareType("target", sourceType);
    loadCompareDatasets("source");
    loadCompareDatasets("target");
    syncCompareModelReload("source");
    syncCompareModelReload("target");
    toast("Source and target swapped");
  });
  $("#cmpSearch").addEventListener("input", function () {
    window.clearTimeout(compareSearchTimer);
    compareSearchTimer = window.setTimeout(renderCompareTable, 120);
  });
  $("#cmpStatusFilter").addEventListener("change", renderCompareTable);
  $("#cmpTypeFilter").addEventListener("change", renderCompareTable);
  $("#cmpDiffPanel").addEventListener("click", function (event) {
    var button = event.target.closest("[data-compare-diff-more]");
    if (!button) return;
    compareDiffExpanded = true;
    renderCompareDiff();
  });
  $("#cmpOnlyDiff").addEventListener("change", function (event) {
    state.compareOnlyDiff = event.target.checked;
    renderCompareTable();
  });
  $("#compareBody").addEventListener("click", function (event) {
    var toggle = event.target.closest("[data-compare-toggle]");
    if (toggle) {
      var id = toggle.getAttribute("data-compare-toggle");
      state.compareOpen[id] = !state.compareOpen[id];
      renderCompareTable();
      return;
    }
    var row = event.target.closest("tr[data-id]");
    if (row) selectCompareRow(row.getAttribute("data-id"));
  });
  $("#compareBody").addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    var row = event.target.closest("tr[data-id]");
    if (!row) return;
    event.preventDefault();
    selectCompareRow(row.getAttribute("data-id"));
  });
  $("#cmpValidate").addEventListener("click", validateCompare);
  $("#cmpExport").addEventListener("click", exportCompare);
  $("#cmpScript").addEventListener("click", generateCompareScript);
  $("#cmpApply").addEventListener("click", function () {
    toast("Comparison is read-only. Generate the script and apply it manually.");
  });
}
