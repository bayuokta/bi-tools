"""Daftar report pemakai dataset dan scan definisi (cache) untuk analisa.

Modul ini menemukan report (admin ``$filter=datasetId``, cadangan
``reports_in_group`` + lineage), memutuskan report mana yang perlu
diunduh ulang, dan menjalankan scan definisi paralel dengan
``getDefinition``. Tanpa menulis file di luar SQLite sesi.
"""

from __future__ import annotations

from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, replace
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .analysis_common import Log, Progress

import time
import threading
from typing import Any, Callable, Iterable

from .fabric_api import (
    PBIR,
    PBIR_LEGACY,
    FabricReportClient,
    ReportDefinition,
    ServiceReportRef,
)
from .usage_store import mark_reports_inactive, report_cache, save_report
from .api import ApiError
from .auth import EntraTokens, fabric_provider
from .errors import ExtractionError
from .lineage_api import PowerBILineageClient
from .lineage_service import reports_using_dataset
from .report_catalog import catalog_reports
from .lineage_store import DEFAULT_DB
from .report_usage import scan_definition
from .xmla_client import XmlaError

SUPPORTED_FORMATS = {PBIR, PBIR_LEGACY}

FORMAT_RDL = "RDL"

PERSONAL_WORKSPACE_TYPES = {"PersonalGroup", "Personal"}

APP_REPORT_PREFIX = "[app]"

APP_ZERO_WIDTH = {0x200B: None, 0x200C: None, 0x200D: None, 0xFEFF: None}

INACCESSIBLE_STATUSES = {401, 403, 404}

INACCESSIBLE_RETRY_HOURS = 24

DEFINITION_POLL_WAIT = 1.0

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
