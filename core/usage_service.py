"""Orkestrasi analisa semantic model: ukuran kolom + pemakaian di report.

Alur satu kali analisa:

1. buka XMLA workspace (read-only) lalu baca TMSCHEMA + DMV storage
   (:mod:`core.column_stats`) untuk ukuran per kolom,
2. susun referensi kolom dari objek model (measure, relasi, hierarchy, sort by,
   RLS, calculation item, KPI, langkah M) tanpa koneksi tambahan,
3. daftar report pemakai dataset (admin ``$filter=datasetId``; cadangan
   ``reports_in_group`` dan hasil scan lineage),
4. unduh ``getDefinition`` hanya untuk report baru/berubah lalu scan
   (:mod:`core.report_usage`) dan simpan hasilnya (:mod:`core.usage_store`),
5. agregasi per kolom, verdict, dan ekspor XLSX.

Semua I/O jaringan lewat modul yang sudah ada (``core.open_client``,
``core.FabricReportClient``, ``core.PowerBILineageClient``). Fungsi inti bisa
diuji tanpa jaringan dengan menyuntikkan ``stats``, ``reports``, dan
``definition_loader``.
"""


import json
import re
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping
from uuid import uuid4

from .api import ApiError
from .auth import EntraTokens, ServicePrincipal, UserSession, fabric_provider
from .column_stats import ModelStats, read_model_stats
from .errors import ExtractionError
from .fabric_api import (
    PBIR,
    PBIR_LEGACY,
    FabricReportClient,
    ReportDefinition,
    ServiceReportRef,
)
from .lineage_api import PowerBILineageClient
from .lineage_service import reports_using_dataset
from .report_catalog import catalog_reports
from .lineage_store import DEFAULT_DB, close_quietly, connect
from .model import (
    LiveModel,
    read_model_metadata,
)
from .report_usage import scan_definition
from .usage_store import (
    field_usage,
    initialize,
    last_run,
    mark_reports_inactive,
    report_cache,
    report_pages as stored_report_pages,
    reports as stored_reports,
    save_columns,
    save_hierarchies,
    save_m_queries,
    save_measures,
    save_model_refs,
    save_report,
    save_run,
    unresolved as stored_unresolved,
    utc_now,
)
from .xmla_client import XmlaError, open_client, workspace_endpoint


Log = Callable[[str], None]
Progress = Callable[[int, int, str], None]

from .analysis_deps import (  # noqa: F401 - re-export pemakai lama
    ERROR_PARTITION_STATES,
    NAMEOF_CALL,
    TABLE_DEPENDENCY_FIELDS,
    build_analysis,
    build_function_analyses,
    build_hierarchy_analyses,
    find_field_parameter_refs,
    m_query_rows,
    measure_edges,
    measure_references,
    measure_verdict,
    model_references,
    relationship_dependency_counts,
    trim_table_dependencies,
    verdict,
)
from .analysis_model import (  # noqa: F401 - re-export pemakai lama
    AnalysisResult,
    ColumnAnalysis,
    FunctionAnalysis,
    HierarchyAnalysis,
    MeasureAnalysis,
    ModelReference,
)
from .analysis_common import (  # noqa: F401 - re-export pemakai lama
    DATA_TYPE_DISPLAY,
    STATUS_BLOCKER,
    STATUS_UNKNOWN,
    STATUS_UNUSED,
    STATUS_USED,
    UNCOUNTED_REF_KINDS,
    UNCOUNTED_USAGE_KINDS,
    analysis_use_count,
    display_data_type,
    format_bytes,
    is_counted_record,
    is_counted_reference,
    report_url,
)

COVERAGE_MODEL_ONLY = "reports not included · model metadata only"

BLOCKING_KINDS = {
    "relationship",
    "sort by",
    "hierarchy",
    "RLS",
    "column permission",
    "calculation item",
    "KPI",
    "calculated column",
    "calculated table",
    "calculated table column",
    "langkah M",
}
SUPPORTED_FORMATS = {PBIR, PBIR_LEGACY}
FORMAT_RDL = "RDL"
PERSONAL_WORKSPACE_TYPES = {"PersonalGroup", "Personal"}
APP_REPORT_PREFIX = "[app]"
APP_ZERO_WIDTH = {0x200B: None, 0x200C: None, 0x200D: None, 0xFEFF: None}
INACCESSIBLE_STATUSES = {401, 403, 404}
INACCESSIBLE_RETRY_HOURS = 24
REPORT_USAGE_COLUMNS = [
    "Table", "Column", "Report", "Report ID", "Workspace", "Page",
    "Visual", "Visual type", "Usage", "Field kind", "Aggregation",
    "Detail", "Visual hidden",
]
MODEL_USAGE_COLUMNS = [
    "Table", "Column", "Kind", "Object", "Detail", "Depth", "Blocking",
]
REPORT_COLUMNS = [
    "Report", "Report ID", "Workspace ID", "Format", "Modified at",
    "Scanned at", "Status", "Pages", "Visuals", "Fields", "Unresolved",
    "Message", "Active",
]
UNRESOLVED_COLUMNS = [
    "Report", "Page", "Visual", "Query Ref", "Reason",
]
MEASURE_COLUMNS = [
    "Table", "Source", "Measure", "Data type", "Status", "Uses", "Reports",
    "Direct references", "Transitive references",
    "Format string", "Hidden", "Display folder", "Expression", "Note",
]
HEALTH_COLUMNS = [
    "Severity", "Area", "Rule", "Object", "Table", "Column", "Measure",
    "Report", "Page", "Visual", "Size", "Detail", "Metrics",
]
BEST_PRACTICE_COLUMNS = [
    "Rule ID", "Rule", "Category", "Severity", "Object", "Table", "Name",
    "Kind", "Detail", "Size", "Rule score",
]
BEST_PRACTICE_RULE_COLUMNS = [
    "Rule ID", "Rule", "Category", "Severity", "Status", "Findings",
    "Score", "Reason",
]


def _silent(message: str) -> None:
    """Log default: tidak menampilkan apa pun."""


def normalize_report_format(value: Any) -> str:
    """Samakan label format dari REST/Fabric.

    REST memakai ``PBIRLegacy``, Fabric ``_detect_format`` memakai
    ``PBIR-Legacy``; keduanya harus dianggap format yang sama. Nilai kosong
    dikembalikan apa adanya supaya pemanggil bisa mencoba mengunduh definisi
    dan membiarkan isi definisi yang menentukan format sebenarnya.
    """
    text = str(value or "").strip()
    if not text:
        return ""
    key = (
        text.casefold()
        .replace("_", "")
        .replace("-", "")
        .replace(" ", "")
    )
    if key in {"pbirlegacy", "legacy"}:
        return PBIR_LEGACY
    if key.startswith("paginated") or key in {"rdl", "rdlreport"}:
        return FORMAT_RDL
    if key.startswith("pbir"):
        return PBIR
    return text


# ---------------------------------------------------------------------------
# Daftar report
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class ReportEntry:
    """Satu report yang memakai dataset (belum tentu sudah dianalisa)."""

    report_id: str
    name: str
    workspace_id: str
    report_format: str = ""
    modified_at: str = ""
    source: str = "member"
    workspace_name: str = ""
    workspace_type: str = ""

    @property
    def personal(self) -> bool:
        """True untuk report di My Workspace (tidak dapat diakses SP)."""
        if self.workspace_type in PERSONAL_WORKSPACE_TYPES:
            return True
        if self.workspace_type:
            return False
        name = self.workspace_name.casefold()
        return name.startswith("personalworkspace ") or name.startswith(
            "my workspace"
        )

    @property
    def workspace_label(self) -> str:
        name = self.workspace_name or self.workspace_id or "workspace"
        kind = f" ({self.workspace_type})" if self.workspace_type else ""
        return f"{name}{kind}"

    @property
    def is_app(self) -> bool:
        """True untuk report yang berasal dari fitur Power BI App (``[App] …``)."""
        name = self.name.translate(APP_ZERO_WIDTH).strip().casefold()
        return name.startswith(APP_REPORT_PREFIX)

    @property
    def supported(self) -> bool:
        """False hanya untuk report RDL/paginated (field tidak bisa dianalisa)."""
        return normalize_report_format(self.report_format) != FORMAT_RDL

    @property
    def label(self) -> str:
        return f"{self.name or self.report_id} ({self.report_id[:8]})"


def _entry_from_rest(row: dict[str, Any], *, source: str) -> ReportEntry | None:
    report_id = str(row.get("id") or row.get("report_id") or "").strip()
    if not report_id:
        return None
    report_type = str(row.get("reportType") or "")
    report_format = normalize_report_format(row.get("format"))
    if report_type == "PaginatedReport":
        report_format = FORMAT_RDL
    return ReportEntry(
        report_id=report_id,
        name=str(row.get("name") or ""),
        workspace_id=str(
            row.get("workspaceId")
            or row.get("workspace_id")
            or row.get("datasetWorkspaceId")
            or ""
        ),
        report_format=report_format,
        modified_at=str(row.get("modifiedDateTime") or row.get("modified_at") or ""),
        source=source,
    )


def discover_reports(
    principal: Any,
    *,
    dataset_id: str,
    workspace_id: str,
    include_other_workspaces: bool = True,
    database: Path | str = DEFAULT_DB,
    log: Log = _silent,
) -> tuple[list[ReportEntry], str, list[str]]:
    """Daftar report pemakai dataset dari workspace, katalog, dan lineage.

    Admin API hanya dipakai program sync; fungsi ini tidak pernah memanggil
    endpoint administratif Power BI.
    """
    notes: list[str] = []
    client = PowerBILineageClient(principal, log=log)
    entries: dict[str, ReportEntry] = {}
    method = "workspace"
    try:
        try:
            workspace_reports = client.reports_in_group(workspace_id)
        except ApiError as exc:
            workspace_reports = []
            notes.append(
                f"Workspace report list could not be read ({exc.status_code}); "
                "using the catalog snapshot."
            )
            log(notes[-1])
        for row in workspace_reports:
            if str(row.get("datasetId") or "") != dataset_id:
                continue
            entry = _entry_from_rest(row, source="workspace")
            if entry:
                entries.setdefault(entry.report_id, entry)
        if include_other_workspaces:
            for row in catalog_reports(database, dataset_id):
                entry = _entry_from_rest(
                    {
                        "id": row.get("report_id"),
                        "workspaceId": row.get("workspace_id"),
                        "name": row.get("name"),
                        "reportType": row.get("report_type"),
                        "format": row.get("report_format"),
                        "modifiedDateTime": row.get("modified_at"),
                    },
                    source="catalog",
                )
                if entry and entry.report_id not in entries:
                    entries[entry.report_id] = entry
                    method = "catalog"
            if entries:
                notes.append(
                    "The report list uses the synced snapshot and lineage; "
                    "new reports or recent changes may not be visible."
                )
            for row in reports_using_dataset(database, dataset_id):
                entry = _entry_from_rest(row, source="lineage")
                if entry and entry.report_id not in entries:
                    entries[entry.report_id] = entry
    finally:
        client.close()
    ordered = sorted(entries.values(), key=lambda item: (item.name, item.report_id))
    ordered = _with_workspace_info(ordered, database)
    personal = sum(1 for entry in ordered if entry.personal)
    if personal:
        log(
            f"Reports in My Workspace (personal): {personal}; skipped by default "
            "because the service principal has no access there."
        )
    return ordered, method, notes


def _with_workspace_info(
    entries: list[ReportEntry], database: Path | str
) -> list[ReportEntry]:
    """Lengkapi nama + tipe workspace dari katalog SQLite."""
    from .lineage_service import workspace_detail

    cache: dict[str, tuple[str, str]] = {}
    enriched: list[ReportEntry] = []
    for entry in entries:
        workspace_id = entry.workspace_id
        if workspace_id not in cache:
            option = workspace_detail(database, workspace_id) if workspace_id else None
            cache[workspace_id] = (
                option.name if option else "",
                option.type if option else "",
            )
        name, kind = cache[workspace_id]
        enriched.append(
            replace(
                entry,
                workspace_name=name,
                workspace_type=kind,
            )
        )
    return enriched


# ---------------------------------------------------------------------------
# Referensi kolom dari objek model
# ---------------------------------------------------------------------------
















# ---------------------------------------------------------------------------
# Analisa
# ---------------------------------------------------------------------------






























# ---------------------------------------------------------------------------
# Scan report (cache + simpan)
# ---------------------------------------------------------------------------
@dataclass
class ScanCounters:
    total: int = 0
    scanned: int = 0
    skipped: int = 0
    failed: int = 0
    unsupported: int = 0
    personal: int = 0
    inaccessible: int = 0
    app: int = 0
    unresolved: int = 0
    cancelled: bool = False
    incomplete: int = 0
    fetch_ms: int = 0
    scan_ms: int = 0
    workers: int = 1

    @property
    def complete(self) -> bool:
        """True bila semua report yang bisa dianalisa sudah dipindai.

        Report di My Workspace (personal) dan RDL tidak dihitung karena
        memang tidak bisa dianalisa; report inaccessible tetap menghalangi.
        """
        return (
            not self.cancelled
            and self.failed == 0
            and self.inaccessible == 0
            and self.unresolved == 0
            and self.incomplete == 0
        )


def scan_reports(
    conn: Any,
    entries: list[ReportEntry],
    *,
    dataset_id: str,
    table_names: Iterable[str],
    refresh: bool = False,
    max_reports: int | None = None,
    include_personal: bool = False,
    definition_loader: Callable[[ReportEntry], ReportDefinition] | None = None,
    scan_workers: int = 1,
    log: Log = _silent,
    progress: Progress | None = None,
    should_stop: Callable[[], bool] | None = None,
) -> ScanCounters:
    """Unduh + scan report yang baru/berubah, simpan ke SQLite.

    Report di My Workspace (``PersonalGroup``) dilewati kecuali
    ``include_personal=True``. Report yang ditolak 401/403/404 dicatat
    ``inaccessible`` dan tidak dicoba ulang selama
    ``INACCESSIBLE_RETRY_HOURS`` kecuali ``refresh=True``.

    ``scan_workers`` > 1 mengunduh definisi beberapa report sekaligus.
    Penulisan SQLite, log, progress, dan urutan hasil tetap di thread utama,
    jadi isi database sama dengan mode serial. ``max_reports`` membatasi jumlah
    unduhan yang dijadwalkan, termasuk yang di-prefetch.
    """
    counters = ScanCounters(total=len(entries))
    cache = {} if refresh else report_cache(conn, dataset_id)
    names = [str(item) for item in table_names if item]
    if definition_loader is None:
        raise ExtractionError(
            "The report definition loader is not available for this analysis."
        )
    loader = definition_loader
    workers = max(1, min(4, int(scan_workers or 1)))
    counters.workers = workers
    executor = ThreadPoolExecutor(max_workers=workers) if workers > 1 else None
    prefetch: list[tuple[str, Future]] = []
    prefetch_index = 0
    concurrency_ok = True
    processed = 0

    def budget_left() -> bool:
        if max_reports is None:
            return True
        return processed + len(prefetch) + 1 < max_reports

    def should_fetch(candidate: ReportEntry) -> bool:
        if not budget_left():
            return False
        if candidate.personal and not include_personal:
            return False
        if candidate.is_app:
            return False
        if not candidate.supported:
            return False
        cached = cache.get(candidate.report_id)
        if (
            cached
            and not refresh
            and cached.get("status") == "ok"
            and str(cached.get("modified_at") or "") == candidate.modified_at
            and candidate.modified_at
        ):
            return False
        if (
            cached
            and not refresh
            and cached.get("status") == "inaccessible"
            and _recently_scanned(cached.get("scanned_at"))
        ):
            return False
        return True

    def fill_prefetch(start: int) -> None:
        nonlocal prefetch_index
        if executor is None or not concurrency_ok:
            return
        if prefetch_index < start:
            prefetch_index = start
        while (
            len(prefetch) < max(1, workers - 1)
            and prefetch_index < len(entries)
            and budget_left()
        ):
            candidate = entries[prefetch_index]
            prefetch_index += 1
            if should_fetch(candidate):
                prefetch.append(
                    (candidate.report_id, executor.submit(loader, candidate))
                )

    def take_future(entry: ReportEntry) -> Future | None:
        for position, (report_id, future) in enumerate(prefetch):
            if report_id == entry.report_id:
                prefetch.pop(position)
                return future
        return None

    def drop_future(entry: ReportEntry) -> None:
        for position, (report_id, future) in enumerate(prefetch):
            if report_id == entry.report_id:
                prefetch.pop(position)
                future.cancel()
                return

    def cancel_prefetch() -> None:
        while prefetch:
            _report_id, future = prefetch.pop()
            future.cancel()

    for index, entry in enumerate(entries, start=1):
        if should_stop is not None and should_stop():
            counters.cancelled = True
            log("Analysis stopped at user request.")
            break
        fill_prefetch(index)
        if entry.personal and not include_personal:
            save_report(
                conn,
                report_id=entry.report_id,
                workspace_id=entry.workspace_id,
                dataset_id=dataset_id,
                name=entry.name,
                report_format=entry.report_format,
                modified_at=entry.modified_at,
                status="personal",
                message=(
                    "Skipped: report is in My Workspace (personal) and is not accessible "
                    "to the service principal."
                ),
            )
            counters.personal += 1
            continue
        if entry.is_app:
            save_report(
                conn,
                report_id=entry.report_id,
                workspace_id=entry.workspace_id,
                dataset_id=dataset_id,
                name=entry.name,
                report_format=entry.report_format,
                modified_at=entry.modified_at,
                status="app",
                message=(
                    "Skipped: the report comes from the Power BI App feature "
                    "([App] ...); the source report is already analyzed."
                ),
            )
            counters.app += 1
            continue
        cached = cache.get(entry.report_id)
        if (
            cached
            and not refresh
            and cached.get("status") == "ok"
            and str(cached.get("modified_at") or "") == entry.modified_at
            and entry.modified_at
        ):
            counters.skipped += 1
            continue
        if (
            cached
            and not refresh
            and cached.get("status") == "inaccessible"
            and _recently_scanned(cached.get("scanned_at"))
        ):
            counters.inaccessible += 1
            log(
                f"[{index}/{counters.total}] {entry.label} skipped "
                "(inaccessible; retry after cooldown)."
            )
            continue
        if not entry.supported:
            save_report(
                conn,
                report_id=entry.report_id,
                workspace_id=entry.workspace_id,
                dataset_id=dataset_id,
                name=entry.name,
                report_format=FORMAT_RDL,
                modified_at=entry.modified_at,
                status="unsupported",
                message=(
                    "RDL/paginated reports are not field-analyzed "
                    "(the definition is not PBIR/PBIR-Legacy)."
                ),
            )
            counters.unsupported += 1
            continue
        if max_reports is not None and processed >= max_reports:
            remaining = counters.total - index + 1
            counters.incomplete = max(counters.incomplete, remaining)
            log(
                f"Report limit {max_reports} reached; {remaining} reports were not "
                "scanned, so unreferenced columns are 'Needs review'."
            )
            break
        if progress is not None:
            progress(index, counters.total, entry.name)
        log(f"[{index}/{counters.total}] {entry.label} ({entry.report_format})")
        future = take_future(entry)
        try:
            fetch_started = time.perf_counter()
            if future is None:
                definition = loader(entry)
            else:
                definition = future.result()
            counters.fetch_ms += int((time.perf_counter() - fetch_started) * 1000)
            scan_started = time.perf_counter()
            usage = scan_definition(definition, table_names=names, log=log)
            counters.scan_ms += int((time.perf_counter() - scan_started) * 1000)
        except ApiError as exc:
            status_code = int(getattr(exc, "status_code", 0) or 0)
            if status_code == 429 and concurrency_ok:
                concurrency_ok = False
                cancel_prefetch()
            message = str(exc).splitlines()[0][:300]
            if status_code in INACCESSIBLE_STATUSES:
                save_report(
                    conn,
                    report_id=entry.report_id,
                    workspace_id=entry.workspace_id,
                    dataset_id=dataset_id,
                    name=entry.name,
                    report_format=entry.report_format,
                    modified_at=entry.modified_at,
                    status="inaccessible",
                    message=(
                        f"HTTP {status_code} saat getDefinition; "
                        f"workspace {entry.workspace_label}. {message}"
                    )[:400],
                )
                counters.inaccessible += 1
                log(
                    f"  INACCESSIBLE (HTTP {status_code}, "
                    f"{entry.workspace_label})"
                )
            else:
                save_report(
                    conn,
                    report_id=entry.report_id,
                    workspace_id=entry.workspace_id,
                    dataset_id=dataset_id,
                    name=entry.name,
                    report_format=entry.report_format,
                    modified_at=entry.modified_at,
                    status="failed",
                    message=f"HTTP {status_code}: {message}"[:300],
                )
                counters.failed += 1
                log(f"  FAILED: HTTP {status_code}: {message[:150]}")
            processed += 1
            continue
        except (ExtractionError, XmlaError) as exc:
            message = str(exc).splitlines()[0][:300]
            save_report(
                conn,
                report_id=entry.report_id,
                workspace_id=entry.workspace_id,
                dataset_id=dataset_id,
                name=entry.name,
                report_format=entry.report_format,
                modified_at=entry.modified_at,
                status="failed",
                message=message,
            )
            counters.failed += 1
            log(f"  FAILED: {message}")
            processed += 1
            continue
        except Exception as exc:  # noqa: BLE001 - jangan hentikan analisa
            message = f"{type(exc).__name__}: {exc}"[:300]
            save_report(
                conn,
                report_id=entry.report_id,
                workspace_id=entry.workspace_id,
                dataset_id=dataset_id,
                name=entry.name,
                report_format=entry.report_format,
                modified_at=entry.modified_at,
                status="failed",
                message=message,
            )
            counters.failed += 1
            log(f"  FAILED: {message}")
            processed += 1
            continue

        if usage.report_format not in SUPPORTED_FORMATS:
            message = "; ".join(usage.unresolved) or (
                f"Unrecognized definition format: {usage.report_format or '(empty)'}"
            )
            save_report(
                conn,
                report_id=entry.report_id,
                workspace_id=entry.workspace_id,
                dataset_id=dataset_id,
                name=entry.name,
                report_format=usage.report_format or entry.report_format,
                modified_at=entry.modified_at,
                status="failed",
                message=message[:300],
            )
            counters.failed += 1
            processed += 1
            log(f"  FAILED: {message[:180]}")
            continue

        save_report(
            conn,
            report_id=entry.report_id,
            workspace_id=entry.workspace_id,
            dataset_id=dataset_id,
            name=entry.name,
            report_format=entry.report_format,
            modified_at=entry.modified_at,
            status="ok",
            usage=usage,
            message="; ".join(usage.unresolved[:3]),
        )
        counters.scanned += 1
        counters.unresolved += len(usage.unresolved)
        processed += 1

    cancel_prefetch()
    if executor is not None:
        executor.shutdown(wait=True, cancel_futures=True)
    if entries:
        mark_reports_inactive(
            conn, dataset_id, [entry.report_id for entry in entries]
        )
    if counters.incomplete == 0 and not counters.cancelled:
        analyzed = (
            counters.scanned
            + counters.skipped
            + counters.failed
            + counters.unsupported
            + counters.personal
            + counters.app
            + counters.inaccessible
        )
        counters.incomplete = max(0, counters.total - analyzed)
    return counters


def _recently_scanned(
    value: Any, hours: int = INACCESSIBLE_RETRY_HOURS
) -> bool:
    """True bila ``scanned_at`` masih di dalam cooldown retry."""
    text = str(value or "")
    if not text:
        return False
    try:
        stamp = datetime.fromisoformat(text)
    except ValueError:
        return False
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - stamp < timedelta(hours=hours)


DEFINITION_POLL_WAIT = 1.0


class DefinitionLoader:
    """Unduh definisi report dengan satu klien Fabric per thread.

    Sesi ``requests`` tidak dijamin aman dipakai banyak thread sekaligus, jadi
    setiap worker mendapat kliennya sendiri. Dengan satu worker, objek ini tetap
    memakai ulang satu sesi untuk seluruh scan (menghindari handshake TLS per
    report). ``poll_wait`` tetap 1 dtk: polling lebih rapat membuat Fabric
    mengirim ``Retry-After``/throttling sehingga totalnya justru jauh lebih lama
    (diukur: 24-37 dtk/report untuk poll 0,35 dtk vs 6-12 dtk untuk 1 dtk).
    """

    def __init__(self, tokens: EntraTokens) -> None:
        self._tokens = tokens
        self._local = threading.local()
        self._clients: list[FabricReportClient] = []
        self._lock = threading.Lock()

    def __call__(self, entry: ReportEntry) -> ReportDefinition:
        client = getattr(self._local, "client", None)
        if client is None:
            client = FabricReportClient(
                fabric_provider(self._tokens),
                poll_wait=DEFINITION_POLL_WAIT,
                log=_silent,
            )
            self._local.client = client
            with self._lock:
                self._clients.append(client)
        service = ServiceReportRef.from_ids(entry.workspace_id, entry.report_id)
        return client.get_report_definition(service)

    def close(self) -> None:
        with self._lock:
            clients = list(self._clients)
            self._clients.clear()
        for client in clients:
            client.close()
        self._local = threading.local()


def _fetch_definition(
    tokens: EntraTokens, entry: ReportEntry
) -> ReportDefinition:
    """Unduh satu definisi report (tanpa cache sesi; dipakai pemanggil luar)."""
    loader = DefinitionLoader(tokens)
    try:
        return loader(entry)
    finally:
        loader.close()


# ---------------------------------------------------------------------------
# Entry point jaringan
# ---------------------------------------------------------------------------
def analyze_dataset(
    *,
    workspace_id: str,
    workspace_name: str,
    dataset_id: str,
    dataset_name: str,
    principal: ServicePrincipal,
    database: Path | str = DEFAULT_DB,
    include_other_workspaces: bool = True,
    include_personal: bool = False,
    include_reports: bool = True,
    refresh: bool = False,
    max_reports: int | None = None,
    scan_workers: int = 1,
    session: Any = None,
    log: Log = _silent,
    progress: Progress | None = None,
    should_stop: Callable[[], bool] | None = None,
    client_factory: Callable[[], Any] | None = None,
    reports_provider: Callable[..., tuple[list[ReportEntry], str, list[str]]]
    | None = None,
    definition_loader: Callable[[ReportEntry], ReportDefinition] | None = None,
) -> AnalysisResult:
    """Analisa satu semantic model (Service) tanpa mengubah model.

    ``session`` adalah koneksi SQLite in-memory milik pemanggil (web): hasil
    disimpan di sana selama sesi server dan tidak ditulis ke ``data\\*.db``.
    Tanpa ``session`` hasil ditulis ke ``database`` seperti sebelumnya (CLI/uji).
    ``include_reports=False`` melewati daftar + unduhan definisi report; verdict
    yang tidak punya referensi model menjadi ``Needs review`` karena cakupan
    report memang tidak lengkap.
    """
    principal.validate()

    tokens = EntraTokens(principal)
    interactive = isinstance(principal, UserSession)
    started_at = utc_now()
    endpoint = workspace_endpoint(principal.tenant_id or "myorg", workspace_name)
    log(f"Workspace: {workspace_name}")
    log(f"Semantic model: {dataset_name}")
    log(
        f"Auth: {type(principal).__name__}; "
        f"interactive_xmla={interactive}"
    )

    if client_factory is not None:
        client = client_factory()
    else:
        try:
            if interactive:
                from .xmla_worker_client import get_worker_client

                client = get_worker_client(endpoint, dataset_name, log=log)
            else:
                client = open_client(
                    endpoint=endpoint,
                    catalog=dataset_name,
                    tokens=tokens,
                    interactive=False,
                )
        except XmlaError as exc:
            hint = (
                "The Microsoft 365 account needs workspace access and XMLA Read."
                if getattr(principal, "is_user", False)
                else "the service principal needs workspace access."
            )
            raise ExtractionError(
                f"Cannot connect to the XMLA workspace '{workspace_name}': {exc}\n"
                "The dataset must be in a Premium/PPU/Fabric capacity with "
                "XMLA Read, and " + hint
            ) from exc
    dependencies: list[dict[str, Any]] = []
    try:
        model = LiveModel(client)
        stats = read_model_stats(client, model=model, log=log)
        metadata = read_model_metadata(model)
        try:
            dependencies = client.query("DISCOVER_CALC_DEPENDENCY")
        except XmlaError as exc:
            log(f"Dependency DMV is not available: {exc}")
    finally:
        client.close()

    if not stats.columns:
        raise ExtractionError(
            f"Semantic model '{dataset_name}' returned no columns. "
            "Check the catalog and make sure the service principal has XMLA Read access; "
            "the previous snapshot was not modified."
        )

    references = model_references(model)
    measure_refs = measure_references(model)
    log(
        f"Model columns: {len(stats.columns)}; measures: {len(stats.measures)}; "
        f"model references: "
        f"{sum(len(items) for items in references.values())} + "
        f"{sum(len(items) for items in measure_refs.values())} measure."
    )
    relationships = list(metadata.get("relationships") or [])
    dependency_counts = relationship_dependency_counts(dependencies)
    for relationship in relationships:
        name = str(relationship.get("name") or "")
        relationship["dependent_count"] = dependency_counts.get(name, 0)
    m_rows = m_query_rows(
        metadata.get("partitions") or [], metadata.get("expressions") or []
    )
    log(
        f"Model relationships: {len(relationships)}; relationship dependencies: "
        f"{sum(dependency_counts.values())}; M queries/parameters: {len(m_rows)}."
    )

    if include_reports:
        provider = reports_provider or discover_reports
        if provider is discover_reports:
            entries, method, notes = provider(
                principal,
                dataset_id=dataset_id,
                workspace_id=workspace_id,
                include_other_workspaces=include_other_workspaces,
                database=database,
                log=log,
            )
        else:
            entries, method, notes = provider()
    else:
        entries = []
        method = "model"
        notes = [
            "Reports are not included: the analysis uses only model metadata, "
            "so columns/measures without model references are 'Needs review'."
        ]
        log(notes[0])

    conn = session if session is not None else connect(database)
    owns_connection = session is None
    try:
        initialize(conn)
        save_columns(conn, dataset_id, stats.columns)
        save_measures(
            conn,
            dataset_id,
            stats.measures,
            {
                key: [
                    {
                        "kind": reference.kind,
                        "object": reference.object,
                        "detail": reference.detail,
                        "blocking": reference.blocking,
                        "source_table": reference.source_table,
                        "source_measure": reference.source_measure,
                        "depth": reference.depth,
                    }
                    for reference in items
                ]
                for key, items in measure_refs.items()
            },
        )
        save_model_refs(
            conn,
            dataset_id,
            [
                {
                    "table": table,
                    "column": column,
                    "kind": reference.kind,
                    "object": reference.object,
                    "detail": reference.detail,
                    "blocking": reference.blocking,
                    "depth": reference.depth,
                }
                for (table, column), items in references.items()
                for reference in items
            ],
        )
        save_m_queries(conn, dataset_id, m_rows)
        if include_reports:
            own_loader: DefinitionLoader | None = None
            if definition_loader is None:
                own_loader = DefinitionLoader(tokens)
                loader = own_loader
            else:
                loader = definition_loader
            try:
                counters = scan_reports(
                    conn,
                    entries,
                    dataset_id=dataset_id,
                    table_names=[table.table for table in stats.tables],
                    refresh=refresh,
                    max_reports=max_reports,
                    include_personal=include_personal,
                    definition_loader=loader,
                    scan_workers=scan_workers,
                    log=log,
                    progress=progress,
                    should_stop=should_stop,
                )
            finally:
                if own_loader is not None:
                    own_loader.close()
            if counters.scanned:
                log(
                    f"Scan report: {counters.scanned} downloaded "
                    f"{counters.fetch_ms / 1000:.1f} s · definition scan "
                    f"{counters.scan_ms / 1000:.1f} s · "
                    f"{counters.workers} worker."
                )
            usage_rows = field_usage(conn, dataset_id)
            report_rows = stored_reports(conn, dataset_id)
            page_rows = stored_report_pages(conn, dataset_id)
            unresolved_rows = stored_unresolved(conn, dataset_id)
            coverage_complete = counters.complete
            coverage = coverage_text(counters)
        else:
            counters = ScanCounters()
            usage_rows = []
            report_rows = []
            page_rows = {}
            unresolved_rows = []
            coverage_complete = False
            coverage = COVERAGE_MODEL_ONLY
        result = build_analysis(
            stats=stats,
            usage_rows=usage_rows,
            model_refs=references,
            reports=report_rows,
            dataset_id=dataset_id,
            dataset_name=dataset_name,
            workspace_id=workspace_id,
            workspace_name=workspace_name,
            method=method,
            report_total=counters.total,
            report_scanned=counters.scanned,
            report_skipped=counters.skipped,
            report_failed=counters.failed,
            coverage_complete=coverage_complete,
            coverage=coverage,
            report_personal=counters.personal,
            report_inaccessible=counters.inaccessible,
            report_app=counters.app,
            unresolved=unresolved_rows,
            measure_refs=measure_refs,
            messages=list(notes),
            relationships=relationships,
            m_queries=m_rows,
            roles=list(metadata.get("roles") or []),
            table_dependencies=dependencies,
            report_pages=page_rows,
            hierarchies=list(metadata.get("hierarchies") or []),
            reports_included=include_reports,
        )
        save_hierarchies(conn, dataset_id, result.hierarchies)
        save_run(
            conn,
            {
                "scan_id": uuid4().hex,
                "dataset_id": dataset_id,
                "workspace_id": workspace_id,
                "dataset_name": dataset_name,
                "started_at": started_at,
                "finished_at": utc_now(),
                "status": "cancelled" if counters.cancelled else "Succeeded",
                "message": "; ".join(result.messages)[:500],
                "report_total": counters.total,
                "report_scanned": counters.scanned,
                "report_skipped": counters.skipped,
                "report_failed": counters.failed,
                "report_unsupported": counters.unsupported,
                "report_personal": counters.personal,
                "report_inaccessible": counters.inaccessible,
                "report_app": counters.app,
                "coverage_complete": 1 if coverage_complete else 0,
                "model_json": model_snapshot(
                    stats,
                    workspace_name,
                    relationships,
                    roles=list(metadata.get("roles") or []),
                    table_dependencies=dependencies,
                ),
                "column_count": len(result.columns),
                "unused_count": len(result.unused),
                "measure_count": len(result.measures),
                "unused_measure_count": len(result.unused_measures),
                "unused_bytes": result.unused_bytes,
                "dataset_bytes": result.dataset_bytes,
                "coverage": coverage,
                "fetch_ms": counters.fetch_ms,
                "scan_ms": counters.scan_ms,
                "scan_workers": counters.workers,
            },
        )
    finally:
        if owns_connection:
            close_quietly(conn)
    log(coverage)
    return result


def model_snapshot(
    stats: ModelStats,
    workspace_name: str = "",
    relationships: Iterable[dict[str, Any]] | None = None,
    *,
    roles: Iterable[dict[str, Any]] | None = None,
    table_dependencies: Iterable[Mapping[str, Any]] | None = None,
) -> str:
    """JSON ringkas metadata model untuk memulihkan snapshot tanpa XMLA."""
    payload = {
        "model_name": stats.model_name,
        "workspace_name": workspace_name,
        "compatibility_level": stats.compatibility_level,
        "last_update": stats.last_update,
        "segment_bytes": stats.segment_bytes,
        "artifact_bytes": stats.artifact_bytes,
        "note": stats.note,
        "tables": [
            {
                "table": table.table,
                "table_id": table.table_id,
                "column_count": table.column_count,
                "rows": table.rows,
                "size_data_bytes": table.size_data_bytes,
                "size_hierarchy_bytes": table.size_hierarchy_bytes,
                "size_dictionary_bytes": table.size_dictionary_bytes,
                "storage_mode": table.storage_mode,
                "measure_count": table.measure_count,
                "partition_count": table.partition_count,
                "is_hidden": table.is_hidden,
                "data_category": table.data_category,
                "description": table.description,
                "is_calculated_table": table.is_calculated_table,
                "is_calculation_group": table.is_calculation_group,
                "expression": table.expression,
                "lineage_tag": table.lineage_tag,
            }
            for table in stats.tables
        ],
        "relationships": list(relationships or []),
        "roles": list(roles or []),
        "table_dependencies": trim_table_dependencies(table_dependencies),
        "functions": [
            {
                "function_id": item.function_id,
                "name": item.name,
                "expression": item.expression,
                "is_hidden": item.is_hidden,
                "description": item.description,
                "error_message": item.error_message,
                "lineage_tag": item.lineage_tag,
            }
            for item in stats.functions
        ],
    }
    return json.dumps(payload, ensure_ascii=False)


def coverage_text(counters: ScanCounters) -> str:
    parts = [
        f"{counters.total} reports",
        f"{counters.scanned} scanned",
        f"{counters.skipped} from cache",
    ]
    if counters.failed:
        parts.append(f"{counters.failed} failed")
    if counters.inaccessible:
        parts.append(f"{counters.inaccessible} inaccessible")
    if counters.unsupported:
        parts.append(f"{counters.unsupported} RDL format")
    if counters.personal:
        parts.append(f"{counters.personal} personal skipped")
    if counters.app:
        parts.append(f"{counters.app} App skipped")
    if counters.unresolved:
        parts.append(f"{counters.unresolved} field tak terpetakan")
    if counters.incomplete:
        parts.append(f"{counters.incomplete} not scanned")
    if counters.cancelled:
        parts.append("dibatalkan")
    return " · ".join(parts)


# ---------------------------------------------------------------------------
# Ekspor
# ---------------------------------------------------------------------------
def column_rows(result: AnalysisResult) -> list[dict[str, Any]]:
    """Baris ringkas per kolom untuk tree GUI (``analysis`` menyimpan objeknya)."""
    rows: list[dict[str, Any]] = []
    for column in result.columns:
        rows.append(
            {
                "name": column.column.column,
                "type": column.column.column_type,
                "table": column.column.table,
                "data_type": display_data_type(column.column.data_type),
                "size": format_bytes(column.size_bytes),
                "size_bytes": column.size_bytes,
                "status": column.status,
                "uses": column.use_count,
                "direct_refs": len(column.counted_refs),
                "transitive_refs": len(column.transitive_refs),
                "reports": column.report_count,
                "format_string": column.column.format_string,
                "has_error": column.column.has_error,
                "display_folder": column.column.display_folder,
                "reason": column.reason,
                "analysis": column,
            }
        )
    return rows


def measure_rows(result: AnalysisResult) -> list[dict[str, Any]]:
    """Baris ringkas per measure untuk tree GUI (``analysis`` objeknya)."""
    rows: list[dict[str, Any]] = []
    for item in result.measures:
        rows.append(
            {
                "name": item.measure.measure,
                "type": (
                    "measure (hidden)"
                    if item.measure.is_hidden
                    else "measure"
                ),
                "table": item.measure.table,
                "data_type": display_data_type(item.measure.data_type),
                "size": "-",
                "size_bytes": 0,
                "status": item.status,
                "uses": item.use_count,
                "direct_refs": len(item.counted_refs),
                "transitive_refs": len(item.transitive_refs),
                "reports": item.report_count,
                "format_string": item.measure.format_string,
                "has_error": item.measure.has_error,
                "display_folder": item.measure.display_folder,
                "reason": item.reason,
                "analysis": item,
            }
        )
    return rows


def output_file_name(dataset_name: str, dataset_id: str) -> str:
    """Nama file bawaan: ``Analisa_Semantic_Model_<nama>_<id8>.xlsx``."""
    name = re.sub(r'[<>:"/\\|?*]+', " ", str(dataset_name or "")).strip()
    name = re.sub(r"\s+", " ", name) or "Semantic Model"
    suffix = str(dataset_id or "").replace("-", "")[:8]
    return f"Analisa_Semantic_Model_{name}_{suffix}.xlsx"


def resolve_names(
    database: Path | str,
    workspace_id: str,
    dataset_id: str,
) -> tuple[str, str]:
    """Nama workspace + dataset dari katalog SQLite (untuk endpoint XMLA/catalog)."""
    from .lineage_service import node_detail, workspace_detail

    workspace = workspace_detail(database, workspace_id)
    dataset = node_detail(database, dataset_id)
    workspace_name = workspace.name if workspace else ""
    dataset_name = str((dataset or {}).get("name") or "")
    missing = [
        label
        for label, value in (
            ("workspace name", workspace_name),
            ("semantic model name", dataset_name),
        )
        if not value
    ]
    if missing:
        raise ExtractionError(
            "Cannot determine "
            + " and ".join(missing)
            + " from the catalog. Run Data sync in Settings "
            "(or run a lineage scan), then try again."
        )
    return workspace_name, dataset_name


def last_analysis_run(
    database: Path | str, dataset_id: str
) -> dict[str, Any] | None:
    """Riwayat analisa terakhir untuk satu dataset (read-only ringan)."""
    path = Path(database).expanduser()
    if not path.exists():
        return None
    conn = connect(path)
    try:
        initialize(conn)
        return last_run(conn, dataset_id)
    finally:
        close_quietly(conn)
