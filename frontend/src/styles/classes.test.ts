import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(process.cwd(), "src");

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe("CSS Modules guardrails", () => {
  it("keeps the global stylesheet to tokens and reset only", () => {
    const css = readFileSync(join(ROOT, "styles.css"), "utf-8");
    const classRules = css
      .split(/\r?\n/)
      .filter((line) => /^\.[A-Za-z_]/.test(line.trim()));
    expect(classRules).toEqual([]);
  });

  it("uses the shared class helper instead of raw global class names", () => {
    const files = walk(join(ROOT, "views"))
      .concat(walk(join(ROOT, "components")))
      .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"));
    const offenders = files.filter((file) => {
      const text = readFileSync(file, "utf-8");
      return /className="|className=\{`/.test(text);
    });
    expect(offenders).toEqual([]);
  });
});
