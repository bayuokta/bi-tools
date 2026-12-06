import { s } from "../styles/classes";
import { Select } from "../components/Select";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  Download,
  FileJson,
  GitCompare,
  Play,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  exportCompareCsv,
  fetchAnalysisDatasets,
  fetchCompareState,
  generateCompareScript,
} from "../api/endpoints";
import type {
  CompareItem,
  CompareOptions,
  CompareResult,
  CompareSideSpec,
  CompareState,
} from "../api/types";
import { useJobRunner } from "../hooks/useJobRunner";
import { toast } from "../state/toast";

const DEFAULT_OPTIONS: CompareOptions = {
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
  measure_dependencies: true,
};

const OPTION_LABELS: Array<[keyof CompareOptions, string]> = [
  ["measures", "Measures"],
  ["relationships", "Relationships"],
  ["expressions", "Expressions"],
  ["roles", "Roles"],
  ["perspectives", "Perspectives"],
  ["cultures", "Cultures"],
  ["partitions", "Partitions"],
  ["annotations", "Annotations"],
  ["lineage_tag", "Lineage tag"],
  ["tmsl", "TMSL"],
  ["measure_dependencies", "Measure dependencies"],
];

const STATUS_LABELS: Record<string, string> = {
  same: "Same",
  different: "Different",
  source_only: "Source only",
  target_only: "Target only",
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function validSide(side: CompareSideSpec): boolean {
  if (side.type === "desktop") {
    return Boolean(side.port && side.catalog);
  }
  return Boolean(side.workspace_id && side.dataset_id);
}

function sameSide(source: CompareSideSpec, target: CompareSideSpec): boolean {
  if (source.type !== target.type) return false;
  if (source.type === "desktop") {
    return source.port === target.port && source.catalog === target.catalog;
  }
  return (
    source.workspace_id === target.workspace_id &&
    source.dataset_id === target.dataset_id
  );
}

function sideLabel(side: CompareSideSpec, state: CompareState | undefined): string {
  if (side.type === "desktop") {
    const instance = state?.instances.find(
      (item) => item.port === side.port && item.catalog === side.catalog,
    );
    return instance?.label || (side.port ? `localhost:${side.port}` : "Desktop");
  }
  const workspace = state?.workspaces.find((item) => item.id === side.workspace_id);
  return [workspace?.name || side.workspace_name, side.dataset_name]
    .filter(Boolean)
    .join(" / ");
}

interface SideEditorProps {
  label: string;
  side: CompareSideSpec;
  state: CompareState;
  onChange: (side: CompareSideSpec) => void;
}

function SideEditor({ label, side, state, onChange }: SideEditorProps) {
  const workspaceId = side.type === "dataset" ? side.workspace_id ?? "" : "";
  const datasets = useQuery({
    queryKey: ["compare-datasets", workspaceId],
    queryFn: () => fetchAnalysisDatasets(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const modelOptions = datasets.data?.datasets ?? [];
  const instanceValue =
    side.type === "desktop" ? `${side.port ?? 0}|${side.catalog ?? ""}` : "";

  return (
    <article className={s("card compare-side")}>
      <div className={s("compare-side-head")}>
        <span className={s("compare-side-badge")}>{label === "Source" ? "S" : "T"}</span>
        <span className={s("compare-side-title")}>{label}</span>
      </div>
      <label className={s("field")}>
        <span>Source type</span>
        <Select
          value={side.type}
          onChange={(event) => {
            if (event.target.value === "desktop") {
              const instance = state.instances.length === 1 ? state.instances[0] : null;
              onChange({
                type: "desktop",
                port: instance?.port,
                catalog: instance?.catalog ?? "",
              });
            } else {
              onChange({ type: "dataset" });
            }
          }}
        >
          <option value="dataset">Workspace semantic model</option>
          <option value="desktop">Power BI Desktop</option>
        </Select>
      </label>

      {side.type === "dataset" ? (
        <>
          <label className={s("field")}>
            <span>Workspace</span>
            <Select
              value={workspaceId}
              onChange={(event) => {
                const workspace = state.workspaces.find(
                  (item) => item.id === event.target.value,
                );
                onChange({
                  type: "dataset",
                  workspace_id: event.target.value,
                  workspace_name: workspace?.name ?? "",
                  dataset_id: "",
                  dataset_name: "",
                });
              }}
            >
              <option value="">Choose a workspace</option>
              {state.workspaces.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </Select>
          </label>
          <label className={s("field")}>
            <span>Semantic model</span>
            <Select
              value={side.dataset_id ?? ""}
              disabled={!workspaceId || datasets.isLoading}
              onChange={(event) => {
                const dataset = modelOptions.find(
                  (item) => item.id === event.target.value,
                );
                onChange({
                  ...side,
                  dataset_id: event.target.value,
                  dataset_name: dataset?.name ?? "",
                });
              }}
            >
              <option value="">
                {datasets.isLoading ? "Loading..." : "Choose a semantic model"}
              </option>
              {modelOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label || item.name || item.id}
                </option>
              ))}
            </Select>
          </label>
          {workspaceId ? (
            <div className={s("card-actions")}>
              <button
                className={s("text-button")}
                type="button"
                onClick={() => void datasets.refetch()}
                disabled={datasets.isFetching}
              >
                <RefreshCw size={13} /> Reload models
              </button>
            </div>
          ) : null}
          {datasets.error ? (
            <p className={s("error-text")}>{errorText(datasets.error)}</p>
          ) : null}
        </>
      ) : (
        <>
          <label className={s("field")}>
            <span>Desktop instance</span>
            <Select
              value={instanceValue}
              onChange={(event) => {
                const [port, catalog] = event.target.value.split("|");
                onChange({
                  type: "desktop",
                  port: Number(port),
                  catalog,
                });
              }}
            >
              <option value="0|">Choose an instance</option>
              {state.instances.map((item) => (
                <option key={`${item.port}|${item.catalog}`} value={`${item.port}|${item.catalog}`}>
                  {item.label}
                </option>
              ))}
            </Select>
          </label>
          <p className={s("helper")}>
            {state.instance_hint || "Open a .pbix file in Power BI Desktop."}
          </p>
        </>
      )}

      <p className={s("helper")}>Selected: {sideLabel(side, state) || "-"}</p>
    </article>
  );
}

export function CompareView() {
  const state = useQuery({ queryKey: ["compare-state"], queryFn: fetchCompareState });
  const [source, setSource] = useState<CompareSideSpec>({ type: "dataset" });
  const [target, setTarget] = useState<CompareSideSpec>({ type: "dataset" });
  const [options, setOptions] = useState<CompareOptions>(DEFAULT_OPTIONS);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const runner = useJobRunner();
  const actionRef = useRef("");
  const handledRef = useRef("");

  useEffect(() => {
    if (!runner.jobId) return;
    const status = runner.snapshot?.status;
    if (!status || status === "running") return;
    const key = `${runner.jobId}:${status}`;
    if (handledRef.current === key) return;
    handledRef.current = key;
    if (actionRef.current !== "compare") return;
    actionRef.current = "";
    if (status === "done") {
      const value = runner.snapshot?.result as CompareResult | null;
      if (value && Array.isArray(value.items)) {
        setResult(value);
        const first = value.items.find((item) => item.status !== "same");
        setSelectedId(first?.id ?? value.items[0]?.id ?? "");
        toast(
          `Comparison finished: ${value.stats.different} different, ` +
            `${value.stats.source_only} source only, ${value.stats.target_only} target only`,
        );
      }
    } else {
      toast("Comparison failed");
    }
  }, [runner.jobId, runner.snapshot?.result, runner.snapshot?.status]);

  const types = useMemo(
    () => Object.keys(result?.stats.by_type ?? {}).sort(),
    [result],
  );

  const items = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (result?.items ?? []).filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (
        term &&
        ![item.type, item.parent, item.name, item.key, item.source_name, item.target_name]
          .join(" ")
          .toLowerCase()
          .includes(term)
      ) {
        return false;
      }
      return true;
    });
  }, [query, result, statusFilter, typeFilter]);

  const selected = result?.items.find((item) => item.id === selectedId) ?? null;

  const run = async () => {
    if (!validSide(source) || !validSide(target)) {
      toast("Choose a source and target model first");
      return;
    }
    if (sameSide(source, target)) {
      toast("Source and target cannot be the same model");
      return;
    }
    actionRef.current = "compare";
    const started = await runner.start({
      path: "/api/compare/run",
      body: { source, target, options },
    });
    if (!started) toast("Comparison could not start");
  };

  const exportCsv = async () => {
    try {
      const data = await exportCompareCsv();
      toast(`CSV written: ${data.path}`);
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  const exportScript = async () => {
    try {
      const data = await generateCompareScript();
      toast(`Script written: ${data.path}`);
    } catch (cause) {
      toast(errorText(cause));
    }
  };

  return (
    <section className={s("view")}>
      <header className={s("view-header")}>
        <div>
          <h2>Compare model</h2>
          <p>
            Compare two semantic models from Power BI Service or Desktop: tables,
            measures, relationships, and expressions. Comparison is read-only; no
            changes are made to the target.
          </p>
        </div>
        <div className={s("card-actions")}>
          <button
            className={s("button")}
            type="button"
            onClick={() => void state.refetch()}
            disabled={state.isFetching}
          >
            <RefreshCw size={14} /> Reload
          </button>
        </div>
      </header>

      {state.isLoading ? <p className={s("muted")}>Loading compare state...</p> : null}
      {state.error ? <p className={s("error-text")}>{errorText(state.error)}</p> : null}
      {state.data?.hint ? <p className={s("helper")}>{state.data.hint}</p> : null}

      {state.data ? (
        <div className={s("card-grid")}>
          <div className={s("compare-grid card-wide")}>
            <SideEditor
              label="Source"
              side={source}
              state={state.data}
              onChange={setSource}
            />
            <div className={s("compare-switch")}>
              <span className={s("compare-switch-line")} />
              <button
                className={s("button compare-switch-button")}
                type="button"
                title="Swap source and target"
                aria-label="Swap source and target"
                onClick={() => {
                  setSource(target);
                  setTarget(source);
                }}
              >
                <ArrowLeftRight size={14} />
              </button>
              <span className={s("compare-switch-line")} />
            </div>
            <SideEditor
              label="Target"
              side={target}
              state={state.data}
              onChange={setTarget}
            />
          </div>

          <article className={s("card card-wide")}>
            <div className={s("card-head")}>
              <GitCompare size={16} /> Options
            </div>
            <div className={s("option-grid")}>
              {OPTION_LABELS.map(([key, label]) => (
                <label className={s("check")} key={key}>
                  <input
                    type="checkbox"
                    checked={options[key]}
                    onChange={(event) =>
                      setOptions((current) => ({
                        ...current,
                        [key]: event.target.checked,
                      }))
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className={s("card-actions")}>
              <button
                className={s("button")}
                type="button"
                disabled={runner.busy}
                onClick={() => void run()}
              >
                <Play size={14} />
                {runner.busy ? "Comparing..." : "Run comparison"}
              </button>
              <button
                className={s("button")}
                type="button"
                disabled={!result}
                onClick={() => void exportCsv()}
              >
                <Download size={14} /> Export CSV
              </button>
              <button
                className={s("button")}
                type="button"
                disabled={!result}
                onClick={() => void exportScript()}
              >
                <FileJson size={14} /> Generate script
              </button>
              {runner.busy ? (
                <button
                  className={s("button")}
                  type="button"
                  onClick={() => void runner.cancel()}
                >
                  <XCircle size={14} /> Cancel
                </button>
              ) : null}
            </div>
            <p className={s("helper")}>Read-only: no TMSL write or apply action.</p>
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
                {runner.logs.slice(-8).map((line, index) => (
                  <div key={`${index}-${line}`}>{line}</div>
                ))}
                {!runner.logs.length ? (
                  <span className={s("muted")}>Waiting for logs...</span>
                ) : null}
              </div>
            </article>
          ) : null}

          {result ? (
            <>
              <article className={s("card card-wide")}>
                <div className={s("card-head")}>
                  <GitCompare size={16} /> Statistics
                </div>
                <div className={s("stats-row")}>
                  <Stat label="Total" value={result.stats.total} />
                  <Stat label="Same" value={result.stats.same} tone="ok" />
                  <Stat label="Different" value={result.stats.different} tone="warn" />
                  <Stat label="Source only" value={result.stats.source_only} tone="warn" />
                  <Stat label="Target only" value={result.stats.target_only} tone="warn" />
                </div>
                <p className={s("helper")}>
                  {result.source.label} → {result.target.label} · generated{" "}
                  {result.generated_at}
                </p>
                {result.warnings.length ? (
                  <ul className={s("warning-list")}>
                    {result.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : null}
              </article>

              <div className={s("compare-results card-wide")}>
              <article className={s("card")}>
                <div className={s("card-head")}>
                  <GitCompare size={16} /> Items
                </div>
                <div className={s("filter-row")}>
                  <label className={s("field")}>
                    <span>Status</span>
                    <Select
                      value={statusFilter}
                      onChange={(event) => setStatusFilter(event.target.value)}
                    >
                      <option value="all">All statuses</option>
                      {Object.entries(STATUS_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className={s("field")}>
                    <span>Type</span>
                    <Select
                      value={typeFilter}
                      onChange={(event) => setTypeFilter(event.target.value)}
                    >
                      <option value="all">All types</option>
                      {types.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className={s("field")}>
                    <span>Search</span>
                    <span className={s("search-field")}>
                      <Search size={13} />
                      <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Name, type, parent"
                      />
                    </span>
                  </label>
                </div>
                <div className={s("compare-table-wrap")}>
                  <table className={s("mini-table compare-table")}>
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Type</th>
                        <th>Parent</th>
                        <th>Name</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item) => (
                        <tr
                          key={item.id}
                          className={s(selectedId === item.id ? "is-selected" : "")}
                          onClick={() => setSelectedId(item.id)}
                        >
                          <td>
                            <span className={s(`status-pill status-${item.status}`)}>
                              {STATUS_LABELS[item.status] || item.status}
                            </span>
                          </td>
                          <td>{item.type}</td>
                          <td>{item.parent || "-"}</td>
                          <td className={s("mono")}>{item.name || item.key}</td>
                          <td>{item.action}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className={s("helper")}>{items.length} item(s) shown.</p>
              </article>

              <article className={s("card card-wide")}>
                <div className={s("card-head")}>
                  <GitCompare size={16} /> Definition diff
                </div>
                {selected ? (
                  <ItemDiff item={selected} />
                ) : (
                  <p className={s("muted")}>Select an item to see its diff.</p>
                )}
              </article>
              </div>
            </>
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
  value: number;
  tone?: "ok" | "warn";
}) {
  return (
    <div className={s(`stat${tone ? ` tone-${tone}` : ""}`)}>
      <span>{label}</span>
      <strong>{new Intl.NumberFormat("en-US").format(value)}</strong>
    </div>
  );
}

function ItemDiff({ item }: { item: CompareItem }) {
  const stats = item.diff.stats;
  return (
    <>
      <p className={s("status-text")}>
        <span className={s(`status-pill status-${item.status}`)}>
          {STATUS_LABELS[item.status] || item.status}
        </span>
        <span className={s("mono")}>{item.type}</span>
        <span>{item.name || item.key}</span>
        <span className={s("muted")}>
          +{stats.added} / -{stats.removed} / ~{stats.changed}
        </span>
      </p>
      <div className={s("diff-table-wrap")}>
        <table className={s("diff-table")}>
          <tbody>
            {item.diff.rows.map((row, index) => (
              <tr key={`${item.id}-${index}`} className={s(`diff-${row.kind}`)}>
                <td className={s("ln")}>{row.source?.number ?? ""}</td>
                <td className={s("diff-source")}>
                  {row.source
                    ? row.source.segments
                      ? row.source.segments.map((segment, offset) => (
                          <span
                            key={offset}
                            className={s(segment.changed ? "diff-inline" : "")}
                          >
                            {segment.text}
                          </span>
                        ))
                      : row.source.text
                    : ""}
                </td>
                <td className={s("ln")}>{row.target?.number ?? ""}</td>
                <td className={s("diff-target")}>
                  {row.target
                    ? row.target.segments
                      ? row.target.segments.map((segment, offset) => (
                          <span
                            key={offset}
                            className={s(segment.changed ? "diff-inline" : "")}
                          >
                            {segment.text}
                          </span>
                        ))
                      : row.target.text
                    : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
