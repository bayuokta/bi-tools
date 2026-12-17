// Halaman Table sources: peta tabel Power BI ke tabel sumber M untuk banyak model.

import { $, escapeHtml } from "../core/dom.js";
import { fmtInt, localDateTime } from "../core/format.js";
import { icon } from "../core/icons.js";
import { state } from "../core/state.js";
import { api, apiReady } from "../core/api.js";
import { toast } from "../core/ui.js";
import { reportError, startJob } from "../core/jobs.js";

var COLUMNS = [
  { key: "workspace", label: "Workspace", cls: "ws" },
  { key: "model", label: "Semantic model", cls: "model" },
  { key: "pbi_table", label: "Power BI table", cls: "table" },
  { key: "source_table", label: "Source table", cls: "source" },
  { key: "connector", label: "Connector", cls: "conn" },
  { key: "mode", label: "Mode", cls: "mode" },
  { key: "warnings", label: "Warnings", cls: "warn" }
];
var CONNECTOR_ORDER = ["inline", "bigquery", "dataflow", "calculated"];

var viewState = {
  sortKey: "pbi_table",
  sortDir: "asc"
};

function emptyDraft() {
  return {
    workspaces: {},
    datasets: {},
    allDatasets: false,
    wsQuery: "",
    modelQuery: ""
  };
}

var picker = {
  bound: false,
  loaded: false,
  loading: false,
  allDatasets: false,
  workspaces: [],
  workspaceSelected: {},
  datasetSelected: {},
  datasetInfo: {},
  datasetsByWorkspace: {},
  datasetLoading: {},
  draft: emptyDraft(),
  builtScope: "",
  building: false
};

function copyTruthy(map) {
  var copy = {};
  Object.keys(map || {}).forEach(function (key) {
    if (map[key]) copy[key] = true;
  });
  return copy;
}

function datasetKey(workspaceId, datasetId) {
  return String(workspaceId || "") + "|" + String(datasetId || "");
}

function selectedWorkspaceIds() {
  return Object.keys(picker.workspaceSelected).filter(function (id) {
    return picker.workspaceSelected[id];
  });
}

function selectedDatasetKeys() {
  return Object.keys(picker.datasetSelected).filter(function (key) {
    return picker.datasetSelected[key] && picker.datasetInfo[key];
  });
}

function draftWorkspaceIds() {
  if (!picker.draft) return [];
  return Object.keys(picker.draft.workspaces).filter(function (id) {
    return picker.draft.workspaces[id];
  });
}

function draftDatasetKeys() {
  if (!picker.draft) return [];
  return Object.keys(picker.draft.datasets).filter(function (key) {
    return picker.draft.datasets[key] && picker.datasetInfo[key];
  });
}

function workspaceById(id) {
  return picker.workspaces.filter(function (item) {
    return item.id === id;
  })[0] || null;
}

function matches(text, query) {
  return !query || String(text || "").toLowerCase().indexOf(query) >= 0;
}

function countLabel(count, singular) {
  return fmtInt(count) + " " + singular + (count === 1 ? "" : "s");
}

function tableLabel(count) {
  return countLabel(count, "table");
}

function modelLabel(count) {
  return fmtInt(count) + " semantic model" + (count === 1 ? "" : "s");
}

function pruneSelections() {
  if (!picker.draft) picker.draft = emptyDraft();
  var valid = {};
  picker.workspaces.forEach(function (item) {
    valid[item.id] = true;
  });
  [picker.workspaceSelected, picker.draft.workspaces].forEach(function (map) {
    Object.keys(map).forEach(function (id) {
      if (!valid[id]) delete map[id];
    });
  });
  Object.keys(picker.datasetInfo).forEach(function (key) {
    var info = picker.datasetInfo[key];
    if (!info || !valid[info.workspace_id]) {
      delete picker.datasetInfo[key];
      if (info && info.workspace_id) {
        delete picker.datasetsByWorkspace[info.workspace_id];
      }
    }
  });
  [picker.datasetSelected, picker.draft.datasets].forEach(function (map) {
    Object.keys(map).forEach(function (key) {
      if (!picker.datasetInfo[key]) delete map[key];
    });
  });
}

function scopeSignature() {
  var workspaceIds = selectedWorkspaceIds().slice().sort();
  if (picker.allDatasets) return "all|" + workspaceIds.join(",");
  return "models|" + selectedDatasetKeys().slice().sort().join(",");
}

function isResultStale() {
  return Boolean(
    state.tableSources && picker.builtScope &&
    picker.builtScope !== scopeSignature()
  );
}

function canBuild() {
  if (!selectedWorkspaceIds().length) return false;
  if (picker.allDatasets) return true;
  return selectedDatasetKeys().length > 0;
}

function hasExportableRows() {
  return Boolean(
    !picker.building && state.tableSources &&
    !isResultStale() && (state.tableSources.rows || []).length
  );
}

function updateScopeText() {
  var el = $("#srcScopeValue");
  if (!el) return;
  var workspaceIds = selectedWorkspaceIds();
  var text;
  if (!workspaceIds.length) {
    text = "Choose workspaces and semantic models";
  } else if (picker.allDatasets) {
    if (workspaceIds.length === 1) {
      var oneWorkspace = workspaceById(workspaceIds[0]);
      text = ((oneWorkspace && oneWorkspace.name) || "1 workspace") +
        " / all semantic models";
    } else {
      text = fmtInt(workspaceIds.length) + " workspaces / all semantic models";
    }
  } else {
    var keys = selectedDatasetKeys();
    if (!keys.length) {
      text = "Choose semantic models";
    } else if (keys.length === 1) {
      var info = picker.datasetInfo[keys[0]];
      var workspace = workspaceById(info.workspace_id);
      var workspaceName = info.workspace_name ||
        (workspace && workspace.name) || "";
      text = (workspaceName ? workspaceName + " / " : "") +
        (info.dataset_name || "1 semantic model");
    } else {
      var workspaceSet = {};
      keys.forEach(function (key) {
        var item = picker.datasetInfo[key];
        workspaceSet[item.workspace_id] = true;
      });
      var workspaceCount = Object.keys(workspaceSet).length;
      text = modelLabel(keys.length) + " \u00b7 " +
        countLabel(workspaceCount, "workspace");
    }
  }
  el.textContent = text;
  el.title = text;
}

function updateControls() {
  updateScopeText();
  var busy = Boolean(picker.building);
  var buildButton = $("#srcBuildBtn");
  if (buildButton) {
    buildButton.disabled = busy || !canBuild();
    buildButton.classList.toggle("is-busy", busy);
  }
  var buildLabel = $("#srcBuildLabel");
  if (buildLabel) {
    buildLabel.textContent = busy ? "Building mapping..." : "Build mapping";
  }
  var progress = $("#srcProgress");
  if (progress) progress.hidden = !busy;
  var scopeButton = $("#srcScopeBtn");
  if (scopeButton) scopeButton.disabled = busy;
  var panel = $("#srcPanel");
  if (panel) panel.setAttribute("aria-busy", busy ? "true" : "false");
  var exportButton = $("#srcExportBtn");
  if (exportButton) exportButton.disabled = busy || !hasExportableRows();
}

function renderWorkspaceList() {
  var box = $("#srcWsList");
  if (!box) return;
  if (picker.loading && !picker.workspaces.length) {
    box.innerHTML = '<div class="src-picker-empty">Loading workspaces...</div>';
    return;
  }
  var draft = picker.draft || emptyDraft();
  var query = String(draft.wsQuery || "").trim().toLowerCase();
  var items = picker.workspaces.filter(function (item) {
    return matches(item.label || item.name, query) ||
      matches(item.name, query);
  });
  if (!items.length) {
    box.innerHTML = '<div class="src-picker-empty">' +
      (picker.workspaces.length ? "No workspaces match." : "No workspaces available.") +
      "</div>";
    return;
  }
  box.innerHTML = items.map(function (item) {
    var checked = Boolean(draft.workspaces[item.id]);
    var datasetCount = null;
    if (picker.datasetsByWorkspace[item.id]) {
      datasetCount = picker.datasetsByWorkspace[item.id].length;
    }
    var sub = "";
    if (picker.datasetLoading[item.id]) {
      sub = '<span class="src-check-sub">Loading models...</span>';
    } else if (datasetCount !== null) {
      sub = '<span class="src-check-sub">' + modelLabel(datasetCount) + "</span>";
    }
    return '<label class="src-check' + (checked ? " is-checked" : "") + '">' +
      '<input type="checkbox" data-src-ws="' + escapeHtml(item.id) + '"' +
      (checked ? " checked" : "") + ">" +
      '<span class="src-check-box" aria-hidden="true">' +
      icon("check", "od-icon", 2.2) + "</span>" +
      '<span class="src-check-copy">' +
      '<span class="src-check-name">' +
      escapeHtml(item.label || item.name) + "</span>" + sub + "</span></label>";
  }).join("");
}

function modelRowCount(workspace, modelName) {
  if (!state.tableSources || isResultStale()) return null;
  var rows = state.tableSources.rows || [];
  var count = 0;
  var matched = false;
  rows.forEach(function (row) {
    if (row.workspace === workspace.name &&
        row.semantic_model === modelName) {
      count += 1;
      matched = true;
    }
  });
  return matched ? count : null;
}

function renderModelList() {
  var box = $("#srcModelList");
  if (!box) return;
  var draft = picker.draft || emptyDraft();
  var query = String(draft.modelQuery || "").trim().toLowerCase();
  var selected = picker.workspaces.filter(function (item) {
    return draft.workspaces[item.id];
  });
  if (!selected.length) {
    box.innerHTML = '<div class="src-picker-empty">' +
      "Choose a workspace to list semantic models.</div>";
    return;
  }
  var groups = [];
  selected.forEach(function (workspace) {
    var workspaceName = workspace.name || workspace.id;
    if (picker.datasetLoading[workspace.id]) {
      groups.push('<div class="src-picker-group">' +
        '<div class="src-picker-group-title">' +
        escapeHtml(workspaceName) + "</div>" +
        '<div class="src-picker-empty">Loading semantic models...</div></div>');
      return;
    }
    var items = picker.datasetsByWorkspace[workspace.id] || [];
    var visible = items.filter(function (item) {
      return matches(item.name, query);
    });
    if (!visible.length) {
      if (!query) {
        groups.push('<div class="src-picker-group">' +
          '<div class="src-picker-group-title">' +
          escapeHtml(workspaceName) + "</div>" +
          '<div class="src-picker-empty">No semantic models in this workspace.</div></div>');
      }
      return;
    }
    var rows = visible.map(function (item) {
      var key = datasetKey(workspace.id, item.id);
      var checked = draft.allDatasets || Boolean(draft.datasets[key]);
      var disabled = draft.allDatasets;
      var rowCount = modelRowCount(workspace, item.name);
      var sub = rowCount === null ? "" :
        '<span class="src-check-sub' + (rowCount ? "" : " is-empty") + '">' +
        tableLabel(rowCount) + "</span>";
      return '<label class="src-check' + (checked ? " is-checked" : "") + '">' +
        '<input type="checkbox" data-src-model="' + escapeHtml(key) + '"' +
        (checked ? " checked" : "") + (disabled ? " disabled" : "") + ">" +
        '<span class="src-check-box" aria-hidden="true">' +
        icon("check", "od-icon", 2.2) + "</span>" +
        '<span class="src-check-copy"><span class="src-check-name">' +
        escapeHtml(item.name) + "</span></span>" + sub + "</label>";
    }).join("");
    groups.push('<div class="src-picker-group">' +
      '<div class="src-picker-group-title">' +
      escapeHtml(workspaceName) + "</div>" + rows + "</div>");
  });
  if (!groups.length) {
    box.innerHTML = '<div class="src-picker-empty">' +
      (query ? "No semantic models match." : "No semantic models available.") +
      "</div>";
    return;
  }
  box.innerHTML = groups.join("");
}

function updatePickerState() {
  var draft = picker.draft || emptyDraft();
  var workspaceCount = draftWorkspaceIds().length;
  var datasetCount = draftDatasetKeys().length;
  var allInput = $("#srcAllModels");
  if (allInput) allInput.checked = Boolean(draft.allDatasets);
  var allLabel = $("#srcAllModelsLabel");
  if (allLabel) allLabel.classList.toggle("is-checked", Boolean(draft.allDatasets));

  var wsCount = $("#srcWsCount");
  if (wsCount) {
    wsCount.textContent = picker.loading && !picker.workspaces.length
      ? "Loading..."
      : fmtInt(workspaceCount) + " selected";
  }
  var modelCount = $("#srcModelCount");
  if (modelCount) {
    modelCount.textContent = draft.allDatasets
      ? "All models"
      : fmtInt(datasetCount) + " selected";
  }
  var summary = $("#srcPickerSummary");
  if (summary) {
    if (picker.loading && !picker.workspaces.length) {
      summary.textContent = "Loading workspaces...";
    } else if (!workspaceCount && !draft.allDatasets && !datasetCount) {
      summary.textContent = "No scope selected";
    } else if (draft.allDatasets) {
      summary.textContent = countLabel(workspaceCount, "workspace") +
        " \u00b7 all semantic models";
    } else if (!datasetCount) {
      summary.textContent = countLabel(workspaceCount, "workspace") +
        " \u00b7 no semantic models selected";
    } else {
      summary.textContent = modelLabel(datasetCount) + " selected \u00b7 " +
        countLabel(workspaceCount, "workspace");
    }
  }
  var note = $("#srcPickerNote");
  if (note) {
    note.textContent = draft.allDatasets
      ? "Every semantic model in the selected workspaces will be mapped (up to 100 models per run)."
      : "Choose at least one semantic model, or enable all semantic models for the selected workspaces.";
  }
  var apply = $("#srcPickerApply");
  if (apply) {
    apply.disabled = draft.allDatasets
      ? !workspaceCount
      : !datasetCount;
  }
  var clear = $("#srcPickerClear");
  if (clear) {
    clear.disabled = !workspaceCount && !datasetCount && !draft.allDatasets;
  }
}

function renderPicker() {
  if (!picker.draft) picker.draft = emptyDraft();
  renderWorkspaceList();
  renderModelList();
  updatePickerState();
}

function focusPickerCheckbox(selector) {
  var dialog = $("#srcPickerDialog");
  if (!dialog) return;
  var target = dialog.querySelector(selector);
  if (target) target.focus();
}

function ensureDatasets(workspaceId) {
  if (!workspaceId || !apiReady()) return;
  if (picker.datasetsByWorkspace[workspaceId] ||
      picker.datasetLoading[workspaceId]) return;
  picker.datasetLoading[workspaceId] = true;
  renderPicker();
  api().get(
    "/api/table-sources/workspaces/" +
    encodeURIComponent(workspaceId) + "/datasets"
  ).then(function (data) {
    picker.datasetLoading[workspaceId] = false;
    picker.datasetsByWorkspace[workspaceId] = data.datasets || [];
    var workspace = data.workspace || {};
    var fallback = workspaceById(workspaceId) || {};
    (data.datasets || []).forEach(function (item) {
      picker.datasetInfo[datasetKey(workspaceId, item.id)] = {
        workspace_id: workspaceId,
        workspace_name: workspace.name || fallback.name || "",
        dataset_id: item.id,
        dataset_name: item.name
      };
    });
    renderPicker();
  }).catch(function (error) {
    picker.datasetLoading[workspaceId] = false;
    renderPicker();
    reportError(error);
  });
}

function ensureDraftDatasets() {
  draftWorkspaceIds().forEach(ensureDatasets);
}

function openPicker() {
  if (!apiReady() || picker.building) return;
  var dialog = $("#srcPickerDialog");
  if (!dialog) return;
  picker.draft = {
    workspaces: copyTruthy(picker.workspaceSelected),
    datasets: copyTruthy(picker.datasetSelected),
    allDatasets: Boolean(picker.allDatasets),
    wsQuery: "",
    modelQuery: ""
  };
  var wsFilter = $("#srcWsFilter");
  if (wsFilter) wsFilter.value = "";
  var modelFilter = $("#srcModelFilter");
  if (modelFilter) modelFilter.value = "";
  renderPicker();
  if (!dialog.open) {
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }
  var scopeButton = $("#srcScopeBtn");
  if (scopeButton) scopeButton.setAttribute("aria-expanded", "true");
  if (!picker.loaded && !picker.loading) {
    picker.loading = true;
    renderPicker();
    api().get("/api/table-sources/state").then(function (data) {
      picker.loading = false;
      picker.loaded = true;
      picker.workspaces = data.workspaces || [];
      pruneSelections();
      renderPicker();
      ensureDraftDatasets();
      renderSources();
    }).catch(function (error) {
      picker.loading = false;
      renderPicker();
      reportError(error);
    });
  } else {
    ensureDraftDatasets();
  }
}

function closePicker() {
  var dialog = $("#srcPickerDialog");
  if (dialog) {
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    else dialog.removeAttribute("open");
  }
  var scopeButton = $("#srcScopeBtn");
  if (scopeButton) scopeButton.setAttribute("aria-expanded", "false");
}

function applyPicker() {
  var draft = picker.draft || emptyDraft();
  var workspaceIds = draftWorkspaceIds();
  var keys = draftDatasetKeys();
  if (draft.allDatasets) {
    if (!workspaceIds.length) {
      toast("Choose at least one workspace");
      return;
    }
  } else if (!keys.length) {
    toast("Choose at least one semantic model");
    return;
  }
  var workspaceMap = {};
  workspaceIds.forEach(function (id) {
    workspaceMap[id] = true;
  });
  var datasetMap = {};
  keys.forEach(function (key) {
    var info = picker.datasetInfo[key];
    if (info && workspaceMap[info.workspace_id]) datasetMap[key] = true;
  });
  picker.workspaceSelected = workspaceMap;
  picker.datasetSelected = datasetMap;
  picker.allDatasets = Boolean(draft.allDatasets);
  closePicker();
  var search = $("#srcSearch");
  if (search) search.value = "";
  renderSources();
  toast("Mapping scope updated");
}

function clearPicker() {
  if (!picker.draft) picker.draft = emptyDraft();
  picker.draft.workspaces = {};
  picker.draft.datasets = {};
  picker.draft.allDatasets = false;
  renderPicker();
  var first = $("#srcWsList input");
  if (first) first.focus();
}

function onPickerChange(event) {
  var target = event.target;
  if (!target || !target.dataset) return;
  var draft = picker.draft || emptyDraft();
  if (target.id === "srcAllModels") {
    draft.allDatasets = Boolean(target.checked);
    renderPicker();
    return;
  }
  if (target.dataset.srcWs) {
    var workspaceId = target.dataset.srcWs;
    if (target.checked) {
      draft.workspaces[workspaceId] = true;
      ensureDatasets(workspaceId);
    } else {
      delete draft.workspaces[workspaceId];
      Object.keys(draft.datasets).forEach(function (key) {
        var info = picker.datasetInfo[key];
        if (info && info.workspace_id === workspaceId) {
          delete draft.datasets[key];
        }
      });
    }
    renderPicker();
    focusPickerCheckbox(
      '#srcPickerDialog [data-src-ws="' + workspaceId + '"]'
    );
    return;
  }
  if (target.dataset.srcModel) {
    var key = target.dataset.srcModel;
    if (target.checked) draft.datasets[key] = true;
    else delete draft.datasets[key];
    renderPicker();
    focusPickerCheckbox(
      '#srcPickerDialog [data-src-model="' + key + '"]'
    );
  }
}

function onPickerInput(event) {
  var target = event.target;
  if (!target) return;
  var draft = picker.draft || emptyDraft();
  if (target.id === "srcWsFilter") {
    draft.wsQuery = target.value;
    renderPicker();
  } else if (target.id === "srcModelFilter") {
    draft.modelQuery = target.value;
    renderPicker();
  }
}

function onPickerClick(event) {
  var target = event.target;
  var dialog = $("#srcPickerDialog");
  if (target === dialog) {
    closePicker();
    return;
  }
  if (!target || !target.closest) return;
  if (target.closest("#srcPickerClose") || target.closest("#srcPickerCancel")) {
    closePicker();
    return;
  }
  if (target.closest("#srcPickerApply")) {
    applyPicker();
    return;
  }
  if (target.closest("#srcPickerClear")) {
    clearPicker();
  }
}

function rowView(row) {
  return {
    workspace: String(row.workspace || "-"),
    model: String(row.semantic_model || "-"),
    pbi_table: String(row.power_bi_table || "-"),
    source_table: String(row.source_table || ""),
    connector: String(row.connector || ""),
    mode: String(row.mode || ""),
    warnings: String(row.warnings || row.warning || "")
  };
}

function connectorClass(name) {
  var key = String(name || "").toLowerCase();
  if (key === "bigquery") return "is-bigquery";
  if (key === "dataflow") return "is-dataflow";
  if (key === "calculated") return "is-calculated";
  return "is-inline";
}

function compareRows(a, b) {
  var key = viewState.sortKey;
  var av = String(a[key] || "").trim();
  var bv = String(b[key] || "").trim();
  if (key === "source_table") {
    if (!av && bv) return 1;
    if (av && !bv) return -1;
  }
  var cmp = av.localeCompare(bv, "en", {
    numeric: true,
    sensitivity: "base"
  });
  if (cmp === 0) {
    cmp = String(a.pbi_table).localeCompare(String(b.pbi_table), "en", {
      numeric: true,
      sensitivity: "base"
    });
  }
  if (cmp === 0) {
    cmp = String(a.model).localeCompare(String(b.model), "en", {
      numeric: true,
      sensitivity: "base"
    });
  }
  if (cmp === 0) {
    cmp = String(a.workspace).localeCompare(String(b.workspace), "en", {
      numeric: true,
      sensitivity: "base"
    });
  }
  if (cmp === 0) {
    cmp = String(a.source_table).localeCompare(String(b.source_table), "en", {
      numeric: true,
      sensitivity: "base"
    });
  }
  return viewState.sortDir === "desc" ? -cmp : cmp;
}

function renderHead() {
  var head = $("#srcTableHead");
  if (!head) return;
  head.innerHTML = "<tr>" + COLUMNS.map(function (col) {
    var active = viewState.sortKey === col.key;
    var ariaSort = active
      ? (viewState.sortDir === "asc" ? "ascending" : "descending")
      : "none";
    var sortIcon;
    if (!active) {
      sortIcon = icon("chevrons-up-down", "od-icon src-sort-icon", 1.6);
    } else if (viewState.sortDir === "asc") {
      sortIcon = icon("chevron-up", "od-icon src-sort-icon", 2);
    } else {
      sortIcon = icon("chevron-down", "od-icon src-sort-icon", 2);
    }
    return '<th scope="col" class="src-th src-th--' + col.cls +
      '" aria-sort="' + ariaSort + '">' +
      '<button class="src-sort-btn' + (active ? " is-active" : "") +
      '" type="button" data-src-sort="' + col.key +
      '" title="Sort by ' + escapeHtml(col.label) + '">' +
      "<span>" + escapeHtml(col.label) + "</span>" + sortIcon +
      "</button></th>";
  }).join("") + "</tr>";
}

function renderRow(row) {
  var connector = row.connector.trim();
  var connectorMarkup = connector
    ? '<span class="src-conn ' + connectorClass(connector) +
      '"><span class="src-conn-dot" aria-hidden="true"></span>' +
      escapeHtml(connector) + "</span>"
    : '<span class="src-dash" title="No connector">-</span>';
  var sourceTable = row.source_table.trim();
  var sourceMarkup = sourceTable
    ? '<code class="src-source-code" title="' + escapeHtml(sourceTable) +
      '">' + escapeHtml(sourceTable) + "</code>"
    : '<span class="src-dash" title="No source table">-</span>';
  var warning = row.warnings.trim();
  var warningMarkup = warning
    ? '<span class="src-warning" title="' + escapeHtml(warning) + '">' +
      icon("triangle-alert", "od-icon", 1.8) + "<span>" +
      escapeHtml(warning) + "</span></span>"
    : '<span class="src-dash" title="No warnings">-</span>';
  var mode = row.mode.trim();
  var modeMarkup = mode
    ? '<span class="src-mode">' + escapeHtml(mode) + "</span>"
    : '<span class="src-dash" title="No storage mode">-</span>';
  return "<tr>" +
    '<td class="src-td src-td--ws" title="' + escapeHtml(row.workspace) +
    '"><span class="src-ws">' + escapeHtml(row.workspace) + "</span></td>" +
    '<td class="src-td src-td--model" title="' + escapeHtml(row.model) +
    '"><span class="src-model">' + escapeHtml(row.model) + "</span></td>" +
    '<td class="src-td src-td--table"><span class="src-pbi">' +
    '<span class="src-table-glyph" aria-hidden="true">' +
    icon("table", "od-icon", 1.6) + "</span>" +
    '<span class="src-pbi-name" title="' + escapeHtml(row.pbi_table) + '">' +
    escapeHtml(row.pbi_table) + "</span></span></td>" +
    '<td class="src-td src-td--source" title="' +
    escapeHtml(sourceTable || "No source table") + '">' + sourceMarkup + "</td>" +
    '<td class="src-td src-td--conn">' + connectorMarkup + "</td>" +
    '<td class="src-td src-td--mode">' + modeMarkup + "</td>" +
    '<td class="src-td src-td--warn">' + warningMarkup + "</td>" +
    "</tr>";
}

function emptyRowHtml(kind, failures) {
  var iconMarkup;
  var title;
  var text;
  var action = "";
  if (kind === "stale") {
    iconMarkup = icon("refresh-cw", "od-icon", 1.7);
    title = "Mapping needs a rebuild";
    text = "The selected scope changed. Build the mapping again to refresh the table sources.";
    action = '<button class="btn btn-sm" type="button" data-src-action="build">Build mapping</button>';
  } else if (kind === "search") {
    iconMarkup = icon("search", "od-icon", 1.7);
    title = "No matching tables";
    text = "Try another keyword or clear the search to see all tables in this mapping.";
    action = '<button class="btn btn-sm" type="button" data-src-action="clear-search">Clear search</button>';
  } else if (kind === "failed") {
    iconMarkup = icon("triangle-alert", "od-icon", 1.8);
    title = "No tables found";
    var failure = failures && failures[0] ? failures[0] : {};
    text = "Every semantic model failed: " +
      (failure.message || failure.error || "unknown error");
    action = '<button class="btn btn-sm" type="button" data-src-action="open-scope">Change scope</button>';
  } else if (kind === "no-tables") {
    iconMarkup = icon("table-2", "od-icon", 1.6);
    title = "No tables found";
    text = "The selected semantic models returned no tables.";
    action = '<button class="btn btn-sm" type="button" data-src-action="open-scope">Change scope</button>';
  } else {
    iconMarkup = icon("table-2", "od-icon", 1.6);
    title = "No table mapping yet";
    text = "Choose workspaces and semantic models, then build the mapping. Each Power BI table is paired with its M source table.";
    action = '<button class="btn btn-sm" type="button" data-src-action="open-scope">Change scope</button>';
  }
  return '<tr class="src-empty-row"><td colspan="' + COLUMNS.length + '">' +
    '<div class="empty src-empty"><div class="empty-icon" aria-hidden="true">' +
    iconMarkup + "</div>" +
    '<div class="empty-title">' + escapeHtml(title) + "</div>" +
    '<p class="empty-text">' + escapeHtml(text) + "</p>" +
    action + "</div></td></tr>";
}

function clearSearch(focus) {
  var input = $("#srcSearch");
  if (input) {
    input.value = "";
    if (focus) input.focus();
  }
  renderSources();
}

function renderSources() {
  var panel = $("#srcPanel");
  if (!panel) return;
  var result = state.tableSources;
  var stale = isResultStale();
  var rawRows = !stale && result && Array.isArray(result.rows)
    ? result.rows
    : [];
  var total = rawRows.length;
  var failures = result && Array.isArray(result.failures)
    ? result.failures
    : [];
  var query = String(($("#srcSearch") || {}).value || "")
    .trim().toLowerCase();
  var views = rawRows.map(rowView);
  var filtered = views.filter(function (row) {
    if (!query) return true;
    return [row.workspace, row.model, row.pbi_table, row.source_table,
      row.connector, row.mode, row.warnings]
      .join(" ").toLowerCase().indexOf(query) >= 0;
  });
  filtered.sort(compareRows);

  renderHead();
  var body = $("#srcTableBody");
  var clearEl = $("#srcSearchClear");
  if (clearEl) clearEl.hidden = !query;
  var countEl = $("#srcCount");
  if (countEl) {
    if (stale) countEl.textContent = "Scope changed";
    else if (!result || total === 0) countEl.textContent = "0 tables";
    else if (filtered.length === total) countEl.textContent = tableLabel(total);
    else countEl.textContent = fmtInt(filtered.length) + " of " + tableLabel(total);
  }

  var emptyKind = "";
  if (stale) emptyKind = "stale";
  else if (!result) emptyKind = "none";
  else if (total === 0) emptyKind = failures.length ? "failed" : "no-tables";
  else if (!filtered.length) emptyKind = "search";
  if (body) {
    body.innerHTML = emptyKind
      ? emptyRowHtml(emptyKind, failures)
      : filtered.map(renderRow).join("");
  }

  var connectorCounts = {};
  if (!stale && result) {
    views.forEach(function (row) {
      var key = row.connector.trim() || "other";
      connectorCounts[key] = (connectorCounts[key] || 0) + 1;
    });
  }
  var connectorKeys = CONNECTOR_ORDER.filter(function (key) {
    return connectorCounts[key];
  });
  Object.keys(connectorCounts).forEach(function (key) {
    if (connectorKeys.indexOf(key) === -1) connectorKeys.push(key);
  });
  var connEl = $("#srcConnSummary");
  if (connEl) {
    connEl.innerHTML = connectorKeys.map(function (key) {
      return '<span class="src-legend-item"><span class="src-conn-dot ' +
        connectorClass(key) + '" aria-hidden="true"></span>' +
        escapeHtml(key) + " <b>" + fmtInt(connectorCounts[key]) + "</b></span>";
    }).join("");
  }

  var summaryEl = $("#srcSummary");
  if (summaryEl) {
    if (picker.building) {
      summaryEl.textContent = "Building table source mapping...";
    } else if (stale) {
      summaryEl.textContent = "Scope changed \u00b7 rebuild mapping to refresh";
    } else if (!result) {
      summaryEl.textContent = "Choose workspaces and semantic models, then build the mapping.";
    } else {
      var bits = [tableLabel(total)];
      var targetCount = Number(result.targets || 0);
      if (!targetCount) {
        var models = {};
        views.forEach(function (row) { models[row.model] = true; });
        targetCount = Object.keys(models).length;
      }
      bits.push(modelLabel(targetCount));
      bits.push(countLabel(connectorKeys.length, "connector"));
      var warnings = views.filter(function (row) {
        return row.warnings.trim();
      }).length;
      if (warnings) bits.push(countLabel(warnings, "warning"));
      if (failures.length) bits.push(fmtInt(failures.length) + " failed");
      summaryEl.textContent = bits.join(" \u00b7 ");
    }
  }

  var updatedEl = $("#srcUpdated");
  if (updatedEl) {
    var updatedText = "";
    if (stale) updatedText = "Mapping needs a rebuild";
    else if (result) {
      var stamp = localDateTime(result.generated_at);
      updatedText = stamp ? "Mapping built " + stamp : "";
    }
    updatedEl.textContent = updatedText;
    updatedEl.title = updatedText;
  }
  updateControls();
}

function onSort(key) {
  if (viewState.sortKey === key) {
    viewState.sortDir = viewState.sortDir === "asc" ? "desc" : "asc";
  } else {
    viewState.sortKey = key;
    viewState.sortDir = "asc";
  }
  renderSources();
  var button = $('#srcTableHead [data-src-sort="' + key + '"]');
  if (button) button.focus();
}

function onViewClick(event) {
  var target = event.target;
  if (!target || !target.closest) return;
  var sortButton = target.closest("[data-src-sort]");
  if (sortButton) {
    onSort(sortButton.getAttribute("data-src-sort"));
    return;
  }
  if (target.closest("#srcScopeBtn")) {
    openPicker();
    return;
  }
  if (target.closest("#srcBuildBtn")) {
    runMapping();
    return;
  }
  if (target.closest("#srcExportBtn")) {
    tableSourcesExport();
    return;
  }
  if (target.closest("#srcSearchClear")) {
    clearSearch(true);
    return;
  }
  var action = target.closest("[data-src-action]");
  if (action) {
    var kind = action.getAttribute("data-src-action");
    if (kind === "open-scope") openPicker();
    else if (kind === "clear-search") clearSearch(true);
    else if (kind === "build") runMapping();
  }
}

function onViewInput(event) {
  var target = event.target;
  if (target && target.id === "srcSearch") renderSources();
}

export function tableSourcesInit() {
  if (picker.bound) return;
  var dialog = $("#srcPickerDialog");
  var view = $("#view-table-sources");
  if (!dialog || !view) return;
  picker.bound = true;
  state.tableSourcesLoaded = true;
  view.addEventListener("click", onViewClick);
  view.addEventListener("input", onViewInput);
  dialog.addEventListener("click", onPickerClick);
  dialog.addEventListener("change", onPickerChange);
  dialog.addEventListener("input", onPickerInput);
  dialog.addEventListener("close", function () {
    var scopeButton = $("#srcScopeBtn");
    if (scopeButton) scopeButton.setAttribute("aria-expanded", "false");
  });
  renderSources();
}

function runMapping() {
  if (!apiReady()) return;
  if (picker.building) return;
  var workspaceIds = selectedWorkspaceIds();
  if (!workspaceIds.length) {
    toast("Choose at least one workspace");
    return;
  }
  var body;
  if (picker.allDatasets) {
    body = {
      all_datasets: true,
      workspaces: workspaceIds.map(function (id) {
        var item = workspaceById(id) || {};
        return { id: id, name: item.name || "" };
      })
    };
  } else {
    var targets = selectedDatasetKeys().map(function (key) {
      return picker.datasetInfo[key];
    });
    if (!targets.length) {
      toast("Choose at least one semantic model");
      return;
    }
    body = { targets: targets };
  }
  var builtScope = scopeSignature();
  picker.building = true;
  renderSources();
  startJob({
    kind: "table-sources",
    path: "/api/table-sources/run",
    body: body,
    label: "Table sources",
    button: $("#srcBuildBtn"),
    onBusy: function () {
      picker.building = false;
      renderSources();
      toast("Another job is still running");
    },
    onDone: function (snapshot) {
      picker.building = false;
      state.tableSources = snapshot.result || null;
      picker.builtScope = snapshot.result ? builtScope : "";
      renderSources();
      var result = snapshot.result || {};
      var failures = (result.failures || []).length;
      toast((result.rows || []).length + " tables mapped" +
        (failures ? " \u00b7 " + failures + " failed" : ""));
    },
    onError: function () {
      picker.building = false;
      renderSources();
    }
  });
}

export function tableSourcesRender() {
  renderSources();
}

export function tableSourcesExport() {
  if (!apiReady()) return;
  if (picker.building) return;
  if (!state.tableSources || !(state.tableSources.rows || []).length) {
    toast("Build the table mapping first");
    return;
  }
  if (isResultStale()) {
    toast("Build the mapping for the selected scope first");
    return;
  }
  api().post("/api/table-sources/export", {}).then(function (data) {
    if (!data.path) return;
    toast("Export: " + data.path);
    api().post("/api/files/open", { path: data.path, mode: "open" })
      .catch(function () {});
  }).catch(reportError);
}
