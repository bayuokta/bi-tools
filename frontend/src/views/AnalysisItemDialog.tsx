import { s } from "../styles/classes";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCopy, Database, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { fetchAnalysisDetails } from "../api/endpoints";
import type {
  AnalysisItemKind,
  AnalysisRawMetadataPayload,
} from "../api/types";
import { Modal } from "../components/Modal";
import { useJobRunner } from "../hooks/useJobRunner";
import { copyText } from "../lib/clipboard";
import { toast } from "../state/toast";
import {
  dependencyRows,
  itemLabel,
  rowText,
} from "./analysis-utils";

type TabId = "properties" | "usage" | "dependencies" | "raw";

const PROPERTY_ORDER = [
  "name",
  "type",
  "table_name",
  "model_name",
  "status",
  "reason",
  "description",
  "display_folder",
  "format_string",
  "data_type_str",
  "summarize_by_str",
  "data_category",
  "cardinality",
  "rows",
  "id",
  "size",
  "size_data",
  "size_hierarchy",
  "size_dictionary",
  "lineage_tag",
  "levels",
  "level_count",
  "annotation",
];

const HIDDEN_KEYS = new Set([
  "kind",
  "expression",
  "unsupported",
  "kpi",
  "dynamic_format",
  "is_user_aware",
]);

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function primitive(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function DependencyTable({
  label,
  rows,
}: {
  label: string;
  rows: Record<string, unknown>[];
}) {
  const columns = useMemo(() => {
    const keys: string[] = [];
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (!keys.includes(key) && primitive(row[key])) keys.push(key);
      }
    }
    return keys;
  }, [rows]);
  if (!rows.length) return null;
  return (
    <section className={s("usage-group")}>
      <h4>
        {label} <span className={s("tab-count")}>{rows.length}</span>
      </h4>
      <div className={s("compare-table-wrap")}>
        <table className={s("mini-table")}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column}>{column.replaceAll("_", " ")}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 300).map((row, index) => (
              <tr key={index}>
                {columns.map((column) => (
                  <td key={column}>{rowText(row[column])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 300 ? (
        <p className={s("helper")}>Showing the first 300 of {rows.length} rows.</p>
      ) : null}
    </section>
  );
}

export function AnalysisItemDialog({
  datasetId,
  kind,
  table,
  name,
  initialTab = "properties",
  onClose,
}: {
  datasetId: string;
  kind: AnalysisItemKind;
  table: string;
  name: string;
  initialTab?: TabId;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<TabId>(initialTab);
  const [raw, setRaw] = useState<AnalysisRawMetadataPayload | null>(null);
  const runner = useJobRunner();
  const handledRef = useRef("");

  const query = useQuery({
    queryKey: ["analysis-details", datasetId, kind, table, name],
    queryFn: () => fetchAnalysisDetails({ dataset_id: datasetId, kind, table, name }),
    retry: false,
  });

  const details = query.data?.details;
  const label = itemLabel(kind, table, name);

  useEffect(() => {
    if (!runner.jobId) return;
    const status = runner.snapshot?.status;
    if (!status || status === "running") return;
    const key = `${runner.jobId}:${status}`;
    if (handledRef.current === key) return;
    handledRef.current = key;
    if (status === "done") {
      setRaw(runner.snapshot?.result as AnalysisRawMetadataPayload | null);
    } else {
      toast("Raw metadata failed");
    }
  }, [runner.jobId, runner.snapshot?.result, runner.snapshot?.status]);

  const properties = useMemo(() => {
    if (!details) return [] as Array<[string, unknown]>;
    const entries = Object.entries(details).filter(
      ([key, value]) =>
        !HIDDEN_KEYS.has(key) &&
        !key.endsWith("_dependencies") &&
        !key.startsWith("is_") &&
        primitive(value),
    );
    entries.sort((left, right) => {
      const a = PROPERTY_ORDER.indexOf(left[0]);
      const b = PROPERTY_ORDER.indexOf(right[0]);
      return (a < 0 ? 999 : a) - (b < 0 ? 999 : b);
    });
    return entries;
  }, [details]);

  const flags = useMemo(() => {
    if (!details) return [] as Array<[string, unknown]>;
    return Object.entries(details).filter(
      ([key, value]) => key.startsWith("is_") && primitive(value),
    );
  }, [details]);

  const dependencyGroups = useMemo(() => {
    if (!details) return [] as Array<[string, Record<string, unknown>[]]>;
    return Object.entries(details)
      .filter(([key]) => key.endsWith("_dependencies"))
      .map(([key, value]) => [key, dependencyRows(value)] as const)
      .filter(([, rows]) => rows.length > 0);
  }, [details]);

  const expression = String(details?.expression ?? "").trim();
  const unsupported = Array.isArray(details?.unsupported)
    ? (details?.unsupported as string[])
    : [];

  const loadRaw = async () => {
    const started = await runner.start({
      path: "/api/analysis/raw-metadata",
      body: { dataset_id: datasetId, kind, table, name },
    });
    if (!started) {
      toast("Raw metadata could not start; another job may be running");
    }
  };

  const copy = async (text: string, message: string) => {
    if (await copyText(text)) toast(message);
    else toast("Copy failed");
  };

  return (
    <Modal title={label} subtitle="Analysis item details" onClose={onClose} wide>
      <div className={s("analysis-tabs")}>
        {(
          [
            ["properties", "Properties"],
            ["usage", "Usage"],
            ["dependencies", "Dependencies"],
            ["raw", "Raw JSON"],
          ] as Array<[TabId, string]>
        ).map(([id, text]) => (
          <button
            key={id}
            type="button"
            className={s(`tab-button${tab === id ? " is-active" : ""}`)}
            onClick={() => setTab(id)}
          >
            {text}
          </button>
        ))}
      </div>

      {query.isLoading ? <p className={s("muted")}>Loading details...</p> : null}
      {query.error ? <p className={s("error-text")}>{errorText(query.error)}</p> : null}

      {details && tab === "properties" ? (
        <>
          <dl className={s("detail-list")}>
            {properties.map(([key, value]) => (
              <div key={key} className={s("detail-row")}>
                <dt>{key.replaceAll("_", " ")}</dt>
                <dd title={rowText(value)}>{rowText(value)}</dd>
              </div>
            ))}
          </dl>
          {flags.length ? (
            <>
              <p className={s("helper")}>Flags</p>
              <div className={s("flag-grid")}>
                {flags.map(([key, value]) => (
                  <span key={key} className={s("flag-item")}>
                    <span>{key.replaceAll("_", " ")}</span>
                    <strong>{rowText(value)}</strong>
                  </span>
                ))}
              </div>
            </>
          ) : null}
          {expression ? (
            <>
              <p className={s("helper")}>Expression</p>
              <div className={s("code-cell")}>
                <button
                  className={s("copy-code")}
                  type="button"
                  onClick={() => void copy(expression, "Expression copied")}
                  title="Copy expression"
                >
                  <ClipboardCopy size={13} />
                </button>
                <pre>{expression}</pre>
              </div>
            </>
          ) : null}
          {unsupported.length ? (
            <>
              <p className={s("helper")}>Not reported as used by this tool</p>
              <ul className={s("warning-list")}>
                {unsupported.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}

      {details && tab === "usage" ? (
        <div className={s("usage-groups")}>
          {dependencyGroups.filter(([key]) => key !== "model_dependencies")
            .length ? (
            dependencyGroups
              .filter(([key]) => key !== "model_dependencies")
              .map(([key, rows]) => (
                <DependencyTable
                  key={key}
                  label={key.replaceAll("_", " ").replace(" dependencies", "")}
                  rows={rows}
                />
              ))
          ) : (
            <p className={s("muted")}>No report or filter usage recorded.</p>
          )}
        </div>
      ) : null}

      {details && tab === "dependencies" ? (
        <div className={s("usage-groups")}>
          {dependencyGroups.length ? (
            dependencyGroups.map(([key, rows]) => (
              <DependencyTable
                key={key}
                label={key.replaceAll("_", " ").replace(" dependencies", "")}
                rows={rows}
              />
            ))
          ) : (
            <p className={s("muted")}>No model dependencies recorded.</p>
          )}
        </div>
      ) : null}

      {tab === "raw" ? (
        <div className={s("usage-groups")}>
          <div className={s("card-actions")}>
            <button
              className={s("button")}
              type="button"
              disabled={runner.busy}
              onClick={() => void loadRaw()}
            >
              {runner.busy ? <RefreshCw size={14} /> : <Database size={14} />}
              {runner.busy ? "Loading raw metadata..." : "Load raw metadata"}
            </button>
            <button
              className={s("button")}
              type="button"
              onClick={() =>
                void copy(JSON.stringify(details ?? {}, null, 2), "Details JSON copied")
              }
            >
              <ClipboardCopy size={14} /> Copy details JSON
            </button>
          </div>
          {runner.error ? <p className={s("error-text")}>{runner.error}</p> : null}
          {raw ? (
            <>
              <p className={s("helper")}>
                {raw.dmv} · {raw.found ? "row found" : "row not found"}
              </p>
              <div className={s("code-cell")}>
                <button
                  className={s("copy-code")}
                  type="button"
                  onClick={() =>
                    void copy(JSON.stringify(raw.row ?? raw, null, 2), "Raw metadata copied")
                  }
                  title="Copy raw metadata"
                >
                  <ClipboardCopy size={13} />
                </button>
                <pre>{JSON.stringify(raw.row ?? raw, null, 2)}</pre>
              </div>
            </>
          ) : null}
          {details ? (
            <>
              <p className={s("helper")}>Details JSON</p>
              <pre className={s("payload-json")}>{JSON.stringify(details, null, 2)}</pre>
            </>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
