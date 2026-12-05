import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TsdState } from "../api/types";
import { TsdView } from "./TsdView";

const TSD_STATE: TsdState = {
  form: {
    report_workbook: "C:\\out\\Report_Metadata.xlsx",
    model_workbook: "C:\\out\\Semantic_Model_Metadata.xlsx",
    template_path: "C:\\app\\templates\\tsd.template.html",
    manual_path: "",
    out_dir: "C:\\out",
    out_name: "",
    report_name: "",
    report_id: "",
    draft: true,
    expand_all: false,
    screenshots: true,
    workspace_id: "",
    rls_username: "",
    rls_roles: "HO",
    shot_scope: "both",
    shot_scale: 1,
    shot_mobile: true,
    include_decorative: false,
    auto_install_browser: true,
  },
  paths: {
    out_dir: "C:\\out",
    out_file: "C:\\out\\TSD_Report.html",
    out_name: "TSD_Report.html",
    suggested_name: "TSD_Report.html",
    manual_path: "C:\\out\\TSD_Report.json",
    assets_dir: "C:\\out\\TSD_assets\\Report",
  },
  status: {
    report: { path: "C:\\out\\Report_Metadata.xlsx", exists: true, size: 1024 },
    model: { path: "C:\\out\\Semantic_Model_Metadata.xlsx", exists: true, size: 1024 },
    template: { path: "C:\\app\\templates\\tsd.template.html", exists: true, size: 1024 },
    manual: { path: "", exists: false, size: 0 },
    output: { path: "C:\\out\\TSD_Report.html", exists: false, size: 0 },
    cache: { path: "", exists: false, summary: "No cache yet", pages: 0, visuals: 0, mobile: 0 },
  },
  can_run: true,
  screenshots_ready: true,
  checklist: {},
  credentials_missing: [],
  scopes: [
    { value: "both", label: "Pages and visuals" },
    { value: "pages", label: "Pages" },
    { value: "visuals", label: "Visuals" },
  ],
  scales: [
    { value: "1", label: "1x" },
    { value: "2", label: "2x" },
  ],
};

const WORKSPACES = {
  database: "C:\\data\\bi_tools.db",
  hint: "",
  workspaces: [
    { id: "11111111-1111-1111-1111-111111111111", name: "Demo", label: "Demo (11111111)" },
  ],
};

const INSTANCES = { instances: [], hint: "No Power BI Desktop instance is open." };

function renderTsd() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TsdView />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TsdView", () => {
  it("renders source, document, and status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        const body = url.includes("/api/tsd/state")
          ? TSD_STATE
          : url.includes("/api/metadata/workspaces")
            ? WORKSPACES
            : INSTANCES;
        return Promise.resolve(
          new Response(JSON.stringify(body), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }),
    );

    renderTsd();

    expect(
      await screen.findByRole("heading", { name: "Generate TSD" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByDisplayValue("C:\\out")).toBeInTheDocument(),
    );
    expect(screen.getByText("Report workbook")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Generate TSD" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Rebuild document")).toBeInTheDocument();
  });
});
