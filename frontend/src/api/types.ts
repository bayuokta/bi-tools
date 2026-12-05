export interface Health {
  status: string;
  app: string;
  version: string;
}

export interface SystemState {
  app: string;
  version: string;
  host: string | null;
  port: number | null;
  settings: Record<string, unknown>;
  data_dir: string;
  outputs_dir: string;
  web_dir: string;
  shutdown_available: boolean;
}

export interface UpdateInfo {
  checked: boolean;
  current: string;
  latest: string;
  available: boolean;
  url: string;
  published_at: string;
  notes: string;
  error: string;
  checked_at: string;
}

export interface CatalogStatus {
  database: string;
  text: string;
  tone: "idle" | "ok" | "error" | string;
  exists: boolean;
  readable: boolean;
  total: number;
  active: number;
  selectable: number;
  last_sync: string;
  last_mode: string;
  last_scan: string;
  error: string;
}

export interface AuthStatus {
  tenant_id: string;
  signed_in: boolean;
  account: string;
  complete: boolean;
  missing: string[];
  status: string;
  tone: "ok" | "warn" | "idle" | string;
  fabric_error: string;
}

export interface SnapshotStatus {
  configured: boolean;
  source: string;
  local: string;
  auto: boolean;
  exists: boolean;
  generated_at: string;
  schema_version: string;
  size: number;
  source_mtime: string;
  local_mtime: string;
  stale: boolean;
  error: string;
}

export interface SettingsState {
  auth: AuthStatus;
  snapshot: SnapshotStatus;
  rls: { username: string; roles: string };
  paths: { lineage_db: string; default_db: string };
  extraction: {
    scope_local: string;
    scope_service: string;
    active_tab: string;
    out_dir: string;
  };
  ui: {
    theme: "dark" | "light" | string;
    motion: boolean;
    show_console: boolean;
    check_updates: boolean;
  };
  meta: { path?: string; exists?: boolean; migrated?: boolean };
}

export type SettingsUpdate = Partial<SettingsState>;

export interface JobSnapshot {
  id: string;
  kind: string;
  label: string;
  status: "running" | "done" | "error" | "cancelled" | string;
  error: string;
  result: unknown;
  created_at: number;
  finished_at: number | null;
  duration: number;
  line_count: number;
  cancel_requested: boolean;
  log?: string[];
}

export interface JobsResponse {
  jobs: JobSnapshot[];
}

export interface BackupWorkspace {
  id: string;
  name: string;
  label: string;
}

export interface BackupItemOption {
  kind: "model" | "report" | string;
  id: string;
  name: string;
  dataset_id?: string;
  report_type?: string;
  report_format?: string;
  type?: string;
}

export interface BackupItems {
  workspace_id: string;
  models: BackupItemOption[];
  reports: BackupItemOption[];
  items: BackupItemOption[];
}

export interface BackupHistoryRow {
  run: string;
  path: string;
  finished_at: string;
  items: number;
  ok: number;
  failed: number;
  skipped: number;
  size: number;
  workspace: string;
}

export interface BackupState {
  mode: string;
  version: string;
  workspaces: BackupWorkspace[];
  hint: string;
  folder: string;
  prefix: string;
  history: BackupHistoryRow[];
  files: unknown[];
}

export interface PartitionWorkspace {
  id: string;
  name: string;
  label: string;
}

export interface PartitionDataset {
  id: string;
  name: string;
  [key: string]: unknown;
}

export interface PartitionState {
  database: string;
  hint: string;
  workspaces: PartitionWorkspace[];
  refresh_types: string[];
  confirmation: string;
  credentials_missing: string[];
}

export interface PartitionRow {
  table: string;
  partition: string;
  rows: number | null;
  range: string;
  range_start: string;
  range_end: string;
  range_source: string;
  mode: string;
  data_view: string;
  source_type: string;
  state: string;
  last_processed: string;
  modified: string;
  description: string;
  is_calculated: boolean;
  expression: string;
}

export interface PartitionInventory {
  workspace: { id: string; name: string };
  dataset: { id: string; name: string };
  endpoint: string;
  partitions: PartitionRow[];
  warnings: string[];
  loaded_at: string;
}
