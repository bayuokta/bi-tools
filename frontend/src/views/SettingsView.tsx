import { s } from "../styles/classes";
import { Select } from "../components/Select";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Database,
  KeyRound,
  LogIn,
  LogOut,
  RefreshCw,
  Save,
  Server,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";

import {
  downloadSnapshot,
  fetchSettings,
  saveExtraction,
  savePaths,
  saveRls,
  saveSharedDb,
  saveTenant,
  saveUi,
  shutdownServer,
  signIn,
  signOut,
} from "../api/endpoints";
import type { SettingsState } from "../api/types";
import { useAppStore } from "../state/app";
import { toast } from "../state/toast";

const SCOPES = [
  { value: "both", label: "Report and semantic model" },
  { value: "report", label: "Report only" },
  { value: "model", label: "Semantic model only" },
];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sizeText(bytes: number | undefined): string {
  const value = Number(bytes ?? 0);
  if (!value) return "-";
  if (value >= 1048576) return `${(value / 1048576).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.round(value / 1024)} KB`;
  return `${value} B`;
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  mono?: boolean;
}

function Field({ label, value, onChange, placeholder, hint, mono }: FieldProps) {
  return (
    <label className={s("field")}>
      <span>{label}</span>
      <input
        className={s(mono ? "mono" : "")}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? <small className={s("helper")}>{hint}</small> : null}
    </label>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={s("check")}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function SettingsView() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["settings"], queryFn: fetchSettings });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const [tenant, setTenant] = useState("");
  const [rlsUsername, setRlsUsername] = useState("");
  const [rlsRoles, setRlsRoles] = useState("");
  const [source, setSource] = useState("");
  const [autoDownload, setAutoDownload] = useState(true);
  const [lineageDb, setLineageDb] = useState("");
  const [uiTheme, setUiTheme] = useState("dark");
  const [motion, setMotion] = useState(true);
  const [showConsole, setShowConsole] = useState(true);
  const [checkUpdates, setCheckUpdates] = useState(true);
  const [scopeLocal, setScopeLocal] = useState("both");
  const [scopeService, setScopeService] = useState("both");
  const [activeTab, setActiveTab] = useState("local");
  const [outDir, setOutDir] = useState("");

  useEffect(() => {
    const data = query.data;
    if (!data) return;
    setTenant(data.auth.tenant_id);
    setRlsUsername(data.rls.username);
    setRlsRoles(data.rls.roles);
    setSource(data.snapshot.source);
    setAutoDownload(data.snapshot.auto);
    setLineageDb(data.paths.lineage_db);
    setUiTheme(data.ui.theme);
    setMotion(data.ui.motion);
    setShowConsole(data.ui.show_console);
    setCheckUpdates(data.ui.check_updates);
    setScopeLocal(data.extraction.scope_local);
    setScopeService(data.extraction.scope_service);
    setActiveTab(data.extraction.active_tab);
    setOutDir(data.extraction.out_dir);
  }, [query.data]);

  const apply = (next: SettingsState, message: string) => {
    queryClient.setQueryData(["settings"], next);
    toast(message);
  };

  const run = async (
    label: string,
    action: () => Promise<SettingsState>,
    message: string,
  ): Promise<boolean> => {
    setBusy(label);
    setError("");
    try {
      apply(await action(), message);
      return true;
    } catch (cause) {
      setError(errorText(cause));
      toast(errorText(cause));
      return false;
    } finally {
      setBusy("");
    }
  };

  const savePreferences = async () => {
    const ok = await run(
      "ui",
      () =>
        saveUi({
          theme: uiTheme,
          motion,
          show_console: showConsole,
          check_updates: checkUpdates,
        }),
      "UI preferences saved",
    );
    if (ok) {
      useAppStore.getState().setTheme(uiTheme === "light" ? "light" : "dark");
    }
  };

  const refreshSnapshot = async () => {
    setBusy("snapshot");
    setError("");
    try {
      const result = await downloadSnapshot();
      const download = result.download as {
        updated?: boolean;
        reason?: string;
        error?: string;
      };
      await query.refetch();
      if (download?.updated) toast("Snapshot refreshed");
      else toast(download?.error || "Snapshot is already up to date");
    } catch (cause) {
      setError(errorText(cause));
      toast(errorText(cause));
    } finally {
      setBusy("");
    }
  };

  const shutdown = async () => {
    if (!window.confirm("Stop the local server? Open tabs will be disconnected.")) {
      return;
    }
    setBusy("shutdown");
    setError("");
    try {
      const result = await shutdownServer();
      toast(
        result.status === "stopping" ? "Server is stopping..." : "Shutdown unavailable",
      );
    } catch (cause) {
      setError(errorText(cause));
      toast(errorText(cause));
    } finally {
      setBusy("");
    }
  };

  const data = query.data;
  const disabled = Boolean(busy) || query.isLoading;

  return (
    <section className={s("view")}>
      <header className={s("view-header")}>
        <div>
          <h2>Settings</h2>
          <p>Credentials, local catalog, and application appearance.</p>
        </div>
        <button
          className={s("button")}
          type="button"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          <RefreshCw size={14} /> Reload
        </button>
      </header>

      {query.isLoading ? <p className={s("muted")}>Loading settings...</p> : null}
      {query.error ? <p className={s("error-text")}>{errorText(query.error)}</p> : null}
      {error ? <p className={s("error-text")}>{error}</p> : null}

      {data ? (
        <div className={s("card-grid")}>
          <article className={s("card")}>
            <div className={s("card-head")}>
              <UserRound size={16} /> Account
            </div>
            <p className={s(`status-text tone-${data.auth.tone || "idle"}`)}>
              {data.auth.status}
            </p>
            <Field
              label="Tenant ID"
              value={tenant}
              onChange={setTenant}
              placeholder="contoso.onmicrosoft.com"
            />
            <div className={s("card-actions")}>
              <button
                className={s("button")}
                type="button"
                disabled={disabled}
                onClick={() =>
                  void run(
                    "tenant",
                    () => saveTenant(tenant),
                    "Tenant saved",
                  )
                }
              >
                <Save size={14} /> Save tenant
              </button>
              {data.auth.signed_in ? (
                <button
                  className={s("button")}
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    void run("sign-out", signOut, "Signed out")
                  }
                >
                  <LogOut size={14} /> Sign out
                </button>
              ) : (
                <button
                  className={s("button")}
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    void run(
                      "sign-in",
                      signIn,
                      "Signed in",
                    )
                  }
                >
                  <LogIn size={14} /> Sign in
                </button>
              )}
            </div>
            {data.auth.account ? (
              <p className={s("helper")}>Signed in as {data.auth.account}</p>
            ) : null}
            {data.auth.fabric_error ? (
              <p className={s("error-text")}>{data.auth.fabric_error}</p>
            ) : null}
          </article>

          <article className={s("card")}>
            <div className={s("card-head")}>
              <Database size={16} /> Shared database
            </div>
            <Field
              label="Snapshot source"
              value={source}
              onChange={setSource}
              placeholder="D:\\shared\\bi_tools_snapshot.db"
              hint="SQLite snapshot in a synced OneDrive/SharePoint folder."
              mono
            />
            <Check
              label="Refresh automatically when the file changes"
              checked={autoDownload}
              onChange={setAutoDownload}
            />
            <div className={s("card-actions")}>
              <button
                className={s("button")}
                type="button"
                disabled={disabled}
                onClick={() =>
                  void run(
                    "shared-db",
                    () => saveSharedDb(source, autoDownload),
                    "Snapshot settings saved",
                  )
                }
              >
                <Save size={14} /> Save
              </button>
              <button
                className={s("button")}
                type="button"
                disabled={disabled}
                onClick={() => void refreshSnapshot()}
              >
                <RefreshCw size={14} /> Refresh now
              </button>
            </div>
            <dl className={s("facts")}>
              <dt>Status</dt>
              <dd>{data.snapshot.exists ? "Loaded" : "Not loaded"}</dd>
              <dt>Local copy</dt>
              <dd className={s("mono")}>{data.snapshot.local || "-"}</dd>
              <dt>Size</dt>
              <dd>{sizeText(data.snapshot.size)}</dd>
              <dt>Generated</dt>
              <dd>{data.snapshot.generated_at || "-"}</dd>
              <dt>Stale</dt>
              <dd>{data.snapshot.stale ? "Yes" : "No"}</dd>
            </dl>
            {data.snapshot.error ? (
              <p className={s("error-text")}>{data.snapshot.error}</p>
            ) : null}
          </article>

          <article className={s("card")}>
            <div className={s("card-head")}>
              <KeyRound size={16} /> Row-level security
            </div>
            <Field
              label="Username"
              value={rlsUsername}
              onChange={setRlsUsername}
              placeholder="user@contoso.com"
            />
            <Field
              label="Roles"
              value={rlsRoles}
              onChange={setRlsRoles}
              placeholder="HO,Dealer"
              hint="Comma-separated. Empty roles fall back to HO for TSD capture."
            />
            <div className={s("card-actions")}>
              <button
                className={s("button")}
                type="button"
                disabled={disabled}
                onClick={() =>
                  void run(
                    "rls",
                    () => saveRls(rlsUsername, rlsRoles),
                    "RLS settings saved",
                  )
                }
              >
                <Save size={14} /> Save RLS
              </button>
            </div>
          </article>

          <article className={s("card")}>
            <div className={s("card-head")}>
              <SlidersHorizontal size={16} /> Database path
            </div>
            <Field
              label="Lineage database"
              value={lineageDb}
              onChange={setLineageDb}
              hint={`Default: ${data.paths.default_db}`}
              mono
            />
            <div className={s("card-actions")}>
              <button
                className={s("button")}
                type="button"
                disabled={disabled}
                onClick={() =>
                  void run(
                    "paths",
                    () => savePaths(lineageDb),
                    "Database path saved",
                  )
                }
              >
                <Save size={14} /> Save path
              </button>
            </div>
          </article>

          <article className={s("card")}>
            <div className={s("card-head")}>
              <SlidersHorizontal size={16} /> UI preferences
            </div>
            <label className={s("field")}>
              <span>Theme</span>
              <Select
                value={uiTheme}
                onChange={(event) => setUiTheme(event.target.value)}
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
              </Select>
            </label>
            <Check label="Enable motion" checked={motion} onChange={setMotion} />
            <Check
              label="Show console log"
              checked={showConsole}
              onChange={setShowConsole}
            />
            <Check
              label="Check for updates"
              checked={checkUpdates}
              onChange={setCheckUpdates}
            />
            <div className={s("card-actions")}>
              <button
                className={s("button")}
                type="button"
                disabled={disabled}
                onClick={() => void savePreferences()}
              >
                <Save size={14} /> Save preferences
              </button>
            </div>
            <p className={s("helper")}>
              Theme is also stored for the legacy interface. Console visibility
              applies after the legacy page reloads.
            </p>
          </article>

          <article className={s("card")}>
            <div className={s("card-head")}>
              <SlidersHorizontal size={16} /> Extraction defaults
            </div>
            <label className={s("field")}>
              <span>Local scope</span>
              <Select
                value={scopeLocal}
                onChange={(event) => setScopeLocal(event.target.value)}
              >
                {SCOPES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </label>
            <label className={s("field")}>
              <span>Service scope</span>
              <Select
                value={scopeService}
                onChange={(event) => setScopeService(event.target.value)}
              >
                {SCOPES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </label>
            <label className={s("field")}>
              <span>Active sub-tab</span>
              <Select
                value={activeTab}
                onChange={(event) => setActiveTab(event.target.value)}
              >
                <option value="local">Local</option>
                <option value="service">Service</option>
                <option value="tsd">Generate TSD</option>
              </Select>
            </label>
            <Field
              label="Output folder"
              value={outDir}
              onChange={setOutDir}
              hint="Absolute path. Empty uses the default outputs folder."
              mono
            />
            <div className={s("card-actions")}>
              <button
                className={s("button")}
                type="button"
                disabled={disabled}
                onClick={() =>
                  void run(
                    "extraction",
                    () => saveExtraction({
                      scope_local: scopeLocal,
                      scope_service: scopeService,
                      active_tab: activeTab,
                      out_dir: outDir,
                    }),
                    "Extraction defaults saved",
                  )
                }
              >
                <Save size={14} /> Save defaults
              </button>
            </div>
          </article>

          <article className={s("card")}>
            <div className={s("card-head")}>
              <Server size={16} /> Local server
            </div>
            <p className={s("helper")}>
              Preferences are stored at <code>{data.meta.path ?? "-"}</code>.
            </p>
            <div className={s("card-actions")}>
              <button
                className={s("button button-danger")}
                type="button"
                disabled={disabled}
                onClick={() => void shutdown()}
              >
                Stop server
              </button>
            </div>
          </article>
        </div>
      ) : null}
    </section>
  );
}
