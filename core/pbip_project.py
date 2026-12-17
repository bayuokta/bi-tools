"""Rakit project PBIP dari definisi report dan semantic model hasil backup.

Modul ini mengadaptasi jalur PBIP-only dari compile-powerbi (MIT): pairing
report-model, penulisan project thin/thick/model-only, stub report untuk
model-only, dan validasi struktur PBIP. Tidak ada kompilasi PBIX; input berupa
definisi Fabric yang sudah diunduh sehingga tidak ada I/O jaringan di sini.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import Any, Callable, Iterable

from .errors import ExtractionError
from .legacy_report import decode_legacy_report, write_legacy_definition

Log = Callable[[str], None]

DEFAULT_BASE_THEME = "CY25SU11"
PBIP_SCHEMA = (
    "https://developer.microsoft.com/json-schemas/fabric/pbip/"
    "pbipProperties/1.0.0/schema.json"
)
_PBIR_SCHEMA = (
    "https://developer.microsoft.com/json-schemas/fabric/item/report/"
    "definitionProperties/2.0.0/schema.json"
)
_VERSION_SCHEMA = (
    "https://developer.microsoft.com/json-schemas/fabric/item/report/"
    "definition/versionMetadata/1.0.0/schema.json"
)
_REPORT_SCHEMA = (
    "https://developer.microsoft.com/json-schemas/fabric/item/report/"
    "definition/report/3.5.0/schema.json"
)
_PAGES_SCHEMA = (
    "https://developer.microsoft.com/json-schemas/fabric/item/report/"
    "definition/pagesMetadata/1.1.0/schema.json"
)
_PAGE_SCHEMA = (
    "https://developer.microsoft.com/json-schemas/fabric/item/report/"
    "definition/page/2.1.0/schema.json"
)
_PLATFORM_SCHEMA = (
    "https://developer.microsoft.com/json-schemas/fabric/gitIntegration/"
    "platformProperties/2.0.0/schema.json"
)
_THEME_VERSIONS = {
    "CY24SU10": {"visual": "1.8.97", "report": "2.0.97", "page": "1.3.97"},
}
_DEFAULT_THEME_VERSIONS = {
    "visual": "2.4.0",
    "report": "3.0.0",
    "page": "2.3.0",
}
_INVALID_PATH_CHARS = '<>:"/\\|?*'
_CONTROL_CHARS = re.compile(r"[\x00-\x1f]")
_SEMANTIC_MODEL_ID_RE = re.compile(
    r"semanticmodelid\s*=\s*([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12})",
    re.IGNORECASE,
)


def _silent(message: str) -> None:
    """Log default: tidak menampilkan apa pun."""


@dataclass(frozen=True)
class PbipInput:
    """Satu definisi hasil download Fabric untuk dirakit menjadi PBIP."""

    kind: str
    item_id: str
    name: str
    definition: Any
    dataset_id: str = ""


@dataclass
class PbipProject:
    """Hasil perakitan satu project PBIP."""

    slug: str
    variant: str
    report_id: str = ""
    report_name: str = ""
    model_id: str = ""
    model_name: str = ""
    status: str = "ok"
    root: str = ""
    pbip: str = ""
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    def payload(self) -> dict[str, Any]:
        return {
            "slug": self.slug,
            "variant": self.variant,
            "status": self.status,
            "report_id": self.report_id,
            "report_name": self.report_name,
            "model_id": self.model_id,
            "model_name": self.model_name,
            "root": self.root,
            "pbip": self.pbip,
            "warnings": list(self.warnings),
            "errors": list(self.errors),
        }


def normalize_name(value: str) -> str:
    """Normalisasi nama tampilan untuk fallback pairing."""
    text = str(value or "").casefold().replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def slugify(value: str, *, limit: int = 60) -> str:
    """Buat nama folder/file aman Windows tanpa memotong makna berlebihan."""
    text = _CONTROL_CHARS.sub("_", str(value or ""))
    text = "".join("_" if char in _INVALID_PATH_CHARS else char for char in text)
    text = re.sub(r"\s+", " ", text).strip(" .")
    text = text[:limit].rstrip(" .")
    return text or "item"


def _id_key(value: str | None) -> str | None:
    if not value:
        return None
    return str(value).casefold().replace("-", "")


def _unique_slug(base: str, used: set[str]) -> str:
    slug = slugify(base)
    candidate = slug
    index = 2
    while candidate.casefold() in used:
        candidate = f"{slug} ({index})"
        index += 1
    used.add(candidate.casefold())
    return candidate


def _parts(definition: Any) -> tuple[Any, ...]:
    return tuple(getattr(definition, "parts", ()) or ())


def _part_path(part: Any) -> str:
    return str(getattr(part, "path", "") or "").replace("\\", "/").strip()


def _part_payload(part: Any) -> bytes:
    payload = getattr(part, "payload", b"")
    if isinstance(payload, str):
        return payload.encode("utf-8")
    if isinstance(payload, (bytes, bytearray, memoryview)):
        return bytes(payload)
    return bytes(payload or b"")


def _read_json(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8-sig"))
    except OSError as exc:
        raise ExtractionError(f"Cannot read JSON file {path.name}: {exc}") from exc
    except ValueError as exc:
        raise ExtractionError(f"Invalid JSON in {path.name}: {exc}") from exc
    if not isinstance(value, dict):
        raise ExtractionError(f"{path.name} is not a JSON object.")
    return value


def _write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(value, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


def _safe_target(destination: Path, member_name: str) -> Path:
    relative = PurePosixPath(str(member_name or "").replace("\\", "/"))
    if (
        relative.is_absolute()
        or ".." in relative.parts
        or not relative.parts
        or any(part in ("", ".") for part in relative.parts)
    ):
        raise ExtractionError(f"Unsafe definition path: {member_name!r}.")
    root = destination.resolve()
    target = destination.joinpath(*relative.parts).resolve()
    try:
        target.relative_to(root)
    except ValueError as exc:
        raise ExtractionError(
            f"Definition path escapes its folder: {member_name!r}."
        ) from exc
    return target


def _write_parts(definition: Any, root: Path) -> None:
    for part in _parts(definition):
        relative = _part_path(part)
        if not relative:
            continue
        target = _safe_target(root, relative)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(_part_payload(part))


def _find_part(definition: Any, wanted: str) -> Any | None:
    for part in _parts(definition):
        if _part_path(part) == wanted:
            return part
    return None


def _report_model_id(definition: Any) -> str:
    """Baca semanticmodelid dari definition.pbir report bila ada."""
    part = _find_part(definition, "definition.pbir")
    if part is None:
        return ""
    try:
        data = json.loads(_part_payload(part).decode("utf-8-sig"))
    except (UnicodeDecodeError, ValueError):
        return ""
    if not isinstance(data, dict):
        return ""
    reference = data.get("datasetReference") or {}
    connection = (reference.get("byConnection") or {}).get("connectionString")
    if not isinstance(connection, str):
        return ""
    match = _SEMANTIC_MODEL_ID_RE.search(connection)
    return match.group(1).lower() if match else ""


def _write_platform(
    root: Path, kind: str, display_name: str, logical_id: str
) -> None:
    path = root / ".platform"
    if path.is_file():
        return
    _write_json(
        path,
        {
            "$schema": _PLATFORM_SCHEMA,
            "metadata": {
                "type": "SemanticModel" if kind == "model" else "Report",
                "displayName": display_name,
            },
            "config": {
                "version": "2.0",
                "logicalId": logical_id or "00000000-0000-0000-0000-000000000000",
            },
        },
    )


def _theme_collection(theme: str) -> dict[str, Any]:
    versions = _THEME_VERSIONS.get(theme, _DEFAULT_THEME_VERSIONS)
    return {
        "baseTheme": {
            "name": theme,
            "reportVersionAtImport": dict(versions),
            "type": "SharedResources",
        }
    }


def _page_id(report_name: str) -> str:
    return hashlib.sha1(f"{report_name}:page".encode("utf-8")).hexdigest()[:20]


def _create_stub_report(
    report_dir: Path,
    report_name: str,
    model_path: str,
    *,
    theme: str = DEFAULT_BASE_THEME,
) -> Path:
    """Buat report PBIR satu halaman untuk project model-only."""
    definition = report_dir / "definition"
    page_id = _page_id(report_name)
    _write_json(
        report_dir / "definition.pbir",
        {
            "$schema": _PBIR_SCHEMA,
            "version": "4.0",
            "datasetReference": {"byPath": {"path": model_path}},
        },
    )
    _write_json(definition / "version.json", {"$schema": _VERSION_SCHEMA, "version": "2.0.0"})
    _write_json(
        definition / "report.json",
        {
            "$schema": _REPORT_SCHEMA,
            "themeCollection": _theme_collection(theme),
            "filterConfig": {"filters": []},
            "settings": {
                "useStylableVisualContainerHeader": True,
                "defaultDrillFilterOtherVisuals": True,
            },
        },
    )
    _write_json(
        definition / "pages" / "pages.json",
        {
            "$schema": _PAGES_SCHEMA,
            "pageOrder": [page_id],
            "activePageName": page_id,
        },
    )
    _write_json(
        definition / "pages" / page_id / "page.json",
        {
            "$schema": _PAGE_SCHEMA,
            "name": page_id,
            "displayName": "Page 1",
            "displayOption": "FitToPage",
            "height": 720,
            "width": 1280,
        },
    )
    _write_platform(report_dir, "report", report_name, "")
    return report_dir


def _dataset_reference_kind(pbir_path: Path) -> str | None:
    pbir = _read_json(pbir_path)
    reference = pbir.get("datasetReference")
    if not isinstance(reference, dict):
        return None
    for key in ("byConnection", "byPath", "byIdentifier"):
        if key in reference:
            return key
    return None


def _set_dataset_reference_by_path(pbir_path: Path, model_relative_path: str) -> None:
    if pbir_path.is_file():
        pbir = _read_json(pbir_path)
    else:
        pbir = {"$schema": _PBIR_SCHEMA, "version": "4.0"}
    pbir["datasetReference"] = {"byPath": {"path": model_relative_path}}
    _write_json(pbir_path, pbir)


def _write_pbip(pbip_path: Path, report_folder_name: str) -> None:
    _write_json(
        pbip_path,
        {
            "$schema": PBIP_SCHEMA,
            "version": "1.0",
            "artifacts": [{"report": {"path": report_folder_name}}],
            "settings": {"enableAutoRecovery": True},
        },
    )


def _write_report_dir(report_dir: Path, item: PbipInput, variant: str) -> None:
    paths = {_part_path(part) for part in _parts(item.definition)}
    is_legacy = "report.json" in paths and not any(
        path.startswith("definition/") for path in paths
    )
    if is_legacy:
        legacy_part = _find_part(item.definition, "report.json")
        if legacy_part is None:  # pragma: no cover - paths sudah memastikan ada
            raise ExtractionError(f"Report '{item.name}' has no report.json.")
        report_data = decode_legacy_report(_part_payload(legacy_part))
        for part in _parts(item.definition):
            relative = _part_path(part)
            if relative == "report.json" or relative.startswith("definition/"):
                continue
            target = _safe_target(report_dir, relative)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(_part_payload(part))
        write_legacy_definition(report_data, report_dir)
        version_path = report_dir / "definition" / "version.json"
        if not version_path.is_file():
            _write_json(version_path, {"$schema": _VERSION_SCHEMA, "version": "2.0.0"})
        pbir_path = report_dir / "definition.pbir"
        if not pbir_path.is_file():
            _write_json(pbir_path, {"$schema": _PBIR_SCHEMA, "version": "4.0"})
    else:
        _write_parts(item.definition, report_dir)

    _write_platform(report_dir, "report", item.name, item.item_id)
    pbir_path = report_dir / "definition.pbir"
    if variant == "thin":
        if not pbir_path.is_file():
            raise ExtractionError(
                f"Report '{item.name}' has no definition.pbir for a thin PBIP."
            )
        if _dataset_reference_kind(pbir_path) != "byConnection":
            if is_legacy:
                raise ExtractionError(
                    f"Legacy report '{item.name}' has no live connection in "
                    "definition.pbir; select its semantic model to build a thick PBIP."
                )
            raise ExtractionError(
                f"Thin report '{item.name}' must use datasetReference.byConnection."
            )
    else:
        _set_dataset_reference_by_path(pbir_path, "../Model.SemanticModel")


def _write_model_dir(model_dir: Path, item: PbipInput) -> None:
    _write_parts(item.definition, model_dir)
    if not (model_dir / "definition.pbism").is_file():
        _write_json(
            model_dir / "definition.pbism",
            {"version": "4.0", "settings": {}},
        )
    _write_platform(model_dir, "model", item.name, item.item_id)


def _validate_project(
    root: Path,
    slug: str,
    variant: str,
    report_dir: Path,
    model_dir: Path | None,
    pbip_path: Path,
) -> tuple[list[str], list[str]]:
    """Validasi struktur project PBIP yang baru dirakit."""
    errors: list[str] = []
    warnings: list[str] = []
    if not pbip_path.is_file():
        errors.append(f"{slug}: missing {pbip_path.name}")
    else:
        try:
            pbip = _read_json(pbip_path)
        except ExtractionError as exc:
            errors.append(f"{slug}: invalid .pbip: {exc}")
        else:
            artifacts = pbip.get("artifacts") or []
            report_path = None
            if artifacts and isinstance(artifacts[0], dict):
                report_path = (artifacts[0].get("report") or {}).get("path")
            if report_path != report_dir.name:
                errors.append(
                    f"{slug}: .pbip report path {report_path!r} does not match "
                    f"{report_dir.name!r}"
                )

    pbir = report_dir / "definition.pbir"
    if not pbir.is_file():
        errors.append(f"{slug}: missing Report/definition.pbir")
    else:
        try:
            kind = _dataset_reference_kind(pbir)
        except ExtractionError as exc:
            errors.append(f"{slug}: invalid definition.pbir: {exc}")
            kind = None
        if variant == "thin":
            if kind != "byConnection":
                errors.append(
                    f"{slug}: thin report must use datasetReference.byConnection"
                )
        else:
            if kind != "byPath":
                errors.append(
                    f"{slug}: {variant} report must use datasetReference.byPath"
                )
            elif model_dir is None:
                errors.append(f"{slug}: model folder is missing")
            else:
                try:
                    path = _read_json(pbir)["datasetReference"]["byPath"]["path"]
                except (KeyError, TypeError, ExtractionError):
                    path = None
                if not isinstance(path, str) or not path:
                    errors.append(f"{slug}: empty byPath reference")
                elif (report_dir / path).resolve() != model_dir.resolve():
                    errors.append(
                        f"{slug}: byPath {path!r} does not resolve to {model_dir}"
                    )

    required = (
        report_dir / "definition" / "version.json",
        report_dir / "definition" / "report.json",
        report_dir / "definition" / "pages" / "pages.json",
    )
    for path in required:
        if not path.is_file():
            errors.append(f"{slug}: missing {path.relative_to(root).as_posix()}")
    pages_file = report_dir / "definition" / "pages" / "pages.json"
    if pages_file.is_file():
        try:
            pages = _read_json(pages_file)
        except ExtractionError as exc:
            errors.append(f"{slug}: invalid pages.json: {exc}")
        else:
            order = pages.get("pageOrder") or []
            if not isinstance(order, list) or not order:
                errors.append(f"{slug}: report has no pages")
            else:
                for page_id in order:
                    page = (
                        report_dir
                        / "definition"
                        / "pages"
                        / str(page_id)
                        / "page.json"
                    )
                    if not page.is_file():
                        errors.append(
                            f"{slug}: missing page definition for {page_id}"
                        )
                if pages.get("activePageName") not in order:
                    warnings.append(
                        f"{slug}: activePageName is not part of pageOrder"
                    )

    if variant in {"thick", "model-only"}:
        if model_dir is None:
            errors.append(f"{slug}: missing semantic model folder")
        else:
            for relative in ("definition/model.tmdl", "definition/database.tmdl"):
                if not (model_dir / relative).is_file():
                    errors.append(f"{slug}: missing model file {relative}")
    if variant == "thin" and model_dir is not None:
        warnings.append(f"{slug}: thin project unexpectedly contains a model")
    return errors, warnings


def _pair_inputs(
    inputs: Iterable[PbipInput],
) -> list[tuple[PbipInput | None, PbipInput | None, str, str, list[str]]]:
    reports = sorted(
        (item for item in inputs if item.kind == "report"),
        key=lambda item: item.name.casefold(),
    )
    models = sorted(
        (item for item in inputs if item.kind == "model"),
        key=lambda item: item.name.casefold(),
    )
    model_by_id: dict[str, PbipInput] = {}
    model_by_name: dict[str, list[PbipInput]] = defaultdict(list)
    for model in models:
        key = _id_key(model.item_id)
        if key:
            model_by_id[key[:8]] = model
            model_by_id[key] = model
        model_by_name[normalize_name(model.name)].append(model)

    used_models: set[int] = set()
    used_slugs: set[str] = set()
    pairs: list[tuple[PbipInput | None, PbipInput | None, str, str, list[str]]] = []
    for report in reports:
        model: PbipInput | None = None
        warnings: list[str] = []
        report_key = _id_key(report.dataset_id or _report_model_id(report.definition))
        if report_key:
            model = model_by_id.get(report_key[:8]) or model_by_id.get(report_key)
            if model is None:
                warnings.append(
                    f"Report '{report.name}': semantic model id {report_key} was "
                    "not selected; building a thin PBIP."
                )
        if model is None:
            candidates = model_by_name.get(normalize_name(report.name), [])
            if len(candidates) == 1:
                model = candidates[0]
                warnings.append(
                    f"Report '{report.name}': paired with model '{model.name}' "
                    "by display name."
                )
            elif len(candidates) > 1:
                names = ", ".join(candidate.name for candidate in candidates)
                warnings.append(
                    f"Report '{report.name}': ambiguous display-name match "
                    f"({names}); building a thin PBIP."
                )
        if model is not None:
            if normalize_name(model.name) != normalize_name(report.name):
                warnings.append(
                    f"Report '{report.name}': paired with model '{model.name}' "
                    "whose display name differs."
                )
            used_models.add(id(model))
            variant = "thick"
        else:
            variant = "thin"
        pairs.append(
            (report, model, variant, _unique_slug(report.name, used_slugs), warnings)
        )
    for model in models:
        if id(model) in used_models:
            continue
        pairs.append(
            (
                None,
                model,
                "model-only",
                _unique_slug(model.name, used_slugs),
                [],
            )
        )
    pairs.sort(key=lambda item: item[3].casefold())
    return pairs


def build_pbip_projects(
    inputs: Iterable[PbipInput],
    out_dir: Path | str,
    *,
    theme: str = DEFAULT_BASE_THEME,
    log: Log = _silent,
    cancel: Any | None = None,
) -> list[PbipProject]:
    """Rakit semua project PBIP untuk definisi report/model yang diberikan."""
    output_root = Path(out_dir).expanduser().resolve()
    pairs = _pair_inputs(list(inputs or []))
    results: list[PbipProject] = []
    total = len(pairs)
    for index, (report, model, variant, slug, warnings) in enumerate(
        pairs, start=1
    ):
        result = PbipProject(
            slug=slug,
            variant=variant,
            report_id=report.item_id if report is not None else "",
            report_name=report.name if report is not None else "",
            model_id=model.item_id if model is not None else "",
            model_name=model.name if model is not None else "",
            warnings=list(warnings),
        )
        if cancel is not None and cancel.is_set():
            result.status = "skipped"
            result.errors.append("Cancelled.")
            results.append(result)
            continue
        log(f"PBIP [{index}/{total}] {variant}: {slug}")
        root = output_root / slug
        try:
            if root.exists():
                shutil.rmtree(root)
            root.mkdir(parents=True)
            report_dir = root / "Report.Report"
            model_dir = root / "Model.SemanticModel"
            pbip_path = root / f"{slug}.pbip"
            if variant == "model-only":
                if model is None:  # pragma: no cover - dijaga pairing
                    raise ExtractionError(f"{slug}: model-only needs a semantic model.")
                _create_stub_report(
                    report_dir,
                    slug,
                    "../Model.SemanticModel",
                    theme=theme,
                )
                active_model_dir: Path | None = model_dir
            elif variant == "thick":
                if report is None or model is None:  # pragma: no cover
                    raise ExtractionError(f"{slug}: thick needs report and model.")
                _write_report_dir(report_dir, report, variant)
                active_model_dir = model_dir
            else:
                if report is None:  # pragma: no cover
                    raise ExtractionError(f"{slug}: thin needs a report.")
                _write_report_dir(report_dir, report, variant)
                active_model_dir = None
            if model is not None:
                _write_model_dir(model_dir, model)
            _write_pbip(pbip_path, report_dir.name)
            errors, version_warnings = _validate_project(
                root,
                slug,
                variant,
                report_dir,
                active_model_dir,
                pbip_path,
            )
            result.warnings.extend(version_warnings)
            if errors:
                shutil.rmtree(root, ignore_errors=True)
                result.status = "failed"
                result.errors.extend(errors)
                log(f"PBIP failed: {slug}: {'; '.join(errors)}")
            else:
                result.status = "ok"
                result.root = str(root.resolve())
                result.pbip = str(pbip_path.resolve())
                log(f"PBIP ready: {slug} ({variant})")
        except Exception as exc:  # noqa: BLE001 - kegagalan satu project terisolasi
            shutil.rmtree(root, ignore_errors=True)
            result.status = "failed"
            result.errors.append(str(exc))
            log(f"PBIP failed: {slug}: {exc}")
        results.append(result)
    return results
