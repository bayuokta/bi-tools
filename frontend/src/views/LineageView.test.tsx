import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LineageState } from "../api/types";
import { LineageView } from "./LineageView";

const STATE: LineageState = {
  database: "C:\\data\\bi_tools.db",
  exists: true,
  readable: true,
  items: 9517,
  workspaces: 865,
  last_scan: "2026-11-12 14:41",
  modified: "2026-11-12 14:42",
  error: "",
  status: "9517 item · 865 workspace",
  node_types: ["Report", "SemanticModel", "Datasource"],
  depth: 3,
  direction: "upstream",
};

function renderLineage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <LineageView />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LineageView", () => {
  it("renders the search box and lineage status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(STATE), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    renderLineage();

    expect(
      await screen.findByRole("heading", { name: "Lineage" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("9517 item · 865 workspace")).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("Report, dataset, workspace..."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();
  });
});
