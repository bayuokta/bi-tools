import {
  Activity,
  Archive,
  BarChart3,
  FileText,
  GitCompare,
  Layers,
  Menu,
  Network,
  Settings,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { useAppStore, type View } from "../state/app";

interface NavItem {
  view: View;
  label: string;
  icon: LucideIcon;
}

const NAV: NavItem[] = [
  { view: "system", label: "System", icon: Activity },
  { view: "analysis", label: "Analysis", icon: BarChart3 },
  { view: "compare", label: "Compare model", icon: GitCompare },
  { view: "partitions", label: "Partitions", icon: Layers },
  { view: "tsd", label: "Generate TSD", icon: FileText },
  { view: "lineage", label: "Lineage", icon: Network },
  { view: "backup", label: "Backup and Restore", icon: Archive },
  { view: "settings", label: "Settings", icon: Settings },
];

export function Sidebar() {
  const view = useAppStore((state) => state.view);
  const collapsed = useAppStore((state) => state.sidebarCollapsed);
  const setView = useAppStore((state) => state.setView);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);

  return (
    <aside className={`sidebar${collapsed ? " is-collapsed" : ""}`}>
      <div className="sidebar-brand">
        <span className="brand-mark">BI</span>
        {!collapsed ? <span className="brand-name">BI Tools</span> : null}
      </div>
      <nav className="sidebar-nav" aria-label="Main navigation">
        {NAV.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.view}
              type="button"
              className={`nav-item${view === item.view ? " is-active" : ""}`}
              onClick={() => setView(item.view)}
              title={collapsed ? item.label : undefined}
              aria-current={view === item.view ? "page" : undefined}
            >
              <Icon size={16} />
              {!collapsed ? <span>{item.label}</span> : null}
            </button>
          );
        })}
      </nav>
      <button
        className="sidebar-toggle"
        type="button"
        onClick={toggleSidebar}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      >
        <Menu size={16} />
      </button>
    </aside>
  );
}
