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
