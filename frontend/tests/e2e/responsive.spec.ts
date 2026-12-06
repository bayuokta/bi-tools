import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

interface ServerInfo {
  port: number;
  token: string;
}

function readServer(): ServerInfo {
  return JSON.parse(
    readFileSync(new URL("../../../data/server.json", import.meta.url), "utf8"),
  ) as ServerInfo;
}

const server = readServer();
const baseUrl = process.env.BI_TOOLS_BASE_URL ?? `http://127.0.0.1:${server.port}`;
const token = process.env.BI_TOOLS_TOKEN ?? server.token;
const target = `${baseUrl}/next/?t=${encodeURIComponent(token)}`;

async function openApp(page: import("@playwright/test").Page) {
  await page.goto(target, { waitUntil: "load" });
  await page.waitForSelector('[data-testid="view-header"] h2');
  await page.waitForSelector('[data-testid="stats-row"]');
}

async function metrics(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const sidebar = document.querySelector('[data-testid="sidebar"]');
    const header = document.querySelector('[data-testid="view-header"]');
    const stats = document.querySelector('[data-testid="stats-row"]');
    return {
      sidebarWidth: sidebar ? Math.round(sidebar.getBoundingClientRect().width) : 0,
      headerWrap: header ? getComputedStyle(header).flexWrap : "",
      statsColumns: stats
        ? getComputedStyle(stats).gridTemplateColumns.split(" ").filter(Boolean).length
        : 0,
      overflow:
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
}

test("sidebar, metrics, and header follow the legacy breakpoints", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openApp(page);
  expect(await metrics(page)).toMatchObject({
    sidebarWidth: 236,
    statsColumns: 6,
    headerWrap: "nowrap",
  });

  for (const width of [1180, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    expect(await metrics(page)).toMatchObject({
      sidebarWidth: 64,
      statsColumns: 3,
      headerWrap: "nowrap",
    });
  }

  for (const width of [900, 720]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    expect(await metrics(page)).toMatchObject({
      sidebarWidth: 64,
      statsColumns: 3,
      headerWrap: "wrap",
    });
  }
});

test("source fields stack below 900px like the legacy form grid", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 900 });
  await openApp(page);
  const fieldWidths = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="source-filters"]');
    return [...(row?.children ?? [])].map((field) =>
      Math.round(field.getBoundingClientRect().width),
    );
  });
  expect(fieldWidths[0]).toBeGreaterThan(400);
  expect(fieldWidths[1]).toBeGreaterThan(400);
  expect(Math.abs(fieldWidths[0] - fieldWidths[1])).toBeLessThanOrEqual(1);
});

const VIEWS: Array<[string, string]> = [
  ["Model analysis", "analysis"],
  ["Compare model", "compare"],
  ["Partitions", "partitions"],
  ["Generate TSD", "tsd"],
  ["Lineage", "lineage"],
  ["Backup and Restore", "backup"],
  ["Settings", "settings"],
];

test("every view fits a narrow viewport without horizontal scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await openApp(page);
  for (const [label, view] of VIEWS) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await page.waitForFunction(
      (viewName) =>
        document.querySelector(`[data-testid="view-scroll"][data-view="${viewName}"]`) !== null,
      view,
    );
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${label} at 1024px`).toBeLessThanOrEqual(1);
  }
});
