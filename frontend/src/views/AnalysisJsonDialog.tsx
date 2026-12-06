import { Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { Modal } from "../components/Modal";
import { useJobRunner } from "../hooks/useJobRunner";
import { copyText } from "../lib/clipboard";
import { s } from "../styles/classes";
import { toast } from "../state/toast";

export function AnalysisJsonDialog({
  title,
  subtitle,
  path,
  body,
  onClose,
}: {
  title: string;
  subtitle: string;
  path: string;
  body: Record<string, unknown>;
  onClose: () => void;
}) {
  const runner = useJobRunner();
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [handled, setHandled] = useState("");

  useEffect(() => {
    void runner.start({ path, body });
    // The dialog starts a single job for its lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const status = runner.snapshot?.status;
    if (!runner.jobId || !status) return;
    const key = `${runner.jobId}:${status}`;
    if (handled === key) return;
    if (status === "done") {
      setHandled(key);
      setResult((runner.snapshot?.result as Record<string, unknown> | null) ?? {});
    } else if (status === "error") {
      setHandled(key);
      toast(runner.error || "Could not load the definition");
    }
  }, [handled, runner.error, runner.jobId, runner.snapshot?.result, runner.snapshot?.status]);

  const text = result ? JSON.stringify(result, null, 2) : "";

  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} wide>
      <div className={s("card-actions")}>
        <span className={s("helper")}>
          {runner.busy
            ? "Loading..."
            : runner.snapshot?.status === "error"
              ? "Failed"
              : result
                ? "Loaded"
                : "Waiting"}
        </span>
        <span className={s("card-head-spacer")} />
        <button
          className={s("button small")}
          type="button"
          disabled={!text}
          onClick={() =>
            void copyText(text).then((copied) =>
              toast(copied ? "Definition copied" : "Copy failed"),
            )
          }
        >
          <Copy size={13} /> Copy JSON
        </button>
      </div>
      {text ? (
        <div className={s("code-cell")}>
          <pre>{text}</pre>
        </div>
      ) : (
        <p className={s("muted")}>Reading the definition...</p>
      )}
    </Modal>
  );
}
