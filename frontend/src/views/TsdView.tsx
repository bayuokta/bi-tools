import { s } from "../styles/classes";
import { Select } from "../components/Select";
import { useQuery } from "@tanstack/react-query";
import {
  FileText,
  FolderOpen,
  Play,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  fetchMetadataInstances,
  fetchMetadataWorkspaces,
  fetchTsdState,
  fetchWorkspaceContents,
  tsdPreviewUrl,
} from "../api/endpoints";
import type {
  MetadataInstance,
  ReportOption,
  TsdPipelineResult,
  TsdRunResult,
} from "../api/types";
import { useJobRunner } from "../hooks/useJobRunner";
import { toast } from "../state/toast";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sizeText(bytes: number | undefined): string {
  const value = Number(bytes ?? 0);
  if (!value) return "-";
  if (value >= 1048576) return `${(value / 1048576).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
}

function reportLabel(report: ReportOption): string {
  const id = String(report.id || "");
  return `${report.name}${id ? ` (${id.slice(0, 8)})` : ""}`;
}

function isPipelineResult(value: unknown): value is TsdPipelineResult {
  return Boolean(
    value &&
      typeof value === "object" &&
      "metadata" in (value as Record<string, unknown>) &&
      "tsd" in (value as Record<string, unknown>),
  );
}

function isTsdResult(value: unknown): value is TsdRunResult {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as { output?: unknown }).output === "string",
  );
}

export function TsdView() {
  const tsdState = useQuery({ queryKey: ["tsd-state"], queryFn: fetchTsdState });
  const workspaces = useQuery({
    queryKey: ["metadata-workspaces"],
    queryFn: fetchMetadataWorkspaces,
  });
  const instances = useQuery({
    queryKey: ["metadata-instances"],
    queryFn: fetchMetadataInstances,
  });

  const [source, setSource] = useState("service");
  const [scope, setScope] = useState("both");
  const [pbix, setPbix] = useState("");
  const [port, setPort] = useState("");
  const [reportWorkspace, setReportWorkspace] = useState("");
  const [reportId, setReportId] = useState("");
  const [modelWorkspace, setModelWorkspace] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [outDir, setOutDir] = useState("");
  const [reportName, setReportName] = useState("");
  const [outName, setOutName] = useState("");
  const [draft, setDraft] = useState(true);
  const [expandAll, setExpandAll] = useState(false);
  const [screenshots, setScreenshots] = useState(true);
  const [shotScope, setShotScope] = useState("both");
  const [shotScale, setShotScale] = useState("1");
  const [shotMobile, setShotMobile] = useState(true);
  const [decorative, setDecorative] = useState(false);
  const [rlsUsername, setRlsUsername] = useState("");
  const [rlsRoles, setRlsRoles] = useState("");
  const [result, setResult] = useState<TsdRunResult | null>(null);
  const [metadataResult, setMetadataResult] = useState<Record<string, unknown> | null>(null);
  const [pipelineError, setPipelineError] = useState("");
  const runner = useJobRunner();
  const actionRef = useRef("");
  const handledRef = useRef("");

  const reportContents = useQuery({
    queryKey: ["tsd-report-contents", reportWorkspace],
    queryFn: () => fetchWorkspaceContents(reportWorkspace),
    enabled: Boolean(reportWorkspace),
  });
  const modelContents = useQuery({
    queryKey: ["tsd-model-contents", modelWorkspace],
    queryFn: () => fetchWorkspaceContents(modelWorkspace),
    enabled: Boolean(modelWorkspace),
  });

  useEffect(() => {
    const state = tsdState.data;
    if (!state) return;
    setOutDir(state.form.out_dir);
    setReportName(state.form.report_name);
    setOutName(state.form.out_name);
    setDraft(state.form.draft);
    setExpandAll(state.form.expand_all);
    setScreenshots(state.form.screenshots);
    setShotScope(state.form.shot_scope);
    setShotScale(String(state.form.shot_scale));
    setShotMobile(state.form.shot_mobile);
    setDecorative(state.form.include_decorative);
    setRlsUsername(state.form.rls_username);
    setRlsRoles(state.form.rls_roles);
  }, [tsdState.data]);

  useEffect(() => {
    const items = instances.data?.instances ?? [];
    if (!port && items.length === 1) setPort(String(items[0].port));
  }, [instances.data, port]);

  useEffect(() => {
    if (source === "local") setScreenshots(false);
  }, [source]);

  useEffect(() => {
    if (!runner.jobId) return;
    const status = runner.snapshot?.status;
    if (!status || status === "running") return;
    const key = `${runner.jobId}:${status}`;
    if (handledRef.current === key) return;
    handledRef.current = key;
    const action = actionRef.current;
    actionRef.current = "";
    if (status === "done") {
      const value = runner.snapshot?.result;
      if (action === "generate" && isPipelineResult(value)) {
        setMetadataResult(value.metadata);
        setResult(value.tsd);
        setPipelineError(value.tsd_error || "");
        if (value.tsd_error) toast(value.tsd_error);
        else toast("TSD generated");
      } else if (action === "rebuild" && isTsdResult(value)) {
        setResult(value);
        setPipelineError("");
        toast("TSD document rebuilt");
      }
      void tsdState.refetch();
    } else if (action) {
      toast("TSD job failed");
    }
  }, [runner.jobId, runner.snapshot?.result, runner.snapshot?.status, tsdState]);

  const reports = reportContents.data?.reports ?? [];
  const datasets = modelContents.data?.datasets ?? [];
  const selectedReport = reports.find((item) => item.id === reportId);
  const selectedDataset = datasets.find((item) => item.id === datasetId);
  const instance = (instances.data?.instances ?? []).find(
    (item: MetadataInstance) => String(item.port) === port,
  );

  useEffect(() => {
    if (!selectedReport) return;
    if (!reportName) setReportName(selectedReport.name);
    const reportDataset = String(
      selectedReport.datasetId || selectedReport.dataset_id || "",
    );
    if (
      reportDataset &&
      reportWorkspace &&
      reportWorkspace === modelWorkspace &&
      !datasetId
    ) {
      setDatasetId(reportDataset);
    }
  }, [datasetId, modelWorkspace, reportName, reportWorkspace, selectedReport]);

  const form = tsdState.data?.form;
  const credentials = tsdState.data?.credentials_missing ?? [];
  const preview = result?.output ? tsdPreviewUrl(result.output) : "";
  const canRebuild = Boolean(
    form?.report_workbook &&
      form?.model_workbook &&
      tsdState.data?.status.report.exists &&
      tsdState.data?.status.model.exists,
  );
  const canGenerate = useMemo(() => {
    if (!form) return false;
    if (!outDir.trim()) return false;
    if (source === "local") {
      if (!pbix.trim()) return false;
      if (scope === "both" && !port) return false;
      return true;
    }
    if (!reportWorkspace || !reportId) return false;
    if (scope === "both" && (!modelWorkspace || !datasetId)) return false;
    return true;
  }, [datasetId, form, modelWorkspace, outDir, pbix, port, reportId, reportWorkspace, scope, source]);

  const tsdPayload = () => ({
    out_dir: outDir,
    report_name: reportName,
    out_name: outName,
    draft,
    expand_all: expandAll,
    screenshots: source === "service" && screenshots,
    rls_username: rlsUsername,
    rls_roles: rlsRoles,
    shot_scope: shotScope,
    shot_scale: Number(shotScale),
    shot_mobile: shotMobile,
    include_decorative: decorative,
    auto_install_browser: true,
    workspace_id: reportWorkspace,
    report_id: reportId,
  });

  const generate = async () => {
    if (!canGenerate) {
      toast("Complete the source and output fields first");
      return;
    }
    const metadata =
      source === "local"
        ? {
            source: "local",
            scope,
            pbix,
            port: scope === "both" ? Number(port) : undefined,
            catalog: instance?.catalog ?? "",
            out_dir: outDir,
          }
        : {
            source: "service",
            scope,
            report_workspace_id: reportWorkspace,
            report_workspace_name:
              workspaces.data?.workspaces.find((item) => item.id === reportWorkspace)
                ?.name ?? "",
            report_id: reportId,
            report_name: reportName,
            report_type: selectedReport?.reportType ?? "",
            model_workspace_id: modelWorkspace,
            model_workspace_name:
              workspaces.data?.workspaces.find((item) => item.id === modelWorkspace)
                ?.name ?? "",
            catalog: selectedDataset?.name ?? "",
            out_dir: outDir,
          };
    actionRef.current = "generate";
    setResult(null);
    setMetadataResult(null);
    setPipelineError("");
    const started = await runner.start({
      path: "/api/tsd/run-all",
      body: { metadata, tsd: tsdPayload() },
    });
    if (!started) toast("TSD generation could not start");
  };

  const rebuild = async () => {
    if (!form) return;
    actionRef.current = "rebuild";
    setResult(null);
    setMetadataResult(null);
    setPipelineError("");
    const started = await runner.start({
      path: "/api/tsd/run",
      body: {
        ...tsdPayload(),
        report_workbook: form.report_workbook,
        model_workbook: form.model_workbook,
        template_path: form.template_path,
        manual_path: form.manual_path,
        screenshots: false,
      },
    });
    if (!started) toast("TSD rebuild could not start");
  };

  return (
    <section className={s("view")}>
      <header className={s("view-header")}>
        <div>
          <h2>Generate TSD</h2>
          <p>
            One run extracts the report and semantic model metadata, captures
            screenshots when available, and renders the TSD document.
          </p>
        </div>
        <div className={s("card-actions")}>
          <label className={s("check")}>
            <input
              type="checkbox"
              checked={screenshots}
              disabled={source === "local"}
              onChange={(event) => setScreenshots(event.target.checked)}
            />
            <span>Capture screenshots</span>
          </label>
          <button
            className={s("button")}
            type="button"
            disabled={runner.busy || !canRebuild}
            onClick={() => void rebuild()}
          >
            <FileText size={14} /> Rebuild document
          </button>
          <button
            className={s("button primary")}
            type="button"
            disabled={runner.busy || !canGenerate}
            onClick={() => void generate()}
          >
            <Play size={14} /> {runner.busy ? "Working..." : "Generate TSD"}
          </button>
          {runner.busy ? (
            <button className={s("button")} type="button" onClick={() => void runner.cancel()}>
              <XCircle size={14} /> Cancel
            </button>
          ) : null}
          <button
            className={s("button")}
            type="button"
            title="Reload TSD state"
            aria-label="Reload TSD state"
            onClick={() => void tsdState.refetch()}
            disabled={tsdState.isFetching}
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </header>

      <div className={s("meta-steps")}>
        <div className={s("meta-step is-active")}>
          <span className={s("step-num")}>1</span>
          <div>
            <strong>Report &amp; model</strong>
            <span>{runner.busy ? "Running" : "Ready to extract"}</span>
          </div>
        </div>
        <div className={s("meta-step")}>
          <span className={s("step-num")}>2</span>
          <div>
            <strong>Screenshots</strong>
            <span>{screenshots ? "Enabled" : "Skipped"}</span>
          </div>
        </div>
        <div className={s("meta-step")}>
          <span className={s("step-num")}>3</span>
          <div>
            <strong>TSD document</strong>
            <span>{result ? "Rendered" : "Ready"}</span>
          </div>
        </div>
      </div>

      {tsdState.isLoading ? <p className={s("muted")}>Loading TSD state...</p> : null}
      {tsdState.error ? <p className={s("error-text")}>{errorText(tsdState.error)}</p> : null}
      {credentials.length ? (
        <p className={s("error-text")}>
          Credentials are incomplete: {credentials.join(", ")}. Complete them in
          Settings.
        </p>
      ) : null}

      {tsdState.data ? (
        <div className={s("card-grid")}>
          <article className={s("card card-wide")}>
            <div className={s("card-head")}>
              <FileText size={16} /> Source
            </div>
            <div className={s("segmented")} role="group" aria-label="Source type">
              <button
                className={s(`segmented-item${source === "service" ? " is-active" : ""}`)}
                type="button"
                onClick={() => setSource("service")}
              >
                Service
              </button>
              <button
                className={s(`segmented-item${source === "local" ? " is-active" : ""}`)}
                type="button"
                onClick={() => setSource("local")}
              >
                Desktop
              </button>
            </div>
            <div className={s("filter-row")}>
              <label className={s("field")}>
                <span>Scope</span>
                <Select value={scope} onChange={(event) => setScope(event.target.value)}>
                  <option value="both">Report + semantic model</option>
                  <option value="report">Report only</option>
                </Select>
              </label>
            </div>

            {source === "local" ? (
              <div className={s("filter-row")}>
                <label className={s("field grow")}>
                  <span>.pbix file</span>
                  <input
                    className={s("mono")}
                    value={pbix}
                    onChange={(event) => setPbix(event.target.value)}
                    placeholder="C:\\reports\\report.pbix"
                  />
                </label>
                <label className={s("field")}>
                  <span>Desktop instance</span>
                  <Select value={port} onChange={(event) => setPort(event.target.value)}>
                    <option value="">Choose an instance</option>
                    {(instances.data?.instances ?? []).map((item) => (
                      <option key={item.port} value={String(item.port)}>
                        {item.label}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
            ) : (
              <>
                <div className={s("filter-row")}>
                  <label className={s("field")}>
                    <span>Report workspace</span>
                    <Select
                      value={reportWorkspace}
                      onChange={(event) => {
                        setReportWorkspace(event.target.value);
                        setReportId("");
                      }}
                    >
                      <option value="">Choose a workspace</option>
                      {(workspaces.data?.workspaces ?? []).map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className={s("field grow")}>
                    <span>Report</span>
                    <Select value={reportId} onChange={(event) => setReportId(event.target.value)}>
                      <option value="">
                        {reportContents.isLoading ? "Loading..." : "Choose a report"}
                      </option>
                      {reports.map((item) => (
                        <option key={item.id} value={item.id}>
                          {reportLabel(item)}
                        </option>
                      ))}
                    </Select>
                  </label>
                </div>
                <div className={s("filter-row")}>
                  <label className={s("field")}>
                    <span>Model workspace</span>
                    <Select
                      value={modelWorkspace}
                      onChange={(event) => {
                        setModelWorkspace(event.target.value);
                        setDatasetId("");
                      }}
                    >
                      <option value="">Choose a workspace</option>
                      {(workspaces.data?.workspaces ?? []).map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className={s("field grow")}>
                    <span>Semantic model</span>
                    <Select
                      value={datasetId}
                      onChange={(event) => setDatasetId(event.target.value)}
                      disabled={!modelWorkspace || modelContents.isLoading}
                    >
                      <option value="">
                        {modelContents.isLoading ? "Loading..." : "Choose a semantic model"}
                      </option>
                      {datasets.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </Select>
                  </label>
                </div>
              </>
            )}
            {reportContents.error ? <p className={s("error-text")}>{errorText(reportContents.error)}</p> : null}
            {modelContents.error ? <p className={s("error-text")}>{errorText(modelContents.error)}</p> : null}
            {instances.data?.hint ? <p className={s("helper")}>{instances.data.hint}</p> : null}
          </article>

          <article className={s("card card-wide")}>
            <div className={s("card-head")}>
              <FolderOpen size={16} /> Output
            </div>
            <div className={s("filter-row")}>
              <label className={s("field grow")}>
                <span>Output folder</span>
                <input className={s("mono")} value={outDir} onChange={(event) => setOutDir(event.target.value)} />
              </label>
            </div>
          </article>

          <article className={s("card card-wide")}>
            <div className={s("card-head")}>
              <FileText size={16} /> Advanced options
            </div>
            <div className={s("advanced-grid")}>
            <section className={s("advanced-section")}>
              <h4>Document options</h4>
            <label className={s("field")}>
              <span>Report name</span>
              <input value={reportName} onChange={(event) => setReportName(event.target.value)} />
            </label>
            <label className={s("field")}>
              <span>Output file name</span>
              <input
                value={outName}
                onChange={(event) => setOutName(event.target.value)}
                placeholder={tsdState.data.paths.suggested_name}
              />
            </label>
            <label className={s("check")}>
              <input type="checkbox" checked={draft} onChange={(event) => setDraft(event.target.checked)} />
              <span>Draft document</span>
            </label>
            <label className={s("check")}>
              <input type="checkbox" checked={expandAll} onChange={(event) => setExpandAll(event.target.checked)} />
              <span>Expand all panels</span>
            </label>
            {!canRebuild ? (
              <p className={s("helper")}>
                Rebuild needs Report_Metadata.xlsx and Semantic_Model_Metadata.xlsx
                from a previous extraction.
              </p>
            ) : null}
            </section>

            <section className={s("advanced-section")}>
              <h4>Screenshot options</h4>
            <label className={s("check")}>
              <input
                type="checkbox"
                checked={screenshots}
                disabled={source === "local"}
                onChange={(event) => setScreenshots(event.target.checked)}
              />
              <span>Capture report screenshots</span>
            </label>
            <label className={s("field")}>
              <span>Scope</span>
              <Select value={shotScope} onChange={(event) => setShotScope(event.target.value)}>
                {(tsdState.data.scopes ?? []).map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </label>
            <label className={s("field")}>
              <span>Scale</span>
              <Select value={shotScale} onChange={(event) => setShotScale(event.target.value)}>
                {(tsdState.data.scales ?? []).map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </label>
            <label className={s("check")}>
              <input type="checkbox" checked={shotMobile} onChange={(event) => setShotMobile(event.target.checked)} />
              <span>Mobile layout screenshots</span>
            </label>
            <label className={s("check")}>
              <input type="checkbox" checked={decorative} onChange={(event) => setDecorative(event.target.checked)} />
              <span>Include decorative visuals</span>
            </label>
            <p className={s("helper")}>Screenshots are available for Service reports only.</p>
            </section>

            <section className={s("advanced-section")}>
              <h4>Row-level security</h4>
            <label className={s("field")}>
              <span>Username</span>
              <input value={rlsUsername} onChange={(event) => setRlsUsername(event.target.value)} />
            </label>
            <label className={s("field")}>
              <span>Roles</span>
              <input value={rlsRoles} onChange={(event) => setRlsRoles(event.target.value)} />
            </label>
            <p className={s("helper")}>Empty roles fall back to HO for TSD capture.</p>
            </section>
            </div>
          </article>

          <article className={s("card card-wide")}>
            <div className={s("card-head")}>
              <FileText size={16} /> Result summary
            </div>
            <div className={s("stats-row")}>
              <Stat label="Report workbook" value={tsdState.data.status.report.exists ? "Ready" : "Missing"} />
              <Stat label="Model workbook" value={tsdState.data.status.model.exists ? "Ready" : "Missing"} />
              <Stat label="Template" value={tsdState.data.status.template.exists ? "Ready" : "Missing"} />
              <Stat label="Output" value={tsdState.data.status.output.exists ? "Exists" : "New"} />
            </div>
            <p className={s("helper mono")}>
              Output: {tsdState.data.paths.out_file}
            </p>
            <p className={s("helper")}>
              Cache: {tsdState.data.status.cache.summary} ·{" "}
              {tsdState.data.status.cache.pages} pages /{" "}
              {tsdState.data.status.cache.visuals} visuals /{" "}
              {tsdState.data.status.cache.mobile} mobile
            </p>
          </article>

          {runner.jobId || runner.snapshot ? (
            <article className={s("card card-wide")}>
              <div className={s("card-head")}>
                <RefreshCw size={16} /> Job
              </div>
              <p className={s("status-text")}>
                {runner.snapshot?.status || (runner.busy ? "running" : "starting")}
                {runner.jobId ? ` · ${runner.jobId}` : ""}
              </p>
              {runner.error ? <p className={s("error-text")}>{runner.error}</p> : null}
              <div className={s("job-log")}>
                {runner.logs.slice(-10).map((line, index) => (
                  <div key={`${index}-${line}`}>{line}</div>
                ))}
                {!runner.logs.length ? <span className={s("muted")}>Waiting for logs...</span> : null}
              </div>
            </article>
          ) : null}

          {pipelineError ? <p className={s("error-text card-wide")}>{pipelineError}</p> : null}

          {result ? (
            <article className={s("card card-wide")}>
              <div className={s("card-head")}>
                <FileText size={16} /> Result
              </div>
              <div className={s("stats-row")}>
                <Stat label="Pages" value={result.pages ?? 0} />
                <Stat label="Visuals" value={result.visuals ?? 0} />
                <Stat label="Tables" value={result.tables ?? 0} />
                <Stat label="Measures" value={result.measures ?? 0} />
                <Stat label="Size" value={sizeText(result.size)} />
                <Stat label="TODO" value={result.todos ?? 0} tone={result.todos ? "warn" : "ok"} />
              </div>
              <p className={s("helper mono")}>Output: {result.output ?? "-"}</p>
              {result.screenshot_error ? (
                <p className={s("error-text")}>{result.screenshot_error}</p>
              ) : null}
              {metadataResult ? (
                <p className={s("helper")}>
                  Metadata: report {String(metadataResult.report_out || "-")} · model{" "}
                  {String(metadataResult.model_out || "-")}
                </p>
              ) : null}
              {preview ? (
                <div className={s("tsd-preview")}>
                  <iframe title="TSD preview" src={preview} />
                </div>
              ) : null}
            </article>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone?: "ok" | "warn";
}) {
  return (
    <div className={s(`stat${tone ? ` tone-${tone}` : ""}`)}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
