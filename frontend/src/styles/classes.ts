import styles from "./app.module.css";

const classNames = styles as Record<string, string>;

/**
 * Map legacy class tokens to their CSS Module names. Unknown tokens (for
 * example classes supplied by React Flow or dynamic modifiers without a rule)
 * are kept as-is so behaviour never depends on a missing module export.
 */
export function s(
  ...values: Array<string | false | null | undefined>
): string {
  const tokens: string[] = [];
  for (const value of values) {
    if (!value) continue;
    for (const token of String(value).split(/\s+/)) {
      if (!token) continue;
      tokens.push(classNames[token] ?? token);
    }
  }
  return tokens.join(" ");
}
