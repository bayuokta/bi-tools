import { create } from "zustand";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  id: number;
  time: string;
  level: LogLevel;
  source: string;
  text: string;
}

const MAX_ENTRIES = 5000;
const LEVELS = new Set<LogLevel>(["debug", "info", "warn", "error"]);
let nextId = 1;

export function formatLogTime(value = new Date()): string {
  return value.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function parseLogLine(
  raw: string,
  fallbackSource = "JOB",
): Omit<LogEntry, "id" | "time"> {
  const value = String(raw ?? "");
  const match = /^(DEBUG|INFO|WARN|ERROR)\|([A-Z0-9_-]+)\|([\s\S]*)$/.exec(value);
  if (match) {
    return {
      level: match[1].toLowerCase() as LogLevel,
      source: match[2],
      text: match[3],
    };
  }
  let level: LogLevel = "info";
  if (/^(ERROR|FAILED)/i.test(value)) level = "error";
  else if (/^(CATATAN|PERINGATAN|WARN)/i.test(value)) level = "warn";
  return {
    level,
    source: String(fallbackSource || "JOB").toUpperCase(),
    text: value,
  };
}

export function consoleLogText(entries: LogEntry[], verbose: boolean): string {
  return entries
    .filter((entry) => verbose || entry.level !== "debug")
    .map(
      (entry) =>
        `[${entry.time}] ${entry.level.toUpperCase()} ${entry.source} ${entry.text}`,
    )
    .join("\r\n");
}

interface ConsoleState {
  entries: LogEntry[];
  verbose: boolean;
  follow: boolean;
  addLine: (raw: string, fallbackSource?: string) => void;
  addText: (text: string, level?: LogLevel, source?: string) => void;
  clear: () => void;
  setVerbose: (verbose: boolean) => void;
  setFollow: (follow: boolean) => void;
}

function entryOf(
  text: string,
  level: LogLevel,
  source: string,
  time = formatLogTime(),
): LogEntry {
  return {
    id: nextId++,
    time,
    level: LEVELS.has(level) ? level : "info",
    source: String(source || "APP").toUpperCase(),
    text: String(text ?? ""),
  };
}

export const useConsoleStore = create<ConsoleState>((set) => ({
  entries: [],
  verbose: false,
  follow: true,
  addLine: (raw, fallbackSource = "JOB") => {
    const parsed = parseLogLine(raw, fallbackSource);
    set((state) => {
      const entries = [
        ...state.entries,
        entryOf(parsed.text, parsed.level, parsed.source),
      ];
      return { entries: entries.slice(-MAX_ENTRIES) };
    });
  },
  addText: (text, level = "info", source = "UI") => {
    set((state) => {
      const entries = [...state.entries, entryOf(text, level, source)];
      return { entries: entries.slice(-MAX_ENTRIES) };
    });
  },
  clear: () => set({ entries: [], follow: true }),
  setVerbose: (verbose) => set({ verbose }),
  setFollow: (follow) => set({ follow }),
}));
