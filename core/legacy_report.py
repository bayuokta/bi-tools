"""Normalisasi definisi report PBIR-Legacy ke struktur folder PBIR.

Power BI Service mengirim report PBIR-Legacy sebagai satu ``report.json``
berisi ``sections[].visualContainers[].config`` (JSON string). Ekstraktor
workbook, usage model, dan TSD memakai struktur PBIR
(``definition/pages/<id>/visual.json``), jadi definisi legacy dinormalisasi
sekali di sini. ``core/report.py`` sengaja tidak diberi cabang legacy kedua.

Bentuk legacy yang dipetakan mengikuti ``Report/Layout`` Power BI Desktop:
posisi visual di ``config.layouts[0].position`` (relatif terhadap group),
interaksi di ``section.config.relationships``, sync slicer di
``config.syncGroup``, dan bookmark di ``report.config.bookmarks``.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Iterable, Mapping

from .errors import ExtractionError

LEGACY_REPORT_PATH = "report.json"
LEGACY_LAYOUT_PATH = "Report/Layout"

# Nilai numerik legacy -> nama PBIR.
_DISPLAY_OPTION = {0: "ActualSize", 1: "FitToPage", 2: "FitToWidth"}
_VISIBILITY = {0: "Visible", 1: "HiddenInViewMode", 2: "AlwaysHidden"}
_HOW_CREATED = {0: "User", 1: "System"}
_GROUP_MODE = {0: "ScaleMode", 1: "Concat"}
_SORT_DIRECTION = {1: "Ascending", 2: "Descending"}
# type 3 = "None" (NoFilter) menurut layout Power BI; 0/2 = filter, 1 = highlight.
_INTERACTION = {
    0: "DataFilter",
    1: "HighlightFilter",
    2: "DataFilter",
    3: "NoFilter",
}
_AGGREGATION = {
    "sum": 0,
    "avg": 1,
    "average": 1,
    "count": 5,
    "countnonnull": 5,
    "countnonempty": 5,
    "min": 3,
    "max": 4,
    "median": 6,
    "stdev": 7,
    "var": 8,
}
_FIELD_KINDS = (
    "Column",
    "Measure",
    "Aggregation",
    "HierarchyLevel",
    "NativeVisualCalculation",
    "VisualCalculation",
    "Arithmetic",
)
_QUERY_REF = re.compile(r"^(?P<function>[A-Za-z]+)\((?P<body>.+)\)$")


def decode_legacy_report(value: Any) -> dict[str, Any]:
    """Baca ``report.json``/``Report/Layout`` dari bytes, string, atau dict."""
    if isinstance(value, dict):
        return value
    if isinstance(value, bytes):
        for encoding in ("utf-8-sig", "utf-16", "utf-16-le"):
            try:
                data = json.loads(value.decode(encoding))
            except (UnicodeDecodeError, json.JSONDecodeError):
                continue
            if isinstance(data, dict):
                return data
    elif isinstance(value, str):
        try:
            data = json.loads(value)
        except json.JSONDecodeError:
            data = None
        if isinstance(data, dict):
            return data
    raise ExtractionError("The legacy report definition is not valid JSON.")


def _json_value(value: Any) -> Any:
    """Legacy menyimpan filters/objects/config sebagai string JSON."""
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return None
    return value


def _as_dict(value: Any) -> dict[str, Any]:
    value = _json_value(value)
    return value if isinstance(value, dict) else {}


def _as_list(value: Any) -> list[Any]:
    value = _json_value(value)
    return value if isinstance(value, list) else []


def _safe_name(value: Any, fallback: str) -> str:
    text = str(value or "").strip()
    for char in ('/', '\\', ':', '*', '?', '"', '<', '>', '|'):
        text = text.replace(char, "_")
    text = text.strip(" .")
    if not text or text in (".", ".."):
        return fallback
    return text


def _alias_map(visual: Mapping[str, Any]) -> dict[str, str]:
    query = visual.get("prototypeQuery")
    query = query if isinstance(query, dict) else {}
    aliases: dict[str, str] = {}
    for item in query.get("From") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("Name") or "")
        entity = str(item.get("Entity") or "")
        if name and entity:
            aliases[name] = entity
    return aliases


def _resolve_aliases(node: Any, aliases: Mapping[str, str]) -> Any:
    """Ganti ``SourceRef.Source`` (alias) menjadi ``SourceRef.Entity``."""
    if isinstance(node, dict):
        source = node.get("SourceRef")
        if isinstance(source, dict):
            alias = source.get("Source")
            if alias in aliases:
                resolved = {
                    key: value for key, value in source.items() if key != "Source"
                }
                resolved["Entity"] = aliases[str(alias)]
                node = {**node, "SourceRef": resolved}
        return {key: _resolve_aliases(value, aliases) for key, value in node.items()}
    if isinstance(node, list):
        return [_resolve_aliases(item, aliases) for item in node]
    return node


def _field_from_select(item: Mapping[str, Any]) -> dict[str, Any] | None:
    for kind in _FIELD_KINDS:
        node = item.get(kind)
        if isinstance(node, dict):
            return {kind: node}
    return None


def _field_from_query_ref(query_ref: str) -> dict[str, Any] | None:
    """Cadangan bila ``prototypeQuery.Select`` tidak memuat queryRef."""
    match = _QUERY_REF.match(query_ref.strip())
    function = ""
    body = query_ref
    if match:
        function = match.group("function").lower()
        body = match.group("body").strip()
    if "." not in body:
        return None
    table, name = body.split(".", 1)
    table = table.strip().strip("'")
    name = name.strip().strip("'")
    if not table or not name:
        return None
    column = {
        "Expression": {
            "SourceRef": {"Entity": table},
        },
        "Property": name,
    }
    code = _AGGREGATION.get(function)
    if code is not None:
        return {
            "Aggregation": {
                "Expression": {"Column": column},
                "Function": code,
            }
        }
    return {"Column": column}


def _query_state(
    visual: Mapping[str, Any], aliases: Mapping[str, str]
) -> dict[str, Any]:
    query = visual.get("prototypeQuery")
    query = query if isinstance(query, dict) else {}
    select_by_name: dict[str, tuple[dict[str, Any], str]] = {}
    for item in query.get("Select") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("Name") or "")
        field = _field_from_select(item)
        if name and field is not None:
            native = str(item.get("NativeReferenceName") or "")
            select_by_name[name] = (field, native)

    projections = visual.get("projections")
    projections = projections if isinstance(projections, dict) else {}
    state: dict[str, Any] = {}
    for role, refs in projections.items():
        items: list[dict[str, Any]] = []
        for ref in refs or []:
            if not isinstance(ref, dict):
                continue
            query_ref = str(ref.get("queryRef") or "")
            if not query_ref:
                continue
            field, native = select_by_name.get(query_ref, (None, ""))
            if field is None:
                field = _field_from_query_ref(query_ref)
            projection: dict[str, Any] = {"queryRef": query_ref}
            if field is not None:
                projection["field"] = _resolve_aliases(field, aliases)
            if native:
                projection["nativeQueryRef"] = native
            if ref.get("displayName"):
                projection["displayName"] = ref["displayName"]
            items.append(projection)
        if items:
            state[str(role)] = {"projections": items}

    # Beberapa visual (mis. kartu) hanya menyimpan Select tanpa projections.
    if not state and select_by_name:
        items = []
        for name, (field, native) in select_by_name.items():
            projection = {
                "queryRef": name,
                "field": _resolve_aliases(field, aliases),
            }
            if native:
                projection["nativeQueryRef"] = native
            items.append(projection)
        if items:
            state["Values"] = {"projections": items}
    return state


def _sort_definition(
    visual: Mapping[str, Any], aliases: Mapping[str, str]
) -> dict[str, Any] | None:
    query = visual.get("prototypeQuery")
    query = query if isinstance(query, dict) else {}
    order_by = query.get("OrderBy")
    if not isinstance(order_by, list):
        order_by = []
    if not order_by:
        legacy_sort = visual.get("sortDefinition")
        if isinstance(legacy_sort, dict):
            order_by = legacy_sort.get("sort") or []

    entries: list[dict[str, Any]] = []
    for item in order_by:
        if not isinstance(item, dict):
            continue
        expression = item.get("Expression") or item.get("field")
        if not isinstance(expression, dict) or not expression:
            continue
        raw = item.get("Direction", item.get("direction"))
        if isinstance(raw, (int, float)):
            direction = _SORT_DIRECTION.get(int(raw), "Ascending")
        else:
            direction = str(raw or "Ascending")
        entries.append(
            {
                "field": _resolve_aliases(expression, aliases),
                "direction": direction,
            }
        )
    return {"sort": entries} if entries else None


def _convert_filter(
    value: Any, aliases: Mapping[str, str]
) -> dict[str, Any] | None:
    if not isinstance(value, dict):
        return None
    out: dict[str, Any] = {}
    if value.get("name"):
        out["name"] = value["name"]
    expression = value.get("expression") or value.get("field")
    if isinstance(expression, dict) and expression:
        out["field"] = _resolve_aliases(expression, aliases)
    if "filter" in value:
        out["filter"] = value["filter"]
    elif "values" in value:
        out["filter"] = value["values"]
    if "type" in value:
        out["type"] = value["type"]
    created = value.get("howCreated")
    if isinstance(created, (int, float)):
        out["howCreated"] = _HOW_CREATED.get(int(created), str(created))
    elif created is not None:
        out["howCreated"] = created
    for key in ("isHiddenInViewMode", "isLockedInViewMode", "objects"):
        if key in value:
            out[key] = value[key]
    return out or None


def _convert_filters(
    values: Any, aliases: Mapping[str, str]
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for value in _as_list(values):
        converted = _convert_filter(value, aliases)
        if converted is not None:
            rows.append(converted)
    return rows


def _first_field(node: Any) -> dict[str, Any] | None:
    queue: list[Any] = [node]
    while queue:
        current = queue.pop(0)
        if isinstance(current, dict):
            for kind in _FIELD_KINDS:
                child = current.get(kind)
                if isinstance(child, dict):
                    return {kind: child}
            queue.extend(
                value
                for value in current.values()
                if isinstance(value, (dict, list))
            )
        elif isinstance(current, list):
            queue.extend(
                item for item in current if isinstance(item, (dict, list))
            )
    return None


def _visual_filters(
    visual: Mapping[str, Any],
    container: Mapping[str, Any],
    aliases: Mapping[str, str],
) -> list[dict[str, Any]]:
    filters = _convert_filters(container.get("filters"), aliases)
    query = visual.get("prototypeQuery")
    query = query if isinstance(query, dict) else {}
    for condition in _as_list(query.get("Where")):
        field = _first_field(condition)
        if field is None:
            continue
        filters.append(
            {
                "field": _resolve_aliases(field, aliases),
                "type": "Advanced",
                "filter": {"Where": [condition]},
                "howCreated": "User",
            }
        )
    return filters


def _position(
    config: Mapping[str, Any], container: Mapping[str, Any]
) -> dict[str, float]:
    position = config.get("position")
    if not isinstance(position, dict):
        layouts = config.get("layouts")
        if isinstance(layouts, list) and layouts:
            first = layouts[0]
            if isinstance(first, dict):
                position = first.get("position")
    if not isinstance(position, dict):
        position = {
            key: container.get(key)
            for key in ("x", "y", "z", "width", "height")
        }
    return {
        key: float(position.get(key) or 0)
        for key in ("x", "y", "z", "width", "height")
    }


def _sync_group(config: Mapping[str, Any]) -> dict[str, Any] | None:
    sync = config.get("syncGroup")
    if not isinstance(sync, dict):
        return None
    name = str(sync.get("name") or sync.get("groupName") or "")
    if not name:
        return None
    return {
        "groupName": name,
        "fieldChanges": bool(sync.get("fieldChanges", False)),
        "filterChanges": bool(sync.get("filterChanges", False)),
    }


def _visual_json(
    container: Mapping[str, Any], index: int
) -> tuple[str, dict[str, Any]] | None:
    config = _as_dict(container.get("config"))
    if not config:
        return None
    visual_id = _safe_name(
        config.get("name") or container.get("name"), f"v{index}"
    )
    output: dict[str, Any] = {
        "name": visual_id,
        "position": _position(config, container),
    }
    parent = str(config.get("parentGroupName") or "")
    if parent:
        output["parentGroupName"] = parent
    if container.get("isHidden") or config.get("isHidden"):
        output["isHidden"] = True

    group = config.get("singleVisualGroup")
    if isinstance(group, dict):
        inner = group.get("visualGroup")
        inner = inner if isinstance(inner, dict) else {}
        display = str(
            group.get("displayName")
            or inner.get("displayName")
            or visual_id
        )
        visual_group: dict[str, Any] = {"displayName": display}
        mode = group.get("groupMode", inner.get("groupMode"))
        if isinstance(mode, (int, float)):
            visual_group["groupMode"] = _GROUP_MODE.get(int(mode), "ScaleMode")
        objects = group.get("objects") or inner.get("objects")
        if isinstance(objects, dict) and objects:
            visual_group["objects"] = objects
        output["visualGroup"] = visual_group
        return visual_id, output

    visual = config.get("singleVisual")
    if not isinstance(visual, dict):
        return None
    aliases = _alias_map(visual)
    resolved_objects = _resolve_aliases(visual.get("objects") or {}, aliases)
    resolved_container = _resolve_aliases(visual.get("vcObjects") or {}, aliases)

    body: dict[str, Any] = {"visualType": str(visual.get("visualType") or "")}
    query: dict[str, Any] = {}
    state = _query_state(visual, aliases)
    if state:
        query["queryState"] = state
    sort = _sort_definition(visual, aliases)
    if sort is not None:
        query["sortDefinition"] = sort
    if query:
        body["query"] = query
    if isinstance(resolved_objects, dict) and resolved_objects:
        body["objects"] = resolved_objects
    if isinstance(resolved_container, dict) and resolved_container:
        body["visualContainerObjects"] = resolved_container
    sync = _sync_group(config)
    if sync is not None:
        body["syncGroup"] = sync
    if "drillFilterOtherVisuals" in visual:
        body["drillFilterOtherVisuals"] = visual["drillFilterOtherVisuals"]
    display = visual.get("display")
    if isinstance(display, dict) and display.get("mode") == "hidden":
        output["isHidden"] = True
    output["visual"] = body

    filters = _visual_filters(visual, container, aliases)
    if filters:
        output["filterConfig"] = {"filters": filters}
    return visual_id, output


def _interactions(config: Mapping[str, Any]) -> list[dict[str, str]]:
    rows: list[dict[str, str]] = []
    for item in _as_list(config.get("relationships")):
        if not isinstance(item, dict):
            continue
        source = str(item.get("source") or "")
        target = str(item.get("target") or "")
        if not source or not target:
            continue
        raw = item.get("type")
        if isinstance(raw, (int, float)):
            kind = _INTERACTION.get(int(raw), "DataFilter")
        else:
            kind = str(raw or "DataFilter")
        rows.append({"source": source, "target": target, "type": kind})
    return rows


def _page_json(section: Mapping[str, Any], index: int) -> dict[str, Any]:
    config = _as_dict(section.get("config"))
    page_id = _safe_name(section.get("name"), f"ReportSection{index + 1}")
    page: dict[str, Any] = {
        "name": page_id,
        "displayName": str(section.get("displayName") or page_id),
        "displayOption": _DISPLAY_OPTION.get(
            int(section.get("displayOption") or 1), "FitToPage"
        ),
        "width": float(section.get("width") or 1280),
        "height": float(section.get("height") or 720),
        "filterConfig": {
            "filters": _convert_filters(section.get("filters"), {}),
        },
    }
    interactions = _interactions(config)
    if interactions:
        page["visualInteractions"] = interactions
    visibility = section.get("visibility")
    if isinstance(visibility, (int, float)):
        page["visibility"] = _VISIBILITY.get(int(visibility), "Visible")
        if int(visibility) == 2:
            page["isHidden"] = True
    elif isinstance(visibility, str) and visibility:
        page["visibility"] = visibility
    if section.get("type"):
        page["type"] = section["type"]
    return page


def _report_json(report: Mapping[str, Any]) -> dict[str, Any]:
    config = _as_dict(report.get("config"))
    meta: dict[str, Any] = {
        "filterConfig": {
            "filters": _convert_filters(report.get("filters"), {}),
        },
    }
    theme = config.get("themeCollection")
    if isinstance(theme, dict) and theme:
        meta["themeCollection"] = theme
    for key in ("settings", "objects"):
        value = config.get(key)
        if isinstance(value, dict) and value:
            meta[key] = value
    packages = report.get("resourcePackages")
    if isinstance(packages, list) and packages:
        meta["resourcePackages"] = packages
    return meta


def _active_page(config: Mapping[str, Any], page_ids: list[str]) -> str:
    if not page_ids:
        return ""
    active = config.get("activeSection")
    if isinstance(active, str) and active in page_ids:
        return active
    index = config.get("activeSectionIndex")
    try:
        position = int(index)
    except (TypeError, ValueError):
        position = 0
    if 0 <= position < len(page_ids):
        return page_ids[position]
    return page_ids[0]


def normalize_legacy_report(report: Mapping[str, Any]) -> dict[str, dict[str, Any]]:
    """Ubah ``report.json`` legacy menjadi peta path -> JSON folder PBIR."""
    sections = report.get("sections")
    if not isinstance(sections, list) or not sections:
        raise ExtractionError(
            "The legacy report definition has no sections to extract."
        )
    config = _as_dict(report.get("config"))
    files: dict[str, dict[str, Any]] = {}
    page_ids: list[str] = []

    for page_index, section in enumerate(sections):
        if not isinstance(section, dict):
            continue
        page = _page_json(section, page_index)
        page_id = page["name"]
        page_ids.append(page_id)
        files[f"definition/pages/{page_id}/page.json"] = page

        used: set[str] = set()
        for visual_index, container in enumerate(
            section.get("visualContainers") or []
        ):
            if not isinstance(container, dict):
                continue
            parsed = _visual_json(container, visual_index)
            if parsed is None:
                continue
            visual_id, visual = parsed
            if visual_id in used:
                visual_id = f"{visual_id}_{visual_index}"
                visual["name"] = visual_id
            used.add(visual_id)
            files[
                f"definition/pages/{page_id}/visuals/{visual_id}/visual.json"
            ] = visual

    if not page_ids:
        raise ExtractionError(
            "The legacy report definition has no readable pages."
        )

    files["definition/pages/pages.json"] = {
        "pageOrder": page_ids,
        "activePageName": _active_page(config, page_ids),
    }
    files["definition/report.json"] = _report_json(report)

    bookmarks = config.get("bookmarks")
    if isinstance(bookmarks, list):
        items: list[dict[str, str]] = []
        for index, bookmark in enumerate(bookmarks):
            if not isinstance(bookmark, dict):
                continue
            name = _safe_name(bookmark.get("name"), f"Bookmark{index + 1}")
            data = dict(bookmark)
            data["name"] = name
            files[f"definition/bookmarks/{name}.bookmark.json"] = data
            items.append(
                {
                    "name": name,
                    "displayName": str(
                        bookmark.get("displayName") or name
                    ),
                }
            )
        if items:
            files["definition/bookmarks/bookmarks.json"] = {"items": items}
    return files


def write_legacy_definition(
    report: Mapping[str, Any], target: Path | str
) -> Path:
    """Tulis definisi legacy hasil normalisasi ke ``<target>/definition``."""
    root = Path(target)
    files = normalize_legacy_report(report)
    for relative, data in files.items():
        parts = [
            part
            for part in str(relative).split("/")
            if part and part not in (".", "..")
        ]
        destination = root.joinpath(*parts)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(
            json.dumps(data, ensure_ascii=False, indent=1),
            encoding="utf-8",
        )
    return root / "definition"


def iter_legacy_paths(report: Mapping[str, Any]) -> Iterable[str]:
    """Path relatif yang akan ditulis (dipakai uji)."""
    return normalize_legacy_report(report).keys()
