import { getSelectItem, getSelectValue, refreshCombo, setSelectOptions, setSelectValue } from "../core/combo.js";
import { $, $$, escapeHtml } from "../core/dom.js";
import { fmtInt, fileMeta } from "../core/format.js";
import { state } from "../core/state.js";
import { api, apiReady } from "../core/api.js";
import { toast, setChip } from "../core/ui.js";
import { addLog, startJob, reportError } from "../core/jobs.js";
import { applyWorkflowPhases } from "../core/nav.js";
import { loadOutputs, parentDir } from "../core/files.js";

function isWorkbooksOnly() {
  var box = $("#extractionOnly");
  return Boolean(box && box.checked);
}

function effectiveScope() {
  if (isWorkbooksOnly()) return $("#scope").value || "both";
  if (state.source === "service") return "both";
  if (state.pbix && !state.pbix.has_local_model) return "report";
  return "both";
}

function syncDocumentPanels() {
  var only = isWorkbooksOnly() || state.batchMode;
  var documentPanel = $("#documentPanel");
  if (documentPanel) documentPanel.hidden = only;
  var shotPanel = $("#shotPanel");
  if (shotPanel) shotPanel.hidden = only;
  var quick = $("#shotQuickRow");
  if (quick) quick.hidden = only;
  var scopeRow = $("#scopeRow");
  if (scopeRow) scopeRow.hidden = !isWorkbooksOnly();
}

  export function loadInstances() {
    if (!apiReady()) return Promise.resolve();
    return api().get("/api/metadata/instances").then(function (data) {
      state.instances = data.instances || [];
      var select = $("#desktopInstance");
      var html = ['<option value="">' +
        (state.instances.length ? "Choose an instance…" : "No open instance") +
        "</option>"];
      state.instances.forEach(function (item) {
        html.push('<option value="' + item.port + '">' + escapeHtml(item.label) + "</option>");
      });
      select.innerHTML = html.join("");
      if (state.instances.length === 1) select.value = String(state.instances[0].port);
      refreshCombo(select);
      state.instanceHint = data.hint || "";
      $("#instanceHint").textContent = (state.instanceHint) || "";
      renderModelAvailability();
      return data;
    }).catch(function (error) {
      addLog("The Desktop instance could not be read: " + error.message, "warn");
    });
  }

  export function renderModelAvailability() {
    var scope = effectiveScope();
    var supportsModel = !state.pbix || state.pbix.has_local_model;
    var needed = scope !== "report" && supportsModel;
    $("#desktopInstance").disabled = !needed;
    $("#reloadDesktop").disabled = !needed;
    if (scope === "report") {
      $("#instanceHint").textContent = "Report scope only: the Power BI Desktop instance is not used.";
    } else if (state.pbix && !state.pbix.has_local_model) {
      $("#instanceHint").textContent = "This file is a live connection; the Power BI Desktop instance is not used.";
    } else if (!state.instances.length) {
      $("#instanceHint").textContent = "No Power BI Desktop instance is open. Open a .pbix file, then Reload.";
    }
  }

  export function loadWorkspaces() {
    if (!apiReady()) return Promise.resolve();
    return api().get("/api/metadata/workspaces").then(function (data) {
      state.workspaces = data.workspaces || [];
      var options = state.workspaces.map(function (item) {
        return { value: item.id, label: item.label, data: item };
      });
      setSelectOptions("modelWorkspace", options, "Choose a model workspace…");
      setSelectOptions("reportWorkspace", options, "Choose a report workspace…");
      state.workspaceHint = data.hint || "";
      $("#workspaceHint").textContent = (state.workspaceHint) ||
        "Type a workspace name to filter, or open the list.";
      return data;
    }).catch(function (error) {
      addLog("Workspace catalog could not be read: " + error.message, "error");
    });
  }

  export function loadModelContents() {
    var workspaceId = getSelectValue("modelWorkspace");
    if (!workspaceId || !apiReady()) return Promise.resolve();
    $("#workspaceHint").textContent = "Loading model workspace datasets…";
    return api().get(
      "/api/metadata/workspaces/" + encodeURIComponent(workspaceId) +
      "/contents?datasets=true&reports=false"
    ).then(function (data) {
      state.datasets = data.datasets || [];
      $("#xmlaEndpoint").value = (data.workspace && data.workspace.endpoint) || "";
      setSelectOptions("catalog", state.datasets.map(function (item) {
        return { value: item.name, label: item.name, data: item };
      }), "Choose a dataset…");
      $("#workspaceHint").textContent = state.datasets.length
        ? ""
        : "This model workspace has no readable datasets.";
      var current = getSelectItem("serviceReport");
      if (current && current.data) autoSelectCatalog(current.data);
      return data;
    }).catch(function (error) {
      $("#workspaceHint").textContent = (error.message);
      addLog((error.message), "error");
    });
  }

  export function loadReportContents() {
    var workspaceId = getSelectValue("reportWorkspace");
    if (!workspaceId || !apiReady()) return Promise.resolve();
    $("#reportHint").textContent = "Loading report workspace…";
    return api().get(
      "/api/metadata/workspaces/" + encodeURIComponent(workspaceId) +
      "/contents?datasets=false&reports=true"
    ).then(function (data) {
      state.reports = data.reports || [];
      state.batchSelected = {};
      setSelectOptions("serviceReport", state.reports.map(function (item) {
        return { value: item.id, label: item.label, data: item };
      }), "Choose a report…");
      renderBatchReports();
      $("#reportHint").textContent = state.reports.length
        ? "Paginated (RDL) reports are marked and cannot be extracted."
        : "This report workspace has no extractable reports.";
      renderRunAction();
      return data;
    }).catch(function (error) {
      $("#reportHint").textContent = (error.message);
      addLog((error.message), "error");
      renderRunAction();
    });
  }

  function autoSelectCatalog(report) {
    if (!report || !report.dataset_id) return;
    if (getSelectValue("catalog")) return;
    var match = (state.datasets || []).filter(function (item) {
      return String(item.id) === String(report.dataset_id);
    })[0];
    if (!match) return;
    setSelectValue("catalog", match.name);
    $("#workspaceHint").textContent = "";
  }

  export function applyReportDefaults(report) {
    if (report.is_paginated) {
      $("#reportHint").textContent =
        "Paginated (RDL) reports are not supported; choose a regular Power BI report.";
      return;
    }
    autoFillReportName(report.name || "");
    autoSelectCatalog(report);
    var dataset = null;
    state.datasets.forEach(function (item) {
      if (String(item.id) === String(report.dataset_id)) dataset = item;
    });
    if (dataset) {
      $("#reportHint").textContent =
        "Report uses dataset " + dataset.name +
        ". The model catalog is selected separately and may be in another workspace.";
    } else if (report.dataset_id) {
      $("#reportHint").textContent =
        "The report uses a dataset in another workspace; choose the model catalog separately.";
    } else {
      $("#reportHint").textContent = "";
    }
  }

  function setComboDisabled(id, disabled) {
    var select = $("#" + id);
    if (!select) return;
    select.disabled = disabled;
    var host = select.closest(".select");
    var trigger = host ? host.querySelector(".combo-button") : null;
    if (trigger) trigger.disabled = disabled;
  }

  function screenshotTarget() {
    if (state.source !== "service") {
      return {
        available: false,
        workspace: "",
        reportId: "",
        name: "",
        label: "Desktop sources cannot be captured. Switch to Service to include screenshots."
      };
    }
    var workspace = getSelectValue("reportWorkspace");
    var item = getSelectItem("serviceReport");
    var data = item ? (item.data || {}) : {};
    if (!workspace || !item) {
      return {
        available: false,
        workspace: workspace || "",
        reportId: "",
        name: data.name || "",
        label: "Choose a report workspace and report in Source."
      };
    }
    if (state.batchMode || isWorkbooksOnly()) {
      return {
        available: false,
        workspace: workspace,
        reportId: "",
        name: data.name || "",
        label: "Screenshots are not available when only workbooks are generated."
      };
    }
    return {
      available: true,
      workspace: workspace,
      reportId: item.value,
      name: data.name || "",
      label: item.label || data.name || item.value
    };
  }

  export function renderScreenshotTarget() {
    var target = screenshotTarget();
    var available = target.available;
    var helper = $("#shotTarget");
    if (helper) {
      helper.innerHTML = available
        ? "Target: <strong>" + escapeHtml(target.label) + "</strong> from Source."
        : escapeHtml(target.label);
    }
    var enabled = $("#shotEnabled");
    if (enabled) {
      if (!available) enabled.checked = false;
      else enabled.checked = state.shotTouched
        ? Boolean(state.shotPreferred)
        : true;
      enabled.disabled = !available;
    }
    ["shotRlsUser", "shotRlsRoles", "shotMobile", "shotDebug",
      "shotDecorative", "shotAutoInstall"].forEach(function (id) {
      var field = $("#" + id);
      if (field) field.disabled = !available;
    });
    setComboDisabled("shotScope", !available);
    setComboDisabled("shotScale", !available);
    var capture = $("#captureScreenshots");
    if (capture) capture.disabled = !available;
    var active = available && enabled && enabled.checked;
    setChip(
      $("#shotChip"),
      active ? "ok" : "idle",
      active ? "Active" : (available ? "Inactive" : (
        isWorkbooksOnly() || state.batchMode ? "Not used" : "Service only"
      ))
    );
    maybeLoadDatasetRls();
  }

  function rlsTargetKey() {
    if (state.source !== "service") return "";
    var workspace = getSelectValue("reportWorkspace");
    var report = getSelectValue("serviceReport");
    if (!workspace || !report) return "";
    if (state.batchMode || isWorkbooksOnly()) return "";
    return workspace + "|" + report;
  }

  function signedInAccount() {
    var settings = state.settings || {};
    var auth = settings.auth || {};
    return String(auth.account || "").trim();
  }

  export function renderRlsState() {
    var key = rlsTargetKey();
    var fields = $("#shotRlsFields");
    var check = $("#shotDatasetRls");
    var status = $("#shotRlsStatus");
    var chip = $("#shotRlsChip");
    if (!key) {
      if (fields) fields.hidden = true;
      if (check) {
        check.checked = false;
        check.disabled = true;
      }
      if (status) {
        status.textContent = "Choose a Power BI Service report to check RLS.";
      }
      setChip(chip, "idle", "Service only");
      return;
    }
    var info = state.tsdRls;
    if (state.tsdRlsLoading) {
      if (check) check.disabled = true;
      if (fields) fields.hidden = !(check && check.checked);
      setChip(chip, "info", "Checking…");
      if (status) status.textContent = "Checking whether this dataset uses RLS…";
      return;
    }
    if (!info || !info.known) {
      if (check) {
        check.disabled = false;
        check.checked = true;
      }
      if (fields) fields.hidden = false;
      var rolesField = $("#shotRlsRolesField");
      if (rolesField) rolesField.hidden = false;
      if (check && check.checked) {
        var account = signedInAccount();
        if (account && !$("#shotRlsUser").value.trim()) {
          $("#shotRlsUser").value = account;
        }
      }
      setChip(chip, "warn", "Unknown");
      if (status) {
        status.textContent = info && info.message
          ? "RLS status could not be read: " + info.message
          : "RLS status could not be read; fill the fields manually and capture will detect again.";
      }
      return;
    }
    var required = Boolean(info.identity_required || info.roles_required);
    if (!required) {
      if (check) {
        check.checked = false;
        check.disabled = true;
      }
      if (fields) fields.hidden = true;
      setChip(chip, "idle", "No RLS");
      if (status) {
        status.textContent =
          "This dataset does not use RLS. RLS username and roles are hidden.";
      }
      return;
    }
    if (check) {
      check.disabled = false;
      if (!state.tsdRlsManual) check.checked = true;
    }
    if (fields) fields.hidden = !(check && check.checked);
    var rolesField = $("#shotRlsRolesField");
    if (rolesField) rolesField.hidden = !info.roles_required;
    if (check && check.checked) {
      var account = signedInAccount();
      if (account && !$("#shotRlsUser").value.trim()) {
        $("#shotRlsUser").value = account;
      }
    }
    if (check && !check.checked) {
      setChip(chip, "warn", "RLS required");
      if (status) {
        status.textContent =
          "This dataset uses RLS; capture will still require RLS even if the fields are hidden.";
      }
      return;
    }
    setChip(
      chip,
      "ok",
      info.roles_required ? "RLS required" : "Identity required"
    );
    if (status) {
      status.textContent = info.roles_required
        ? "This dataset uses RLS. Enter the RLS username and roles."
        : "This dataset requires an effective identity but no roles.";
    }
  }

  function maybeLoadDatasetRls() {
    var key = rlsTargetKey();
    if (key === state.tsdRlsKey) {
      renderRlsState();
      return;
    }
    state.tsdRlsKey = key;
    state.tsdRlsManual = false;
    state.tsdRls = key && state.tsdRlsCache[key]
      ? state.tsdRlsCache[key]
      : null;
    if (!key) {
      state.tsdRlsLoading = false;
      renderRlsState();
      return;
    }
    loadDatasetRls();
  }

  export function loadDatasetRls() {
    var key = rlsTargetKey();
    if (!key || !apiReady()) {
      state.tsdRlsLoading = false;
      renderRlsState();
      return Promise.resolve(null);
    }
    if (state.tsdRlsCache[key]) {
      state.tsdRls = state.tsdRlsCache[key];
      state.tsdRlsLoading = false;
      renderRlsState();
      return Promise.resolve(state.tsdRls);
    }
    var parts = key.split("|");
    state.tsdRlsLoading = true;
    renderRlsState();
    return api().get(
      "/api/tsd/rls?workspace_id=" + encodeURIComponent(parts[0]) +
      "&report_id=" + encodeURIComponent(parts[1])
    ).then(function (data) {
      var value = data || {};
      value.known = true;
      state.tsdRlsCache[key] = value;
      if (state.tsdRlsKey === key) state.tsdRls = value;
      return value;
    }).catch(function (error) {
      if (state.tsdRlsKey === key) {
        state.tsdRls = { known: false, message: error.message };
      }
      return state.tsdRls;
    }).then(function (value) {
      if (state.tsdRlsKey === key) {
        state.tsdRlsLoading = false;
        renderRlsState();
      }
      return value;
    });
  }

  function canRunAll() {
    if (state.batchMode || isWorkbooksOnly()) return false;
    if (state.source === "service") {
      return Boolean(getSelectValue("reportWorkspace")) &&
        Boolean(getSelectValue("serviceReport")) &&
        Boolean(getSelectValue("modelWorkspace")) &&
        Boolean(getSelectValue("catalog"));
    }
    if (!$("#pbixPath").value.trim()) return false;
    if (state.pbix && !state.pbix.has_local_model) return true;
    return Boolean($("#desktopInstance").value);
  }

  function canExtract() {
    var scope = effectiveScope();
    if (state.source === "service") {
      var wantsReport = scope !== "model";
      var wantsModel = scope !== "report";
      var reportReady = !wantsReport || (
        Boolean(getSelectValue("reportWorkspace")) &&
        Boolean(getSelectValue("serviceReport"))
      );
      var modelReady = !wantsModel || (
        Boolean(getSelectValue("modelWorkspace")) &&
        Boolean(getSelectValue("catalog"))
      );
      return Boolean(reportReady && modelReady);
    }
    if (!$("#pbixPath").value.trim()) return false;
    if (scope !== "report" && state.pbix && state.pbix.has_local_model) {
      return Boolean($("#desktopInstance").value);
    }
    return true;
  }

  function hasReportWorkbook() {
    if (state.extractReady) return true;
    var checklist = (state.tsd && state.tsd.checklist) || {};
    return Boolean(checklist.report);
  }

  export function renderRunAction() {
    var workbooksOnly = isWorkbooksOnly() || state.batchMode;
    var label = $("#runExtractLabel");
    if (label) {
      label.textContent = workbooksOnly ? "Extract workbooks" : "Generate TSD";
    }
    if ($("#runExtract")) {
      if (state.batchMode) {
        $("#runExtract").disabled =
          batchSelectedIds().length < 2 || batchDatasetIds().length > 1;
      } else if (workbooksOnly) {
        $("#runExtract").disabled = !canExtract();
      } else {
        $("#runExtract").disabled = !canRunAll();
      }
      if ($("#runExtract").disabled) {
        if (state.batchMode) {
          $("#runExtract").title = "Select at least two reports from the same dataset.";
        } else if (state.source === "desktop") {
          $("#runExtract").title = "Choose the .pbix file and Desktop instance first.";
        } else {
          $("#runExtract").title = "Choose the report, model workspace, and catalog first.";
        }
      } else {
        $("#runExtract").title = "";
      }
    }
    if ($("#runTsd")) $("#runTsd").hidden = workbooksOnly || !hasReportWorkbook();
    syncDocumentPanels();
    renderScreenshotTarget();
    applyWorkflowPhases();
  }

  function autoFillReportName(name) {
    var field = $("#reportName");
    if (!field || !name) return;
    if (!field.value.trim() || field.dataset.auto === "1") {
      field.value = name;
      field.dataset.auto = "1";
    }
  }


  export function refreshPbix() {
    var path = $("#pbixPath").value.trim();
    if (!apiReady()) return;
    if (!path) {
      state.pbix = null;
      $("#pbixKind").textContent = "Choose the source .pbix file.";
      $("#pbixKind").title = "";
      renderModelAvailability();
      renderRunAction();
      return;
    }
    $("#pbixKind").textContent = "Reading file…";
    api().get("/api/metadata/pbix?path=" + encodeURIComponent(path)).then(function (data) {
      state.pbix = data;
      $("#pbixKind").textContent = data.label;
      $("#pbixKind").title = data.detail || "";
      $("#pbixPath").title = data.path || "";
      var name = String(data.path || path).split(/[\\/]/).pop().replace(/\.pbix$/i, "");
      autoFillReportName(name);
      renderModelAvailability();
      renderRunAction();
    }).catch(function (error) {
      state.pbix = null;
      $("#pbixKind").textContent = (error.message);
      renderModelAvailability();
      renderRunAction();
    });
  }

  export function batchReports() {
    return (state.reports || []).filter(function (item) {
      return !item.is_paginated;
    });
  }

  function batchSelectedIds() {
    return Object.keys(state.batchSelected).filter(function (id) {
      return state.batchSelected[id];
    });
  }

  function batchDatasetIds() {
    var ids = {};
    batchReports().forEach(function (item) {
      if (state.batchSelected[item.id] && item.dataset_id) {
        ids[item.dataset_id] = true;
      }
    });
    return Object.keys(ids);
  }

  export function renderBatchHint() {
    var selected = batchSelectedIds();
    var datasets = batchDatasetIds();
    var hint = "";
    if (selected.length && datasets.length > 1) {
      hint = "Choose reports from the same dataset only.";
    } else if (selected.length) {
      hint = fmtInt(selected.length) + " " + "reports selected";
    }
    if ($("#batchHint")) $("#batchHint").textContent = hint;
    renderRunAction();
  }

  function renderBatchReports() {
    var list = $("#batchReports");
    if (!list) return;
    if (!state.batchMode) {
      list.innerHTML = "";
      renderBatchHint();
      return;
    }
    var reports = batchReports();
    list.innerHTML = reports.length
      ? reports.map(function (item) {
        var checked = state.batchSelected[item.id] ? " checked" : "";
        return '<label class="check"><input type="checkbox" data-batch-id="' +
          escapeHtml(item.id) + '"' + checked + "> <span>" +
          escapeHtml(item.label || item.name || item.id) + "</span></label>";
      }).join("")
      : '<span class="helper">' + "No extractable reports." + "</span>";
    renderBatchHint();
  }

  export function setBatchMode(enabled) {
    state.batchMode = Boolean(enabled);
    if (!state.batchMode) state.batchSelected = {};
    if (state.batchMode && $("#extractionOnly")) {
      $("#extractionOnly").checked = true;
    }
    $("#batchRow").hidden = !state.batchMode;
    renderBatchReports();
  }

  function buildMetadataPayload() {
    var payload = {
      source: state.source === "service" ? "service" : "local",
      scope: effectiveScope(),
      out_dir: $("#outFolder").value.trim()
    };
    if (payload.source === "service") {
      var modelItem = getSelectItem("modelWorkspace");
      var reportWorkspace = getSelectItem("reportWorkspace");
      var reportItem = getSelectItem("serviceReport");
      var report = reportItem ? reportItem.data : null;
      payload.model_workspace_id = getSelectValue("modelWorkspace");
      payload.model_workspace_name = modelItem ? modelItem.data.name : "";
      payload.report_workspace_id = getSelectValue("reportWorkspace");
      payload.report_workspace_name = reportWorkspace
        ? reportWorkspace.data.name
        : "";
      payload.endpoint = $("#xmlaEndpoint").value.trim();
      if (state.batchMode) {
        var selected = batchSelectedIds();
        var names = {};
        selected.forEach(function (id) {
          state.reports.forEach(function (item) {
            if (item.id === id) names[id] = item.name || item.label || "";
          });
        });
        payload.report_ids = selected;
        payload.report_names = names;
        payload.report_id = "";
        payload.report_name = "";
        payload.report_type = "";
        payload.dataset_id = "";
      } else {
        payload.report_id = getSelectValue("serviceReport");
        payload.report_name = report ? report.name : "";
        payload.report_type = report ? report.report_type : "";
        payload.dataset_id = report ? report.dataset_id : "";
      }
      payload.catalog = getSelectValue("catalog");
      payload.dataset_name = payload.catalog;
      payload.workspace_id = payload.report_workspace_id;
      payload.workspace_name = payload.report_workspace_name;
    } else {
      var instance = null;
      var chosen = $("#desktopInstance").value;
      state.instances.forEach(function (item) {
        if (String(item.port) === chosen) instance = item;
      });
      payload.pbix = $("#pbixPath").value.trim();
      payload.port = instance ? instance.port : null;
      payload.catalog = instance ? instance.catalog : "";
    }
    return payload;
  }

  function renderExtractResult(result) {
    var report = result.report || null;
    var model = result.model || null;
    var batch = result.batch || [];
    if (!report && !model && !batch.length) {
      setChip($("#outputState"), "idle", "No results");
      return;
    }
    state.extractReady = Boolean(result.report_out) && !batch.length;
    if (result.report_out) $("#reportWorkbook").value = result.report_out;
    if (result.model_out) $("#modelWorkbook").value = result.model_out;
    setChip($("#outputState"), "ok", "Done");
    $("#extractDone").hidden = false;
    var notes = [];
    if (batch.length) notes.push(batch.length + " reports");
    if (report) notes.push((report.pages || 0) + " pages");
    if (model) notes.push((model.tables || 0) + " tables");
    $("#extractDoneText").textContent = notes.join(" · ") ||
      "Workbooks saved to the output folder.";
    if (batch.length && result.summary_out) {
      $("#extractDoneText").textContent += " · " + result.summary_out;
    }
    var stepParts = [];
    if (model) {
      stepParts.push((model.tables || 0) + " tables");
      stepParts.push((model.columns || 0) + " columns");
    } else if (report) {
      stepParts.push((report.pages || 0) + " pages");
    }
    $("#phaseStateExtract").textContent = "Done · " + stepParts.join(" · ");
    applyWorkflowPhases();
    $("#summaryEmpty").hidden = true;
    $("#summaryBody").hidden = false;
    $("#sumTables").textContent = model ? model.tables : "—";
    $("#sumColumns").textContent = model
      ? model.columns
      : (report ? report.columns : "—");
    $("#sumMeasures").textContent = model
      ? model.measures
      : (report ? report.measures : "—");
    $("#sumPages").textContent = report
      ? report.pages
      : (batch.length
        ? batch.reduce(function (total, row) {
          return total + (Number(row.Pages) || 0);
        }, 0)
        : "-");
    $("#sumRelations").textContent = model ? model.relationships : "—";
    if (result.model_error) addLog("Note: " + result.model_error, "warn");
    renderRunAction();
    // Workbook paths now exist; refresh the checklist and document state.
    inspectTsd();
  }

  function startExtractProgress(label) {
    state.tsdFailed = false;
    $("#extractDone").hidden = true;
    $("#extractRun").hidden = false;
    $("#extractBar").style.width = "6%";
    $("#extractRunPct").textContent = "";
    $("#extractRunLabel").textContent = label || "Preparing workflow…";
    $("#phaseStateExtract").textContent = "Running…";
    setChip($("#outputState"), "warn", "Running");
    if (state.extractTimer) window.clearInterval(state.extractTimer);
    var progress = 6;
    state.extractTimer = window.setInterval(function () {
      progress = Math.min(92, progress + (progress < 50 ? 6 : 2));
      $("#extractBar").style.width = progress + "%";
      $("#extractRunPct").textContent = progress + "%";
    }, 800);
  }

  export function runExtraction() {
    if (!apiReady()) return;
    if (state.batchMode) {
      var selected = batchSelectedIds();
      if (selected.length < 2) {
        toast("Choose at least two reports for a batch");
        return;
      }
      if (batchDatasetIds().length > 1) {
        toast("Choose reports from the same dataset only.");
        return;
      }
    }
    var payload = buildMetadataPayload();
    startExtractProgress("Preparing extraction…");
    startJob({
      kind: "metadata",
      path: "/api/metadata/run",
      body: payload,
      label: "Metadata extraction",
      button: $("#runExtract"),
      onDone: function (snapshot) {
        $("#extractBar").style.width = "100%";
        $("#extractRunPct").textContent = "100%";
        renderExtractResult(snapshot.result || {});
        loadOutputs();
      }
    });
  }

  export function runAll() {
    if (!apiReady()) return;
    if (state.batchMode || isWorkbooksOnly() || !canRunAll()) {
      runExtraction();
      return;
    }
    startExtractProgress("Preparing extraction + TSD…");
    startJob({
      kind: "pipeline",
      path: "/api/tsd/run-all",
      body: {
        metadata: buildMetadataPayload(),
        tsd: tsdPayload()
      },
      label: "Extraction + TSD",
      button: $("#runExtract"),
      onDone: function (snapshot) {
        $("#extractBar").style.width = "100%";
        $("#extractRunPct").textContent = "100%";
        renderPipelineResult(snapshot.result || {});
        loadOutputs();
      }
    });
  }

  function renderPipelineResult(result) {
    if (result.metadata) renderExtractResult(result.metadata);
    if (result.tsd) renderTsdResult(result.tsd);
    if (result.tsd_error) {
      state.tsdFailed = true;
      addLog("TSD generation failed: " + result.tsd_error, "error");
      toast("TSD generation failed: " + result.tsd_error);
      $("#phaseStateDoc").textContent = "Failed";
    } else if (result.tsd) {
      state.tsdFailed = false;
      $("#extractDoneText").textContent = result.tsd.screenshot_error
        ? "Workbooks and TSD are ready; screenshots were skipped."
        : "Workbooks and the TSD document are ready.";
    } else {
      $("#extractDoneText").textContent =
        "Workbooks are ready. TSD was not generated.";
    }
    renderRunAction();
    applyWorkflowPhases();
  }

  // -- Generate TSD -------------------------------------------------------
  function tsdPayload() {
    var target = screenshotTarget();
    var useRls = Boolean($("#shotDatasetRls") && $("#shotDatasetRls").checked);
    return {
      report_workbook: $("#reportWorkbook").value.trim(),
      model_workbook: $("#modelWorkbook").value.trim(),
      template_path: $("#template").value.trim(),
      manual_path: state.tsdManualCustom ? $("#contextJson").value.trim() : "",
      out_dir: $("#outFolder").value.trim() || $("#tsdOutFolder").value.trim(),
      out_name: $("#tsdFileName").value.trim(),
      report_name: $("#reportName").value.trim() || target.name,
      report_id: target.reportId,
      generated_at: $("#docDate").value,
      draft: $("#tsdDraft").checked,
      expand_all: $("#tsdExpandAll").checked,
      screenshots: Boolean($("#shotEnabled").checked) && target.available &&
        !isWorkbooksOnly() && !state.batchMode,
      workspace_id: target.workspace,
      rls_username: useRls ? $("#shotRlsUser").value.trim() : "",
      rls_roles: useRls ? $("#shotRlsRoles").value.trim() : "",
      shot_scope: getSelectValue("shotScope") || "both",
      shot_scale: Number(getSelectValue("shotScale") || 1),
      shot_mobile: $("#shotMobile").checked,
      include_decorative: $("#shotDecorative").checked,
      auto_install_browser: $("#shotAutoInstall").checked,
      debug: $("#shotDebug").checked,
      manual: state.tsdManual || {}
    };
  }

  function markChecklist(chipId, textId, label, ok, okText, idleText) {
    var chip = $("#" + chipId);
    if (!chip) return;
    chip.className = "chip " + (ok ? "chip-ok" : "chip-idle");
    chip.innerHTML = '<span class="dot"></span>' + label;
    var text = $("#" + textId);
    if (text) text.textContent = ok ? okText : idleText;
  }

  export function renderTsdState(data) {
    state.tsd = data;
    var form = data.form || {};
    var status = data.status || {};
    var paths = data.paths || {};
    $("#tsdOutFolder").value = paths.out_dir || form.out_dir || "";
    $("#tsdFileName").placeholder = paths.suggested_name
      ? "Automatic: " + paths.suggested_name
      : "Automatic from the report name";

    if (!state.tsdLoaded) {
      $("#reportWorkbook").value = form.report_workbook || "";
      $("#modelWorkbook").value = form.model_workbook || "";
      $("#template").value = form.template_path || "";
      $("#reportName").value = form.report_name || "";
      $("#docDate").value = form.generated_at || "";
      $("#tsdDraft").checked = Boolean(form.draft);
      $("#tsdExpandAll").checked = Boolean(form.expand_all);
      state.shotPreferred = form.screenshots !== false;
      state.shotTouched = true;
      $("#shotEnabled").checked = state.shotPreferred;
      $("#shotRlsUser").value = form.rls_username || "";
      $("#shotRlsRoles").value = form.rls_roles || "";
      setSelectValue("shotScope", form.shot_scope || "both");
      setSelectValue("shotScale", String(form.shot_scale || 1));
      $("#shotMobile").checked = form.shot_mobile !== false;
      $("#shotDecorative").checked = Boolean(form.include_decorative);
      $("#shotAutoInstall").checked = form.auto_install_browser !== false;
      state.tsdManualCustom = Boolean(form.manual_path) &&
        String(form.manual_path) !== String(paths.manual_path);
      $("#contextJson").value = paths.manual_path || "";
      state.tsdLoaded = true;
    } else if (!state.tsdManualCustom) {
      $("#contextJson").value = paths.manual_path || "";
    }

    $("#reportWorkbookStatus").textContent =
      (status.report && status.report.text) || "Not selected";
    $("#modelWorkbookStatus").textContent =
      (status.model && status.model.text) || "Unused";
    $("#tsdOutputState").textContent =
      (status.output && status.output.text) || "No TSD document yet.";
    $("#metaTsd").textContent = fileMeta(status.output);
    $("#openTsd").disabled = !(status.output && status.output.exists);

    var cache = status.cache || {};
    $("#shotCacheStatus").textContent = cache.exists
      ? (cache.summary)
      : "No cache yet; screenshots are captured during generation.";
    $("#shotCachePath").textContent = cache.path || paths.assets_dir || "";
    $("#clearShotCache").disabled = !cache.exists;
    setChip(
      $("#shotChip"),
      $("#shotEnabled").checked ? "ok" : "idle",
      $("#shotEnabled").checked ? "Active" : "Inactive"
    );

    var checklist = data.checklist || {};
    markChecklist(
      "checkReport", "checkReportText", "Report workbook",
      Boolean(checklist.report), "available", "not selected"
    );
    markChecklist(
      "checkModel", "checkModelText", "Model workbook",
      Boolean(checklist.model), "available", "optional"
    );
    markChecklist(
      "checkTemplate", "checkTemplateText", "Template",
      Boolean(checklist.template), "found", "not found"
    );
    markChecklist(
      "checkContext", "checkContextText", "Manual context",
      Boolean(checklist.manual), "available", "optional"
    );

    var output = status.output || {};
    if (output.exists) {
      state.tsdOutputPath = paths.out_file || output.path || state.tsdOutputPath;
      $("#tsdPreviewEmpty").hidden = true;
      $("#tsdPreview").hidden = false;
      $("#openTsd").disabled = false;
      if (!state.tsdLastResult) {
        $("#tsdTodoNote").textContent =
          "The last document is available. Run Generate TSD to refresh the statistics.";
      }
    } else if (!state.tsdLastResult) {
      $("#tsdPreviewEmpty").hidden = false;
      $("#tsdPreview").hidden = true;
      $("#openTsd").disabled = true;
      state.tsdOutputPath = paths.out_file || "";
    }
    renderRunAction();
  }

  export function loadTsdState() {
    if (!apiReady()) return Promise.resolve();
    return api().get("/api/tsd/state").then(function (data) {
      renderTsdState(data);
      return data;
    }).catch(function (error) {
      addLog("TSD status could not be read: " + error.message, "warn");
    });
  }

  export function inspectTsd() {
    if (!apiReady()) return Promise.resolve(null);
    return api().post("/api/tsd/state", tsdPayload()).then(function (data) {
      renderTsdState(data);
      return data;
    }).catch(reportError);
  }

  export function scheduleTsdInspect() {
    if (state.tsdInspectTimer) window.clearTimeout(state.tsdInspectTimer);
    state.tsdInspectTimer = window.setTimeout(function () {
      state.tsdInspectTimer = null;
      inspectTsd();
    }, 300);
  }

  function startTsdProgress(label) {
    state.tsdRunning = true;
    state.tsdFailed = false;
    $("#phaseStateDoc").textContent = "Running…";
    $("#tsdRun").hidden = false;
    $("#tsdBar").style.width = "8%";
    $("#tsdRunPct").textContent = "";
    $("#tsdRunLabel").textContent = label || "Preparing the document…";
    var progress = 8;
    if (state.tsdTimer) window.clearInterval(state.tsdTimer);
    state.tsdTimer = window.setInterval(function () {
      progress = Math.min(92, progress + (progress < 50 ? 6 : 2));
      $("#tsdBar").style.width = progress + "%";
      $("#tsdRunPct").textContent = progress + "%";
    }, 800);
    applyWorkflowPhases();
  }

  function renderTsdResult(result) {
    state.tsdLastResult = result;
    if (result.state) renderTsdState(result.state);
    var pages = result.pages || 0;
    var visuals = result.visuals || 0;
    var todos = result.todos || 0;
    $("#tsdStatSections").textContent = "6";
    $("#tsdStatPages").textContent = pages;
    $("#tsdStatVisuals").textContent = visuals;
    $("#tsdStatTables").textContent = result.tables == null ? "—" : result.tables;
    $("#tsdStatMeasures").textContent = result.measures == null ? "—" : result.measures;
    $("#tsdStatTodos").textContent = todos;
    $("#tsdTodoNote").innerHTML = todos
      ? (todos + " fields are marked <strong>TODO</strong> because they are empty in the manual context.")
      : "No TODO fields in this document.";
    var hasShots = Boolean(result.screenshot_root);
    $("#tsdShotRow").hidden = !hasShots;
    if (hasShots) {
      $("#tsdShotVal").textContent =
        (result.screenshot_pages || 0) + " pages · " +
        (result.screenshot_visuals || 0) + " visuals · " +
        (result.screenshot_mobile || 0) + " mobile";
    }
    if (result.screenshot_error) {
      $("#shotCacheStatus").textContent =
        "Screenshot capture failed: " + result.screenshot_error;
      setChip($("#shotChip"), "warn", "Capture failed");
      addLog("Screenshot capture skipped: " + result.screenshot_error, "warn");
    }
    state.tsdOutputPath = result.output || state.tsdOutputPath;
    $("#tsdPreviewEmpty").hidden = true;
    $("#tsdPreview").hidden = false;
    $("#metaTsd").textContent = "Created";
    $("#openTsd").disabled = false;
    $("#tsdBar").style.width = "100%";
    $("#tsdRunPct").textContent = "100%";
    state.tsdRunning = false;
    state.tsdFailed = false;
    $("#phaseStateDoc").textContent = "Document ready";
    toast("TSD created: " + pages + " pages / " + visuals + " visuals");
    applyWorkflowPhases();
  }

  export function runTsd() {
    if (!apiReady()) return;
    if (!hasReportWorkbook()) {
      toast("Run the extraction first or choose a report workbook");
      return;
    }
    startTsdProgress("Preparing the TSD document…");
    startJob({
      kind: "tsd",
      path: "/api/tsd/run",
      body: tsdPayload(),
      label: "Generate TSD",
      button: $("#runTsd"),
      onDone: function (snapshot) {
        renderTsdResult(snapshot.result || {});
      }
    });
  }

  export function captureTsdScreenshots() {
    if (!apiReady()) return;
    var target = screenshotTarget();
    if (!target.available) {
      toast(target.label);
      return;
    }
    if (!$("#shotEnabled").checked) {
      toast("Check 'Capture screenshots' first");
      return;
    }
    startTsdProgress("Capturing report screenshots…");
    startJob({
      kind: "tsd_capture",
      path: "/api/tsd/capture",
      body: tsdPayload(),
      label: "Capture report screenshots",
      button: $("#captureScreenshots"),
      onDone: function (snapshot) {
        var result = snapshot.result || {};
        toast(
          "Screenshot: " + (result.pages || 0) + " pages / " +
          (result.visuals || 0) + " visuals"
        );
        inspectTsd();
      }
    });
  }

  export function clearTsdCache() {
    if (!apiReady()) return;
    if (!window.confirm("Clear the TSD screenshot cache for this report?")) return;
    api().post("/api/tsd/cache/clear", tsdPayload()).then(function (data) {
      if (data.state) renderTsdState(data.state);
      toast(data.removed ? "Screenshot cache cleared" : "No cache yet");
    }).catch(reportError);
  }

  export function openTsdDocument() {
    var path = state.tsdOutputPath ||
      (state.tsd && state.tsd.paths && state.tsd.paths.out_file) || "";
    if (!path) {
      toast("No TSD document yet");
      return;
    }
    window.open(
      "/api/tsd/preview?path=" + encodeURIComponent(path),
      "_blank",
      "noopener"
    );
  }

  export function openTsdFolder() {
    var path = state.tsdOutputPath ||
      (state.tsd && state.tsd.paths && state.tsd.paths.out_file) || "";
    var folder = path
      ? parentDir(path)
      : ($("#outFolder").value.trim() || $("#tsdOutFolder").value.trim());
    if (!folder) {
      toast("Output folder not set");
      return;
    }
    api().post("/api/files/open", { path: folder, mode: "open" }).catch(reportError);
  }

  export function loadTsdManual(quiet) {
    if (!apiReady()) return Promise.resolve(null);
    var path = tsdManualPath();
    return api().get("/api/tsd/manual?path=" + encodeURIComponent(path)).then(function (data) {
      state.tsdManual = data.data || {};
      $("#contextJson").value = data.path || path;
      state.tsdManualCustom = true;
      $("#contextStatus").textContent = data.exists
        ? "Sidecar loaded."
        : "No sidecar yet; new content is written when you save.";
      if (!quiet) toast(data.exists ? "Manual context loaded" : "Sidecar not found");
      scheduleTsdInspect();
      return data;
    }).catch(reportError);
  }

  export function saveTsdManualFile(data, quiet) {
    if (!apiReady()) return Promise.resolve(null);
    var path = tsdManualPath();
    return api().put("/api/tsd/manual", {
      path: path,
      data: data || {}
    }).then(function (result) {
      state.tsdManual = result.data || {};
      state.tsdManualCustom = true;
      $("#contextJson").value = result.path || path;
      $("#contextStatus").textContent = "Sidecar saved.";
      if (!quiet) toast("Manual context saved");
      scheduleTsdInspect();
      return result;
    }).catch(reportError);
  }

  function tsdManualPath() {
    var value = $("#contextJson").value.trim();
    if (value) return value;
    return (state.tsd && state.tsd.paths && state.tsd.paths.manual_path) || "";
  }

  export function openJsonDialog() {
    if (!apiReady()) return;
    loadTsdManual(true).then(function () {
      $("#jsonDialogPath").textContent = tsdManualPath();
      $("#jsonEditor").value = JSON.stringify(state.tsdManual || {}, null, 2);
      $("#jsonStatus").textContent = "JSON must be an object. Save writes a sidecar at the path above.";
      $("#jsonDialog").showModal();
      $("#jsonEditor").focus();
    });
  }

  export function saveJsonDialog() {
    var text = $("#jsonEditor").value.trim();
    var data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (error) {
        $("#jsonStatus").textContent = "Invalid JSON: " + error.message;
        return;
      }
    }
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      $("#jsonStatus").textContent = "JSON content must be an object (not an array/null).";
      return;
    }
    saveTsdManualFile(data, true).then(function (result) {
      if (result) {
        $("#jsonDialog").close();
        toast("Manual context saved");
      }
    });
  }

  // -- Analisa Semantic Model --------------------------------------------
