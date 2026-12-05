import { api } from "./client";
import type { CatalogStatus, Health, SystemState, UpdateInfo } from "./types";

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
