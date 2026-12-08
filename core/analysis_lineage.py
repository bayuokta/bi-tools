"""Lineage graph satu kolom/measure dari hasil analisa semantic model.

Modul ini tidak memakai XMLA, REST, atau SQLite: seluruh data diambil dari
``AnalysisResult`` yang sudah ada di sesi analisa (ukuran kolom, referensi
model, pemakaian report, dan ekspresi M). Hasilnya berupa node + edge + tata
letak siap gambar (artifact Semantic Model/Report, grup Model dependencies/M
query/page, lalu kartu), sehingga ``web\\app.js`` hanya merender dan tidak
menyusun lineage.

Arah edge selalu "penyedia data -> pemakai": tabel M -> kolom, kolom -> measure
yang memakainya, measure -> report -> halaman -> visual/filter. Dengan begitu
semua edge mengalir dari kiri ke kanan.
"""

from __future__ import annotations

import re
from collections import defaultdict, deque
from typing import Any, Iterable, Mapping

from core.m_lineage import (
    build_lineage as build_m_lineage,
    build_lineage_resolver,
    column_confidence,
    lineage_confidence,
    warning_rows,
)

from .analysis_lineage_layout import (  # noqa: F401 - re-export pemanggil lama
    GROUP_HEAD,
    GROUP_ORDER,
    NODE_H,
    NODE_W,
    _layout_container,
    _layout_graph,
)

MAX_NODES = 250
MAX_USAGE_PER_PAGE = 8
MAX_DEPTH = 8
MAX_M_STEPS = 8
MAX_M_COLUMNS = 3
OUTLINE_MAX_ROWS = 2000

DIRECTIONS = ("both", "upstream", "downstream")
CATEGORIES = (
    "all",
    "measures",
    "columns",
    "relationships",
    "sorting",
    "security",
    "field-parameters",
    "reports",
    "calculations",
)
CATEGORY_KINDS = {
    "measures": {"measure"},
    "columns": {"column"},
    "relationships": {"relationship"},
    "sorting": {"sort"},
    "security": {"security"},
    "field-parameters": {"field-parameter"},
    "reports": {"report", "page", "visual", "filter"},
    "calculations": {"calculation", "kpi", "table"},
}

# Urutan dalam satu kolom layout: sumber M dulu, lalu model, lalu report.


# Tata letak bergrup: artifact (Semantic Model / Report) -> grup -> kartu.

REPORT_KINDS = {
    "field": "visual",
    "filter-report": "filter",
    "filter-page": "filter",
    "filter-visual": "filter",
    "filter-query": "filter",
    "sort": "sort",
    "format": "visual",
}

_MODEL_KINDS = {
    "calculated column",
    "calculated table column",
    "calculated table",
    "calculation item",
    "KPI",
    "relationship",
    "sort by",
    "hierarchy",
    "RLS",
    "column permission",
    "field parameter",
    "field parameter grouping",
}


def _direct_reference(reference: Any) -> bool:
    """True bila referensi adalah dependency langsung (depth 1)."""
    try:
        return int(getattr(reference, "depth", 1) or 1) <= 1
    except (TypeError, ValueError):
        return True


def _parse_object(text: str) -> tuple[str, str]:
    """Baca ``'Tabel'[Kolom]`` menjadi pasangan tabel/kolom."""
    value = str(text or "").strip()
    if not value:
        return "", ""
    match = re.match(r"^'((?:[^']|'')+)'\s*\[([^\]]+)\]$", value)
    if not match:
        match = re.match(r"^([^\[\]]+?)\s*\[([^\]]+)\]$", value)
    if not match:
        return "", ""
    return match.group(1).replace("''", "'"), match.group(2)


def _column_id(table: str, column: str) -> str:
    return f"col:{table}:{column}"


def _measure_id(table: str, measure: str) -> str:
    return f"measure:{table}:{measure}"


def _report_measure_id(report_id: str, measure: str) -> str:
    return f"report-measure:{report_id}:{measure}"


def _mquery_id(table: str) -> str:
    return f"mquery:{table}"


def _m_source_detail(parsed: Any) -> str:
    """Keterangan sumber untuk node datasource (path/URL, parameter, native)."""
    parts = [str(item) for item in (getattr(parsed, "details", []) or []) if item]
    params = [str(item) for item in (getattr(parsed, "source_params", []) or []) if item]
    if params:
        parts.append("param:" + ", ".join(params))
    if getattr(parsed, "native_query", False):
        parts.append("native query")
    return " · ".join(parts)


def _m_query_registry(result: Any) -> dict[str, str]:
    """Peta nama tabel/shared expression -> ekspresi M untuk resolusi referensi."""
    registry: dict[str, str] = {}
    for item in getattr(result, "m_queries", []) or []:
        if not isinstance(item, Mapping):
            continue
        if str(item.get("kind") or "") not in {"Table", "M Query", "Expression"}:
            continue
        name = str(item.get("name") or "").strip()
        expression = str(item.get("expression") or "").strip()
        if name and expression:
            registry[name] = expression
    return registry


class _Graph:
    """Akumulator node/edge dengan batas jumlah node."""

    def __init__(self, max_nodes: int) -> None:
        self.max_nodes = max(20, int(max_nodes))
        self.nodes: dict[str, dict[str, Any]] = {}
        self.edges: dict[tuple[str, str, str], dict[str, str]] = {}
        self.truncated = 0

    def add(self, node: Mapping[str, Any]) -> bool:
        node_id = str(node.get("id") or "")
        if not node_id:
            return False
        if node_id in self.nodes:
            current = self.nodes[node_id]
            current["count"] = int(current.get("count") or 0) + int(
                node.get("count") or 0
            )
            if node.get("level") is not None:
                current["level"] = min(
                    int(current.get("level") or node["level"]),
                    int(node["level"]),
                )
            return True
        if len(self.nodes) >= self.max_nodes:
            self.truncated += 1
            return False
        payload = dict(node)
        payload.setdefault("count", 0)
        self.nodes[node_id] = payload
        return True

    def link(self, source: str, target: str, kind: str) -> None:
        if source not in self.nodes or target not in self.nodes:
            return
        if source == target:
            return
        self.edges.setdefault(
            (source, target, kind),
            {"from": source, "to": target, "kind": kind},
        )

    def add_report_chain(
        self,
        *,
        owner_id: str,
        records: Iterable[Mapping[str, Any]],
        base_depth: int,
        depth: int,
        report_names: Mapping[str, str],
    ) -> None:
        """Tambahkan rantai report -> halaman -> visual/filter di kanan owner."""
        if base_depth + 1 > depth:
            return
        grouped: dict[str, dict[str, Any]] = {}
        for record in records:
            if not isinstance(record, Mapping):
                continue
            report_id = str(record.get("report_id") or "")
            report_name = str(record.get("report_name") or "")
            key = report_id or report_name or "?"
            entry = grouped.setdefault(
                key,
                {
                    "report_id": report_id,
                    "name": report_name or report_names.get(report_id, ""),
                    "pages": defaultdict(list),
                },
            )
            if not entry["name"] and report_name:
                entry["name"] = report_name
            page_id = str(record.get("page_id") or "")
            page_name = str(record.get("page_name") or "")
            page_key = page_id or page_name or "?"
            entry["pages"][page_key].append(record)

        for report_key in sorted(grouped):
            report = grouped[report_key]
            report_node_id = f"report:{report['report_id'] or report['name'] or '?'}"
            container_id = f"artifact:{report_node_id}"
            short_id = str(report["report_id"] or "")[:8]
            added = self.add(
                {
                    "id": report_node_id,
                    "kind": "report",
                    "label": report["name"] or "(report)",
                    "context": short_id,
                    "group": "report",
                    "role": "artifact-head",
                    "container": container_id,
                    "side": "downstream",
                    "level": base_depth + 1,
                }
            )
            if not added and report_node_id not in self.nodes:
                continue
            self.link(owner_id, report_node_id, "usage")
            if base_depth + 2 > depth:
                continue
            for page_key in sorted(report["pages"]):
                page_records = report["pages"][page_key]
                page_name = ""
                page_id = ""
                for record in page_records:
                    page_name = page_name or str(record.get("page_name") or "")
                    page_id = page_id or str(record.get("page_id") or "")
                page_node_id = f"page:{report_node_id}:{page_id or page_name or '?'}"
                page_order = 0
                for record in page_records:
                    try:
                        candidate = int(record.get("page_order") or 0)
                    except (TypeError, ValueError):
                        candidate = 0
                    if candidate and (not page_order or candidate < page_order):
                        page_order = candidate
                if not self.add(
                    {
                        "id": page_node_id,
                        "kind": "page",
                        "label": page_name or "(no page)",
                        "context": (report["name"] or "") +
                        (f" ({short_id})" if short_id else ""),
                        "group": "page",
                        "role": "group-head",
                        "container": container_id,
                        "group_key": page_node_id,
                        "order": page_order,
                        "side": "downstream",
                        "level": base_depth + 2,
                    }
                ) and page_node_id not in self.nodes:
                    continue
                self.link(report_node_id, page_node_id, "page")
                if base_depth + 3 > depth:
                    continue
                self._add_usage_nodes(
                    page_node_id,
                    page_records,
                    report_node_id=report_node_id,
                    page_name=page_name,
                    level=base_depth + 3,
                    container_id=container_id,
                )

    def _add_usage_nodes(
        self,
        page_node_id: str,
        records: list[Mapping[str, Any]],
        *,
        report_node_id: str,
        page_name: str,
        level: int,
        container_id: str,
    ) -> None:
        unique: dict[str, dict[str, Any]] = {}
        for record in records:
            usage_kind = str(record.get("usage_kind") or "field")
            kind = REPORT_KINDS.get(usage_kind, "usage")
            visual_id = str(record.get("visual_id") or "")
            if kind == "visual":
                label = (
                    str(record.get("visual_title") or "")
                    or str(record.get("visual_type") or "")
                    or str(record.get("detail") or "")
                    or "(usage)"
                )
            else:
                label = (
                    str(record.get("detail") or "")
                    or str(record.get("visual_title") or "")
                    or str(record.get("visual_type") or "")
                    or "(usage)"
                )
            key = f"{usage_kind}:{visual_id or label}"
            entry = unique.setdefault(
                key,
                {
                    "kind": kind,
                    "usage_kind": usage_kind,
                    "label": label,
                    "detail": str(record.get("detail") or ""),
                    "visual_title": str(record.get("visual_title") or ""),
                    "visual_type": str(record.get("visual_type") or ""),
                    "count": 0,
                    "hidden": True,
                },
            )
            entry["count"] += 1
            entry["hidden"] = entry["hidden"] and bool(record.get("is_hidden"))
            if kind != "visual" and not entry["detail"]:
                entry["detail"] = str(record.get("detail") or "")
            if not entry["visual_title"]:
                entry["visual_title"] = str(record.get("visual_title") or "")
            if not entry["visual_type"]:
                entry["visual_type"] = str(record.get("visual_type") or "")
        ordered = sorted(
            unique.items(),
            key=lambda item: (
                REPORT_KINDS.get(item[1]["usage_kind"], "usage"),
                item[1]["label"].casefold(),
            ),
        )
        visuals = [item for item in ordered if item[1]["kind"] == "visual"]
        others = [item for item in ordered if item[1]["kind"] != "visual"]
        kept = visuals[:MAX_USAGE_PER_PAGE] + others[:MAX_USAGE_PER_PAGE]
        extra = visuals[MAX_USAGE_PER_PAGE:] + others[MAX_USAGE_PER_PAGE:]
        for key, entry in kept:
            node_id = f"usage:{report_node_id}:{page_node_id}:{key}"
            if not self.add(
                {
                    "id": node_id,
                    "kind": entry["kind"],
                    "label": entry["label"],
                    "context": page_name,
                    "group": "usage",
                    "role": "card",
                    "container": container_id,
                    "group_key": page_node_id,
                    "usage_kind": entry["usage_kind"],
                    "detail": entry["detail"],
                    "visual_title": entry["visual_title"],
                    "visual_type": entry["visual_type"],
                    "count": entry["count"],
                    "hidden": entry["hidden"],
                    "side": "downstream",
                    "level": level,
                }
            ):
                continue
            self.link(page_node_id, node_id, entry["kind"])
        if extra:
            total = sum(int(entry["count"]) for _key, entry in extra)
            node_id = f"more:{report_node_id}:{page_node_id}"
            if self.add(
                {
                    "id": node_id,
                    "kind": "more",
                    "label": f"+{len(extra)}",
                    "context": page_name,
                    "group": "more",
                    "role": "card",
                    "container": container_id,
                    "group_key": page_node_id,
                    "count": total,
                    "side": "downstream",
                    "level": level,
                }
            ):
                self.link(page_node_id, node_id, "usage")


def _finalize_mquery_groups(
    graph: _Graph,
    outputs: Mapping[str, str] | None,
) -> None:
    """Tentukan peran kartu tabel M: header rantai langkah atau kartu model.

    Rantai langkah M menjadikan tabel + langkah + kolom output satu grup, dan
    kartu tabel menjadi header grup. Tanpa langkah, kartu tabel pindah ke grup
    model agar tidak ada grup M kosong yang menggantung.
    """
    step_groups = {
        str(node.get("group_key") or "")
        for node in graph.nodes.values()
        if str(node.get("kind") or "") == "mstep"
    }
    for node in graph.nodes.values():
        if str(node.get("kind") or "") != "mquery":
            continue
        group_key = str(node.get("group_key") or "")
        if group_key in step_groups:
            node["role"] = "group-head"
        else:
            node["group_key"] = "model"
            node["role"] = "card"
    for node_id, group_key in (outputs or {}).items():
        if group_key not in step_groups:
            continue
        node = graph.nodes.get(node_id)
        if node is not None:
            node["group_key"] = group_key


def _build_outline(
    graph: _Graph, seed_id: str, *, expand_repeats: bool = False
) -> dict[str, Any]:
    """Struktur pohon upstream/downstream untuk tampilan outline."""
    incoming: dict[str, set[str]] = defaultdict(set)
    outgoing: dict[str, set[str]] = defaultdict(set)
    for edge in graph.edges.values():
        outgoing[edge["from"]].add(edge["to"])
        incoming[edge["to"]].add(edge["from"])
    budget = [OUTLINE_MAX_ROWS]

    def sort_key(node_id: str) -> tuple[Any, ...]:
        node = graph.nodes[node_id]
        return (
            GROUP_ORDER.get(str(node.get("group") or ""), 9),
            str(node.get("kind") or ""),
            str(node.get("label") or "").casefold(),
            node_id,
        )

    def upstream_ids(node_id: str) -> list[str]:
        """Parent upstream tanpa node mstep (langsung ke M query/datasource)."""
        ids: list[str] = []
        kept: set[str] = set()
        visited_steps: set[str] = set()

        def visit(current: str) -> None:
            for child_id in sorted(incoming.get(current, ()), key=sort_key):
                node = graph.nodes.get(child_id)
                if node is None:
                    continue
                if str(node.get("kind") or "") == "mstep":
                    if child_id in visited_steps:
                        continue
                    visited_steps.add(child_id)
                    visit(child_id)
                    continue
                if child_id not in kept:
                    kept.add(child_id)
                    ids.append(child_id)

        visit(node_id)
        return ids

    def build(
        node_id: str,
        adjacency: Mapping[str, set[str]],
        level: int,
        seen: set[str],
        collapse_msteps: bool = False,
    ) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        if collapse_msteps:
            children = upstream_ids(node_id)
        else:
            children = sorted(adjacency.get(node_id, ()), key=sort_key)
        for child_id in children:
            node = graph.nodes.get(child_id)
            if node is None:
                continue
            item = {
                "id": child_id,
                "kind": str(node.get("kind") or ""),
                "label": str(node.get("label") or ""),
                "context": str(node.get("context") or ""),
                "status": str(node.get("status") or ""),
                "count": int(node.get("count") or 0),
                "detail": str(node.get("detail") or ""),
                "usage_kind": str(node.get("usage_kind") or ""),
                "visual_title": str(node.get("visual_title") or ""),
                "visual_type": str(node.get("visual_type") or ""),
                "hidden": bool(node.get("hidden")),
                "children": [],
            }
            repeated = child_id in seen
            if repeated:
                item["repeat"] = True
            if level <= 10 and budget[0] > 0 and (expand_repeats or not repeated):
                budget[0] -= 1
                if expand_repeats:
                    branch = set(seen)
                    branch.add(child_id)
                else:
                    seen.add(child_id)
                    branch = seen
                item["children"] = build(
                    child_id,
                    adjacency,
                    level + 1,
                    branch,
                    collapse_msteps,
                )
            items.append(item)
        return items

    return {
        "upstream": build(
            seed_id, incoming, 1, {seed_id}, collapse_msteps=True
        ),
        "downstream": build(seed_id, outgoing, 1, {seed_id}),
    }


def build_lineage(
    result: Any,
    *,
    kind: str,
    table: str,
    name: str,
    direction: str = "both",
    depth: int = 4,
    max_nodes: int = MAX_NODES,
    category: str = "all",
    outline_mode: str = "compact",
    report_id: str = "",
) -> dict[str, Any]:
    """Susun graph lineage satu kolom/measure dari ``AnalysisResult``.

    ``ValueError`` dilempar untuk input yang tidak valid atau seed yang tidak
    ada di hasil analisa; pemanggil (presenter) memetakannya ke
    ``ExtractionError``.
    """
    wanted = str(kind or "").strip().lower()
    if wanted == "report_measure":
        wanted = "report-measure"
    if wanted not in {"column", "measure", "report-measure"}:
        raise ValueError(
            "Lineage kind must be 'column', 'measure', or 'report-measure'."
        )
    mode = str(direction or "both").strip().lower()
    if mode not in DIRECTIONS:
        raise ValueError("Lineage direction must be 'both', 'upstream', or 'downstream'.")
    try:
        limit = max(1, min(MAX_DEPTH, int(depth or 4)))
    except (TypeError, ValueError) as exc:
        raise ValueError("Lineage depth must be a number from 1 to 8.") from exc
    scope = str(category or "all").strip().lower()
    if scope not in CATEGORIES:
        raise ValueError("Unknown dependency category.")
    outline_style = str(outline_mode or "compact").strip().lower()
    if outline_style not in {"compact", "full"}:
        raise ValueError("Outline mode must be 'compact' or 'full'.")

    column_analyses: dict[str, Any] = {}
    measure_analyses: dict[str, Any] = {}
    report_measure_analyses: dict[str, Any] = {}
    for analysis in getattr(result, "columns", []) or []:
        column = getattr(analysis, "column", None)
        if column is None:
            continue
        column_analyses[_column_id(column.table, column.column)] = analysis
    for analysis in getattr(result, "measures", []) or []:
        measure = getattr(analysis, "measure", None)
        if measure is None:
            continue
        measure_analyses[_measure_id(measure.table, measure.measure)] = analysis
    for analysis in getattr(result, "report_measures", []) or []:
        measure_name = str(getattr(analysis, "name", "") or "")
        if not measure_name:
            continue
        report_measure_analyses[
            _report_measure_id(str(getattr(analysis, "report_id", "") or ""), measure_name)
        ] = analysis

    column_lookup = {
        (analysis.column.table.casefold(), analysis.column.column.casefold()): node_id
        for node_id, analysis in column_analyses.items()
    }
    measure_lookup = {
        (analysis.measure.table.casefold(), analysis.measure.measure.casefold()): node_id
        for node_id, analysis in measure_analyses.items()
    }

    if wanted == "column":
        seed_id = column_lookup.get((str(table).casefold(), str(name).casefold()))
    elif wanted == "report-measure":
        seed_id = _report_measure_id(str(report_id or ""), str(name))
        if seed_id not in report_measure_analyses:
            seed_id = None
    else:
        seed_id = measure_lookup.get((str(table).casefold(), str(name).casefold()))
    if not seed_id:
        raise ValueError(
            "Column/measure was not found in the analysis results. Run the analysis again."
        )

    extra_nodes: dict[str, dict[str, Any]] = {}
    deps: dict[str, set[str]] = defaultdict(set)
    users: dict[str, set[str]] = defaultdict(set)

    def depend(consumer: str, provider: str) -> None:
        if not consumer or not provider or consumer == provider:
            return
        deps[consumer].add(provider)
        users[provider].add(consumer)

    if wanted == "report-measure":
        report_analysis = report_measure_analyses[seed_id]
        for reference in getattr(report_analysis, "dependencies", []) or []:
            ref_table, ref_name = _parse_object(
                str(getattr(reference, "object", "") or "")
            )
            if not ref_table or not ref_name:
                continue
            ref_kind = str(getattr(reference, "kind", "") or "").casefold()
            if ref_kind == "measure":
                node_id = measure_lookup.get(
                    (ref_table.casefold(), ref_name.casefold())
                )
            else:
                node_id = column_lookup.get(
                    (ref_table.casefold(), ref_name.casefold())
                )
            if node_id:
                depend(seed_id, node_id)

    def add_extra(
        node_id: str,
        *,
        kind: str,
        label: str,
        context: str = "",
        detail: str = "",
        group: str = "model",
        group_key: str = "",
        container: str = "",
    ) -> str:
        if not group_key:
            group_key = f"mquery:{label}" if group == "mquery" else "model"
        if not container:
            container = "artifact:model"
        extra_nodes.setdefault(
            node_id,
            {
                "id": node_id,
                "kind": kind,
                "label": label,
                "context": context,
                "detail": detail,
                "group": group,
                "role": "card",
                "group_key": group_key,
                "container": container,
            },
        )
        return node_id

    def resolve_measure(text: str) -> str | None:
        ref_table, ref_name = _parse_object(text)
        if not ref_table or not ref_name:
            return None
        return measure_lookup.get((ref_table.casefold(), ref_name.casefold()))

    def resolve_column(text: str) -> str | None:
        ref_table, ref_name = _parse_object(text)
        if not ref_table or not ref_name:
            return None
        return column_lookup.get((ref_table.casefold(), ref_name.casefold()))

    def ref_node(kind: str, object_text: str, detail: str) -> str | None:
        """Node sintetis untuk pemakaian model di luar kolom/measure."""
        label = object_text
        context = ""
        group = "model"
        node_kind = "usage"
        if kind == "relationship":
            other_table, other_name = _parse_object(object_text)
            label = f"{other_table}[{other_name}]" if other_table else object_text
            context = other_table
            node_kind = "relationship"
            identity = f"rel:{other_table}:{other_name}"
        elif kind == "sort by":
            owner_table, owner_name = _parse_object(object_text)
            label = owner_name or object_text
            context = owner_table
            node_kind = "sort"
            identity = f"sort:{owner_table}:{owner_name}"
        elif kind == "hierarchy":
            owner_table, owner_name = _parse_object(object_text)
            label = owner_name or object_text
            context = owner_table
            node_kind = "hierarchy"
            identity = f"hierarchy:{owner_table}:{owner_name}"
        elif kind in {"RLS", "column permission"}:
            label = object_text or ("OLS" if kind == "column permission" else "RLS")
            node_kind = "security"
            detail = "OLS" if kind == "column permission" else "RLS"
            identity = f"security:{kind}:{object_text}"
        elif kind == "field parameter":
            parameter = object_text.strip("'") or object_text
            label = parameter
            node_kind = "field-parameter"
            identity = f"field-parameter:{parameter}"
        elif kind == "field parameter grouping":
            owner_table, owner_name = _parse_object(object_text)
            label = owner_name or object_text
            context = owner_table
            node_kind = "field-parameter"
            identity = f"field-parameter:{owner_table}:{owner_name}:grouping"
        elif kind == "calculated table":
            label = object_text.strip("'") or object_text
            node_kind = "table"
            identity = f"table:{label}"
        elif kind in {"calculation item", "KPI"}:
            label = object_text
            node_kind = "calculation" if kind == "calculation item" else "kpi"
            identity = f"{node_kind}:{object_text}"
        else:
            label = object_text or detail or kind
            identity = f"ref:{kind}:{object_text}"
        return add_extra(
            identity,
            kind=node_kind,
            label=label,
            context=context,
            detail=detail or kind,
            group=group,
        )

    # --- bangun graf dependensi/pemakaian dari referensi model ------------
    for owner_id, analysis in column_analyses.items():
        column = analysis.column
        for reference in getattr(analysis, "model_refs", []) or []:
            if not _direct_reference(reference):
                continue
            ref_kind = str(reference.kind or "")
            object_text = str(reference.object or "")
            detail = str(reference.detail or "")
            if ref_kind == "measure":
                consumer = resolve_measure(object_text)
                if consumer:
                    depend(consumer, owner_id)
            elif ref_kind in {"calculated column", "calculated table column"}:
                consumer = resolve_column(object_text)
                if consumer:
                    depend(consumer, owner_id)
            elif ref_kind == "langkah M":
                mquery = add_extra(
                    _mquery_id(column.table),
                    kind="mquery",
                    label=column.table,
                    context="M",
                    group="mquery",
                    group_key=_mquery_id(column.table),
                )
                depend(owner_id, mquery)
            elif ref_kind in _MODEL_KINDS:
                node_id = ref_node(ref_kind, object_text, detail)
                if node_id:
                    depend(node_id, owner_id)

    for owner_id, analysis in measure_analyses.items():
        for reference in getattr(analysis, "model_refs", []) or []:
            if not _direct_reference(reference):
                continue
            ref_kind = str(reference.kind or "")
            object_text = str(reference.object or "")
            detail = str(reference.detail or "")
            if ref_kind == "measure":
                consumer = resolve_measure(object_text)
                if consumer:
                    depend(consumer, owner_id)
            elif ref_kind in {"calculation item", "KPI", "calculated table"}:
                node_id = ref_node(ref_kind, object_text, detail)
                if node_id:
                    depend(node_id, owner_id)
            elif ref_kind in _MODEL_KINDS:
                node_id = ref_node(ref_kind, object_text, detail)
                if node_id:
                    depend(node_id, owner_id)

    # Tabel M + langkah M untuk kolom seed yang bukan hasil kalkulasi.
    mqueries: dict[str, dict[str, str]] = {}
    for item in getattr(result, "m_queries", []) or []:
        if not isinstance(item, Mapping):
            continue
        if str(item.get("kind") or "") != "Table":
            continue
        table_name = str(item.get("name") or "")
        if table_name and table_name not in mqueries:
            mqueries[table_name] = {
                "source": str(item.get("source") or ""),
                "expression": str(item.get("expression") or ""),
            }
    m_registry = _m_query_registry(result)
    m_resolver = build_lineage_resolver(m_registry)
    def walk(adjacency: Mapping[str, set[str]]) -> dict[str, int]:
        found = {seed_id: 0}
        queue: deque[str] = deque([seed_id])
        while queue:
            current = queue.popleft()
            level = found[current]
            if level >= limit:
                continue
            for neighbour in sorted(adjacency.get(current, ())):
                if neighbour in found:
                    continue
                found[neighbour] = level + 1
                queue.append(neighbour)
        return found

    m_edges: list[tuple[str, str]] = []
    m_step_truncated = 0
    m_columns_truncated = 0
    m_lineage_meta: dict[str, Any] | None = None
    m_outputs: dict[str, str] = {}

    def add_m_chain(analysis: Any, *, is_seed: bool) -> str | None:
        """Bangun rantai M satu kolom; kembalikan grup M bila punya langkah."""
        nonlocal m_lineage_meta, m_step_truncated
        column = analysis.column
        table_name = column.table
        table_query = mqueries.get(table_name)
        if table_query is None:
            return None
        group_key = _mquery_id(table_name)
        mquery = add_extra(
            group_key,
            kind="mquery",
            label=table_name,
            context=table_query.get("source", ""),
            group="mquery",
            group_key=group_key,
        )
        expression = table_query.get("expression", "")
        datasource: str | None = None
        has_steps = False
        meta = {
            "table": table_name,
            "status": "unavailable",
            "reason": "The table has no M expression.",
            "warnings": [],
        }
        if expression:
            parsed = build_m_lineage(expression, resolver=m_resolver)
            aliases: dict[str, Any] = {}
            for key, parsed_column in (parsed.columns or {}).items():
                for alias in [
                    key,
                    parsed_column.source_column,
                    *(parsed_column.chain or []),
                ]:
                    if alias:
                        aliases.setdefault(str(alias).casefold(), parsed_column)

            def step_node(step: Any) -> str:
                step_id = (
                    f"mstep:{table_name}:{step.step or 'step'}:"
                    f"{step.column or ''}"
                )
                add_extra(
                    step_id,
                    kind="mstep",
                    label=str(step.step or step.column or "M step"),
                    context=str(step.function or ""),
                    detail=str(step.column or ""),
                    group="mquery",
                    group_key=group_key,
                )
                return step_id

            column_lineage = aliases.get(column.column.casefold())
            own_steps = (
                list(getattr(column_lineage, "steps", []) or [])
                if column_lineage is not None
                else []
            )
            if len(own_steps) > MAX_M_STEPS:
                m_step_truncated += len(own_steps) - MAX_M_STEPS
                own_steps = own_steps[-MAX_M_STEPS:]
            own_ids = [step_node(step) for step in own_steps]
            if own_ids:
                m_outputs[_column_id(table_name, column.column)] = group_key
                branches: list[list[str]] = []
                used_names = list(
                    getattr(column_lineage, "columns_used", []) or []
                )[:3]
                for used_name in used_names:
                    source_column = aliases.get(str(used_name).casefold())
                    if source_column is None:
                        continue
                    source_steps = list(
                        getattr(source_column, "steps", []) or []
                    )[-4:]
                    ids = [step_node(step) for step in source_steps]
                    if ids:
                        branches.append(ids)
                for branch in branches:
                    for previous, current in zip(branch, branch[1:]):
                        m_edges.append((previous, current))
                    m_edges.append((branch[-1], own_ids[0]))
                for previous, current in zip(own_ids, own_ids[1:]):
                    m_edges.append((previous, current))
                if branches:
                    for branch in branches:
                        m_edges.append((mquery, branch[0]))
                else:
                    m_edges.append((mquery, own_ids[0]))
                m_edges.append(
                    (own_ids[-1], _column_id(table_name, column.column))
                )
                has_steps = True
            if parsed.origin or parsed.source_object:
                datasource = add_extra(
                    f"datasource:{table_name}",
                    kind="datasource",
                    label=str(
                        parsed.source_object or parsed.origin or "Datasource"
                    ),
                    context=str(parsed.origin or ""),
                    detail=_m_source_detail(parsed),
                    group="mquery",
                    group_key=f"source:{table_name}",
                    container=f"artifact:source:{table_name}",
                )
            status = column_confidence(parsed, column.column)
            reason = ""
            if status == "unavailable":
                reason = "Column was not found in the M lineage results."
            else:
                seed_key = column.column.casefold()
                for warning in parsed.warnings:
                    if (
                        warning.column
                        and warning.column.casefold() == seed_key
                    ):
                        reason = warning.detail
                        break
                if not reason and column_lineage is not None:
                    reason = str(column_lineage.detail or "")
                if not reason:
                    for warning in parsed.warnings:
                        if not warning.column:
                            reason = warning.detail
                            break
            meta = {
                "table": table_name,
                "status": status,
                "reason": reason,
                "warnings": warning_rows(parsed),
                "source": parsed.source_object,
                "origin": parsed.origin,
                "params": list(parsed.source_params),
                "references": list(parsed.references),
                "native": bool(parsed.native_query),
                "detail": _m_source_detail(parsed),
            }
        if not has_steps:
            m_edges.append(
                (mquery, _column_id(table_name, column.column))
            )
        if datasource:
            m_edges.append((datasource, mquery))
        if is_seed:
            m_lineage_meta = meta
        return group_key if has_steps else None

    if wanted == "column":
        add_m_chain(column_analyses[seed_id], is_seed=True)
    elif wanted == "measure":
        candidates = [
            (node_id, column_analyses[node_id])
            for node_id in walk(deps)
            if node_id in column_analyses
            and node_id != seed_id
            and column_analyses[node_id].column.table in mqueries
        ]
        candidates.sort(
            key=lambda pair: (
                pair[1].column.table.casefold(),
                pair[1].column.column.casefold(),
            )
        )
        if len(candidates) > MAX_M_COLUMNS:
            m_columns_truncated = len(candidates) - MAX_M_COLUMNS
            candidates = candidates[:MAX_M_COLUMNS]
        for _node_id, analysis in candidates:
            add_m_chain(analysis, is_seed=False)

    for provider, consumer in m_edges:
        depend(consumer, provider)
    for node_id, group_key in m_outputs.items():
        # Rantai M lengkap menggantikan edge tabel -> kolom yang kasar.
        deps[node_id].discard(group_key)
        users[group_key].discard(node_id)

    sides: dict[str, tuple[str, int]] = {seed_id: ("root", 0)}
    if mode in {"both", "upstream"}:
        for node_id, level in walk(deps).items():
            if node_id == seed_id:
                continue
            sides[node_id] = ("upstream", level)
    if mode in {"both", "downstream"}:
        for node_id, level in walk(users).items():
            if node_id == seed_id:
                continue
            current = sides.get(node_id)
            if current and abs(current[1]) <= level:
                continue
            if current and current[0] == "upstream" and current[1] == level:
                continue
            sides[node_id] = ("downstream", level)

    # Rantai langkah M melewati batas `depth` model agar tetap utuh.
    if m_edges and mode in {"both", "upstream"}:
        for _pass in range(len(m_edges) + 4):
            changed = False
            for provider, consumer in m_edges:
                current = sides.get(consumer)
                if consumer != seed_id and (
                    current is None or current[0] != "upstream"
                ):
                    continue
                need = 1 if consumer == seed_id else current[1] + 1
                old = sides.get(provider)
                if old is None or old[0] != "upstream" or old[1] < need:
                    sides[provider] = ("upstream", need)
                    changed = True
            if not changed:
                break

    def node_payload(node_id: str) -> dict[str, Any] | None:
        if node_id in column_analyses:
            analysis = column_analyses[node_id]
            column = analysis.column
            return {
                "id": node_id,
                "kind": "column",
                "label": column.column,
                "context": column.table,
                "status": str(analysis.status or ""),
                "hidden": bool(getattr(column, "is_hidden", False)),
                "group": "model",
                "role": "card",
                "group_key": "model",
                "container": "artifact:model",
            }
        if node_id in measure_analyses:
            analysis = measure_analyses[node_id]
            measure = analysis.measure
            return {
                "id": node_id,
                "kind": "measure",
                "label": measure.measure,
                "context": measure.table,
                "status": str(analysis.status or ""),
                "hidden": bool(getattr(measure, "is_hidden", False)),
                "group": "model",
                "role": "card",
                "group_key": "model",
                "container": "artifact:model",
            }
        return extra_nodes.get(node_id)

    graph = _Graph(max_nodes)
    if wanted == "report-measure":
        report_analysis = report_measure_analyses[seed_id]
        seed_payload = {
            "id": seed_id,
            "kind": "measure",
            "label": str(getattr(report_analysis, "name", "") or ""),
            "context": str(getattr(report_analysis, "entity", "") or ""),
            "status": str(getattr(report_analysis, "status", "") or ""),
            "hidden": bool(getattr(report_analysis, "is_hidden", False)),
            "group": "model",
            "role": "card",
            "group_key": "model",
            "container": "artifact:model",
        }
    else:
        seed_payload = node_payload(seed_id)
    if seed_payload is None:
        raise ValueError("The lineage object has no drawable metadata.")
    seed_payload = {**seed_payload, "group": "selected"}
    graph.add(seed_payload)

    ordered = sorted(
        (node_id for node_id in sides if node_id != seed_id),
        key=lambda node_id: (
            abs(sides[node_id][1]),
            0 if sides[node_id][0] == "upstream" else 1,
            node_id.casefold(),
        ),
    )
    for node_id in ordered:
        payload = node_payload(node_id)
        if payload is None:
            continue
        graph.add(payload)

    for consumer, providers in deps.items():
        for provider in providers:
            graph.link(provider, consumer, "depend")
    for provider, consumers in users.items():
        for consumer in consumers:
            graph.link(provider, consumer, "depend")

    # Rantai report untuk seed dan pemakai langsung (agar kolom yang dipakai
    # measure tetap menampilkan report yang memakai measure itu).
    if mode in {"both", "downstream"} and bool(
        getattr(result, "reports_included", True)
    ):
        report_names = {
            str(item.get("report_id") or ""): str(
                item.get("report_name") or item.get("name") or ""
            )
            for item in (getattr(result, "reports", []) or [])
            if isinstance(item, Mapping)
        }
        if wanted == "report-measure":
            report_analysis = report_measure_analyses[seed_id]
            records = list(
                getattr(report_analysis, "report_records", []) or []
            )
            if records:
                graph.add_report_chain(
                    owner_id=seed_id,
                    records=records,
                    base_depth=0,
                    depth=limit,
                    report_names=report_names,
                )
        candidates = sorted(
            (
                (abs(sides[node_id][1]), node_id)
                for node_id in sides
                if sides[node_id][0] != "upstream"
                and (node_id in column_analyses or node_id in measure_analyses)
            ),
            key=lambda item: (item[0], item[1].casefold()),
        )
        for level, node_id in candidates:
            analysis = column_analyses.get(node_id) or measure_analyses.get(node_id)
            records = list(getattr(analysis, "report_records", []) or [])
            if not records:
                continue
            graph.add_report_chain(
                owner_id=node_id,
                records=records,
                base_depth=level,
                depth=limit,
                report_names=report_names,
            )

    # --- filter kategori dependensi (submenu View dependencies) -----------
    if scope != "all":
        allowed = set(CATEGORY_KINDS[scope])
        seed_kind = str(graph.nodes.get(seed_id, {}).get("kind") or "")
        if seed_kind:
            allowed.add(seed_kind)
        allowed_ids = {
            node_id
            for node_id, node in graph.nodes.items()
            if node_id == seed_id or node.get("kind") in allowed
        }
        graph.nodes = {
            node_id: node
            for node_id, node in graph.nodes.items()
            if node_id in allowed_ids
        }
        graph.edges = {
            key: edge
            for key, edge in graph.edges.items()
            if edge["from"] in allowed_ids and edge["to"] in allowed_ids
        }

    _finalize_mquery_groups(graph, m_outputs)

    (
        nodes,
        artifacts,
        group_rows,
        width,
        height,
        canvas_edges,
        highlight_edges,
        tree_edges,
        edge_level,
    ) = _layout_graph(
        graph,
        sides,
        seed_id,
        model_label=str(getattr(result, "dataset_name", "") or ""),
        model_context=str(getattr(result, "workspace_name", "") or ""),
    )

    notices: list[dict[str, Any]] = []
    if mode in {"both", "downstream"} and not bool(
        getattr(result, "reports_included", True)
    ):
        notices.append({"code": "reports_excluded"})
    if graph.truncated:
        notices.append({"code": "truncated", "count": graph.truncated})
    if m_step_truncated:
        notices.append(
            {"code": "m_steps_truncated", "count": m_step_truncated}
        )
    if m_columns_truncated:
        notices.append(
            {"code": "m_columns_truncated", "count": m_columns_truncated}
        )
    if edge_level != "usage":
        notices.append(
            {
                "code": "edges_collapsed",
                "level": edge_level,
                "count": len(canvas_edges),
            }
        )
    if len(graph.edges) == 0:
        notices.append({"code": "no_dependencies"})

    return {
        "seed": {
            "id": seed_id,
            "kind": wanted,
            "table": table,
            "name": name,
        },
        "direction": mode,
        "depth": limit,
        "category": scope,
        "m_lineage": m_lineage_meta,
        "nodes": nodes,
        "edges": list(graph.edges.values()),
        "canvas_edges": canvas_edges,
        "highlight_edges": highlight_edges,
        "tree_edges": tree_edges,
        "outline": _build_outline(
            graph, seed_id, expand_repeats=outline_style == "full"
        ),
        "artifacts": artifacts,
        "groups": group_rows,
        "width": width,
        "height": height,
        "truncated": graph.truncated,
        "notices": notices,
    }


def _model_node_payload(analysis: Any) -> dict[str, Any] | None:
    """Payload node model untuk satu ``ColumnAnalysis``/``MeasureAnalysis``."""
    column = getattr(analysis, "column", None)
    if column is not None:
        return {
            "id": _column_id(column.table, column.column),
            "kind": "column",
            "label": column.column,
            "context": column.table,
            "status": str(getattr(analysis, "status", "") or ""),
            "hidden": bool(getattr(column, "is_hidden", False)),
            "group": "model",
            "role": "card",
            "group_key": "model",
            "container": "artifact:model",
        }
    measure = getattr(analysis, "measure", None)
    if measure is not None:
        return {
            "id": _measure_id(measure.table, measure.measure),
            "kind": "measure",
            "label": measure.measure,
            "context": measure.table,
            "status": str(getattr(analysis, "status", "") or ""),
            "hidden": bool(getattr(measure, "is_hidden", False)),
            "group": "model",
            "role": "card",
            "group_key": "model",
            "container": "artifact:model",
        }
    return None


def build_table_lineage(
    result: Any,
    *,
    table: str,
    direction: str = "both",
    depth: int = 4,
    max_nodes: int = MAX_NODES,
    outline_mode: str = "compact",
) -> dict[str, Any]:
    """Graph lineage level tabel: M query -> tabel -> kolom/measure -> report."""
    name = str(table or "").strip()
    if not name:
        raise ValueError("Table name is required.")
    mode = str(direction or "both").strip().lower()
    if mode not in DIRECTIONS:
        raise ValueError("Lineage direction must be 'both', 'upstream', or 'downstream'.")
    try:
        limit = max(1, min(MAX_DEPTH, int(depth or 4)))
    except (TypeError, ValueError) as exc:
        raise ValueError("Lineage depth must be a number from 1 to 8.") from exc
    outline_style = str(outline_mode or "compact").strip().lower()
    if outline_style not in {"compact", "full"}:
        raise ValueError("Outline mode must be 'compact' or 'full'.")

    wanted = name.casefold()
    column_analyses = [
        item
        for item in (getattr(result, "columns", []) or [])
        if getattr(getattr(item, "column", None), "table", "").casefold() == wanted
    ]
    measure_analyses = {
        _measure_id(item.measure.table, item.measure.measure): item
        for item in (getattr(result, "measures", []) or [])
        if getattr(item, "measure", None) is not None
    }
    table_measures = [
        item
        for item in measure_analyses.values()
        if item.measure.table.casefold() == wanted
    ]
    mqueries: dict[str, dict[str, str]] = {}
    for item in getattr(result, "m_queries", []) or []:
        if not isinstance(item, Mapping) or str(item.get("kind") or "") != "Table":
            continue
        table_name = str(item.get("name") or "")
        if table_name and table_name not in mqueries:
            mqueries[table_name] = {
                "source": str(item.get("source") or ""),
                "expression": str(item.get("expression") or ""),
            }
    m_registry = _m_query_registry(result)
    m_resolver = build_lineage_resolver(m_registry)
    if not column_analyses and not table_measures and name not in mqueries:
        raise ValueError(
            "Table was not found in the analysis results. Run the analysis again."
        )

    graph = _Graph(max_nodes)
    seed_id = f"table:{name}"
    graph.add(
        {
            "id": seed_id,
            "kind": "table",
            "label": name,
            "context": "",
            "group": "selected",
            "role": "card",
            "group_key": "model",
            "container": "artifact:model",
        }
    )
    sides: dict[str, tuple[str, int]] = {seed_id: ("root", 0)}
    m_lineage_meta: dict[str, Any] | None = None

    if mode in {"both", "upstream"} and name in mqueries:
        query = mqueries[name]
        mquery = _mquery_id(name)
        if graph.add(
            {
                "id": mquery,
                "kind": "mquery",
                "label": name,
                "context": query.get("source", ""),
                "group": "mquery",
                "role": "card",
                "group_key": mquery,
                "container": "artifact:model",
            }
        ):
            graph.link(mquery, seed_id, "depend")
            sides[mquery] = ("upstream", 1)
        expression = query.get("expression", "")
        m_lineage_meta = {
            "table": name,
            "status": "unavailable",
            "reason": "The table has no M expression.",
            "warnings": [],
        }
        if expression:
            parsed = build_m_lineage(expression, resolver=m_resolver)
            reason = ""
            for warning in parsed.warnings:
                reason = warning.detail
                break
            m_lineage_meta = {
                "table": name,
                "status": lineage_confidence(parsed),
                "reason": reason,
                "warnings": warning_rows(parsed),
                "source": parsed.source_object,
                "origin": parsed.origin,
                "params": list(parsed.source_params),
                "references": list(parsed.references),
                "native": bool(parsed.native_query),
                "detail": _m_source_detail(parsed),
            }
            if parsed.origin or parsed.source_object:
                datasource = f"datasource:{name}"
                if graph.add(
                    {
                        "id": datasource,
                        "kind": "datasource",
                        "label": str(
                            parsed.source_object or parsed.origin or "Datasource"
                        ),
                        "context": str(parsed.origin or ""),
                        "detail": _m_source_detail(parsed),
                        "group": "mquery",
                        "role": "card",
                        "group_key": f"source:{name}",
                        "container": f"artifact:source:{name}",
                    }
                ):
                    graph.link(datasource, mquery, "depend")
                    sides[datasource] = ("upstream", 2)

    if mode in {"both", "downstream"}:
        for analysis in sorted(
            column_analyses, key=lambda item: item.column.column.casefold()
        ):
            payload = _model_node_payload(analysis)
            if payload is None or not graph.add(payload):
                continue
            graph.link(seed_id, payload["id"], "depend")
            sides[payload["id"]] = ("downstream", 1)

        for analysis in column_analyses:
            column_id = _column_id(analysis.column.table, analysis.column.column)
            if column_id not in graph.nodes:
                continue
            for reference in getattr(analysis, "model_refs", []) or []:
                if not _direct_reference(reference):
                    continue
                if str(reference.kind or "") != "measure":
                    continue
                ref_table, ref_name = _parse_object(str(reference.object or ""))
                measure_id = _measure_id(ref_table, ref_name)
                target = measure_analyses.get(measure_id)
                if target is None:
                    continue
                payload = _model_node_payload(target)
                if payload is None:
                    continue
                if graph.add(payload):
                    sides[measure_id] = ("downstream", 2)
                graph.link(column_id, measure_id, "depend")

        for analysis in table_measures:
            measure_id = _measure_id(analysis.measure.table, analysis.measure.measure)
            payload = _model_node_payload(analysis)
            if payload is None:
                continue
            if graph.add(payload):
                sides[measure_id] = ("downstream", 2)
            graph.link(seed_id, measure_id, "depend")

        if bool(getattr(result, "reports_included", True)):
            report_names = {
                str(item.get("report_id") or ""): str(
                    item.get("report_name") or item.get("name") or ""
                )
                for item in (getattr(result, "reports", []) or [])
                if isinstance(item, Mapping)
            }
            for analysis in column_analyses:
                column_id = _column_id(analysis.column.table, analysis.column.column)
                if column_id not in graph.nodes:
                    continue
                records = list(getattr(analysis, "report_records", []) or [])
                if records:
                    graph.add_report_chain(
                        owner_id=column_id,
                        records=records,
                        base_depth=1,
                        depth=limit,
                        report_names=report_names,
                    )
            for measure_id, analysis in measure_analyses.items():
                if measure_id not in graph.nodes:
                    continue
                records = list(getattr(analysis, "report_records", []) or [])
                if records:
                    graph.add_report_chain(
                        owner_id=measure_id,
                        records=records,
                        base_depth=int(
                            sides.get(measure_id, ("downstream", 2))[1]
                        ),
                        depth=limit,
                        report_names=report_names,
                    )

    _finalize_mquery_groups(graph, None)

    (
        nodes,
        artifacts,
        group_rows,
        width,
        height,
        canvas_edges,
        highlight_edges,
        tree_edges,
        edge_level,
    ) = _layout_graph(
        graph,
        sides,
        seed_id,
        model_label=str(getattr(result, "dataset_name", "") or ""),
        model_context=str(getattr(result, "workspace_name", "") or ""),
    )

    notices: list[dict[str, Any]] = []
    if mode in {"both", "downstream"} and not bool(
        getattr(result, "reports_included", True)
    ):
        notices.append({"code": "reports_excluded"})
    if graph.truncated:
        notices.append({"code": "truncated", "count": graph.truncated})
    if edge_level != "usage":
        notices.append(
            {
                "code": "edges_collapsed",
                "level": edge_level,
                "count": len(canvas_edges),
            }
        )
    if len(graph.edges) == 0:
        notices.append({"code": "no_dependencies"})

    return {
        "seed": {
            "id": seed_id,
            "kind": "table",
            "table": name,
            "name": name,
        },
        "direction": mode,
        "depth": limit,
        "category": "all",
        "m_lineage": m_lineage_meta,
        "nodes": nodes,
        "edges": list(graph.edges.values()),
        "canvas_edges": canvas_edges,
        "highlight_edges": highlight_edges,
        "tree_edges": tree_edges,
        "outline": _build_outline(
            graph, seed_id, expand_repeats=outline_style == "full"
        ),
        "artifacts": artifacts,
        "groups": group_rows,
        "width": width,
        "height": height,
        "truncated": graph.truncated,
        "notices": notices,
    }
