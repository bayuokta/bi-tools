import { Moon, Sun } from "lucide-react";
import { Suspense, lazy } from "react";

import { ConsoleDock } from "../components/ConsoleDock";
import { Sidebar } from "../components/Sidebar";
import { Toast } from "../components/Toast";
import { useAppStore, type View } from "../state/app";
import { PlaceholderView } from "../views/PlaceholderView";

const SystemView = lazy(() =>
  import("../views/SystemView").then((module) => ({ default: module.SystemView })),
);
const SettingsView = lazy(() =>
  import("../views/SettingsView").then((module) => ({ default: module.SettingsView })),
);
const BackupView = lazy(() =>
  import("../views/BackupView").then((module) => ({ default: module.BackupView })),
);
const PartitionsView = lazy(() =>
  import("../views/PartitionsView").then((module) => ({
    default: module.PartitionsView,
  })),
);
const CompareView = lazy(() =>
  import("../views/CompareView").then((module) => ({ default: module.CompareView })),
);
const AnalysisView = lazy(() =>
  import("../views/AnalysisView").then((module) => ({ default: module.AnalysisView })),
);
const TsdView = lazy(() =>
  import("../views/TsdView").then((module) => ({ default: module.TsdView })),
);
const LineageView = lazy(() =>
  import("../views/LineageView").then((module) => ({ default: module.LineageView })),
);

const TITLES: Record<View, string> = {
  system: "System",
  analysis: "Analysis",
  compare: "Compare model",
  partitions: "Partitions",
  tsd: "Generate TSD",
  lineage: "Lineage",
  backup: "Backup and Restore",
  settings: "Settings",
};

function ViewFallback() {
  return <p className="muted">Loading view...</p>;
}

export function AppShell() {
  const view = useAppStore((state) => state.view);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);

  return (
    <div className="app-shell">
      <Sidebar />
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-title">
            <span className="section-label">BI Tools</span>
            <h1>{TITLES[view]}</h1>
          </div>
          <div className="topbar-actions">
            <a className="text-link" href="/">
              Legacy UI
            </a>
            <button
              className="icon-button"
              type="button"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            >
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <span className="app-badge">React preview</span>
          </div>
        </header>
        <main className="view-scroll">
          <Suspense fallback={<ViewFallback />}>
            {view === "system" ? (
              <SystemView />
            ) : view === "settings" ? (
              <SettingsView />
            ) : view === "backup" ? (
              <BackupView />
            ) : view === "partitions" ? (
              <PartitionsView />
            ) : view === "compare" ? (
              <CompareView />
            ) : view === "analysis" ? (
              <AnalysisView />
            ) : view === "tsd" ? (
              <TsdView />
            ) : view === "lineage" ? (
              <LineageView />
            ) : (
              <PlaceholderView title={TITLES[view]} />
            )}
          </Suspense>
        </main>
      </div>
      <ConsoleDock />
      <Toast />
    </div>
  );
}
