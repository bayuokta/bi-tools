import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BackupState, RestoreState } from "../api/types";
import { BackupView } from "./BackupView";

const FILE = {
  file: "Model_Demo.zip",
  path: "C:\\backup\\Backup_2026-12-01_100000\\Model_Demo.zip",
  run: "Backup_2026-12-01_100000",
  kind: "model",
  name: "Demo model",
  size: 1024,
  source: "",
  workspace: "Demo",
  finished_at: "2026-12-01T10:00:00+00:00",
};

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
  files: [FILE],
};

const RESTORE_STATE: RestoreState = {
  ...STATE,
  targets: {
    models: [
      {
        kind: "model",
        id: "22222222-2222-2222-2222-222222222222",
        name: "Demo model",
      },
    ],
    reports: [],
  },
  target_workspace_id: "11111111-1111-1111-1111-111111111111",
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

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BackupView", () => {
  it("shows workspaces, output folder, and history", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(STATE)));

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

  it("loads backup files and overwrite targets on the Restore tab", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/backup/restore/state")) {
          return jsonResponse(RESTORE_STATE);
        }
        return jsonResponse(STATE);
      }),
    );

    renderBackup();
    await screen.findByText("Backup_2026-12-01_100000");

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));

    expect(await screen.findByText("Restore source")).toBeInTheDocument();
    expect(
      await screen.findByText(/Model · Demo model/, { selector: "option" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Choose a backup file/ }));
    fireEvent.click(
      await screen.findByRole("option", { name: /Model · Demo model/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: /Choose a workspace/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Demo (11111111)" }));
    fireEvent.click(screen.getByLabelText("Overwrite existing item"));

    expect(await screen.findByLabelText("Target item")).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: /Choose a semantic model/ }),
    );
    expect(
      await screen.findByRole("option", { name: /Demo model \(22222222\)/ }),
    ).toBeInTheDocument();
  });
});
