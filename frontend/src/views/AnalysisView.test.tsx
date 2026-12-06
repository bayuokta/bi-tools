import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AnalysisResult, AnalysisState } from "../api/types";
import { AnalysisView } from "./AnalysisView";

const STATE: AnalysisState = {
  database: "C:\\data\\bi_tools.db",
  hint: "",
  workspaces: [
    { id: "11111111-1111-1111-1111-111111111111", name: "Demo", label: "Demo (11111111)" },
  ],
  settings: {
    object_filter: "all",
    unused_only: false,
    include_other_workspaces: true,
    include_personal: false,
    include_reports: true,
    sort_column: "default",
    sort_desc: false,
  },
  credentials_missing: [],
};

const RESULT = {
  dataset: {
    id: "22222222-2222-2222-2222-222222222222",
    name: "Demo model",
    workspace_id: "11111111-1111-1111-1111-111111111111",
    workspace_name: "Demo",
  },
  analyzed_at: "2026-12-01 10:00",
  method: "service",
  coverage: "Complete",
  coverage_complete: true,
  reports_included: true,
  totals: {
    model_bytes: 1024,
    columns: 1,
    measures: 0,
    tables: 1,
    unused_columns: 1,
    unused_measures: 0,
    reports: 1,
    reports_scanned: 1,
  },
  counts: {},
  columns: [
    {
      name: "Customer",
      type: "Column",
      table: "Sales",
      status: "Unused",
      uses: 0,
      size: "1 KB",
      size_bytes: 1024,
      data_type: "Text",
      direct_refs: 0,
      transitive_refs: 0,
      reports: 0,
      children: [
        {
          label: "Used in visuals",
          icon: "page",
          count: 1,
          columns: [
            { index: 0, label: "Name" },
            { index: 1, label: "Type" },
          ],
          rows: [
            { name: "Chart", icon: "page", cells: { "0": "Chart", "1": "barChart" } },
          ],
        },
      ],
    },
  ],
  measures: [],
  hierarchies: [],
  functions: [],
  tables: [],
  relationships: [],
  roles: [],
  reports: [],
  m_queries: [],
  unloaded_queries: [],
  health: { items: [] },
  best_practice: { items: [] },
  messages: [],
} as unknown as AnalysisResult;

function renderAnalysis() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AnalysisView />
    </QueryClientProvider>,
  );
}

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AnalysisView", () => {
  it("renders the dataset picker and analysis options", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(STATE)));

    renderAnalysis();

    expect(
      await screen.findByRole("heading", { name: "Semantic model analysis" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Demo (11111111)")).toBeInTheDocument();
    expect(
      screen.getByText("Include report usage (pages, visuals, filters)"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Analyze now" }),
    ).toBeInTheDocument();
  });

  it("expands usage groups and opens item details", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/analysis/lineage")) {
          return jsonResponse({
            seed: { id: "col:Sales:Customer", kind: "column", table: "Sales", name: "Customer" },
            direction: "both",
            depth: 4,
            category: "all",
            nodes: [
              {
                id: "col:Sales:Customer",
                kind: "column",
                label: "Customer",
                context: "Sales",
                status: "Unused",
                hidden: false,
                x: 60,
                y: 120,
                w: 180,
                h: 64,
              },
              {
                id: "report:R1",
                kind: "report",
                label: "Report",
                context: "Report",
                x: 340,
                y: 60,
                w: 240,
                h: 36,
              },
            ],
            edges: [],
            canvas_edges: [{ from: "col:Sales:Customer", to: "report:R1", kind: "usage" }],
            highlight_edges: [],
            tree_edges: [],
            outline: {
              upstream: [],
              downstream: [
                {
                  id: "report:R1",
                  kind: "report",
                  label: "Report",
                  context: "Report",
                  children: [],
                },
              ],
            },
            artifacts: [
              {
                id: "artifact:model",
                kind: "model",
                label: "Model",
                sub: "",
                x: 40,
                y: 100,
                w: 220,
                h: 120,
                head_id: "",
              },
            ],
            groups: [],
            width: 700,
            height: 400,
            truncated: 0,
            notices: [],
          });
        }
        if (url.includes("/api/analysis/details")) {
          return jsonResponse({
            details: {
              kind: "column",
              name: "Customer",
              type: "Column",
              table_name: "Sales",
              status: "Unused",
              is_used_visuals: false,
              model_dependencies: [],
              visual_dependencies: [],
              unsupported: [],
            },
          });
        }
        if (url.includes("/datasets")) {
          return jsonResponse({ datasets: [{ id: "ds", name: "Demo model" }] });
        }
        if (url.includes("/api/analysis/snapshot")) {
          return jsonResponse({ result: RESULT });
        }
        return jsonResponse(STATE);
      }),
    );

    renderAnalysis();
    await screen.findByText("Demo (11111111)");

    fireEvent.click(screen.getByRole("button", { name: /Choose a workspace/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Demo (11111111)" }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Choose a semantic model/ }),
    );
    fireEvent.click(await screen.findByRole("option", { name: "Demo model" }));

    const customer = await screen.findByRole("button", { name: "Customer" });
    const customerRow = customer.closest("tr");
    expect(customerRow?.className).toMatch(/is-unused/);
    expect(
      within(customerRow as HTMLElement).getByText("Unused").className,
    ).toMatch(/status-chip/);

    fireEvent.click(screen.getByRole("button", { name: "Expand row" }));
    expect(await screen.findByText("Used in visuals")).toBeInTheDocument();
    expect(await screen.findByText("barChart")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Customer" }));
    expect(await screen.findByText("Analysis item details")).toBeInTheDocument();
    expect(await screen.findByText("Properties")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
    fireEvent.click(screen.getAllByLabelText("Row actions")[0]);
    fireEvent.click(screen.getByRole("menuitem", { name: "View column lineage" }));
    expect(await screen.findByText(/Sales\[Customer\] · Lineage/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Outline" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Outline" }));
    expect(
      await screen.findByRole("heading", { name: "Upstream" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Downstream" }),
    ).toBeInTheDocument();
  });
});
