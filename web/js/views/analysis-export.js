/* Ekspor halaman Analisa: lineage (node/edge), dependensi, objek JSON/XLSX,
 * uses XLSX, seluruh tab workbook, dan teks Mermaid untuk graph lineage. */

import { getSelectValue } from "../core/combo.js";
import { state } from "../core/state.js";
import { api, apiReady } from "../core/api.js";
import { toast } from "../core/ui.js";
import { reportError } from "../core/jobs.js";
import {
  copyTextValue,
} from "./analysis-menu.js";
import {
  analysisLineageMermaid,
} from "./analysis-lineage-dialog.js";
import {
  analysisExportTableSources,
} from "./analysis-sources.js";

  export function analysisExportLineage(target, format) {
    if (!apiReady()) return;
    api().post("/api/analysis/lineage/export", {
      dataset_id: getSelectValue("modelSelect"),
      kind: target.kind,
      table: target.table,
      name: target.name,
      direction: "both",
      category: "all",
      format: format === "json" ? "json" : "csv"
    }).then(function (data) {
      var paths = data.paths || [];
      var path = paths.filter(function (item) {
        return format === "json"
          ? /\.json$/i.test(item) : /_nodes\.csv$/i.test(item);
      })[0] || paths[0];
      if (!path) return;
      toast("Export: " + path);
      api().post("/api/files/open", { path: path, mode: "open" }).catch(function () {});
    }).catch(reportError);
  }
  export function analysisExportDependencies(target) {
    if (!apiReady()) return;
    api().post("/api/analysis/dependencies/export", {
      dataset_id: getSelectValue("modelSelect"),
      kind: target.kind,
      table: target.table,
      name: target.name
    }).then(function (data) {
      if (!data.path) return;
      if (!data.rows) {
        toast("No dependencies");
        return;
      }
      toast("Export: " + data.path);
      api().post("/api/files/open", { path: data.path, mode: "open" }).catch(function () {});
    }).catch(reportError);
  }
  export function analysisExportObject(target, mode) {
    if (!apiReady()) return;
    api().post("/api/analysis/export/object", {
      dataset_id: getSelectValue("modelSelect"),
      kind: target.kind,
      table: target.table,
      name: target.name,
      mode: mode
    }).then(function (data) {
      if (!data.path) return;
      toast("Export: " + data.path);
      api().post("/api/files/open", { path: data.path, mode: "open" }).catch(function () {});
    }).catch(reportError);
  }
  export function analysisExportUses(target) {
    if (!apiReady()) return;
    api().post("/api/analysis/export/uses", {
      dataset_id: getSelectValue("modelSelect"),
      kind: target.kind,
      table: target.table,
      name: target.name
    }).then(function (data) {
      if (!data.path) return;
      toast("Export: " + data.path);
      api().post("/api/files/open", { path: data.path, mode: "open" }).catch(function () {});
    }).catch(reportError);
  }
  export function analysisCopyMermaid(target) {
    if (!apiReady()) return;
    var datasetId = getSelectValue("modelSelect");
    if (!datasetId) return;
    var path = "/api/analysis/lineage?dataset_id=" + encodeURIComponent(datasetId) +
      "&kind=" + encodeURIComponent(target.kind) +
      "&table=" + encodeURIComponent(target.table) +
      "&name=" + encodeURIComponent(target.name) +
      "&direction=both&category=all&depth=4";
    api().get(path).then(function (graph) {
      copyTextValue(analysisLineageMermaid(graph));
    }).catch(reportError);
  }
  export function analysisExport() {
    if (state.analysisTab === "sources") {
      analysisExportTableSources();
      return;
    }
    if (!apiReady() || !getSelectValue("modelSelect")) {
      toast("Choose a semantic model first");
      return;
    }
    var tab = state.analysisTab || "all";
    if (tab !== "all" && tab !== "tables" && tab !== "report" &&
        tab !== "relationships" && tab !== "dax" && tab !== "m" &&
        tab !== "bestpractice" && tab !== "unloaded" && tab !== "health" &&
        tab !== "roles") {
      toast("Coming soon");
      return;
    }
    api().post("/api/analysis/export", {
      dataset_id: getSelectValue("modelSelect"),
      tab: tab
    }).then(function (data) {
      toast("Export: " + data.path);
      api().post("/api/files/open", { path: data.path, mode: "open" })
        .catch(function () {});
    }).catch(reportError);
  }
