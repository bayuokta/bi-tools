import { s } from "../styles/classes";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpCircle,
  CircleCheck,
  Database,
  ListChecks,
  RefreshCw,
  Server,
  TriangleAlert,
} from "lucide-react";

import {
  fetchCatalogStatus,
  fetchHealth,
  fetchJobs,
  fetchSystemState,
  fetchUpdate,
} from "../api/endpoints";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function number(value: number | undefined | null): string {
  return new Intl.NumberFormat("en-US").format(Number(value ?? 0));
}

export function SystemView() {
  const health = useQuery({ queryKey: ["health"], queryFn: fetchHealth });
  const system = useQuery({ queryKey: ["system"], queryFn: fetchSystemState });
  const update = useQuery({
    queryKey: ["update"],
    queryFn: () => fetchUpdate(false),
    refetchOnWindowFocus: false,
  });
  const catalog = useQuery({
    queryKey: ["catalog"],
    queryFn: fetchCatalogStatus,
  });
  const jobs = useQuery({ queryKey: ["jobs"], queryFn: fetchJobs });

  const refresh = () => {
    void health.refetch();
    void system.refetch();
    void update.refetch();
    void catalog.refetch();
    void jobs.refetch();
  };

  return (
    <section className={s("view")}>
      <header className={s("view-header")}>
        <div>
          <h2>System overview</h2>
          <p>React foundation preview. The legacy interface remains at /.</p>
        </div>
        <button className={s("button")} type="button" onClick={refresh}>
          <RefreshCw size={14} /> Refresh
        </button>
      </header>

      <div className={s("card-grid")}>
        <article className={s("card")}>
          <div className={s("card-head")}>
            <Server size={16} />
            <span>Application</span>
          </div>
          {health.isLoading ? <p className={s("muted")}>Loading...</p> : null}
          {health.error ? (
            <p className={s("error-text")}>{errorText(health.error)}</p>
          ) : null}
          {health.data ? (
            <dl className={s("facts")}>
              <dt>Status</dt>
              <dd>
                <span className={s("status-pill is-ok")}>
                  <CircleCheck size={12} /> {health.data.status}
                </span>
              </dd>
              <dt>App</dt>
              <dd>{health.data.app}</dd>
              <dt>Version</dt>
              <dd>{health.data.version}</dd>
            </dl>
          ) : null}
        </article>

        <article className={s("card")}>
          <div className={s("card-head")}>
            <Server size={16} />
            <span>Runtime</span>
          </div>
          {system.isLoading ? <p className={s("muted")}>Loading...</p> : null}
          {system.error ? (
            <p className={s("error-text")}>{errorText(system.error)}</p>
          ) : null}
          {system.data ? (
            <dl className={s("facts")}>
              <dt>Address</dt>
              <dd>
                {system.data.host}:{system.data.port}
              </dd>
              <dt>Data dir</dt>
              <dd className={s("mono")}>{system.data.data_dir}</dd>
              <dt>Outputs dir</dt>
              <dd className={s("mono")}>{system.data.outputs_dir}</dd>
              <dt>Web dir</dt>
              <dd className={s("mono")}>{system.data.web_dir}</dd>
            </dl>
          ) : null}
        </article>

        <article className={s("card")}>
          <div className={s("card-head")}>
            <Database size={16} />
            <span>Catalog database</span>
          </div>
          {catalog.isLoading ? <p className={s("muted")}>Loading...</p> : null}
          {catalog.error ? (
            <p className={s("error-text")}>{errorText(catalog.error)}</p>
          ) : null}
          {catalog.data ? (
            <>
              <p
                className={s(`status-text tone-${catalog.data.tone || "idle"}`)}
              >
                {catalog.data.error ? (
                  <TriangleAlert size={13} />
                ) : (
                  <CircleCheck size={13} />
                )}
                {catalog.data.text}
              </p>
              <dl className={s("facts")}>
                <dt>Database</dt>
                <dd className={s("mono")}>{catalog.data.database || "-"}</dd>
                <dt>Workspaces</dt>
                <dd>
                  {number(catalog.data.selectable)} selectable /{" "}
                  {number(catalog.data.total)} saved
                </dd>
                <dt>Last sync</dt>
                <dd>{catalog.data.last_sync || "-"}</dd>
                <dt>Last scan</dt>
                <dd>{catalog.data.last_scan || "-"}</dd>
              </dl>
            </>
          ) : null}
        </article>

        <article className={s("card")}>
          <div className={s("card-head")}>
            <ArrowUpCircle size={16} />
            <span>Updates</span>
          </div>
          {update.isLoading ? <p className={s("muted")}>Checking...</p> : null}
          {update.error ? (
            <p className={s("error-text")}>{errorText(update.error)}</p>
          ) : null}
          {update.data ? (
            <>
              {update.data.error ? (
                <p className={s("error-text")}>{update.data.error}</p>
              ) : update.data.available ? (
                <p className={s("status-text tone-ok")}>
                  <ArrowUpCircle size={13} /> Version {update.data.latest} is
                  available
                </p>
              ) : (
                <p className={s("status-text tone-ok")}>
                  <CircleCheck size={13} /> Up to date
                </p>
              )}
              <dl className={s("facts")}>
                <dt>Current</dt>
                <dd>{update.data.current}</dd>
                <dt>Latest</dt>
                <dd>{update.data.latest || "-"}</dd>
                <dt>Checked</dt>
                <dd>{update.data.checked_at || "-"}</dd>
              </dl>
              {update.data.available && update.data.url ? (
                <a
                  className={s("button button-link")}
                  href={update.data.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open release
                </a>
              ) : null}
            </>
          ) : null}
        </article>

        <article className={s("card")}>
          <div className={s("card-head")}>
            <ListChecks size={16} />
            <span>Recent jobs</span>
          </div>
          {jobs.isLoading ? <p className={s("muted")}>Loading...</p> : null}
          {jobs.error ? (
            <p className={s("error-text")}>{errorText(jobs.error)}</p>
          ) : null}
          {jobs.data ? (
            jobs.data.jobs.length ? (
              <ul className={s("job-list")}>
                {jobs.data.jobs.slice(0, 5).map((job) => (
                  <li key={job.id}>
                    <span className={s(`job-dot is-${job.status}`)} />
                    <span className={s("job-label")}>
                      {job.label || job.kind}
                      <small>
                        {job.status} · {job.duration.toFixed(1)}s
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s("muted")}>No jobs yet.</p>
            )
          ) : null}
        </article>
      </div>
    </section>
  );
}
