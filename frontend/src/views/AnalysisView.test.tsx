import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AnalysisState } from "../api/types";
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AnalysisView", () => {
  it("renders the dataset picker and analysis options", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(STATE), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    renderAnalysis();

    expect(
      await screen.findByRole("heading", { name: "Analysis" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Demo (11111111)")).toBeInTheDocument();
    expect(screen.getByText("Include report usage")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Analyze now" }),
    ).toBeInTheDocument();
  });
});
