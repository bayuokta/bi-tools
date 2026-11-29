// Job runner: satu job aktif, stream SSE, polling cadangan, dan log console.
// Callback lintas fitur didaftarkan app.js lewat configureJobs().

import { api, apiReady } from "./api.js";
import { escapeHtml } from "./dom.js";
import { applyWorkflowPhases, NEWLINE } from "./nav.js";
import { state } from "./state.js";
import { setChip, toast } from "./ui.js";

var hooks = {
  inspectTsd: function () {},
  loadCatalogStatus: function () {},
  loadSettings: function () {}
};

// Seam uji: smoke browser mengganti runner untuk menangkap opsi job tanpa
// menjalankan POST/SSE sungguhan. Produksi tidak pernah memanggil setJobRunner.
var customRunner = null;

export function setJobRunner(fn) {
  customRunner = typeof fn === "function" ? fn : null;
}

export function configureJobs(next) {
  hooks = Object.assign({}, hooks, next || {});
}

export function pendingFeature(name) {
  toast(name + " is planned for a later stage");
}

export function renderLog() {
  var log = document.getElementById("consoleLog");
  log.innerHTML = state.logs.map(function (entry) {
    return '<span class="log-time">[' + entry.time + "]</span> " +
      '<span class="log-' + entry.level + '">' + escapeHtml(entry.text) + "</span>";
  }).join(NEWLINE);
  var scroller = document.getElementById("consoleBody");
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
  var count = state.logs.length;
  var badge = document.getElementById("consoleCount");
  badge.textContent = String(count);
  badge.hidden = count === 0;
  var preview = document.getElementById("consolePreview");
  preview.textContent = count
    ? state.logs[count - 1].text
    : "No activity in this session yet.";
}

export function addLog(text, level) {
  var now = new Date();
  var time = now.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  state.logs.push({ time: time, text: text, level: level || "info" });
  renderLog();
}

export function setConsole(open) {
  document.getElementById("consoleBody").hidden = !open;
  document.getElementById("consoleToggle").setAttribute(
    "aria-expanded", String(open)
  );
  document.getElementById("consoleChevron").style.transform =
    open ? "rotate(180deg)" : "none";
  var workspace = document.querySelector(".workspace");
  if (workspace) workspace.classList.toggle("console-open", open);
  if (open) {
    var scroller = document.getElementById("consoleBody");
    scroller.scrollTop = scroller.scrollHeight;
  }
}

export function logLine(text) {
  var value = String(text == null ? "" : text);
  var level = "info";
  if (/^(ERROR|FAILED)/i.test(value)) level = "error";
  else if (/^(CATATAN|PERINGATAN|WARN)/i.test(value)) level = "warn";
  addLog(value, level);
}

export function reportError(error) {
  var message = error && error.message ? (error.message) : String(error);
  addLog(message, "error");
  toast(message);
  return message;
}

export function clearJobState() {
  state.jobId = null;
  state.jobStream = null;
  state.jobPending = false;
}

function finishJob(options, snapshot) {
  clearJobState();
  var status = (snapshot && snapshot.status) || "done";
  if (state.extractTimer) {
    window.clearInterval(state.extractTimer);
    state.extractTimer = null;
  }
  if (options.kind === "metadata" || options.kind === "pipeline") {
    if (status === "error") {
      setChip(document.getElementById("outputState"), "error", "Failed");
      document.getElementById("phaseStateExtract").textContent = "Not run yet";
    } else if (status === "cancelled") {
      setChip(document.getElementById("outputState"), "idle", "Cancelled");
      document.getElementById("phaseStateExtract").textContent = "Not run yet";
    }
    window.setTimeout(function () {
      document.getElementById("extractRun").hidden = true;
    }, 900);
  }
  if (options.kind === "analysis") {
    state.analysisRunning = false;
    document.getElementById("stopAnalyze").hidden = true;
    document.getElementById("runAnalyze").disabled = false;
  }
  if (options.kind === "partitions-inventory" || options.kind === "partitions-refresh") {
    state.partitionRunning = false;
  }
  if (options.kind === "tsd" || options.kind === "tsd_capture" ||
      options.kind === "pipeline") {
    if (state.tsdTimer) {
      window.clearInterval(state.tsdTimer);
      state.tsdTimer = null;
    }
    if (status !== "done") state.tsdRunning = false;
    window.setTimeout(function () {
      document.getElementById("tsdRun").hidden = true;
    }, 900);
    if (status === "done") hooks.inspectTsd();
  }
  if (status === "error") {
    var message = (snapshot && snapshot.error) || "Job failed.";
    addLog(message, "error");
    toast(message);
    if (options.onError) options.onError(snapshot || {}, message);
  } else if (status === "cancelled") {
    addLog("Job cancelled.", "warn");
    toast("Job cancelled");
    if (options.onError) options.onError(snapshot || {}, "Job cancelled");
  } else if (options.onDone) {
    options.onDone(snapshot || {});
  }
  if (!options.silent) {
    hooks.loadCatalogStatus();
    hooks.loadSettings();
  }
  applyWorkflowPhases();
}

function pollJob(jobId, options) {
  var timer = 0;
  function check() {
    api().get("/api/jobs/" + encodeURIComponent(jobId)).then(function (snapshot) {
      if (snapshot.status === "running") return;
      window.clearInterval(timer);
      clearJobState();
      if (options.button) options.button.disabled = false;
      (snapshot.log || []).slice(state.jobLogCount || 0).forEach(logLine);
      finishJob(options, snapshot);
    }).catch(function (error) {
      window.clearInterval(timer);
      clearJobState();
      if (options.button) options.button.disabled = false;
      reportError(error);
    });
  }
  timer = window.setInterval(check, 1500);
  check();
}

export function startJob(options) {
  if (customRunner) {
    customRunner(options);
    return;
  }
  if (!apiReady()) {
    pendingFeature(options.label || "This job");
    return;
  }
  if (state.jobId) {
    var pending = state.jobId;
    api().get("/api/jobs/" + encodeURIComponent(pending)).then(function (snapshot) {
      if (snapshot.status === "running") {
        if (options.onBusy) options.onBusy();
        else toast("Another job is still running");
        return;
      }
      if (state.jobStream && state.jobStream.close) state.jobStream.close();
      clearJobState();
      if (options.button) options.button.disabled = false;
      startJob(options);
    }).catch(function () {
      // Job dari sesi/server lama: bersihkan state lokal lalu coba lagi.
      if (state.jobStream && state.jobStream.close) state.jobStream.close();
      clearJobState();
      if (options.button) options.button.disabled = false;
      startJob(options);
    });
    return;
  }
  if (state.jobPending) {
    if (options.onBusy) options.onBusy();
    else toast("Another job is still running");
    return;
  }
  state.jobLogCount = 0;
  if (!options.silent) setConsole(true);
  addLog((options.label || "Job") + " started.", "info");
  if (options.button) options.button.disabled = true;
  state.jobPending = true;
  api().post(options.path, options.body || {}).then(function (data) {
    state.jobPending = false;
    state.jobId = data.job_id;
    state.jobStream = api().streamJob(data.job_id, {
      onLog: function (line) {
        state.jobLogCount += 1;
        logLine(line);
      },
      onState: function (snapshot) {
        state.lastJob = snapshot;
      },
      onEnd: function (end) {
        clearJobState();
        if (options.button) options.button.disabled = false;
        var snapshot = state.lastJob || { status: end.status };
        finishJob(options, snapshot);
      },
      onError: function (error) {
        addLog(
          "Live log disconnected (" + error.message + "); switching to polling.",
          "warn"
        );
        pollJob(data.job_id, options);
      }
    });
  }).catch(function (error) {
    if (options.button) options.button.disabled = false;
    var message = reportError(error);
    finishJob(options, { status: "error", error: message });
  });
}
