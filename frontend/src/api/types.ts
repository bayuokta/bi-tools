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

export interface BackupFiles {
  file: string;
  path: string;
  run: string;
  kind: "model" | "report" | string;
  name: string;
  size: number;
  source: string;
  workspace: string;
  finished_at: string;
}

export interface BackupState {
  mode: string;
  version: string;
  workspaces: BackupWorkspace[];
  hint: string;
  folder: string;
  prefix: string;
  history: BackupHistoryRow[];
  files: BackupFiles[];
}

export interface RestoreTargets {
  models: BackupItemOption[];
  reports: BackupItemOption[];
}

export interface RestoreState extends BackupState {
  targets: RestoreTargets;
  target_workspace_id: string;
}

export interface RestoreResult {
  file: string;
  file_name: string;
  workspace_id: string;
  workspace_name: string;
  kind: string;
  action: string;
  id: string;
  name: string;
  size: number;
  started_at: string;
  finished_at: string;
  duration_seconds: number;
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

export interface DatasetOption {
  id: string;
  name: string;
  label?: string;
  [key: string]: unknown;
}

export interface CompareWorkspace {
  id: string;
  name: string;
  type?: string;
  active?: boolean;
  label: string;
}

export interface CompareInstance {
  port: number;
  catalog: string;
  file_name?: string;
  model_name?: string;
  modified?: string;
  label: string;
}

export interface CompareState {
  database: string;
  hint: string;
  workspaces: CompareWorkspace[];
  instances: CompareInstance[];
  instance_hint: string;
}

export interface CompareSideSpec {
  type: "dataset" | "desktop";
  workspace_id?: string;
  dataset_id?: string;
  workspace_name?: string;
  dataset_name?: string;
  port?: number;
  catalog?: string;
}

export interface CompareOptions {
  measures: boolean;
  relationships: boolean;
  expressions: boolean;
  roles: boolean;
  perspectives: boolean;
  cultures: boolean;
  partitions: boolean;
  annotations: boolean;
  lineage_tag: boolean;
  tmsl: boolean;
  measure_dependencies: boolean;
}

export interface CompareLine {
  number: number;
  text: string;
  segments?: Array<{ text: string; changed?: boolean }>;
}

export interface CompareDiffRow {
  kind: "equal" | "delete" | "insert" | "replace";
  block: number | null;
  source: CompareLine | null;
  target: CompareLine | null;
}

export interface CompareItem {
  id: string;
  type: string;
  key: string;
  name: string;
  source_name: string;
  target_name: string;
  parent: string;
  status: "same" | "different" | "source_only" | "target_only" | string;
  action: string;
  source_definition: string;
  target_definition: string;
  diff: {
    rows: CompareDiffRow[];
    stats: {
      blocks: number;
      added: number;
      removed: number;
      changed: number;
      source_lines: number;
      target_lines: number;
    };
  };
  properties: unknown[];
}

export interface CompareResult {
  options: CompareOptions;
  items: CompareItem[];
  warnings: string[];
  stats: {
    total: number;
    same: number;
    different: number;
    source_only: number;
    target_only: number;
    by_type: Record<string, number>;
  };
  generated_at: string;
  source: CompareSideSpec & { label: string };
  target: CompareSideSpec & { label: string };
  read_only: boolean;
}

export interface MetadataInstance {
  port: number;
  catalog: string;
  file_name?: string;
  model_name?: string;
  modified?: string;
  label: string;
}

export interface ReportOption {
  id: string;
  name: string;
  datasetId?: string;
  dataset_id?: string;
  format?: string;
  reportFormat?: string;
  reportType?: string;
  [key: string]: unknown;
}

export interface WorkspaceContents {
  workspace: Record<string, unknown>;
  datasets: DatasetOption[];
  reports: ReportOption[];
  endpoint?: string;
}

export interface TsdFileStatus {
  path: string;
  exists: boolean;
  size: number;
  modified?: string;
}

export interface TsdForm {
  report_workbook: string;
  model_workbook: string;
  template_path: string;
  manual_path: string;
  out_dir: string;
  out_name: string;
  report_name: string;
  report_id: string;
  draft: boolean;
  expand_all: boolean;
  screenshots: boolean;
  workspace_id: string;
  rls_username: string;
  rls_roles: string;
  shot_scope: string;
  shot_scale: number;
  shot_mobile: boolean;
  include_decorative: boolean;
  auto_install_browser: boolean;
  [key: string]: unknown;
}

export interface TsdState {
  form: TsdForm;
  paths: {
    out_dir: string;
    out_file: string;
    out_name: string;
    suggested_name: string;
    manual_path: string;
    assets_dir: string;
  };
  status: {
    report: TsdFileStatus;
    model: TsdFileStatus;
    template: TsdFileStatus;
    manual: TsdFileStatus;
    output: TsdFileStatus;
    cache: {
      path: string;
      exists: boolean;
      summary: string;
      pages: number;
      visuals: number;
      mobile: number;
    };
  };
  can_run: boolean;
  screenshots_ready: boolean;
  checklist: Record<string, boolean>;
  credentials_missing: string[];
  scopes: Array<{ value: string; label: string }>;
  scales: Array<{ value: string; label: string }>;
}

export interface TsdRunResult {
  output?: string;
  manual?: string;
  report_workbook?: string;
  model_workbook?: string;
  pages?: number;
  visuals?: number;
  tables?: number;
  measures?: number;
  todos?: number;
  size?: number;
  screenshot_pages?: number;
  screenshot_visuals?: number;
  screenshot_mobile?: number;
  screenshot_missing?: number;
  screenshot_error?: string;
  state?: TsdState;
  [key: string]: unknown;
}

export interface TsdPipelineResult {
  metadata: Record<string, unknown>;
  tsd: TsdRunResult | null;
  tsd_error: string;
}

export type AnalysisRow = Record<string, unknown>;

export interface AnalysisState {
  database: string;
  hint: string;
  workspaces: CompareWorkspace[];
  settings: Record<string, unknown>;
  credentials_missing: string[];
}

export interface AnalysisResult {
  dataset: {
    id: string;
    name: string;
    workspace_id: string;
    workspace_name: string;
  };  analyzed_at: string;
  method: string;
  coverage: string;
  coverage_complete: boolean;
  reports_included: boolean;
  totals: Record<string, number>;
  counts: Record<string, Record<string, number>>;
  columns: AnalysisRow[];
  measures: AnalysisRow[];
  hierarchies: AnalysisRow[];
  functions: AnalysisRow[];
  tables: AnalysisRow[];
  relationships: AnalysisRow[];
  roles: AnalysisRow[];
  reports: AnalysisRow[];
  m_queries: AnalysisRow[];
  unloaded_queries: AnalysisRow[];
  health: {
    items: AnalysisRow[];
    counts?: Record<string, number>;
    practice?: Record<string, unknown>;
  };
  best_practice: {
    items: AnalysisRow[];
    score?: number;
    verdict?: string;
    rule_count?: number;
    evaluated?: number;
    not_evaluated?: number;
  };
  messages: string[];
}

export type AnalysisItemKind =
  | "column"
  | "measure"
  | "table"
  | "function"
  | "hierarchy";

export interface AnalysisReportField {
  table: string;
  field: string;
  kind: string;
  order?: number;
}

export interface AnalysisReportFilter {
  name: string;
  type: string;
  detail?: string;
  columns?: AnalysisReportField[];
  fields?: AnalysisReportField[];
}

export interface AnalysisReportVisual {
  visual_id: string;
  parent_id: string;
  visual_type: string;
  visual_title: string;
  is_group: boolean;
  is_hidden: boolean;
  is_broken: boolean;
  order_index: number;
  fields?: AnalysisReportField[];
  filters?: AnalysisReportFilter[];
  bookmarks?: string[];
}

export interface AnalysisReportPage {
  page_id: string;
  page_name: string;
  is_hidden: boolean;
  order_index: number;
  visual_count: number;
  container_count: number;
  field_count: number;
  broken_visuals?: number;
  visuals: AnalysisReportVisual[];
  page_filters: AnalysisReportFilter[];
  bookmarks: string[];
}

export interface AnalysisReportBookmark {
  name: string;
  group?: string;
  page_id?: string;
  page_name?: string;
  visuals?: string[];
  attributes?: Array<{ name: string; value: string }>;
}

export interface AnalysisReportDetail {
  report_id: string;
  page_count: number;
  visual_count: number;
  container_count: number;
  broken_visuals: number;
  pages: AnalysisReportPage[];
  report_filters: AnalysisReportFilter[];
  bookmarks: AnalysisReportBookmark[];
  unresolved: unknown[];
}

export interface AnalysisDetailsPayload {
  details: Record<string, unknown>;
}

export interface AnalysisPreviewPayload {
  columns: string[];
  rows: unknown[][];
  row_count: number;
  limit: number;
  truncated: boolean;
  query: string;
}

export interface AnalysisRawMetadataPayload {
  found: boolean;
  kind: string;
  dmv: string;
  table: string;
  name: string;
  row: Record<string, unknown> | null;
}

export interface AnalysisLineageNode {
  id: string;
  kind: string;
  label: string;
  context?: string;
  status?: string;
  hidden?: boolean;
  role?: string;
  group?: string;
  side?: string;
  detail?: string;
  count?: number;
  x: number;
  y: number;
  w: number;
  h: number;
  [key: string]: unknown;
}

export interface AnalysisLineageBox {
  id: string;
  kind: string;
  label: string;
  label_key?: string;
  sub: string;
  sub_key?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  head_id?: string;
  members?: string[];
  [key: string]: unknown;
}

export interface AnalysisLineageEdge {
  from: string;
  to: string;
  kind?: string;
}

export interface AnalysisLineageOutlineItem {
  id: string;
  kind: string;
  label: string;
  context?: string;
  status?: string;
  detail?: string;
  usage_kind?: string;
  visual_title?: string;
  visual_type?: string;
  hidden?: boolean;
  count?: number;
  children?: AnalysisLineageOutlineItem[];
  [key: string]: unknown;
}

export interface AnalysisLineagePayload {
  seed: Record<string, unknown>;
  direction: string;
  depth: number;
  category: string;
  m_lineage?: Record<string, unknown>;
  nodes: AnalysisLineageNode[];
  edges: AnalysisLineageEdge[];
  canvas_edges: AnalysisLineageEdge[];
  highlight_edges: AnalysisLineageEdge[];
  tree_edges: AnalysisLineageEdge[];
  outline: {
    upstream: AnalysisLineageOutlineItem[];
    downstream: AnalysisLineageOutlineItem[];
  };
  artifacts: AnalysisLineageBox[];
  groups: AnalysisLineageBox[];
  width: number;
  height: number;
  truncated: number;
  notices: string[];
}

export interface LineageState {
  database: string;
  exists: boolean;
  readable: boolean;
  items: number;
  workspaces: number;
  last_scan: string;
  modified: string;
  error: string;
  status: string;
  node_types: string[];
  depth: number;
  direction: string;
}

export interface LineageNodeItem {
  node_id: string;
  node_type: string;
  name: string;
  workspace_id?: string;
  workspace_name?: string;
  last_modified_at?: string;
  is_active?: number;
  [key: string]: unknown;
}

export interface LineageSearchResult {
  results: LineageNodeItem[];
  message: string;
}

export interface LineageGraphNode {
  id: string;
  type: string;
  name: string;
  workspace: string;
  depth: number;
  column: number;
  row: number;
  side: string;
  payload: Record<string, unknown>;
}

export interface LineageGraphEdge {
  source: string;
  target: string;
  type: string;
}

export interface LineageGraph {
  root: string;
  truncated: number;
  nodes: LineageGraphNode[];
  edges: LineageGraphEdge[];
}

export interface LineageNodePayload {
  node: LineageNodeItem;
  root: LineageNodeItem;
  result: Record<string, unknown>;
  graph: LineageGraph;
  direction: string;
  depth: number;
  upstream_count: number;
  downstream_count: number;
  truncated: number;
}
