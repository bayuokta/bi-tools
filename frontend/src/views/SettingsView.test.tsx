import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SettingsState } from "../api/types";
import { SettingsView } from "./SettingsView";

const STATE: SettingsState = {
  auth: {
    tenant_id: "contoso.onmicrosoft.com",
    signed_in: false,
    account: "",
    complete: false,
    missing: [],
    status: "Not signed in.",
    tone: "idle",
    fabric_error: "",
  },
  snapshot: {
    configured: true,
    source: "D:\\share\\bi_tools_snapshot.db",
    local: "C:\\data\\shared.db",
    auto: true,
    exists: true,
    generated_at: "2026-12-01T10:00:00+00:00",
    schema_version: "1",
    size: 2048,
    source_mtime: "",
    local_mtime: "",
    stale: false,
    error: "",
  },
  rls: { username: "user@contoso.com", roles: "HO" },
  paths: { lineage_db: "C:\\data\\bi_tools.db", default_db: "C:\\data\\default.db" },
  extraction: {
    scope_local: "both",
    scope_service: "both",
    active_tab: "local",
    out_dir: "",
  },
  ui: { theme: "dark", motion: true, show_console: true, check_updates: true },
  meta: { path: "C:\\data\\settings.json", exists: true, migrated: true },
};

function renderSettings() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <SettingsView />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SettingsView", () => {
  it("loads and renders settings values", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(STATE), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    renderSettings();

    expect(await screen.findByText("Account")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByDisplayValue(STATE.snapshot.source)).toBeInTheDocument(),
    );
    expect(screen.getByDisplayValue(STATE.rls.username)).toBeInTheDocument();
    expect(screen.getByDisplayValue(STATE.paths.lineage_db)).toBeInTheDocument();
    expect(screen.getByText("Loaded")).toBeInTheDocument();
  });
});
