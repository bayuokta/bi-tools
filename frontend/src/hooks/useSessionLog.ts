import { useEffect, useRef } from "react";

import { useConsoleStore } from "../state/console";

export function useSessionLog(): void {
  const addLine = useConsoleStore((state) => state.addLine);
  const addText = useConsoleStore((state) => state.addText);
  const indexRef = useRef(0);
  const retryRef = useRef(0);

  useEffect(() => {
    let source: EventSource | null = null;
    let timer = 0;
    let closed = false;

    const connect = () => {
      if (closed) return;
      source = new EventSource(`/api/logs/stream?index=${indexRef.current}`);
      source.addEventListener("log", (event: MessageEvent<string>) => {
        retryRef.current = 0;
        try {
          const data = JSON.parse(event.data) as { index?: number; line?: string };
          if (typeof data.index === "number") {
            indexRef.current = Math.max(indexRef.current, data.index + 1);
          }
          if (typeof data.line === "string") addLine(data.line, "APP");
        } catch {
          // Ignore malformed SSE payloads.
        }
      });
      source.onerror = () => {
        source?.close();
        source = null;
        if (closed) return;
        addText("Session log stream disconnected. Retrying...", "warn", "APP");
        if (retryRef.current >= 10) return;
        retryRef.current += 1;
        timer = window.setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      source?.close();
    };
  }, [addLine, addText]);
}
