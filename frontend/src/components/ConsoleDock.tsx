import { s } from "../styles/classes";
import { ChevronDown, ChevronUp, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { copyText } from "../lib/clipboard";
import {
  consoleLogText,
  useConsoleStore,
  type LogEntry,
} from "../state/console";
import { toast } from "../state/toast";

function visibleEntries(entries: LogEntry[], verbose: boolean): LogEntry[] {
  return verbose ? entries : entries.filter((entry) => entry.level !== "debug");
}

export function ConsoleDock() {
  const entries = useConsoleStore((state) => state.entries);
  const verbose = useConsoleStore((state) => state.verbose);
  const follow = useConsoleStore((state) => state.follow);
  const clear = useConsoleStore((state) => state.clear);
  const setVerbose = useConsoleStore((state) => state.setVerbose);
  const setFollow = useConsoleStore((state) => state.setFollow);
  const [open, setOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const visible = visibleEntries(entries, verbose);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body || !follow) return;
    body.scrollTop = body.scrollHeight;
  }, [entries, follow, open, verbose]);

  const onScroll = () => {
    const body = bodyRef.current;
    if (!body) return;
    const nearBottom =
      body.scrollTop + body.clientHeight >= body.scrollHeight - 24;
    setFollow(nearBottom);
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) setFollow(true);
  };

  const copy = async () => {
    const text = consoleLogText(entries, verbose);
    if (!text) {
      toast("Console log is empty");
      return;
    }
    const copied = await copyText(text);
    toast(copied ? "Copied to clipboard" : "Copy failed");
  };

  return (
    <div className={s(`console-dock${open ? " is-open" : ""}`)} role="region" aria-label="Session console log">
      <div className={s("console-head")}>
        <button
          className={s("console-toggle")}
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls="console-body"
        >
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          <span className={s("console-title")}>Console log</span>
          <span className={s("console-count")}>{visible.length}</span>
          <span className={s("console-preview")}>
            {visible.length
              ? visible[visible.length - 1].text
              : "No activity in this session yet."}
          </span>
        </button>
        <button
          className={s("icon-button")}
          type="button"
          onClick={() => void copy()}
          aria-label="Copy console log"
          title="Copy console log"
        >
          <Copy size={14} />
        </button>
        <button
          className={s("text-button")}
          type="button"
          onClick={() => {
            clear();
            setFollow(true);
            toast("Console log cleared");
          }}
        >
          Clear
        </button>
      </div>
      {open ? (
        <div
          className={s("console-body")}
          id="console-body"
          ref={bodyRef}
          onScroll={onScroll}
        >
          <div className={s("console-tools")}>
            <label className={s("check")}>
              <input
                type="checkbox"
                checked={verbose}
                onChange={(event) => setVerbose(event.target.checked)}
              />
              <span>Verbose</span>
            </label>
            <span className={s("helper")}>
              DEBUG lines from API, XMLA, and TOM are hidden by default.
            </span>
          </div>
          <div
            className={s("console-log")}
            tabIndex={0}
            role="log"
            aria-label="Console log content"
          >
            {visible.map((entry) => (
              <div key={entry.id} className={s(`log-line log-${entry.level}`)}>
                <span className={s("log-time")}>[{entry.time}]</span>{" "}
                <span className={s("log-level")}>{entry.level.toUpperCase()}</span>{" "}
                <span className={s("log-source")}>{entry.source}</span>{" "}
                <span className={s("log-text")}>{entry.text}</span>
              </div>
            ))}
          </div>
          {!follow ? (
            <button
              className={s("console-jump")}
              type="button"
              onClick={() => setFollow(true)}
              aria-label="Jump to latest log"
              title="Jump to latest log"
            >
              <ChevronDown size={14} />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
