import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Bookmark,
  Box,
  Braces,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  EyeOff,
  File,
  FileChartColumn,
  FileSpreadsheet,
  Filter,
  GitBranch,
  GitFork,
  MoreVertical,
  Network,
  RefreshCw,
  Search,
  Settings,
  SquareFunction,
  Table,
  TableProperties,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { s } from "../styles/classes";

export type MenuIcon =
  | "more"
  | "expand"
  | "collapse"
  | "copy"
  | "sigma"
  | "lineage"
  | "graph"
  | "details"
  | "raw"
  | "filter"
  | "dependencies"
  | "table"
  | "model"
  | "report"
  | "page"
  | "bookmark"
  | "visual"
  | "export"
  | "excel"
  | "refresh"
  | "settings"
  | "check"
  | "query"
  | "hidden";

export interface MenuEntry {
  id?: string;
  action?: string;
  label?: string;
  icon?: MenuIcon;
  divider?: boolean;
  disabled?: boolean;
  soon?: boolean;
  primary?: boolean;
  children?: MenuEntry[];
}

export const MENU_ICONS: Record<MenuIcon, LucideIcon> = {
  more: MoreVertical,
  expand: ChevronDown,
  collapse: ChevronUp,
  copy: Copy,
  sigma: SquareFunction,
  lineage: GitBranch,
  graph: Network,
  details: TableProperties,
  raw: Braces,
  filter: Filter,
  dependencies: GitFork,
  table: Table,
  model: Box,
  report: FileChartColumn,
  page: File,
  bookmark: Bookmark,
  visual: ChartColumn,
  export: Download,
  excel: FileSpreadsheet,
  refresh: RefreshCw,
  settings: Settings,
  check: Check,
  query: Search,
  hidden: EyeOff,
};

function EntryIcon({ name }: { name?: MenuIcon }) {
  if (!name) return <span className={s("menu-icon")} />;
  const Icon = MENU_ICONS[name];
  return (
    <span className={s("menu-icon")}>
      <Icon size={16} strokeWidth={1.7} />
    </span>
  );
}

function EntryLabel({ entry }: { entry: MenuEntry }) {
  return (
    <>
      <EntryIcon name={entry.icon} />
      <span className={s("menu-label")}>{entry.label}</span>
      {entry.soon ? <span className={s("menu-badge")}>Soon</span> : null}
    </>
  );
}

function MenuNodes({
  entries,
  onAction,
}: {
  entries: MenuEntry[];
  onAction: (action: string) => void;
}) {
  return (
    <>
      {entries.map((entry, index) => {
        const key = `${entry.id ?? entry.action ?? entry.label ?? "divider"}:${index}`;
        if (entry.divider) {
          return <DropdownMenu.Separator key={key} className={s("menu-divider")} />;
        }
        const disabled = Boolean(entry.disabled || entry.soon);
        const itemClass = s(
          `menu-item${entry.primary ? " is-primary" : ""}${disabled ? " is-disabled" : ""}`,
        );
        if (entry.children?.length) {
          return (
            <DropdownMenu.Sub key={key}>
              <DropdownMenu.SubTrigger className={itemClass} disabled={disabled}>
                <EntryLabel entry={entry} />
                <span className={s("menu-arrow")}>
                  <ChevronRight size={12} strokeWidth={1.8} />
                </span>
              </DropdownMenu.SubTrigger>
              <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                  className={s("context-menu")}
                  sideOffset={4}
                  alignOffset={-4}
                  collisionPadding={8}
                >
                  <MenuNodes entries={entry.children} onAction={onAction} />
                </DropdownMenu.SubContent>
              </DropdownMenu.Portal>
            </DropdownMenu.Sub>
          );
        }
        return (
          <DropdownMenu.Item
            key={key}
            className={itemClass}
            disabled={disabled}
            onSelect={() => {
              const action = entry.action ?? entry.id;
              if (action) onAction(action);
            }}
          >
            <EntryLabel entry={entry} />
          </DropdownMenu.Item>
        );
      })}
    </>
  );
}

export function AnalysisContextMenu({
  x,
  y,
  entries,
  onClose,
  onAction,
}: {
  x: number;
  y: number;
  entries: MenuEntry[];
  onClose: () => void;
  onAction: (action: string) => void;
}) {
  return (
    <DropdownMenu.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DropdownMenu.Trigger asChild>
        <span
          className={s("menu-anchor")}
          aria-hidden="true"
          style={{
            left: Math.min(x, window.innerWidth - 260),
            top: Math.min(y, window.innerHeight - 360),
          }}
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={s("context-menu")}
          side={y > window.innerHeight * 0.55 ? "top" : "bottom"}
          align="start"
          sideOffset={2}
          collisionPadding={8}
          data-testid="analysis-context-menu"
          onContextMenu={(event) => event.preventDefault()}
        >
          <MenuNodes entries={entries} onAction={onAction} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
