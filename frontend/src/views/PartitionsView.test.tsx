import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PartitionState } from "../api/types";
import { PartitionsView } from "./PartitionsView";

const STATE: PartitionState = {
  database: "C:\\data\\bi_tools.db",
  hint: "",
  workspaces: [
    { id: "11111111-1111-1111-1111-111111111111", name: "Demo", label: "Demo (11111111)" },
  ],
  refresh_types: ["full", "calculate", "clearValues"],
  confirmation: "PROCESS",
  credentials_missing: [],
};

function renderPartitions() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PartitionsView />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PartitionsView", () => {
  it("shows workspaces and refresh controls", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(STATE), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    renderPartitions();

    expect(await screen.findByText("Semantic model partitions")).toBeInTheDocument();
    expect(await screen.findByText("Demo (11111111)")).toBeInTheDocument();
    expect(screen.getByDisplayValue("full")).toBeInTheDocument();
    expect(screen.getByText(/Load inventory/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("PROCESS"),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText(/Choose a workspace and model/i)).toBeInTheDocument();
  });
});
