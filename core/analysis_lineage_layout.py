"""Tata letak kanvas lineage (posisi node, grup, artifact, dan edge).

Dipisah dari :mod:`core.analysis_lineage` supaya pembangun graph dan geometri
kanvas tidak berada dalam satu modul besar. Modul ini hanya menghitung posisi:
tidak membaca model, report, maupun SQLite.
"""

from __future__ import annotations

from collections import defaultdict
from typing import TYPE_CHECKING, Any, Mapping

if TYPE_CHECKING:  # pragma: no cover - hanya untuk type checker
    from .analysis_lineage import _Graph

GROUP_ORDER = {"mquery": 0, "model": 1, "report": 2, "page": 3, "usage": 4, "more": 5}
NODE_W = 230
NODE_H = 64
COL_GAP = 40
ROW_GAP = 16
PAD = 28
GROUP_PAD = 16
GROUP_HEAD = 44
GROUP_GAP = 24
ART_PAD = 18
ART_HEAD = 52
ART_GAP = 72
BAND_GAP = 28
DIRECT_EDGE_LIMIT = 160
PAGE_EDGE_LIMIT = 220


def _node_sort_key(node: Mapping[str, Any]) -> tuple[Any, ...]:
    return (
        GROUP_ORDER.get(str(node.get("group") or ""), 9),
        str(node.get("kind") or ""),
        str(node.get("label") or "").casefold(),
        str(node.get("id") or ""),
    )


def _container_kind(container_id: str) -> str:
    if container_id.startswith("artifact:source:"):
        return "datasource"
    if container_id.startswith("artifact:report:"):
        return "report"
    return "model"


def _group_kind(group_id: str) -> str:
    if group_id.startswith("mquery:"):
        return "mquery"
    if group_id.startswith("source:"):
        return "source"
    if group_id.startswith("page:"):
        return "page"
    return "model"


def _group_edges(
    graph: _Graph, node_ids: set[str]
) -> tuple[dict[str, list[str]], dict[str, list[str]]]:
    """Edge internal grup (tanpa header grup)."""
    outgoing: dict[str, list[str]] = defaultdict(list)
    incoming: dict[str, list[str]] = defaultdict(list)
    for edge in graph.edges.values():
        if edge["from"] in node_ids and edge["to"] in node_ids:
            outgoing[edge["from"]].append(edge["to"])
            incoming[edge["to"]].append(edge["from"])
    return outgoing, incoming


def _node_width(node: dict[str, Any]) -> int:
    """Lebar kartu mengikuti panjang label (170..320 px)."""
    kind = str(node.get("kind") or "")
    text = str(node.get("detail") or "") if kind == "mstep" else ""
    if not text:
        text = str(node.get("label") or "")
    return int(max(170, min(320, 8.2 * len(text) + 40)))


def _layered_columns(
    nodes: list[dict[str, Any]],
    outgoing: Mapping[str, list[str]],
    incoming: Mapping[str, list[str]],
) -> dict[str, int]:
    """Longest-path layering agar setiap edge internal menuju kolom kanan.

    Jarak BFS dari root hanya posisi awal. Edge downstream menaikkan kolom
    consumer, edge upstream menurunkan kolom provider. Node dalam siklus
    dilewati supaya kolom tidak tumbuh tanpa batas.
    """
    columns = {str(node["id"]): int(node.get("column") or 0) for node in nodes}
    sides = {
        str(node["id"]): str(node.get("side") or "downstream")
        for node in nodes
    }
    node_ids = list(columns)

    def topological() -> list[str]:
        pending = {
            node_id: len(incoming.get(node_id, ())) for node_id in node_ids
        }
        ready = sorted(
            node_id for node_id, count in pending.items() if count == 0
        )
        order: list[str] = []
        while ready:
            current = ready.pop(0)
            order.append(current)
            for target in sorted(outgoing.get(current, ())):
                if target not in pending:
                    continue
                pending[target] -= 1
                if pending[target] == 0:
                    ready.append(target)
            ready.sort()
        return order

    order = topological()
    acyclic = set(order)
    for node_id in order:
        if sides[node_id] == "upstream":
            continue
        for target in outgoing.get(node_id, ()):
            if target not in acyclic:
                continue
            if sides.get(target) in {"upstream", "root"}:
                continue
            if columns[target] < columns[node_id] + 1:
                columns[target] = columns[node_id] + 1
    for node_id in reversed(order):
        if sides[node_id] != "upstream":
            continue
        for target in outgoing.get(node_id, ()):
            if target not in acyclic or sides.get(target) != "upstream":
                continue
            if columns[node_id] > columns[target] - 1:
                columns[node_id] = columns[target] - 1
    return columns


def _layout_tree(group: dict[str, Any], graph: _Graph) -> None:
    """Tidy tree/layered DAG: parent di tengah anak-anaknya."""
    nodes = list(group["nodes"])
    if not nodes:
        group["w"] = NODE_W + 2 * GROUP_PAD
        group["h"] = GROUP_HEAD + GROUP_PAD
        return
    node_ids = {str(node["id"]) for node in nodes}
    outgoing, incoming = _group_edges(graph, node_ids)
    columns = _layered_columns(nodes, outgoing, incoming)
    for node in nodes:
        node["column"] = columns[str(node["id"])]
    column_values = sorted(set(columns.values()))
    layer_index = {column: index for index, column in enumerate(column_values)}
    layers: list[list[dict[str, Any]]] = [[] for _ in column_values]
    for node in nodes:
        layers[layer_index[int(node["column"])]].append(node)
    for layer in layers:
        layer.sort(key=_node_sort_key)

    order = {str(node["id"]): index for layer in layers for index, node in enumerate(layer)}
    layer_of = {
        str(node["id"]): index
        for index, layer in enumerate(layers)
        for node in layer
    }

    def barycenter(
        node_id: str, neighbours: list[str]
    ) -> float:
        values = [order[item] for item in neighbours if item in order]
        return sum(values) / len(values) if values else float(order[node_id])

    for _pass in range(6):
        for layer in layers[1:]:
            layer.sort(
                key=lambda node: (
                    barycenter(str(node["id"]), incoming[str(node["id"])]),
                    _node_sort_key(node),
                )
            )
            for index, node in enumerate(layer):
                order[str(node["id"])] = index
        for layer in reversed(layers[:-1]):
            layer.sort(
                key=lambda node: (
                    barycenter(str(node["id"]), outgoing[str(node["id"])]),
                    _node_sort_key(node),
                )
            )
            for index, node in enumerate(layer):
                order[str(node["id"])] = index

    def inversions(values: list[int], size: int) -> int:
        tree = [0] * (size + 1)
        total = 0
        for value in reversed(values):
            index = value + 1
            while index > 0:
                total += tree[index]
                index -= index & -index
            index = value + 1
            while index <= size:
                tree[index] += 1
                index += index & -index
        return total

    def crossings(upper: list[dict[str, Any]], lower: list[dict[str, Any]]) -> int:
        position = {str(node["id"]): index for index, node in enumerate(lower)}
        sequence = [
            index
            for node in upper
            for index in sorted(
                position[item] for item in outgoing[str(node["id"])] if item in position
            )
        ]
        return inversions(sequence, len(lower)) if sequence else 0

    # Transpose: tukar dua kartu bersebelahan bila jumlah persilangan turun.
    for _pass in range(2):
        changed = False
        for index, layer in enumerate(layers):
            for left in range(len(layer) - 1):
                before = 0
                if index > 0:
                    before += crossings(layers[index - 1], layer)
                if index + 1 < len(layers):
                    before += crossings(layer, layers[index + 1])
                layer[left], layer[left + 1] = layer[left + 1], layer[left]
                after = 0
                if index > 0:
                    after += crossings(layers[index - 1], layer)
                if index + 1 < len(layers):
                    after += crossings(layer, layers[index + 1])
                if after < before:
                    changed = True
                else:
                    layer[left], layer[left + 1] = layer[left + 1], layer[left]
        if not changed:
            break

    row_h = NODE_H + ROW_GAP
    y: dict[str, float] = {}
    for layer in layers:
        for index, node in enumerate(layer):
            y[str(node["id"])] = index * row_h

    def pack(layer: list[dict[str, Any]]) -> None:
        """Rapatkan satu kolom tanpa mengubah urutan vertikalnya."""
        ordered = sorted(
            layer,
            key=lambda node: (y[str(node["id"])], _node_sort_key(node)),
        )
        cursor: float | None = None
        for node in ordered:
            node_id = str(node["id"])
            value = y[node_id]
            if cursor is not None and value < cursor:
                value = cursor
            y[node_id] = value
            cursor = value + row_h

    # Kanan -> kiri: induk di tengah anak-anaknya pada kolom berikutnya.
    for index in range(len(layers) - 1, -1, -1):
        layer = layers[index]
        for node in layer:
            node_id = str(node["id"])
            children = [
                y[item] for item in outgoing[node_id]
                if item in y and layer_of[item] == index + 1
            ]
            if children:
                y[node_id] = sum(children) / len(children)
    for layer in layers:
        pack(layer)

    # Kiri -> kanan: daun kanan dengan beberapa induk di tengah induknya.
    for index, layer in enumerate(layers):
        for node in layer:
            node_id = str(node["id"])
            if outgoing.get(node_id):
                continue
            parents = [
                y[item] for item in incoming[node_id]
                if item in y and layer_of[item] == index - 1
            ]
            if len(parents) >= 2:
                y[node_id] = sum(parents) / len(parents)
    for layer in layers:
        pack(layer)

    minimum = min(y.values(), default=0.0)
    widths = [
        max((_node_width(node) for node in layer), default=NODE_W)
        for layer in layers
    ]
    offsets: list[int] = []
    cursor = GROUP_PAD
    for width in widths:
        offsets.append(cursor)
        cursor += width + COL_GAP
    for node in nodes:
        index = layer_index[int(node.get("column") or 0)]
        node["_col"] = index
        node["_x"] = offsets[index]
        node["_w"] = widths[index]
        node["_y"] = y[str(node["id"])] - minimum
    max_y = max(float(node["_y"]) for node in nodes)
    group["columns"] = len(layers)
    group["rows"] = int(round(max_y / row_h)) + 1
    group["w"] = cursor - COL_GAP + GROUP_PAD
    group["h"] = GROUP_HEAD + max_y + NODE_H + GROUP_PAD
    if group["kind"] == "mquery":
        # Nomor langkah mengikuti kolom rantai (kiri -> kanan).
        for node in nodes:
            if str(node.get("kind") or "") == "mstep":
                node["step"] = int(node["_col"]) + 1


def _layout_group_cards(group: dict[str, Any], graph: _Graph) -> None:
    """Hitung ukuran grup dan posisi kartu relatif terhadap grup."""
    nodes = list(group["nodes"])
    if not nodes:
        group["columns"] = 1
        group["rows"] = 0
        group["w"] = NODE_W + 2 * GROUP_PAD
        group["h"] = GROUP_HEAD + GROUP_PAD
        return
    if group["kind"] == "page":
        # Halaman memakai satu kolom kartu agar edge tidak melompati kolom.
        ordered = sorted(nodes, key=_node_sort_key)
        width = max((_node_width(node) for node in ordered), default=NODE_W)
        for index, node in enumerate(ordered):
            node["_col"], node["_x"], node["_w"] = (
                0, GROUP_PAD, width
            )
            node["_y"] = index * (NODE_H + ROW_GAP)
        group["columns"] = 1
        group["rows"] = len(ordered)
        group["w"] = width + 2 * GROUP_PAD
        group["h"] = (
            GROUP_HEAD
            + len(ordered) * NODE_H
            + (len(ordered) - 1) * ROW_GAP
            + GROUP_PAD
        )
        return
    _layout_tree(group, graph)


def _layout_container(container: dict[str, Any]) -> None:
    """Hitung ukuran artifact dan posisi grup relatif terhadap artifact."""
    kind = container["kind"]
    if kind == "datasource":
        width = NODE_W
        for node in container["loose"]:
            node["_gx"] = ART_PAD
            node["_gy"] = ART_HEAD
            node["_w"] = _node_width(node)
            width = max(width, int(node["_w"]))
        container["w"] = width + 2 * ART_PAD
        container["h"] = ART_HEAD + NODE_H + ART_PAD
        return

    groups = list(container["groups"].values())
    if kind == "report":
        def page_key(group: dict[str, Any]) -> tuple[Any, ...]:
            head = group.get("head") or {}
            try:
                order = int(head.get("order") or 0)
            except (TypeError, ValueError):
                order = 0
            return (
                order if order > 0 else 10**9,
                str(group.get("label") or "").casefold(),
                str(group.get("id") or ""),
            )

        pages = sorted(
            (group for group in groups if group["kind"] == "page"),
            key=page_key,
        )
        if not pages:
            container["w"] = NODE_W + 2 * ART_PAD
            container["h"] = ART_HEAD + ART_PAD
            return
        cell_w = max(group["w"] for group in pages)
        y = ART_HEAD
        for group in pages:
            group["_gx"] = ART_PAD
            group["_gy"] = y
            y += group["h"] + GROUP_GAP
        container["w"] = cell_w + 2 * ART_PAD
        container["h"] = y - GROUP_GAP + ART_PAD
        return

    # Artifact model: pita M query di kiri, lalu grup dependensi model.
    mquery_groups = sorted(
        (group for group in groups if group["kind"] == "mquery"),
        key=lambda group: (group["label"].casefold(), group["id"]),
    )
    model_groups = sorted(
        (group for group in groups if group["kind"] == "model"),
        key=lambda group: group["id"],
    )
    m_width = max((group["w"] for group in mquery_groups), default=0)
    model_width = max((group["w"] for group in model_groups), default=0)
    model_x = ART_PAD + (m_width + BAND_GAP if mquery_groups else 0)
    if not mquery_groups and not model_groups:
        container["w"] = NODE_W + 2 * ART_PAD
        container["h"] = ART_HEAD + ART_PAD
        return

    y = ART_HEAD
    for group in model_groups:
        group["_gx"] = model_x
        group["_gy"] = y
        y += group["h"] + GROUP_GAP
    model_end = y - GROUP_GAP if model_groups else ART_HEAD
    model_total = model_end - ART_HEAD

    # Posisi kartu tabel di grup model, untuk mensejajarkan rantai M tabel itu.
    table_y: dict[str, float] = {}
    for group in model_groups:
        for node in group["nodes"]:
            if str(node.get("kind") or "") != "table":
                continue
            key = str(node.get("label") or "").strip().casefold()
            if key:
                table_y[key] = float(group["_gy"]) + GROUP_HEAD + float(
                    node.get("_y") or 0
                )
    single_table = next(iter(table_y.values()), None) if len(table_y) == 1 else None

    placements: list[tuple[float, dict[str, Any]]] = []
    for group in mquery_groups:
        key = str(group.get("label") or "").strip().casefold()
        target = table_y.get(key)
        if target is None and single_table is not None and len(mquery_groups) == 1:
            target = single_table
        if target is None:
            desired = ART_HEAD + max(0.0, (model_total - group["h"]) / 2)
        else:
            desired = target + NODE_H / 2 - group["h"] / 2
        placements.append((float(desired), group))
    placements.sort(
        key=lambda item: (item[0], str(item[1]["label"]).casefold(), item[1]["id"])
    )
    cursor: float | None = None
    for desired, group in placements:
        top = desired if cursor is None else max(desired, cursor)
        group["_gx"] = ART_PAD
        group["_gy"] = int(round(top))
        cursor = top + group["h"] + GROUP_GAP

    minimum = min(
        [float(group["_gy"]) for group in model_groups + mquery_groups],
        default=float(ART_HEAD),
    )
    if minimum < ART_HEAD:
        delta = ART_HEAD - minimum
        for group in model_groups + mquery_groups:
            group["_gy"] = int(group["_gy"] + delta)

    content_end = max(
        [
            float(group["_gy"]) + group["h"]
            for group in model_groups + mquery_groups
        ],
        default=float(ART_HEAD),
    )
    container["w"] = model_x + model_width + ART_PAD
    container["h"] = int(round(content_end)) + ART_PAD


def _canvas_edges(
    graph: _Graph,
) -> tuple[list[dict[str, str]], str, list[dict[str, str]]]:
    """Edge kanvas dengan tingkat detail adaptif dan edge highlight langsung.

    ``canvas_edges`` adalah edge yang digambar (bisa dipadatkan ke halaman atau
    report). ``highlight_edges`` selalu memakai edge langsung ``owner -> kartu``
    agar klik kartu tidak melebar ke seluruh report.
    """
    outgoing: dict[str, list[str]] = defaultdict(list)
    incoming: dict[str, list[str]] = defaultdict(list)
    for edge in graph.edges.values():
        outgoing[edge["from"]].append(edge["to"])
        incoming[edge["to"]].append(edge["from"])

    def node_of(node_id: str) -> dict[str, Any]:
        return graph.nodes.get(node_id) or {}

    def kind_of(node_id: str) -> str:
        return str(node_of(node_id).get("kind") or "")

    def is_head(node_id: str) -> bool:
        role = str(node_of(node_id).get("role") or "")
        return role in {"artifact-head", "group-head"} or kind_of(node_id) in {
            "report",
            "page",
        }

    def add(
        target: dict[tuple[str, str], dict[str, str]],
        source: str,
        consumer: str,
        kind: str,
    ) -> None:
        if not source or not consumer or source == consumer:
            return
        if source not in graph.nodes or consumer not in graph.nodes:
            return
        if is_head(source):
            return
        target.setdefault((source, consumer), {
            "from": source,
            "to": consumer,
            "kind": kind or "depend",
        })

    base: dict[tuple[str, str], dict[str, str]] = {}
    usage: dict[tuple[str, str], dict[str, str]] = {}
    for edge in graph.edges.values():
        source = edge["from"]
        target = edge["to"]
        if is_head(source):
            continue
        if is_head(target):
            # Aliran data source -> M query tetap tampil walau query menjadi
            # group head karena punya langkah M.
            if kind_of(target) == "mquery" and kind_of(source) == "datasource":
                add(base, source, target, edge["kind"])
            continue
        if kind_of(target) in {"visual", "filter", "sort", "usage", "more"}:
            add(usage, source, target, kind_of(target))
        else:
            add(base, source, target, edge["kind"])

    reports = [
        node_id for node_id, node in graph.nodes.items()
        if str(node.get("kind") or "") == "report"
    ]
    for report_id in sorted(reports):
        owners = [
            item for item in incoming.get(report_id, []) if not is_head(item)
        ]
        pages = [
            item for item in outgoing.get(report_id, [])
            if kind_of(item) == "page"
        ]
        report_usage = [
            item for item in outgoing.get(report_id, [])
            if str(node_of(item).get("role") or "") == "card"
        ]
        anchor = pages or report_usage
        for owner in owners:
            if not anchor:
                add(usage, owner, report_id, "usage")
                continue
            for child in anchor:
                usages = [
                    item for item in outgoing.get(child, [])
                    if str(node_of(item).get("role") or "") == "card"
                ]
                if usages:
                    for item in usages:
                        add(usage, owner, item, kind_of(item))
                else:
                    add(usage, owner, child, "usage")

    level = "usage"
    chosen = usage
    if len(usage) > DIRECT_EDGE_LIMIT:
        page_edges: dict[tuple[str, str], dict[str, str]] = {}
        for source, consumer in usage:
            page_id = str(node_of(consumer).get("group_key") or "")
            if kind_of(page_id) == "page":
                add(page_edges, source, page_id, "usage")
            else:
                add(page_edges, source, consumer, "usage")
        if len(page_edges) <= PAGE_EDGE_LIMIT:
            level = "page"
            chosen = page_edges
        else:
            report_head = {
                str(node.get("container") or ""): node_id
                for node_id, node in graph.nodes.items()
                if str(node.get("kind") or "") == "report"
            }
            report_edges: dict[tuple[str, str], dict[str, str]] = {}
            for source, consumer in usage:
                container = str(node_of(consumer).get("container") or "")
                target = report_head.get(container)
                if target:
                    add(report_edges, source, target, "usage")
                else:
                    add(report_edges, source, consumer, "usage")
            level = "report"
            chosen = report_edges

    combined = dict(base)
    combined.update(chosen)
    rows = sorted(
        combined.values(),
        key=lambda edge: (
            edge["from"], edge["to"], edge["kind"]
        ),
    )
    highlight = dict(base)
    highlight.update(usage)
    highlight_rows = sorted(
        highlight.values(),
        key=lambda edge: (
            edge["from"], edge["to"], edge["kind"]
        ),
    )
    return rows, level, highlight_rows


def _layout_graph(
    graph: _Graph,
    sides: Mapping[str, tuple[str, int]],
    seed_id: str,
    *,
    model_label: str = "",
    model_context: str = "",
) -> tuple[
    list[dict[str, Any]],
    list[dict[str, Any]],
    list[dict[str, Any]],
    int,
    int,
    list[dict[str, str]],
    list[dict[str, str]],
    list[dict[str, str]],
    str,
]:
    """Susun tata letak bergrup: artifact -> grup -> kartu."""
    for node_id, node in graph.nodes.items():
        side, level = sides.get(node_id) or (
            str(node.get("side") or "downstream"),
            int(node.get("level") or 1),
        )
        level = int(level or 0)
        node["side"] = side
        node["level"] = level
        node["column"] = (
            0 if side == "root" else (-level if side == "upstream" else level)
        )
        node.setdefault("role", "card")
        node.setdefault("container", "artifact:model")
        node.setdefault("group_key", "model")

    containers: dict[str, dict[str, Any]] = {}
    groups: dict[str, dict[str, Any]] = {}

    def ensure_container(container_id: str) -> dict[str, Any]:
        container = containers.get(container_id)
        if container is None:
            container = {
                "id": container_id,
                "kind": _container_kind(container_id),
                "label": "",
                "label_key": "",
                "sub": "",
                "sub_key": "",
                "groups": {},
                "loose": [],
                "head": None,
            }
            containers[container_id] = container
        return container

    for node in graph.nodes.values():
        container_id = str(node.get("container") or "artifact:model")
        role = str(node.get("role") or "card")
        node["container_id"] = container_id
        container = ensure_container(container_id)
        if role == "artifact-head":
            container["head"] = node
            node["group_id"] = ""
            continue
        if container["kind"] == "datasource":
            container["loose"].append(node)
            node["group_id"] = ""
            continue
        group_id = str(node.get("group_key") or "model")
        group = groups.get(group_id)
        if group is None:
            group = {
                "id": group_id,
                "container": container_id,
                "kind": _group_kind(group_id),
                "label": "",
                "label_key": "",
                "sub": "",
                "sub_key": "",
                "nodes": [],
                "head": None,
            }
            groups[group_id] = group
        container["groups"][group_id] = group
        node["group_id"] = group_id
        if role == "group-head":
            group["head"] = node
        else:
            group["nodes"].append(node)

    for container in containers.values():
        if container["kind"] == "model":
            container["label"] = model_label or "Semantic Model"
            container["sub_key"] = "Semantic Model"
            container["sub"] = model_context
        elif container["kind"] == "report":
            head = container["head"]
            if head is not None:
                container["label"] = str(head.get("label") or "Report")
                container["sub_key"] = "Report"
                container["sub"] = str(head.get("context") or "")
        else:
            head = container["head"] or (
                container["loose"][0] if container["loose"] else None
            )
            if head is not None:
                container["label"] = str(head.get("label") or "Datasource")
                container["sub_key"] = "Datasource"
                container["sub"] = str(head.get("context") or "")
        for group in container["groups"].values():
            if group["kind"] == "model":
                group["label_key"] = "Model dependencies"
                group["sub_key"] = "DAX and model objects"
            elif group["kind"] == "mquery":
                source = next(
                    (
                        node for node in group["nodes"] + (
                            [group["head"]] if group["head"] else []
                        )
                        if str(node.get("kind") or "") == "mquery"
                    ),
                    None,
                )
                if source is not None:
                    group["label"] = str(source.get("label") or "")
                group["sub_key"] = "M query"
                group["sub"] = ""
            elif group["kind"] == "page":
                head = group["head"]
                group["label"] = (
                    str(head.get("label") or "(no page)")
                    if head is not None
                    else "(no page)"
                )
                group["sub_key"] = "Page"
                group["sub"] = ""

    for group in groups.values():
        _layout_group_cards(group, graph)
    for container in containers.values():
        _layout_container(container)

    sources = sorted(
        (c for c in containers.values() if c["kind"] == "datasource"),
        key=lambda c: (c["label"].casefold(), c["id"]),
    )
    model_containers = sorted(
        (c for c in containers.values() if c["kind"] == "model"),
        key=lambda c: c["id"],
    )
    reports = sorted(
        (c for c in containers.values() if c["kind"] == "report"),
        key=lambda c: (c["label"].casefold(), c["id"]),
    )
    label_counts: dict[str, int] = {}
    for container in reports:
        label = str(container.get("label") or "")
        label_counts[label] = label_counts.get(label, 0) + 1
    for container in reports:
        label = str(container.get("label") or "")
        if label_counts.get(label, 0) > 1:
            head = container.get("head") or {}
            short = str(head.get("context") or "").strip()
            if not short:
                short = str(container.get("id") or "").rsplit(":", 1)[-1][:8]
            container["label"] = f"{label} ({short})"
    reports.sort(key=lambda c: (c["label"].casefold(), c["id"]))

    source_width = max((c["w"] for c in sources), default=0)
    model_x = PAD + (source_width + ART_GAP if sources else 0)
    y = PAD
    for container in model_containers:
        container["x"] = model_x
        container["y"] = y
        y += container["h"] + ART_GAP
    model_width = max((c["w"] for c in model_containers), default=0)

    # Datasource disejajarkan dengan rata-rata kartu M/kartu model yang dituju.
    edges_by_source: dict[str, list[str]] = {}
    for edge in graph.edges.values():
        edges_by_source.setdefault(str(edge["from"]), []).append(str(edge["to"]))

    def placed_y(node_id: str) -> float | None:
        node = graph.nodes.get(node_id) or {}
        container = containers.get(str(node.get("container_id") or ""))
        if container is None or "y" not in container:
            return None
        if container["kind"] == "datasource":
            return float(container["y"]) + float(node.get("_gy") or 0)
        group = groups.get(str(node.get("group_id") or ""))
        if group is None:
            return None
        return (
            float(container["y"]) + float(group["_gy"])
            + GROUP_HEAD + float(node.get("_y") or 0)
        )

    def datasource_target(container: dict[str, Any]) -> float | None:
        sources_ids = [str(node["id"]) for node in container["loose"]]
        if container["head"] is not None:
            sources_ids.append(str(container["head"]["id"]))
        values = [
            value
            for node_id in sources_ids
            for target in edges_by_source.get(node_id, [])
            if (value := placed_y(target)) is not None
        ]
        if not values:
            return None
        return sum(values) / len(values)

    # Urutkan data source mengikuti posisi target M group-nya supaya
    # penumpukan tidak menyilang dan garis sumber tetap pendek.
    targets = {
        id(container): datasource_target(container) for container in sources
    }
    sources.sort(
        key=lambda container: (
            targets[id(container)] is None,
            targets[id(container)] or 0.0,
            container["label"].casefold(),
            container["id"],
        )
    )

    cursor = float(PAD)
    for container in sources:
        target = targets[id(container)]
        desired = (
            cursor if target is None
            else target + NODE_H / 2 - container["h"] / 2
        )
        container["x"] = PAD
        container["y"] = int(round(max(cursor, desired)))
        cursor = float(container["y"]) + container["h"] + ART_GAP

    def page_order(group: dict[str, Any]) -> tuple[Any, ...]:
        head = group.get("head") or {}
        try:
            order = int(head.get("order") or 0)
        except (TypeError, ValueError):
            order = 0
        return (
            order if order > 0 else 10**9,
            str(group.get("label") or "").casefold(),
            str(group.get("id") or ""),
        )

    def group_target(group: dict[str, Any]) -> float | None:
        values = [
            value
            for node in group["nodes"]
            for target in edges_by_source.get(str(node["id"]), [])
            if (value := placed_y(target)) is not None
        ]
        if not values:
            return None
        return sum(values) / len(values)

    # Halaman report diurutkan mengikuti baris model yang dirujuknya.
    for container in reports:
        pages = [
            group
            for group in container["groups"].values()
            if group["kind"] == "page"
        ]
        if not pages:
            continue
        ranked = sorted(
            ((group_target(group), group) for group in pages),
            key=lambda item: (
                item[0] is None,
                item[0] or 0.0,
                page_order(item[1]),
            ),
        )
        y = ART_HEAD
        for _target, group in ranked:
            group["_gx"] = ART_PAD
            group["_gy"] = y
            y += group["h"] + GROUP_GAP
        container["h"] = y - GROUP_GAP + ART_PAD
        container["_target"] = ranked[0][0] if ranked else None

    cursor = model_x + model_width + ART_GAP
    for container in reports:
        target = container.pop("_target", None)
        desired = (
            float(PAD) if target is None
            else target - ART_HEAD - GROUP_HEAD - NODE_H / 2
        )
        container["x"] = cursor
        container["y"] = int(round(max(float(PAD), desired)))
        cursor += container["w"] + ART_GAP

    max_right = max(
        (c["x"] + c["w"] for c in containers.values()), default=PAD + NODE_W
    )
    max_bottom = max(
        (c["y"] + c["h"] for c in containers.values()), default=PAD + NODE_H
    )
    width = max(PAD + NODE_W, max_right + PAD)
    height = max(PAD + NODE_H, max_bottom + PAD)

    for container in containers.values():
        container["head_x"] = container["x"] + ART_PAD
        container["head_y"] = container["y"] + 12
        container["head_w"] = container["w"] - 2 * ART_PAD
        container["head_h"] = ART_HEAD - 16
        if container["kind"] == "datasource":
            for node in container["loose"]:
                node["x"] = container["x"] + int(node.pop("_gx"))
                node["y"] = container["y"] + int(node.pop("_gy"))
                node["w"] = int(node.pop("_w", NODE_W))
                node["h"] = NODE_H
            continue
        for group in container["groups"].values():
            group["x"] = container["x"] + int(group.pop("_gx"))
            group["y"] = container["y"] + int(group.pop("_gy"))
            group["head_x"] = group["x"] + GROUP_PAD
            group["head_y"] = group["y"] + 8
            group["head_w"] = group["w"] - 2 * GROUP_PAD
            group["head_h"] = GROUP_HEAD - 14
            head = group["head"]
            if head is not None:
                head["x"] = group["head_x"]
                head["y"] = group["head_y"]
                head["w"] = group["head_w"]
                head["h"] = group["head_h"]
            for node in group["nodes"]:
                node["x"] = group["x"] + int(
                    node.pop("_x", GROUP_PAD + int(node.get("_col") or 0) * (NODE_W + COL_GAP))
                )
                node["y"] = (
                    group["y"]
                    + GROUP_HEAD
                    + int(node.pop("_y"))
                )
                node["w"] = int(node.pop("_w", NODE_W))
                node["h"] = NODE_H
        head = container["head"]
        if head is not None:
            head["x"] = container["head_x"]
            head["y"] = container["head_y"]
            head["w"] = container["head_w"]
            head["h"] = container["head_h"]

    node_rows = [
        {key: value for key, value in node.items() if not key.startswith("_")}
        for node in graph.nodes.values()
    ]
    node_rows.sort(
        key=lambda node: (
            str(node.get("container_id") or ""),
            str(node.get("group_id") or ""),
            0 if node.get("role") == "card" else 1,
            int(node.get("x") or 0),
            int(node.get("y") or 0),
            str(node.get("id") or ""),
        )
    )

    artifact_rows = []
    for container in sorted(
        containers.values(), key=lambda c: (c["x"], c["y"], c["id"])
    ):
        members = [
            str(node.get("id") or "")
            for node in container["loose"]
        ]
        for group in container["groups"].values():
            members.extend(
                str(node.get("id") or "") for node in group["nodes"]
            )
            if group["head"] is not None:
                members.append(str(group["head"].get("id") or ""))
        if container["head"] is not None:
            members.append(str(container["head"].get("id") or ""))
        artifact_rows.append(
            {
                "id": container["id"],
                "kind": container["kind"],
                "label": container["label"],
                "label_key": container["label_key"],
                "sub": container["sub"],
                "sub_key": container["sub_key"],
                "x": int(container["x"]),
                "y": int(container["y"]),
                "w": int(container["w"]),
                "h": int(container["h"]),
                "head_x": int(container["head_x"]),
                "head_y": int(container["head_y"]),
                "head_w": int(container["head_w"]),
                "head_h": int(container["head_h"]),
                "head_id": str(
                    (container["head"] or {}).get("id") or ""
                ),
                "members": sorted(set(members)),
            }
        )

    group_rows = []
    for group in sorted(
        groups.values(),
        key=lambda g: (str(g["container"]), int(g["x"]), int(g["y"])),
    ):
        group_rows.append(
            {
                "id": group["id"],
                "container": group["container"],
                "kind": group["kind"],
                "label": group["label"],
                "label_key": group["label_key"],
                "sub": group["sub"],
                "sub_key": group["sub_key"],
                "x": int(group["x"]),
                "y": int(group["y"]),
                "w": int(group["w"]),
                "h": int(group["h"]),
                "head_x": int(group["head_x"]),
                "head_y": int(group["head_y"]),
                "head_w": int(group["head_w"]),
                "head_h": int(group["head_h"]),
                "head_id": str((group["head"] or {}).get("id") or ""),
                "members": sorted(
                    str(node.get("id") or "") for node in group["nodes"]
                ),
            }
        )

    canvas_edges, edge_level, highlight_edges = _canvas_edges(graph)

    # Garis pohon induk-anak untuk header grup yang tidak muncul di canvas_edges.
    tree_rows: list[dict[str, str]] = []
    tree_seen: set[tuple[str, str]] = set()

    def add_tree(parent: str, child: str) -> None:
        if not parent or not child or parent == child:
            return
        if (parent, child) in tree_seen:
            return
        if parent not in graph.nodes or child not in graph.nodes:
            return
        tree_seen.add((parent, child))
        tree_rows.append({"from": parent, "to": child, "kind": "tree"})

    for container in containers.values():
        head = container["head"]
        if container["kind"] != "report" or head is None:
            continue
        for group in container["groups"].values():
            if group["kind"] == "page" and group["head"] is not None:
                add_tree(str(head["id"]), str(group["head"]["id"]))
    for group in groups.values():
        head = group["head"]
        if head is None:
            continue
        node_ids = {str(node["id"]) for node in group["nodes"]}
        _outgoing, incoming = _group_edges(graph, node_ids)
        roots = sorted(
            str(node["id"]) for node in group["nodes"]
            if not incoming.get(str(node["id"]))
        )
        for child in roots:
            add_tree(str(head["id"]), child)
    tree_rows.sort(key=lambda edge: (edge["from"], edge["to"]))

    return (
        node_rows,
        artifact_rows,
        group_rows,
        int(width),
        int(height),
        canvas_edges,
        highlight_edges,
        tree_rows,
        edge_level,
    )
