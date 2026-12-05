import { s } from "../styles/classes";
import { Suspense, lazy } from "react";

import { ConsoleDock } from "../components/ConsoleDock";
import { Sidebar } from "../components/Sidebar";
import { Toast } from "../components/Toast";
import { TooltipProvider } from "../components/Tooltip";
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
  analysis: "Model analysis",
  compare: "Compare model",
  partitions: "Partitions",
  tsd: "Generate TSD",
  lineage: "Lineage",
  backup: "Backup and Restore",
  settings: "Settings",
};

function ViewFallback() {
  return <p className={s("muted")}>Loading view...</p>;
}

export function AppShell() {
  const view = useAppStore((state) => state.view);

  return (
    <TooltipProvider>
    <div className={s("app-shell")} data-testid="app-shell">
      <Sidebar />
      <div className={s("workspace")} data-testid="workspace">
        <main className={s("view-scroll")} data-view={view} data-testid="view-scroll">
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
    </TooltipProvider>
  );
}
