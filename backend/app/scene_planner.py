import json
import re

from .paths import SHARED

CATALOG_PATH = SHARED / "visual-library.json"
VISUAL_CATALOG = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))


def _resolve_reference(*tags: str) -> dict | None:
    requested = {tag.lower().strip() for tag in tags if tag.strip()}
    matches = []
    for item in VISUAL_CATALOG.get("references", []):
        score = len(requested & {str(tag).lower() for tag in item.get("tags", [])})
        if score:
            matches.append((score, item))
    return max(matches, key=lambda entry: entry[0])[1] if matches else None


def visual_catalog() -> dict:
    return VISUAL_CATALOG


def plan_scene(prompt: str) -> dict:
    normalized = prompt.lower()
    duration = 12 if re.search(r"\b(animate|animated|animation|moving|motion|walk|walking|fly|flying)\b", normalized) else 8
    cockpit = bool(re.search(r"\b(cockpit|first[\s-]?person|jet|aircraft|plane)\b", normalized))
    harbor = bool(re.search(r"\b(harbor|statue of liberty|liberty|ocean|sea|water|coast)\b", normalized))
    monument = bool(re.search(r"\b(statue|monument|landmark|tower|temple)\b", normalized))
    vehicle = bool(re.search(r"\b(jet|plane|aircraft|car|ship|vehicle)\b", normalized))
    bundled_photo = bool(re.search(r"\b(docklands|photo|photograph|street|urban|cityscape)\b", normalized))
    explicit_references = [
        item["id"]
        for item in VISUAL_CATALOG.get("references", [])
        if item["id"].lower() in normalized.replace(" ", "-")
    ]
    ground_tags = (
        ("ground", "sand", "desert")
        if re.search(r"\b(desert|pyramid|giza|dune|sand)\b", normalized)
        else ()
    )
    ground_reference = _resolve_reference(*ground_tags)
    subject_text = normalized.replace("first-person", "").replace("first person", "")
    person_request = bool(
        re.search(r"\b(man|boy|girl|woman|person|people|photographer|human|character|walking)\b", subject_text)
    )
    explicit_subject_reference = next(
        (
            item
            for item in VISUAL_CATALOG.get("references", [])
            if item["id"] in explicit_references
            and "subject" in item.get("tags", [])
        ),
        None,
    )
    explicit_ground_reference = next(
        (
            item
            for item in VISUAL_CATALOG.get("references", [])
            if item["id"] in explicit_references
            and "ground" in item.get("tags", [])
        ),
        None,
    )
    ground_reference = explicit_ground_reference or ground_reference
    subject_reference = explicit_subject_reference or (
        _resolve_reference("subject", "person", "human", "walking", "character")
        if person_request
        else None
    )
    if subject_reference and "walking-person" not in explicit_references:
        explicit_references.append(subject_reference["id"])

    assets = []
    if bundled_photo:
        assets.append("docklands-photo")
    elif harbor:
        assets.extend(["painted-sky", "harbor"])
    else:
        assets.append("painted-sky")
    subject_type = (
        subject_reference["id"]
        if subject_reference
        else "monument"
        if monument
        else "vehicle"
        if vehicle
        else "monument"
    )
    assets.append(subject_type)
    if cockpit:
        assets.append("cockpit")

    primary = (
        "Statue of Liberty"
        if "statue of liberty" in normalized or "liberty" in normalized
        else "Requested vehicle"
        if vehicle
        else "Requested focal subject"
    )
    camera = "flyover" if cockpit or "flying" in normalized else "static"
    beats = [
        {
            "id": "establish",
            "start": 0,
            "end": round(duration * 0.3, 2),
            "description": "Establish the environment and horizon before the subject enters.",
        },
        {
            "id": "approach",
            "start": round(duration * 0.3, 2),
            "end": round(duration * 0.65, 2),
            "description": f"Bring {primary} clearly into the composition using {camera} movement.",
        },
        {
            "id": "reveal",
            "start": round(duration * 0.65, 2),
            "end": duration,
            "description": "Pass the focal subject and reveal foreground and background depth.",
        },
    ]
    background_asset = "docklands-photo" if bundled_photo else "painted-sky"
    layers = [{"id": "sky", "type": "background", "asset": background_asset, "depth": 0}]
    if not bundled_photo:
        layers.append({
            "id": "environment",
            "type": "environment",
            "asset": "harbor" if harbor else "painted-sky",
            "depth": 1,
        })
    if ground_reference and not bundled_photo:
        layers.append({
            "id": "ground",
            "type": "reference",
            "asset": None,
            "reference": ground_reference["id"],
            "depth": 1,
            "options": {"x": -480, "y": 80, "width": 960, "height": 240, "opacity": 230},
        })
    layers.append(
        {
            "id": "subject",
            "type": "reference" if subject_reference else "subject",
            "asset": None if subject_reference else subject_type,
            "reference": subject_reference["id"] if subject_reference else None,
            "depth": 2,
            "options": (
                {"width": 150, "height": 220, "x": -75, "y": -70, "tint": "#263238", "opacity": 255}
                if subject_reference
                else {}
            ),
        }
    )
    if cockpit:
        layers.append({"id": "foreground", "type": "foreground", "asset": "cockpit", "depth": 3})
    scene_layers = [
        {
            "id": layer["id"],
            "type": (
                "reference"
                if layer.get("reference") or layer["asset"] == "docklands-photo"
                else layer["type"]
            ),
            "asset": (
                None
                if layer.get("reference") or layer["asset"] == "docklands-photo"
                else layer["asset"]
            ),
            "reference": (
                layer.get("reference")
                or ("docklands-photo" if layer["asset"] == "docklands-photo" else None)
            ),
            "depth": layer["depth"],
            "visible": True,
            "opacity": 1,
            "transform": {"x": 0, "y": 0, "scale": 1, "rotation": 0},
            "options": layer.get("options", {}),
        }
        for layer in layers
    ]
    scene_tracks = []
    for layer in layers:
        track = {
            "id": f"{layer['id']}-motion",
            "layerId": layer["id"],
            "start": 0,
            "end": duration,
            "easing": "smoothstep",
            "from": {"opacity": 0.0 if layer["id"] == "subject" else 1.0},
            "to": {"opacity": 1.0},
        }
        if layer["id"] == "subject" and subject_reference and "walking" in subject_reference.get("tags", []):
            track["from"] = {
                "opacity": 1.0,
                "transform": {"x": -360, "y": 0, "scale": 1},
            }
            track["to"] = {
                "opacity": 1.0,
                "transform": {"x": 360, "y": 0, "scale": 1},
            }
        scene_tracks.append(track)
    scene_graph = {
        "id": re.sub(r"[^a-z0-9]+", "-", primary.lower()).strip("-")[:80] or "scene",
        "title": " ".join(prompt.strip().split()[:8]).title() or "New Scene",
        "width": 960,
        "height": 640,
        "layers": scene_layers,
        "timeline": {"duration": duration, "loop": True, "tracks": scene_tracks},
        "references": sorted({
            layer["reference"]
            for layer in scene_layers
            if layer["reference"]
        }),
    }
    return {
        "title": " ".join(prompt.strip().split()[:8]).title() or "New Scene",
        "duration": duration,
        "camera": camera,
        "mood": "cinematic" if cockpit else "painterly",
        "primarySubject": primary,
        "assets": assets,
        "layers": layers,
        "beats": beats,
        "prompt": prompt,
        "sceneGraph": scene_graph,
    }
