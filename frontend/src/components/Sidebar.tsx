import { s } from "../styles/classes";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  BarChart3,
  ChartLine,
  FileText,
  GitCompare,
  Layers,
  Network,
  PanelLeftClose,
  Settings,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { fetchSystemState } from "../api/endpoints";
import { useAppStore, type View } from "../state/app";

interface NavItem {
  view: View;
  label: string;
  icon: LucideIcon;
}

const TOOLS: NavItem[] = [
  { view: "analysis", label: "Model analysis", icon: BarChart3 },
  { view: "compare", label: "Compare model", icon: GitCompare },
  { view: "partitions", label: "Partitions", icon: Layers },
  { view: "tsd", label: "Generate TSD", icon: FileText },
  { view: "lineage", label: "Lineage", icon: Network },
  { view: "backup", label: "Backup and Restore", icon: Archive },
];

const SYSTEM: NavItem[] = [{ view: "settings", label: "Settings", icon: Settings }];

export function Sidebar() {
  const view = useAppStore((state) => state.view);
  const collapsed = useAppStore((state) => state.sidebarCollapsed);
  const setView = useAppStore((state) => state.setView);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const system = useQuery({ queryKey: ["system-state"], queryFn: fetchSystemState });
  const version = system.data?.version ?? "0.15.0";

  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = view === item.view;
    return (
      <button
        key={item.view}
        type="button"
        className={s("nav-item")}
        onClick={() => setView(item.view)}
        title={item.label}
        aria-current={active ? "page" : undefined}
      >
        <Icon size={17} />
        {!collapsed ? <span className={s("label")}>{item.label}</span> : null}
      </button>
    );
  };

  return (
    <aside className={s(`sidebar${collapsed ? " is-collapsed" : ""}`)} data-testid="sidebar">
      <div className={s("side-brand")}>
        <span className={s("logo")} aria-hidden="true">
          <ChartLine size={19} />
        </span>
        <div className={s("text")}>
          {!collapsed ? (
            <>
              <div className={s("side-brand-name")}>Metadata Tools</div>
              <div className={s("side-brand-sub")}>Power BI · {version}</div>
            </>
          ) : null}
        </div>
      </div>
      <nav className={s("side-nav")} aria-label="Application sections">
        {!collapsed ? <div className={s("nav-label")}>Tools</div> : null}
        {TOOLS.map(renderItem)}
        {!collapsed ? <div className={s("nav-label")}>System</div> : null}
        {SYSTEM.map(renderItem)}
        <button
          className={s("nav-item nav-toggle")}
          type="button"
          onClick={toggleSidebar}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <PanelLeftClose size={17} />
          {!collapsed ? <span className={s("label")}>Collapse sidebar</span> : null}
        </button>
      </nav>
      <div className={s("side-foot")}>
        {!collapsed ? <div className={s("side-meta")}>Version {version}</div> : null}
      </div>
    </aside>
  );
}
