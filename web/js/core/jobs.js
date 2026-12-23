// Job runner: satu job aktif, stream SSE, polling cadangan, dan log console.
// Callback lintas fitur didaftarkan app.js lewat configureJobs().

import { api, apiReady } from "./api.js";
import { escapeHtml } from "./dom.js";
import { applyWorkflowPhases, NEWLINE } from "./nav.js";
import { state } from "./state.js";
import { setChip, toast } from "./ui.js";

var MAX_LOG_ENTRIES = 5000;
var LOG_LEVELS = { debug: true, info: true, warn: true, error: true };
var renderQueued = false;
var sessionLogStream = null;
var sessionLogIndex = 0;
var sessionLogRetry = 0;
var actionLoggingInstalled = false;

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
  var verbose = document.getElementById("consoleVerbose");
  var showDebug = Boolean(verbose && verbose.checked);
  var visible = state.logs.filter(function (entry) {
    return showDebug || entry.level !== "debug";
  });
  var follow = state.consoleFollow !== false;
  log.innerHTML = visible.map(function (entry) {
    return '<span class="log-time">[' + entry.time + "]</span> " +
      '<span class="log-level log-' + entry.level + '">' +
      escapeHtml(String(entry.level || "info").toUpperCase()) + "</span> " +
      '<span class="log-source">' + escapeHtml(entry.source || "APP") + "</span> " +
      '<span class="log-text log-' + entry.level + '">' +
      escapeHtml(entry.text) + "</span>";
  }).join(NEWLINE);
  var scroller = document.getElementById("consoleBody");
  if (scroller && follow) scroller.scrollTop = scroller.scrollHeight;
  updateConsoleJump();
  var count = visible.length;
  var badge = document.getElementById("consoleCount");
  badge.textContent = String(count);
  badge.hidden = count === 0;
  var preview = document.getElementById("consolePreview");
  preview.textContent = count
    ? visible[count - 1].text
    : "No activity in this session yet.";
}

function updateConsoleJump() {
  var jump = document.getElementById("consoleJump");
  var body = document.getElementById("consoleBody");
  if (!jump) return;
  jump.hidden = Boolean(state.consoleFollow !== false || !body || body.hidden);
}

export function setConsoleFollow(follow) {
  state.consoleFollow = Boolean(follow);
  updateConsoleJump();
}

export function jumpConsoleToLatest() {
  state.consoleFollow = true;
  var scroller = document.getElementById("consoleBody");
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
  updateConsoleJump();
}

export function consoleLogText() {
  var verbose = document.getElementById("consoleVerbose");
  var showDebug = Boolean(verbose && verbose.checked);
  return state.logs.filter(function (entry) {
    return showDebug || entry.level !== "debug";
  }).map(function (entry) {
    return "[" + entry.time + "] " +
      String(entry.level || "info").toUpperCase() + " " +
      String(entry.source || "APP") + " " + entry.text;
  }).join("\r\n");
}

function normalizeLevel(level) {
  var value = String(level || "info").toLowerCase();
  return LOG_LEVELS[value] ? value : "info";
}

function queueRender() {
  if (renderQueued) return;
  renderQueued = true;
  window.setTimeout(function () {
    renderQueued = false;
    renderLog();
  }, 0);
}

export function addLog(text, level, source) {
  var now = new Date();
  var time = now.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  state.logs.push({
    time: time,
    text: String(text == null ? "" : text),
    level: normalizeLevel(level),
    source: String(source || "APP").toUpperCase()
  });
  if (state.logs.length > MAX_LOG_ENTRIES) {
    state.logs.splice(0, state.logs.length - MAX_LOG_ENTRIES);
  }
  queueRender();
}

function parseLogLine(text, defaultSource) {
  var value = String(text == null ? "" : text);
  var match = /^(DEBUG|INFO|WARN|ERROR)\|([A-Z0-9_-]+)\|([\s\S]*)$/.exec(value);
  if (match) {
    return {
      level: match[1].toLowerCase(),
      source: match[2],
      text: match[3]
    };
  }
  var level = "info";
  if (/^(ERROR|FAILED)/i.test(value)) level = "error";
  else if (/^(CATATAN|PERINGATAN|WARN)/i.test(value)) level = "warn";
  return {
    level: level,
    source: String(defaultSource || "JOB").toUpperCase(),
    text: value
  };
}

export function logLine(text, source) {
  var parsed = parseLogLine(text, source);
  addLog(parsed.text, parsed.level, parsed.source);
}

export function reportError(error) {
  var message = error && error.message ? (error.message) : String(error);
  if (error && error.status) {
    message = "HTTP " + error.status + ": " + message;
  }
  if (error && error.requestId) {
    message += " [rid " + error.requestId + "]";
  }
  addLog(message, "error", "UI");
  toast(message);
  return message;
}

function elementLabel(element) {
  if (!element) return "";
  var parts = [];
  if (element.id) parts.push("#" + element.id);
  var text = element.getAttribute("aria-label") ||
    element.getAttribute("title") ||
    (element.innerText || "");
  text = String(text || "").replace(/\s+/g, " ").trim();
  if (text) parts.push(text.slice(0, 100));
  if (!parts.length && element.tagName) parts.push(element.tagName.toLowerCase());
  return parts.join(" ");
}

function isSensitiveField(element) {
  var marker = [
    element.id || "",
    element.getAttribute("name") || "",
    element.getAttribute("autocomplete") || ""
  ].join(" ");
  return element.type === "password" ||
    /(password|secret|token|client|rls|credential|api[-_ ]?key)/i.test(marker);
}

function fieldValue(element) {
  if (element.type === "checkbox" || element.type === "radio") {
    return element.checked ? "checked" : "unchecked";
  }
  if (element.type === "password" || isSensitiveField(element)) {
    return "<redacted>";
  }
  return String(element.value || "").slice(0, 120);
}

export function installActionLogging() {
  if (actionLoggingInstalled) return;
  actionLoggingInstalled = true;

  document.addEventListener("click", function (event) {
    var target = event.target && event.target.closest
      ? event.target.closest("button, [role='tab'], .nav-item, .combo-option, tr.item-row, tr.group-row, .result-item")
      : null;
    if (!target || target.closest("#consoleDock, [data-log-ignore]")) return;
    if (target.matches("input, textarea, select")) return;
    addLog("click " + elementLabel(target), "info", "UI");
  }, true);

  document.addEventListener("change", function (event) {
    var target = event.target;
    if (!target || !target.matches ||
        !target.matches("select, input[type='checkbox'], input[type='radio'], input[type='date'], input[type='text'], input[type='search']")) {
      return;
    }
    if (target.closest("#consoleBody, [data-log-ignore]")) return;
    addLog(
      "change " + elementLabel(target) + " = " + fieldValue(target),
      "info",
      "UI"
    );
  }, true);

  window.addEventListener("error", function (event) {
    var where = event.filename
      ? " (" + event.filename + ":" + (event.lineno || 0) + ")"
      : "";
    addLog("Unhandled error: " + (event.message || "unknown") + where, "error", "UI");
  });

  window.addEventListener("unhandledrejection", function (event) {
    var reason = event.reason;
    var message = reason && reason.message ? reason.message : String(reason || "unknown");
    addLog("Unhandled promise rejection: " + message, "error", "UI");
  });
}

export function connectSessionLog() {
  if (!apiReady() || !api().streamLogs || sessionLogStream) return;
  sessionLogStream = api().streamLogs({
    onLog: function (line, index) {
      sessionLogRetry = 0;
      sessionLogIndex = Math.max(sessionLogIndex, Number(index || 0) + 1);
      logLine(line, "APP");
    },
    onError: function (error) {
      sessionLogStream = null;
      addLog(error.message + " Retrying…", "warn", "APP");
      if (sessionLogRetry >= 10) return;
      sessionLogRetry += 1;
      window.setTimeout(connectSessionLog, 3000);
    }
  }, sessionLogIndex);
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
    state.consoleFollow = true;
    var scroller = document.getElementById("consoleBody");
    scroller.scrollTop = scroller.scrollHeight;
  }
  updateConsoleJump();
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
    toast(message);
    if (options.onError) options.onError(snapshot || {}, message);
  } else if (status === "cancelled") {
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
  // Job selesai; jangan biarkan snapshot/result besar menahan memori browser.
  state.lastJob = null;
}

function pollJob(jobId, options) {
  var timer = 0;
  function check() {
    api().get("/api/jobs/" + encodeURIComponent(jobId)).then(function (snapshot) {
      if (snapshot.status === "running") return;
      window.clearInterval(timer);
      clearJobState();
      if (options.button) options.button.disabled = false;
      (snapshot.log || []).slice(state.jobLogCount || 0).forEach(function (line) {
        logLine(line, "JOB");
      });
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
  addLog((options.label || "Job") + " started.", "info", "UI");
  if (options.button) options.button.disabled = true;
  state.jobPending = true;
  api().post(options.path, options.body || {}).then(function (data) {
    state.jobPending = false;
    state.jobId = data.job_id;
    state.jobStream = api().streamJob(data.job_id, {
      onLog: function (line) {
        state.jobLogCount += 1;
        logLine(line, "JOB");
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
          "warn",
          "JOB"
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
