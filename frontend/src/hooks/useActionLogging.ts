import { useEffect } from "react";

import { useConsoleStore } from "../state/console";

function elementLabel(element: Element | null): string {
  if (!element) return "";
  const parts: string[] = [];
  if (element.id) parts.push(`#${element.id}`);
  const text = (
    element.getAttribute("aria-label") ||
    element.getAttribute("title") ||
    (element as HTMLElement).innerText ||
    ""
  )
    .replace(/\s+/g, " ")
    .trim();
  if (text) parts.push(text.slice(0, 100));
  if (!parts.length) parts.push(element.tagName.toLowerCase());
  return parts.join(" ");
}

function isSensitiveField(element: HTMLInputElement): boolean {
  const marker = [
    element.id,
    element.getAttribute("name") ?? "",
    element.getAttribute("autocomplete") ?? "",
  ].join(" ");
  return (
    element.type === "password" ||
    /(password|secret|token|client|rls|credential|api[-_ ]?key)/i.test(marker)
  );
}

function fieldValue(element: HTMLInputElement): string {
  if (element.type === "checkbox" || element.type === "radio") {
    return element.checked ? "checked" : "unchecked";
  }
  if (element.type === "password" || isSensitiveField(element)) {
    return "<redacted>";
  }
  return String(element.value ?? "").slice(0, 120);
}

export function useActionLogging(): void {
  const addText = useConsoleStore((state) => state.addText);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = (event.target as Element | null)?.closest(
        "button, [role='tab'], .nav-item, .combo-option, tr.item-row, tr.group-row, .result-item, a",
      );
      if (!target || target.closest("#consoleDock, [data-log-ignore]")) return;
      if (target.matches("input, textarea, select")) return;
      addText(`click ${elementLabel(target)}`, "info", "UI");
    };

    const onChange = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) {
        return;
      }
      if (
        !target.matches(
          "select, input[type='checkbox'], input[type='radio'], input[type='date'], input[type='text'], input[type='search']",
        )
      ) {
        return;
      }
      if (target.closest("#consoleDock, [data-log-ignore]")) return;
      const value =
        target instanceof HTMLSelectElement
          ? String(target.value ?? "").slice(0, 120)
          : fieldValue(target);
      addText(`change ${elementLabel(target)} = ${value}`, "info", "UI");
    };

    const onError = (event: ErrorEvent) => {
      const where = event.filename
        ? ` (${event.filename}:${event.lineno ?? 0})`
        : "";
      addText(
        `Unhandled error: ${event.message || "unknown"}${where}`,
        "error",
        "UI",
      );
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const message =
        reason instanceof Error ? reason.message : String(reason ?? "unknown");
      addText(`Unhandled promise rejection: ${message}`, "error", "UI");
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("change", onChange, true);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("change", onChange, true);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [addText]);
}
