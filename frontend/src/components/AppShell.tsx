import { Moon, Sun } from "lucide-react";

import { ConsoleDock } from "../components/ConsoleDock";
import { Sidebar } from "../components/Sidebar";
import { Toast } from "../components/Toast";
import { useAppStore, type View } from "../state/app";
import { PlaceholderView } from "../views/PlaceholderView";
import { SettingsView } from "../views/SettingsView";
import { SystemView } from "../views/SystemView";
import { BackupView } from "../views/BackupView";
import { CompareView } from "../views/CompareView";
import { PartitionsView } from "../views/PartitionsView";
import { TsdView } from "../views/TsdView";
import { AnalysisView } from "../views/AnalysisView";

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
          ) : (
            <PlaceholderView title={TITLES[view]} />
          )}
        </main>
      </div>
      <ConsoleDock />
      <Toast />
    </div>
  );
}
