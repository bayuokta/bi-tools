import { afterEach, describe, expect, it, vi } from "vitest";

import type { JobSnapshot } from "./types";
import { streamJob } from "./jobs";

class FakeEventSource {
  static last: FakeEventSource | null = null;
  url: string;
  closed = false;
  onerror: ((event: Event) => void) | null = null;
  private listeners = new Map<string, (event: MessageEvent<string>) => void>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.last = this;
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, listener);
  }

  close() {
    this.closed = true;
  }

  emit(type: string, data: unknown) {
    this.listeners.get(type)?.({ data: JSON.stringify(data) } as MessageEvent<string>);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeEventSource.last = null;
});

describe("streamJob", () => {
  it("dispatches log, state, and end events", () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    const logs: string[] = [];
    const states: JobSnapshot[] = [];
    let end = "";

    const stream = streamJob("job-1", {
      onLog: (line) => logs.push(line),
      onState: (snapshot) => states.push(snapshot),
      onEnd: (status) => {
        end = status;
      },
    });
    const source = FakeEventSource.last!;
    expect(source.url).toContain("/api/jobs/job-1/stream?index=0");

    source.emit("log", { index: 0, line: "hello" });
    source.emit("state", { id: "job-1", status: "done" });
    source.emit("end", { status: "done" });

    expect(logs).toEqual(["hello"]);
    expect(states[0].status).toBe("done");
    expect(end).toBe("done");
    expect(source.closed).toBe(true);
    stream.close();
  });
});
