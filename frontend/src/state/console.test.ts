import { beforeEach, describe, expect, it } from "vitest";

import {
  consoleLogText,
  parseLogLine,
  useConsoleStore,
} from "./console";

beforeEach(() => {
  useConsoleStore.setState({
    entries: [],
    verbose: false,
    follow: true,
  });
});

describe("console log formatting", () => {
  it("parses structured lines", () => {
    expect(parseLogLine("ERROR|API|GET /api/x -> 500")).toEqual({
      level: "error",
      source: "API",
      text: "GET /api/x -> 500",
    });
  });

  it("keeps legacy lines and detects levels", () => {
    expect(parseLogLine("WARNING: something happened")).toMatchObject({
      level: "warn",
      source: "JOB",
    });
  });

  it("filters debug entries unless verbose is on", () => {
    useConsoleStore.getState().addText("visible", "info", "UI");
    useConsoleStore.getState().addText("hidden", "debug", "XMLA");
    const entries = useConsoleStore.getState().entries;
    expect(consoleLogText(entries, false)).toContain("visible");
    expect(consoleLogText(entries, false)).not.toContain("hidden");
    expect(consoleLogText(entries, true)).toContain("hidden");
  });
});
