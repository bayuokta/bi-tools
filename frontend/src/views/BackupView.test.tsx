import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BackupState } from "../api/types";
import { BackupView } from "./BackupView";

const STATE: BackupState = {
  mode: "user",
  version: "0.14.0",
  workspaces: [
    { id: "11111111-1111-1111-1111-111111111111", name: "Demo", label: "Demo (11111111)" },
  ],
  hint: "",
  folder: "C:\\backup",
  prefix: "Backup",
  history: [
    {
      run: "Backup_2026-12-01_100000",
      path: "C:\\backup\\Backup_2026-12-01_100000",
      finished_at: "2026-12-01T10:00:00+00:00",
      items: 2,
      ok: 2,
      failed: 0,
      skipped: 0,
      size: 2048,
      workspace: "Demo",
    },
  ],
  files: [],
};

function renderBackup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <BackupView />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BackupView", () => {
  it("shows workspaces, output folder, and history", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(STATE), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    renderBackup();

    expect(await screen.findByText("Backup and Restore")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByDisplayValue("C:\\backup")).toBeInTheDocument(),
    );
    expect(screen.getByDisplayValue("Backup")).toBeInTheDocument();
    expect(screen.getByText("Demo (11111111)")).toBeInTheDocument();
    expect(screen.getByText("Backup_2026-12-01_100000")).toBeInTheDocument();
    expect(screen.getByText("2 KB")).toBeInTheDocument();
  });
});
