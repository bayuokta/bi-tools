import { api } from "./client";
import type {
  BackupItems,
  BackupState,
  CatalogStatus,
  CompareState,
  DatasetOption,
  Health,
  JobsResponse,
  PartitionDataset,
  PartitionState,
  SettingsState,
  SystemState,
  UpdateInfo,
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

export function shutdownServer(): Promise<{ status: string }> {
  return api.post<{ status: string }>("/api/system/shutdown");
}
