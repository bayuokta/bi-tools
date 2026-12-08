"""Dataclass hasil analisa semantic model.

Struktur data murni (tanpa I/O) untuk hasil analisa: dipakai pembangun
dependensi (:mod:`core.analysis_deps`), scan report
(:mod:`core.analysis_scan`), orkestrasi :mod:`core.usage_service`, dan modul
ekspor. ``usage_service`` me-re-export seluruh nama ini agar pemanggil lama
tidak berubah.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from .analysis_common import STATUS_UNUSED, is_counted_record, is_counted_reference
from .column_stats import ColumnStat, FunctionStat, MeasureStat, ModelStats


@dataclass(frozen=True)
class ModelReference:
    """Satu pemakaian kolom/measure oleh objek di dalam semantic model."""

    kind: str
    object: str
    detail: str
    blocking: bool = True
    source_table: str = ""
    source_measure: str = ""
    depth: int = 1
    source_id: int = 0


# Pemakaian yang tidak dihitung di kolom "Uses" (tetap disimpan di detail).


@dataclass
class MeasureAnalysis:
    """Measure model + pemakaian report/measure lain + verdict."""

    measure: MeasureStat
    status: str
    reason: str
    model_refs: list[ModelReference] = field(default_factory=list)
    report_records: list[dict[str, Any]] = field(default_factory=list)
    indirect: bool = False

    @property
    def counted_records(self) -> list[dict[str, Any]]:
        return [row for row in self.report_records if is_counted_record(row)]

    @property
    def counted_refs(self) -> list[ModelReference]:
        return [ref for ref in self.direct_refs if is_counted_reference(ref)]

    @property
    def use_count(self) -> int:
        """Pemakaian report + rujukan model langsung (depth <= 1)."""
        return len(self.counted_records) + len(self.counted_refs)

    @property
    def direct_refs(self) -> list[ModelReference]:
        return [
            ref
            for ref in self.model_refs
            if int(getattr(ref, "depth", 1) or 1) <= 1
        ]

    @property
    def transitive_refs(self) -> list[ModelReference]:
        return [
            ref
            for ref in self.model_refs
            if int(getattr(ref, "depth", 1) or 1) > 1
        ]

    @property
    def report_count(self) -> int:
        return len({str(row.get("report_id") or "") for row in self.report_records})

    @property
    def size_bytes(self) -> int:
        return 0


@dataclass
class ReportMeasureAnalysis:
    """Measure level report (PBIR reportExtensions) + pemakaian di report."""

    name: str
    entity: str
    report_id: str
    report_name: str
    workspace_id: str
    expression: str = ""
    data_type: str = ""
    format_string: str = ""
    display_folder: str = ""
    description: str = ""
    is_hidden: bool = False
    status: str = STATUS_UNUSED
    reason: str = ""
    report_records: list[dict[str, Any]] = field(default_factory=list)
    model_refs: list[ModelReference] = field(default_factory=list)
    dependencies: list[ModelReference] = field(default_factory=list)

    @property
    def table(self) -> str:
        return "Report level measures"

    @property
    def measure(self) -> MeasureStat:
        """Tampilan seragam dengan measure model (dipakai presenter/ekspor)."""
        return MeasureStat(
            table=self.table,
            measure=self.name,
            data_type=self.data_type,
            format_string=self.format_string,
            display_folder=self.display_folder or self.entity,
            is_hidden=self.is_hidden,
            expression=self.expression,
            description=self.description,
        )

    @property
    def counted_records(self) -> list[dict[str, Any]]:
        return [row for row in self.report_records if is_counted_record(row)]

    @property
    def use_count(self) -> int:
        return len(self.counted_records)

    @property
    def report_count(self) -> int:
        return len({str(row.get("report_id") or "") for row in self.report_records})

    @property
    def size_bytes(self) -> int:
        return 0


@dataclass
class FunctionAnalysis:
    """User-defined function DAX + pemanggil di model."""

    function: FunctionStat
    status: str
    reason: str
    model_refs: list[ModelReference] = field(default_factory=list)

    @property
    def counted_refs(self) -> list[ModelReference]:
        return list(self.model_refs)

    @property
    def direct_refs(self) -> list[ModelReference]:
        return list(self.model_refs)

    @property
    def transitive_refs(self) -> list[ModelReference]:
        return []

    @property
    def use_count(self) -> int:
        return len(self.model_refs)


@dataclass
class ColumnAnalysis:
    """Kolom model + pemakaian report/model + verdict."""

    column: ColumnStat
    status: str
    reason: str
    model_refs: list[ModelReference] = field(default_factory=list)
    report_records: list[dict[str, Any]] = field(default_factory=list)

    @property
    def counted_records(self) -> list[dict[str, Any]]:
        return [row for row in self.report_records if is_counted_record(row)]

    @property
    def counted_refs(self) -> list[ModelReference]:
        return [ref for ref in self.direct_refs if is_counted_reference(ref)]

    @property
    def use_count(self) -> int:
        """Pemakaian report + rujukan model langsung (depth <= 1)."""
        return len(self.counted_records) + len(self.counted_refs)

    @property
    def direct_refs(self) -> list[ModelReference]:
        return [
            ref
            for ref in self.model_refs
            if int(getattr(ref, "depth", 1) or 1) <= 1
        ]

    @property
    def transitive_refs(self) -> list[ModelReference]:
        return [
            ref
            for ref in self.model_refs
            if int(getattr(ref, "depth", 1) or 1) > 1
        ]

    @property
    def report_count(self) -> int:
        return len({str(row.get("report_id") or "") for row in self.report_records})

    @property
    def hidden_only(self) -> bool:
        records = self.report_records
        return bool(records) and all(bool(row.get("is_hidden")) for row in records)

    @property
    def size_bytes(self) -> int:
        return self.column.size_total_bytes


@dataclass
class HierarchyAnalysis:
    """Hierarchy eksplisit + pemakaian levelnya di report."""

    hierarchy: dict[str, Any]
    status: str
    reason: str
    report_records: list[dict[str, Any]] = field(default_factory=list)

    @property
    def counted_records(self) -> list[dict[str, Any]]:
        return [row for row in self.report_records if is_counted_record(row)]

    @property
    def use_count(self) -> int:
        return len(self.counted_records)

    @property
    def report_count(self) -> int:
        return len({str(row.get("report_id") or "") for row in self.report_records})

    @property
    def table(self) -> str:
        return str(self.hierarchy.get("table") or "")

    @property
    def name(self) -> str:
        return str(self.hierarchy.get("hierarchy") or "")


@dataclass
class AnalysisResult:
    """Hasil satu kali analisa (dipakai GUI, CLI, dan ekspor)."""

    dataset_id: str
    dataset_name: str
    workspace_id: str
    workspace_name: str
    analyzed_at: str
    stats: ModelStats
    columns: list[ColumnAnalysis]
    reports: list[dict[str, Any]]
    report_total: int
    report_scanned: int
    report_skipped: int
    report_failed: int
    method: str
    coverage: str
    coverage_complete: bool
    report_personal: int = 0
    report_inaccessible: int = 0
    report_app: int = 0
    unresolved: list[dict[str, Any]] = field(default_factory=list)
    measures: list[MeasureAnalysis] = field(default_factory=list)
    report_measures: list[ReportMeasureAnalysis] = field(default_factory=list)
    hierarchies: list[HierarchyAnalysis] = field(default_factory=list)
    functions: list[FunctionAnalysis] = field(default_factory=list)
    messages: list[str] = field(default_factory=list)
    relationships: list[dict[str, Any]] = field(default_factory=list)
    m_queries: list[dict[str, Any]] = field(default_factory=list)
    roles: list[dict[str, Any]] = field(default_factory=list)
    table_dependencies: list[dict[str, Any]] = field(default_factory=list)
    report_pages: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    reports_included: bool = True
    source_label: str = ""
    source_file: str = ""

    @property
    def unused(self) -> list[ColumnAnalysis]:
        return [column for column in self.columns if column.status == STATUS_UNUSED]

    @property
    def unused_measures(self) -> list[MeasureAnalysis]:
        return [
            measure for measure in self.measures if measure.status == STATUS_UNUSED
        ]

    @property
    def unused_functions(self) -> list[FunctionAnalysis]:
        return [
            function for function in self.functions if function.status == STATUS_UNUSED
        ]

    @property
    def unused_bytes(self) -> int:
        return sum(column.size_bytes for column in self.unused)

    @property
    def dataset_bytes(self) -> int:
        return self.stats.dataset_bytes

    @property
    def status_counts(self) -> dict[str, int]:
        counts: dict[str, int] = defaultdict(int)
        for column in self.columns:
            counts[column.status] += 1
        return dict(counts)

    @property
    def measure_status_counts(self) -> dict[str, int]:
        counts: dict[str, int] = defaultdict(int)
        for measure in self.measures:
            counts[measure.status] += 1
        return dict(counts)

    @property
    def function_status_counts(self) -> dict[str, int]:
        counts: dict[str, int] = defaultdict(int)
        for function in self.functions:
            counts[function.status] += 1
        return dict(counts)
