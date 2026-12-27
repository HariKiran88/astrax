import json
import re

from .paths import SHARED

CATALOG_PATH = SHARED / "visual-library.json"
VISUAL_CATALOG = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
_SCENE_GRAPH_ASSETS = frozenset({"painted-sky", "docklands-photo", "harbor", "monument", "vehicle", "cockpit"})
_SCENE_GRAPH_LAYER_TYPES = frozenset({"reference", "background", "environment", "subject", "foreground", "paint"})
SCENE_PLAN_SYSTEM_PROMPT = (
    "You are Astrax's animation scene planner. Plan one animation for the exact user's idea. "
    "Return exactly one JSON object with title, duration, camera, mood, primarySubject, assets, "
    "layers, beats, prompt, and sceneGraph. Do not write code or explanations.\n"
    "The scene must preserve every named subject, action, setting, and requested style. Do not replace "
    "unrecognized ideas with a monument, vehicle, or other default. Use catalog assets only when they "
    "actually match. For any other subject, include a sceneGraph layer with type='paint', asset=null, "
    "and options containing a specific description plus requires_custom_rendering=true. The animation "
    "generator will draw that custom layer. References must use bundled catalog IDs only.\n"
    "Use a duration from 4 to 20 seconds and 3-5 ordered beats with start, end, and a concrete visual "
    "description. The sceneGraph must contain layers, timeline duration/loop/tracks, and references. "
    "Each timeline track must target an existing layer and stay within the duration. Keep the plan "
    "visually specific, with clear foreground/background depth and motion that matches the prompt."
)
_MOTION_PATTERNS = (
    ("walking", r"\bwalk(?:s|ing)?\b"),
    ("running", r"\brun(?:s|ning)?\b"),
    ("flying", r"\b(?:fly|flies|flying)\b"),
    ("swimming", r"\bswim(?:s|ming)?\b"),
    ("jumping", r"\bjump(?:s|ing)?\b"),
    ("driving", r"\bdriv(?:e|es|ing)\b"),
    ("riding", r"\brid(?:e|es|ing)\b"),
    ("dancing", r"\bdanc(?:e|es|ing)\b"),
    ("moving", r"\b(?:animate(?:d|s)?|animation|moving|motion)\b"),
)


def _resolve_reference(*tags: str) -> dict | None:
    requested = {tag.lower().strip() for tag in tags if tag.strip()}
    matches = []
    for item in VISUAL_CATALOG.get("references", []):
        score = len(requested & {str(tag).lower() for tag in item.get("tags", [])})
        if score:
            matches.append((score, item))
    return max(matches, key=lambda entry: entry[0])[1] if matches else None


def _motion_action(prompt: str) -> str | None:
    for action, pattern in _MOTION_PATTERNS:
        if re.search(pattern, prompt):
            return action
    return None


def visual_catalog() -> dict:
    return VISUAL_CATALOG


def scene_plan_task(prompt: str) -> str:
    return f"Plan this animation without changing its idea:\n{prompt.strip()}"


def normalize_ai_scene_plan(raw: str, prompt: str) -> dict:
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE)
    start = text.find("{")
    if start < 0:
        raise ValueError("The planner did not return a JSON object.")
    try:
        plan, _ = json.JSONDecoder().raw_decode(text[start:])
    except json.JSONDecodeError as exc:
        raise ValueError(f"The planner returned malformed JSON: {exc.msg}.") from exc
    if not isinstance(plan, dict):
        raise ValueError("The planner response must be a JSON object.")

    for field in ("title", "camera", "mood", "primarySubject"):
        if not isinstance(plan.get(field), str) or not plan[field].strip():
            raise ValueError(f"The planner response is missing '{field}'.")
    try:
        duration = round(float(plan["duration"]), 2)
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("The planner response needs a numeric duration.") from exc
    if not 0 < duration < float("inf"):
        raise ValueError("The planned duration must be a positive number of seconds.")

    if not isinstance(plan.get("assets"), list) or not all(isinstance(asset, str) for asset in plan["assets"]):
        raise ValueError("The planner response needs an assets list of strings.")
    if not isinstance(plan.get("layers"), list) or not plan["layers"]:
        raise ValueError("The planner response needs at least one visual layer.")
    beats = plan.get("beats")
    if not isinstance(beats, list) or not beats:
        raise ValueError("The planner response needs at least one visual beat.")
    for beat in beats:
        if not isinstance(beat, dict) or not isinstance(beat.get("description"), str):
            raise ValueError("Each planned beat needs a visual description.")
        try:
            beat_start = float(beat["start"])
            beat_end = float(beat["end"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("Each planned beat needs numeric start and end times.") from exc
        if beat_start < 0 or beat_start >= beat_end or beat_end > duration:
            raise ValueError("Planned beats must have valid times within the scene duration.")

    scene_graph = plan.get("sceneGraph")
    if not isinstance(scene_graph, dict) or not isinstance(scene_graph.get("timeline"), dict):
        raise ValueError("The planner response needs a sceneGraph with a timeline.")
    graph_layers = scene_graph.get("layers")
    if not isinstance(graph_layers, list) or not graph_layers:
        raise ValueError("The sceneGraph needs at least one renderable layer.")
    reference_ids = {item["id"] for item in VISUAL_CATALOG.get("references", [])}
    for layer in graph_layers:
        if not isinstance(layer, dict) or layer.get("type") not in _SCENE_GRAPH_LAYER_TYPES:
            raise ValueError("The sceneGraph contains an unsupported layer type.")
        asset = layer.get("asset")
        if asset and asset not in _SCENE_GRAPH_ASSETS and asset not in reference_ids and layer["type"] != "paint":
            raise ValueError(f"The sceneGraph uses an unsupported renderer asset: {asset}.")
        if layer["type"] == "paint" and not asset:
            options = layer.get("options")
            if not isinstance(options, dict) or not options.get("requires_custom_rendering") or not options.get("description"):
                raise ValueError("Custom paint layers need a description and requires_custom_rendering=true.")
    scene_graph["timeline"]["duration"] = duration
    from .visual_service import validate_scene_graph

    validation = validate_scene_graph(scene_graph)
    if not validation["valid"]:
        raise ValueError("The planned scene graph is invalid: " + "; ".join(validation["errors"]))

    plan["duration"] = duration
    plan["prompt"] = prompt
    plan["sceneGraph"] = scene_graph
    return plan


def plan_scene(prompt: str) -> dict:
    normalized = prompt.lower()
    motion_action = _motion_action(normalized)
    duration = 12 if motion_action else 8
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
    if subject_reference:
        subject_type = subject_reference["id"]
    elif monument:
        subject_type = "monument"
    elif vehicle:
        subject_type = "vehicle"
    else:
        subject_type = None
    assets.append(subject_type or "custom-subject")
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
            "description": (
                f"Show the subject {motion_action} clearly in the composition."
                if motion_action
                else f"Bring {primary} clearly into the composition using {camera} movement."
            ),
        },
        {
            "id": "reveal",
            "start": round(duration * 0.65, 2),
            "end": duration,
            "description": (
                f"Resolve the {motion_action} beat and reveal the subject against its setting."
                if motion_action
                else "Pass the focal subject and reveal foreground and background depth."
            ),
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
    if subject_reference:
        subject_layer_type = "reference"
        subject_options = {"width": 150, "height": 220, "x": -75, "y": -70, "tint": "#263238", "opacity": 255}
    elif subject_type:
        subject_layer_type = "subject"
        subject_options = {}
    else:
        subject_layer_type = "custom_subject"
        subject_options = {"description": prompt.strip()[:300], "requires_custom_rendering": True}
    layers.append(
        {
            "id": "subject",
            "type": subject_layer_type,
            "asset": subject_type or "custom-subject",
            "reference": subject_reference["id"] if subject_reference else None,
            "depth": 2,
            "options": subject_options,
        }
    )
    if cockpit:
        layers.append({"id": "foreground", "type": "foreground", "asset": "cockpit", "depth": 3})
    scene_layers = []
    for layer in layers:
        is_reference = bool(layer.get("reference") or layer["asset"] == "docklands-photo")
        is_custom_subject = layer["id"] == "subject" and not subject_type
        scene_layers.append(
            {
                "id": layer["id"],
                "type": "reference" if is_reference else "paint" if is_custom_subject else layer["type"],
                "asset": None if is_reference or is_custom_subject else layer["asset"],
                "reference": layer.get("reference") or ("docklands-photo" if layer["asset"] == "docklands-photo" else None),
                "depth": layer["depth"],
                "visible": True,
                "opacity": 1,
                "transform": {"x": 0, "y": 0, "scale": 1, "rotation": 0},
                "options": layer.get("options", {}),
            }
        )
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
