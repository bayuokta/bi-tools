import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CompareState } from "../api/types";
import { CompareView } from "./CompareView";

const STATE: CompareState = {
  database: "C:\\data\\bi_tools.db",
  hint: "",
  workspaces: [
    { id: "11111111-1111-1111-1111-111111111111", name: "Demo", label: "Demo (11111111)" },
  ],
  instances: [],
  instance_hint: "No Power BI Desktop instance is open.",
};

function renderCompare() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CompareView />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("CompareView", () => {
  it("shows source/target editors and options", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(STATE), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    renderCompare();

    expect(await screen.findByText("Compare model")).toBeInTheDocument();
    expect(
      (await screen.findAllByText("Demo (11111111)", { selector: "option" })).length,
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Measures")).toBeInTheDocument();
    expect(screen.getByText("Run comparison")).toBeInTheDocument();
    expect(screen.getByText(/no TMSL write/)).toBeInTheDocument();
  });
});
