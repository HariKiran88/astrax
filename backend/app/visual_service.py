from typing import Any

from pydantic import ValidationError

from .scene_planner import VISUAL_CATALOG
from .schemas import SceneGraph


def _reference_assets() -> list[dict[str, Any]]:
    references = VISUAL_CATALOG.get("references", [])
    return [dict(item) for item in references]


def reference_catalog() -> dict[str, Any]:
    return {
        "version": VISUAL_CATALOG.get("version", "0.1.0"),
        "policy": "Bundled permissive references only. Remote URLs are never fetched.",
        "references": _reference_assets(),
    }


def reference_ids() -> set[str]:
    return {str(item["id"]) for item in _reference_assets()}


def resolve_reference(*tags: str) -> dict[str, Any] | None:
    requested = {tag.lower().strip() for tag in tags if tag.strip()}
    if not requested:
        return None
    matches = []
    for item in _reference_assets():
        available = {str(tag).lower() for tag in item.get("tags", [])}
        score = len(requested & available)
        if score:
            matches.append((score, item))
    return dict(max(matches, key=lambda entry: entry[0])[1]) if matches else None


def validate_scene_graph(value: SceneGraph | dict[str, Any]) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []
    try:
        scene = value if isinstance(value, SceneGraph) else SceneGraph.model_validate(value)
    except ValidationError as exc:
        return {
            "valid": False,
            "errors": [f"{'.'.join(map(str, item['loc']))}: {item['msg']}" for item in exc.errors()],
            "warnings": [],
        }

    layer_ids: set[str] = set()
    for layer in scene.layers:
        if layer.id in layer_ids:
            errors.append(f"Duplicate layer id '{layer.id}'.")
        layer_ids.add(layer.id)
        if layer.type == "reference" and not layer.reference:
            errors.append(f"Reference layer '{layer.id}' must declare a reference id.")
        if layer.reference and layer.reference not in reference_ids():
            errors.append(f"Unknown or unsafe reference '{layer.reference}' on layer '{layer.id}'.")
        if layer.opacity == 0 and layer.visible:
            warnings.append(f"Layer '{layer.id}' is visible with zero opacity.")

    for reference_id in scene.references:
        if reference_id not in reference_ids():
            errors.append(f"Unknown or unsafe reference '{reference_id}'.")

    for track in scene.timeline.tracks:
        if track.layerId not in layer_ids:
            errors.append(f"Timeline track '{track.id}' targets unknown layer '{track.layerId}'.")
        end = track.end if track.end is not None else scene.timeline.duration
        if track.start >= end:
            errors.append(f"Timeline track '{track.id}' must end after it starts.")
        if end > scene.timeline.duration:
            errors.append(f"Timeline track '{track.id}' exceeds the scene duration.")

    return {
        "valid": not errors,
        "errors": errors,
        "warnings": warnings,
    }
