// Tab Table sources: peta tabel Power BI ke tabel sumber M untuk banyak model.

import { $, escapeHtml } from "../core/dom.js";
import { fmtInt, localDateTime } from "../core/format.js";
import { state } from "../core/state.js";
import { api, apiReady } from "../core/api.js";
import { toast } from "../core/ui.js";
import { reportError, startJob } from "../core/jobs.js";
import { analysisExportState, analysisTabCounts } from "./analysis-shared.js";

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
  datasetLoading: {}
};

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

function workspaceById(id) {
  return picker.workspaces.filter(function (item) {
    return item.id === id;
  })[0] || null;
}

function matches(text, query) {
  return !query || String(text || "").toLowerCase().indexOf(query) >= 0;
}

function pruneSelections() {
  var ids = {};
  picker.workspaces.forEach(function (item) { ids[item.id] = true; });
  Object.keys(picker.workspaceSelected).forEach(function (id) {
    if (!ids[id]) delete picker.workspaceSelected[id];
  });
  Object.keys(picker.datasetSelected).forEach(function (key) {
    if (!picker.datasetInfo[key]) delete picker.datasetSelected[key];
  });
}

function updatePickerCounts() {
  var workspaceCount = selectedWorkspaceIds().length;
  var datasetCount = selectedDatasetKeys().length;
  var count = $("#tsPickCount");
  if (count) {
    count.textContent = fmtInt(workspaceCount) + " workspace" +
      (workspaceCount === 1 ? "" : "s") + " \u00b7 " +
      (picker.allDatasets ? "all models" : fmtInt(datasetCount) + " model" +
        (datasetCount === 1 ? "" : "s"));
  }
}

function updateTriggers() {
  var workspaceIds = selectedWorkspaceIds();
  var datasetCount = selectedDatasetKeys().length;
  var workspaceLabel = $("#tsWorkspaceLabel");
  if (workspaceLabel) {
    if (!workspaceIds.length) workspaceLabel.textContent = "Choose workspaces";
    else if (workspaceIds.length === 1) {
      var one = workspaceById(workspaceIds[0]);
      workspaceLabel.textContent = (one && one.name) || "1 workspace";
    } else workspaceLabel.textContent = fmtInt(workspaceIds.length) + " workspaces";
  }
  var datasetLabel = $("#tsDatasetLabel");
  if (datasetLabel) {
    if (picker.allDatasets) datasetLabel.textContent = "All semantic models";
    else if (!datasetCount) datasetLabel.textContent = "Choose semantic models";
    else datasetLabel.textContent = fmtInt(datasetCount) + " model" +
      (datasetCount === 1 ? "" : "s");
  }
  var datasetTrigger = $("#tsDatasetTrigger");
  if (datasetTrigger) datasetTrigger.disabled = !workspaceIds.length;
  var run = $("#tsRun");
  if (run) {
    run.disabled = !workspaceIds.length ||
      (!picker.allDatasets && !datasetCount);
  }
  var summary = $("#tsSummary");
  if (summary && !state.tableSources) {
    if (!workspaceIds.length) {
      summary.textContent =
        "Choose one or more workspaces, then build the mapping.";
    } else {
      summary.textContent = fmtInt(workspaceIds.length) + " workspace" +
        (workspaceIds.length === 1 ? "" : "s") + " selected \u00b7 " +
        (picker.allDatasets
          ? "all semantic models"
          : fmtInt(datasetCount) + " model" + (datasetCount === 1 ? "" : "s") +
            " selected") + ". Build the mapping to read M sources.";
    }
  }
  updatePickerCounts();
}

function renderWorkspaceList() {
  var box = $("#tsWorkspaceList");
  if (!box) return;
  var query = String(($("#tsWorkspaceSearch") || {}).value || "")
    .trim().toLowerCase();
  var items = picker.workspaces.filter(function (item) {
    return matches(item.name, query);
  });
  box.innerHTML = items.map(function (item) {
    return '<label class="combo-option ts-option">' +
      '<input type="checkbox" data-ts-workspace="' + escapeHtml(item.id) + '"' +
      (picker.workspaceSelected[item.id] ? " checked" : "") + ">" +
      '<span class="combo-label">' + escapeHtml(item.label || item.name) +
      "</span></label>";
  }).join("");
  var empty = $("#tsWorkspaceEmpty");
  if (empty) {
    empty.hidden = items.length > 0;
    empty.textContent = picker.loading ? "Loading workspaces." : "No workspaces";
  }
}

function renderDatasetList() {
  var box = $("#tsDatasetList");
  if (!box) return;
  var query = String(($("#tsDatasetSearch") || {}).value || "")
    .trim().toLowerCase();
  var workspaceIds = selectedWorkspaceIds();
  var rows = [];
  workspaceIds.forEach(function (workspaceId) {
    var workspace = workspaceById(workspaceId);
    var items = picker.datasetsByWorkspace[workspaceId] || [];
    if (picker.datasetLoading[workspaceId]) {
      rows.push('<div class="ts-group-head">' +
        escapeHtml((workspace && workspace.name) || workspaceId) +
        ' <span class="helper">loading</span></div>');
      return;
    }
    var visible = items.filter(function (item) {
      return matches(item.name, query);
    });
    if (!visible.length) return;
    rows.push('<div class="ts-group-head">' +
      escapeHtml((workspace && workspace.name) || workspaceId) + "</div>");
    visible.forEach(function (item) {
      var key = datasetKey(workspaceId, item.id);
      rows.push('<label class="combo-option ts-option">' +
        '<input type="checkbox" data-ts-dataset="' + escapeHtml(key) + '"' +
        ((picker.allDatasets || picker.datasetSelected[key]) ? " checked" : "") +
        (picker.allDatasets ? " disabled" : "") + ">" +
        '<span class="combo-label">' + escapeHtml(item.name) + "</span></label>");
    });
  });
  box.innerHTML = rows.join("");
  var empty = $("#tsDatasetEmpty");
  if (empty) {
    var anyLoading = workspaceIds.some(function (id) {
      return picker.datasetLoading[id];
    });
    empty.hidden = rows.length > 0;
    if (!workspaceIds.length) empty.textContent =
      "Select a workspace to list semantic models.";
    else empty.textContent = anyLoading
      ? "Loading semantic models." : "No semantic models";
  }
  var all = $("#tsAllDatasets");
  if (all) all.checked = picker.allDatasets;
}

function ensureDatasets() {
  selectedWorkspaceIds().forEach(function (workspaceId) {
    if (picker.datasetsByWorkspace[workspaceId] ||
        picker.datasetLoading[workspaceId] || !apiReady()) return;
    picker.datasetLoading[workspaceId] = true;
    api().get(
      "/api/analysis/workspaces/" + encodeURIComponent(workspaceId) + "/datasets"
    ).then(function (data) {
      picker.datasetLoading[workspaceId] = false;
      picker.datasetsByWorkspace[workspaceId] = data.datasets || [];
      var workspace = data.workspace || {};
      (data.datasets || []).forEach(function (item) {
        picker.datasetInfo[datasetKey(workspaceId, item.id)] = {
          workspace_id: workspaceId,
          workspace_name: workspace.name || "",
          dataset_id: item.id,
          dataset_name: item.name
        };
      });
      renderDatasetList();
      updateTriggers();
    }).catch(function (error) {
      picker.datasetLoading[workspaceId] = false;
      renderDatasetList();
      updateTriggers();
      reportError(error);
    });
  });
}

export function analysisSourcesInit() {
  if (picker.bound) return;
  var dialog = $("#tsPickDialog");
  if (!dialog) return;
  picker.bound = true;

  function openPicker() {
    if (!apiReady()) return;
    if (!dialog.open) dialog.showModal();
    if (!picker.loaded && !picker.loading) {
      picker.loading = true;
      renderWorkspaceList();
      api().get("/api/analysis/state").then(function (data) {
        picker.loading = false;
        picker.loaded = true;
        picker.workspaces = data.workspaces || [];
        pruneSelections();
        renderWorkspaceList();
        renderDatasetList();
        updateTriggers();
        ensureDatasets();
      }).catch(function (error) {
        picker.loading = false;
        renderWorkspaceList();
        reportError(error);
      });
    } else {
      renderWorkspaceList();
      renderDatasetList();
      updateTriggers();
      ensureDatasets();
    }
  }

  $("#tsWorkspaceTrigger").addEventListener("click", openPicker);
  $("#tsDatasetTrigger").addEventListener("click", openPicker);
  $("#tsRun").addEventListener("click", runMapping);
  $("#tsPickClose").addEventListener("click", function () {
    dialog.close();
  });
  $("#tsPickDone").addEventListener("click", function () {
    dialog.close();
    updateTriggers();
  });
  $("#tsPickClear").addEventListener("click", function () {
    picker.workspaceSelected = {};
    picker.datasetSelected = {};
    picker.allDatasets = false;
    renderWorkspaceList();
    renderDatasetList();
    updateTriggers();
  });
  $("#tsAllDatasets").addEventListener("change", function (event) {
    picker.allDatasets = Boolean(event.target.checked);
    renderDatasetList();
    updateTriggers();
  });
  $("#tsWorkspaceSearch").addEventListener("input", renderWorkspaceList);
  $("#tsDatasetSearch").addEventListener("input", renderDatasetList);
  $("#tsWorkspaceList").addEventListener("change", function (event) {
    var target = event.target;
    if (!target || !target.dataset || !target.dataset.tsWorkspace) return;
    var workspaceId = target.dataset.tsWorkspace;
    var checked = Boolean(target.checked);
    picker.workspaceSelected[workspaceId] = checked;
    if (!checked) {
      Object.keys(picker.datasetSelected).forEach(function (key) {
        if (picker.datasetInfo[key] &&
            picker.datasetInfo[key].workspace_id === workspaceId) {
          delete picker.datasetSelected[key];
        }
      });
    }
    ensureDatasets();
    renderDatasetList();
    updateTriggers();
  });
  $("#tsDatasetList").addEventListener("change", function (event) {
    var target = event.target;
    if (!target || !target.dataset || !target.dataset.tsDataset) return;
    picker.datasetSelected[target.dataset.tsDataset] = Boolean(target.checked);
    updateTriggers();
  });
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) dialog.close();
  });
}

function runMapping() {
  if (!apiReady()) return;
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
  $("#tsSummary").textContent = "Building table source mapping...";
  var button = $("#tsRun");
  startJob({
    kind: "analysis-table-sources",
    path: "/api/analysis/table-sources/run",
    body: body,
    label: "Table sources",
    button: button,
    onDone: function (snapshot) {
      state.tableSources = snapshot.result || null;
      analysisSourcesRender();
      analysisExportState();
      analysisTabCounts();
      var result = snapshot.result || {};
      var failures = (result.failures || []).length;
      toast((result.rows || []).length + " tables mapped" +
        (failures ? " \u00b7 " + failures + " failed" : ""));
    },
    onError: function () {
      renderSources();
    }
  });
}

export function analysisSourcesRender() {
  var panel = $("#tableSourcesPanel");
  if (!panel) return;
  renderSources();
}

function renderSources() {
  var panel = $("#tableSourcesPanel");
  if (!panel) return;
  panel.hidden = false;
  $("#analyzeTableWrap").hidden = true;
  $("#relGraph").hidden = true;
  if ($("#bpSummary")) $("#bpSummary").hidden = true;
  $("#analyzeEmpty").hidden = true;

  var result = state.tableSources;
  var tableWrap = $("#tsTableWrap");
  var empty = $("#tsEmpty");
  var summary = $("#tsSummary");
  if (!result) {
    if (tableWrap) tableWrap.hidden = true;
    if (empty) {
      empty.hidden = false;
      $("#tsEmptyTitle").textContent = "No table mapping yet";
      $("#tsEmptyText").textContent =
        "Choose workspaces and semantic models, then build the mapping.";
    }
    updateTriggers();
    return;
  }
  var query = String(($("#searchAnalyze") || {}).value || "")
    .trim().toLowerCase();
  var rows = (result.rows || []).filter(function (row) {
    return matches(row.workspace, query) ||
      matches(row.semantic_model, query) ||
      matches(row.power_bi_table, query) ||
      matches(row.source_table, query) ||
      matches(row.connector, query) ||
      matches(row.mode, query);
  });
  var failures = result.failures || [];
  var stamp = localDateTime(result.generated_at);
  if (summary) {
    var text = fmtInt(rows.length) + " of " + fmtInt((result.rows || []).length) +
      " tables \u00b7 " + fmtInt(result.targets || 0) + " model" +
      ((result.targets || 0) === 1 ? "" : "s");
    if (failures.length) text += " \u00b7 " + fmtInt(failures.length) + " failed";
    if (stamp) text += " \u00b7 " + stamp;
    summary.textContent = text;
  }
  var body = $("#tsBody");
  if (body) {
    body.innerHTML = rows.map(function (row) {
      var source = row.source_table || "-";
      var warnings = row.warnings || "-";
      return "<tr>" +
        "<td>" + escapeHtml(row.workspace || "-") + "</td>" +
        "<td>" + escapeHtml(row.semantic_model || "-") + "</td>" +
        "<td>" + escapeHtml(row.power_bi_table || "-") + "</td>" +
        '<td class="mono" title="' + escapeHtml(source) + '">' +
        escapeHtml(source) + "</td>" +
        "<td>" + escapeHtml(row.connector || "-") + "</td>" +
        "<td>" + escapeHtml(row.mode || "-") + "</td>" +
        '<td title="' + escapeHtml(warnings) + '">' + escapeHtml(warnings) +
        "</td>" +
        "</tr>";
    }).join("");
  }
  var hasRows = rows.length > 0;
  if (tableWrap) tableWrap.hidden = !hasRows;
  if (empty) {
    empty.hidden = hasRows;
    if (!hasRows) {
      $("#tsEmptyTitle").textContent =
        (result.rows || []).length ? "No matching tables" : "No tables found";
      $("#tsEmptyText").textContent = (result.rows || []).length
        ? "Change the keyword to see other tables."
        : (failures.length
          ? "Every semantic model failed: " +
            (failures[0].message || "unknown error")
          : "The selected semantic models returned no tables.");
    }
  }
}

export function analysisExportTableSources() {
  if (!apiReady()) return;
  if (!state.tableSources || !(state.tableSources.rows || []).length) {
    toast("Build the table mapping first");
    return;
  }
  api().post("/api/analysis/table-sources/export", {}).then(function (data) {
    if (!data.path) return;
    toast("Export: " + data.path);
    api().post("/api/files/open", { path: data.path, mode: "open" })
      .catch(function () {});
  }).catch(reportError);
}

export function analysisSourcesHasData() {
  return Boolean(state.tableSources && (state.tableSources.rows || []).length);
}
