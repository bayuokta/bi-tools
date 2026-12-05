import { s } from "../styles/classes";
import { Select } from "../components/Select";
import { Play, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { AnalysisItemKind, AnalysisPreviewPayload } from "../api/types";
import { Modal } from "../components/Modal";
import { useJobRunner } from "../hooks/useJobRunner";
import { toast } from "../state/toast";
import { itemLabel, rowText } from "./analysis-utils";

const LIMITS = [10, 25, 50, 100, 200, 500];

export function AnalysisPreviewDialog({
  datasetId,
  kind,
  table,
  name,
  onClose,
}: {
  datasetId: string;
  kind: AnalysisItemKind;
  table: string;
  name: string;
  onClose: () => void;
}) {
  const [limit, setLimit] = useState(100);
  const [preview, setPreview] = useState<AnalysisPreviewPayload | null>(null);
  const runner = useJobRunner();
  const handledRef = useRef("");

  useEffect(() => {
    if (!runner.jobId) return;
    const status = runner.snapshot?.status;
    if (!status || status === "running") return;
    const key = `${runner.jobId}:${status}`;
    if (handledRef.current === key) return;
    handledRef.current = key;
    if (status === "done") {
      setPreview(runner.snapshot?.result as AnalysisPreviewPayload | null);
    } else {
      toast("Preview failed");
    }
  }, [runner.jobId, runner.snapshot?.result, runner.snapshot?.status]);

  const load = async () => {
    const started = await runner.start({
      path: "/api/analysis/preview",
      body: {
        dataset_id: datasetId,
        kind,
        table,
        name,
        limit,
      },
    });
    if (!started) {
      toast("Preview could not start; another job may be running");
    }
  };

  return (
    <Modal
      title={itemLabel(kind, table, name)}
      subtitle="Preview values (RLS of the signed-in account applies)"
      onClose={onClose}
      wide
    >
      <div className={s("filter-row")}>
        <label className={s("field")}>
          <span>Rows</span>
          <Select
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          >
            {LIMITS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
        </label>
        <button
          className={s("button")}
          type="button"
          disabled={runner.busy}
          onClick={() => void load()}
        >
          {runner.busy ? <RefreshCw size={14} /> : <Play size={14} />}
          {runner.busy ? "Loading..." : preview ? "Load again" : "Load preview"}
        </button>
      </div>
      {runner.error ? <p className={s("error-text")}>{runner.error}</p> : null}
      {runner.logs.length ? (
        <p className={s("helper")}>{runner.logs[runner.logs.length - 1]}</p>
      ) : null}
      {preview ? (
        <>
          <p className={s("helper")}>
            {preview.row_count} row(s)
            {preview.truncated ? ` · limited to ${preview.limit}` : ""}
          </p>
          <div className={s("compare-table-wrap")}>
            <table className={s("mini-table")}>
              <thead>
                <tr>
                  {preview.columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row, index) => (
                  <tr key={index}>
                    {row.map((value, cell) => (
                      <td key={cell}>{rowText(value)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.query ? (
            <details className={s("detail-more")}>
              <summary>Query</summary>
              <pre className={s("payload-json")}>{preview.query}</pre>
            </details>
          ) : null}
        </>
      ) : (
        <p className={s("muted")}>
          Values are not loaded until you click Load preview. Nothing is written to
          disk or logs.
        </p>
      )}
    </Modal>
  );
}
