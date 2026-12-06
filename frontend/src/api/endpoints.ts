import { api } from "./client";
import type {
  AnalysisDetailsPayload,
  AnalysisLineagePayload,
  AnalysisReportDetail,
  AnalysisResult,
  AnalysisState,
  BackupItems,
  BackupState,
  CatalogStatus,
  CompareState,
  CompareWorkspace,
  DatasetOption,
  Health,
  JobsResponse,
  MetadataInstance,
  PartitionDataset,
  PartitionState,
  RestoreState,
  SettingsState,
  SystemState,
  TsdState,
  UpdateInfo,
  WorkspaceContents,
  LineageNodePayload,
  LineageSearchResult,
  LineageState,
} from "./types";

export function fetchHealth(): Promise<Health> {
  return api.get<Health>("/api/health");
}

export function fetchSystemState(): Promise<SystemState> {
  return api.get<SystemState>("/api/system/state");
}

export function fetchUpdate(force = false): Promise<UpdateInfo> {
  return api.get<UpdateInfo>(
    `/api/system/update${force ? "?force=true" : ""}`,
  );
}

export function fetchCatalogStatus(): Promise<CatalogStatus> {
  return api.get<CatalogStatus>("/api/catalog/status");
}

export function fetchSettings(): Promise<SettingsState> {
  return api.get<SettingsState>("/api/settings");
}

export function saveTenant(tenantId: string): Promise<SettingsState> {
  return api.put<SettingsState>("/api/settings/tenant", {
    tenant_id: tenantId,
  });
}

export function signIn(): Promise<SettingsState> {
  return api.post<SettingsState>("/api/settings/sign-in");
}

export function signOut(): Promise<SettingsState> {
  return api.post<SettingsState>("/api/settings/sign-out");
}

export function saveRls(
  username: string,
  roles: string,
): Promise<SettingsState> {
  return api.put<SettingsState>("/api/settings/rls", { username, roles });
}

export function savePaths(lineageDb: string): Promise<SettingsState> {
  return api.put<SettingsState>("/api/settings/paths", {
    lineage_db: lineageDb,
  });
}

export function saveSharedDb(
  source: string,
  autoDownload: boolean,
): Promise<SettingsState> {
  return api.put<SettingsState>("/api/settings/shared-db", {
    source,
    auto_download: autoDownload,
  });
}

export function downloadSnapshot(): Promise<{
  snapshot: SettingsState["snapshot"];
  download: Record<string, unknown>;
}> {
  return api.post<{
    snapshot: SettingsState["snapshot"];
    download: Record<string, unknown>;
  }>("/api/settings/snapshot/download");
}

export function saveUi(
  changes: Partial<SettingsState["ui"]>,
): Promise<SettingsState> {
  return api.put<SettingsState>("/api/settings/ui", changes);
}

export function saveExtraction(
  changes: Partial<SettingsState["extraction"]>,
): Promise<SettingsState> {
  return api.put<SettingsState>("/api/settings/extraction", changes);
}

export function fetchJobs(): Promise<JobsResponse> {
  return api.get<JobsResponse>("/api/jobs");
}

export function fetchBackupState(folder = ""): Promise<BackupState> {
  const query = folder ? `?folder=${encodeURIComponent(folder)}` : "";
  return api.get<BackupState>(`/api/backup/state${query}`);
}

export function fetchBackupItems(workspaceId: string): Promise<BackupItems> {
  return api.get<BackupItems>(
    `/api/backup/workspaces/${encodeURIComponent(workspaceId)}/items`,
  );
}

export function runBackup(payload: {
  workspace_id: string;
  workspace_name: string;
  items: BackupItems["items"];
  folder: string;
  prefix: string;
}): Promise<{ job_id: string }> {
  return api.post<{ job_id: string }>("/api/backup/run", payload);
}

export function fetchRestoreState(
  folder = "",
  workspaceId = "",
): Promise<RestoreState> {
  const params = new URLSearchParams();
  if (folder) params.set("folder", folder);
  if (workspaceId) params.set("workspace_id", workspaceId);
  const query = params.toString();
  return api.get<RestoreState>(`/api/backup/restore/state${query ? `?${query}` : ""}`);
}

export function runRestore(payload: {
  file: string;
  workspace_id: string;
  workspace_name: string;
  overwrite: boolean;
  target_id: string;
  target_name: string;
  validate: boolean;
}): Promise<{ job_id: string }> {
  return api.post<{ job_id: string }>("/api/backup/restore/run", payload);
}

export function fetchPartitionState(): Promise<PartitionState> {
  return api.get<PartitionState>("/api/partitions/state");
}

export function fetchPartitionDatasets(
  workspaceId: string,
): Promise<{ workspace: Record<string, unknown>; datasets: PartitionDataset[] }> {
  return api.get<{
    workspace: Record<string, unknown>;
    datasets: PartitionDataset[];
  }>(`/api/partitions/workspaces/${encodeURIComponent(workspaceId)}/datasets`);
}

export function fetchCompareState(): Promise<CompareState> {
  return api.get<CompareState>("/api/compare/state");
}

export function fetchAnalysisDatasets(
  workspaceId: string,
): Promise<{ workspace: Record<string, unknown>; datasets: DatasetOption[] }> {
  return api.get<{
    workspace: Record<string, unknown>;
    datasets: DatasetOption[];
  }>(`/api/analysis/workspaces/${encodeURIComponent(workspaceId)}/datasets`);
}

export function exportCompareCsv(): Promise<{ path: string; size: number }> {
  return api.post<{ path: string; size: number }>("/api/compare/export");
}

export function generateCompareScript(): Promise<{ path: string; size: number }> {
  return api.post<{ path: string; size: number }>("/api/compare/script");
}

export function fetchMetadataInstances(): Promise<{
  instances: MetadataInstance[];
  hint: string;
}> {
  return api.get<{ instances: MetadataInstance[]; hint: string }>(
    "/api/metadata/instances",
  );
}

export function fetchMetadataWorkspaces(): Promise<{
  database: string;
  hint: string;
  workspaces: CompareWorkspace[];
}> {
  return api.get<{
    database: string;
    hint: string;
    workspaces: CompareWorkspace[];
  }>("/api/metadata/workspaces");
}

export function fetchWorkspaceContents(
  workspaceId: string,
): Promise<WorkspaceContents> {
  return api.get<WorkspaceContents>(
    `/api/metadata/workspaces/${encodeURIComponent(workspaceId)}/contents?datasets=true&reports=true`,
  );
}

export function fetchTsdState(): Promise<TsdState> {
  return api.get<TsdState>("/api/tsd/state");
}

export function runTsdAll(payload: {
  metadata: Record<string, unknown>;
  tsd: Record<string, unknown>;
}): Promise<{ job_id: string }> {
  return api.post<{ job_id: string }>("/api/tsd/run-all", payload);
}

export function runTsdRebuild(
  payload: Record<string, unknown>,
): Promise<{ job_id: string }> {
  return api.post<{ job_id: string }>("/api/tsd/run", payload);
}

export function tsdPreviewUrl(path: string): string {
  return `/api/tsd/preview?path=${encodeURIComponent(path)}`;
}

export function fetchAnalysisState(): Promise<AnalysisState> {
  return api.get<AnalysisState>("/api/analysis/state");
}

export function saveAnalysisPreferences(
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return api.post<Record<string, unknown>>("/api/analysis/preferences", payload);
}

export function fetchAnalysisSnapshot(
  datasetId: string,
): Promise<{ result: AnalysisResult | null }> {
  return api.get<{ result: AnalysisResult | null }>(
    `/api/analysis/snapshot?dataset_id=${encodeURIComponent(datasetId)}`,
  );
}

export function runAnalysis(payload: Record<string, unknown>): Promise<{ job_id: string }> {
  return api.post<{ job_id: string }>("/api/analysis/run", payload);
}

export function fetchAnalysisReportDetail(payload: {
  dataset_id: string;
  report_id: string;
  page_id?: string;
}): Promise<AnalysisReportDetail> {
  const params = new URLSearchParams({
    dataset_id: payload.dataset_id,
    report_id: payload.report_id,
  });
  if (payload.page_id) params.set("page_id", payload.page_id);
  return api.get<AnalysisReportDetail>(
    `/api/analysis/report-detail?${params.toString()}`,
  );
}

export function exportAnalysis(payload: {
  dataset_id: string;
  tab: string;
}): Promise<{ path: string; size: number }> {
  return api.post<{ path: string; size: number }>("/api/analysis/export", payload);
}

export function exportAnalysisObject(payload: {
  dataset_id: string;
  kind: string;
  table: string;
  name: string;
  mode: string;
}): Promise<{ path: string; bytes: number }> {
  return api.post<{ path: string; bytes: number }>(
    "/api/analysis/export/object",
    payload,
  );
}

export function exportAnalysisUses(payload: {
  dataset_id: string;
  kind: string;
  table: string;
  name: string;
}): Promise<{ path: string; bytes: number }> {
  return api.post<{ path: string; bytes: number }>(
    "/api/analysis/export/uses",
    payload,
  );
}

export function exportAnalysisLineage(payload: {
  dataset_id: string;
  kind: string;
  table: string;
  name: string;
  direction: string;
  category: string;
  format: "csv" | "json" | "all";
}): Promise<{ paths: string[]; nodes: number; edges: number }> {
  return api.post<{ paths: string[]; nodes: number; edges: number }>(
    "/api/analysis/lineage/export",
    payload,
  );
}

export function exportAnalysisDependencies(payload: {
  dataset_id: string;
  kind: string;
  table: string;
  name: string;
}): Promise<{ path: string; rows: number }> {
  return api.post<{ path: string; rows: number }>(
    "/api/analysis/dependencies/export",
    payload,
  );
}

export function fetchAnalysisDetails(payload: {
  dataset_id: string;
  kind: string;
  table: string;
  name: string;
}): Promise<AnalysisDetailsPayload> {
  const params = new URLSearchParams({
    dataset_id: payload.dataset_id,
    kind: payload.kind,
    table: payload.table,
    name: payload.name,
  });
  return api.get<AnalysisDetailsPayload>(`/api/analysis/details?${params.toString()}`);
}

export function fetchAnalysisLineage(payload: {
  dataset_id: string;
  kind: string;
  table: string;
  name: string;
  direction: string;
  depth: number;
  category: string;
  outline_mode: string;
}): Promise<AnalysisLineagePayload> {
  const params = new URLSearchParams({
    dataset_id: payload.dataset_id,
    kind: payload.kind,
    table: payload.table,
    name: payload.name,
    direction: payload.direction,
    depth: String(payload.depth),
    category: payload.category,
    outline_mode: payload.outline_mode,
  });
  return api.get<AnalysisLineagePayload>(`/api/analysis/lineage?${params.toString()}`);
}

export function fetchLineageState(): Promise<LineageState> {
  return api.get<LineageState>("/api/lineage/state");
}

export function searchLineage(
  query: string,
  nodeType = "",
  limit = 100,
): Promise<LineageSearchResult> {
  const params = new URLSearchParams({
    q: query,
    type: nodeType,
    limit: String(limit),
  });
  return api.get<LineageSearchResult>(`/api/lineage/search?${params.toString()}`);
}

export function fetchLineageNode(
  nodeId: string,
  direction: string,
  depth: number,
): Promise<LineageNodePayload> {
  const params = new URLSearchParams({
    direction,
    depth: String(depth),
  });
  return api.get<LineageNodePayload>(
    `/api/lineage/node/${encodeURIComponent(nodeId)}?${params.toString()}`,
  );
}

export function exportLineageCsv(payload: {
  node_id: string;
  direction: string;
  depth: number;
}): Promise<{ path: string; size: number; items: number }> {
  return api.post<{ path: string; size: number; items: number }>(
    "/api/lineage/export",
    payload,
  );
}

export function shutdownServer(): Promise<{ status: string }> {
  return api.post<{ status: string }>("/api/system/shutdown");
}
