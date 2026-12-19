"""Scene-description pipeline: models write a JSON scene, a fixed engine renders it."""

import json
import os
import re
from contextvars import ContextVar
from pathlib import Path
from urllib.parse import quote

from .paths import SHARED

_ENGINE = (SHARED / "scene-engine.js").read_text(encoding="utf-8")

SCENE_MODE: ContextVar[bool] = ContextVar("studio_scene_mode", default=False)

GENERATORS = {
    "mountains", "hills", "forest", "city", "waves", "clouds", "stars",
    "rocks", "grass", "ground", "fog", "glow",
}
TEMPLATES = {
    "humanoid", "quadruped", "bird", "fish", "car", "tree", "house", "sun",
    "moon", "temple", "deity", "boat", "whale", "shivling", "label", "campfire", "lamp", "tent", "lighthouse", "bench", "creature", "kaiju",
}
SHAPES = {"rect", "ellipse", "circle", "poly", "path", "line", "text", "emoji"}
GENERATORS.add("image")
_MAX_ITEMS = 70
_IMAGE_STYLE = "painterly digital illustration, rich atmospheric lighting, no people, no text, wide cinematic background"
_SPEC_MARKER = "const SCENE_SPEC = "

_DEMO = {
    "title": "Pilgrim at dawn",
    "duration": 8,
    "sky": {"top": "#2f4f86", "mid": "#c98f9c", "bottom": "#f6b777"},
    "camera": {"zoom": [[0, 1], [4, 1.08], [8, 1]]},
    "scene": [
        {"gen": "stars", "n": 50, "y": 200},
        {"gen": "glow", "x": 700, "y": 250, "r": 260, "color": "#ffd9a0", "alpha": 0.6},
        {"type": "sun", "x": 700, "y": 250, "r": 58, "color": "#fff0c0"},
        {"gen": "mountains", "y": 400, "amp": 190, "color": "#9a8fc0", "color2": "#e0b0a8", "snow": True, "scroll": 0, "seed": 3},
        {"gen": "clouds", "y": 130, "n": 5, "alpha": 0.55, "color": "#ffe6d0", "scroll": 1, "seed": 4},
        {"gen": "mountains", "y": 470, "amp": 120, "color": "#6f6b95", "color2": "#8a7a9a", "scroll": 1, "seed": 8},
        {"gen": "fog", "y": 360, "h": 170, "color": "#f6d6b0", "alpha": 0.4},
        {"gen": "forest", "y": 520, "h": 180, "n": 16, "color": "#2f6048", "scroll": 2, "seed": 7},
        {"type": "temple", "x": 760, "y": 545, "scale": 1.0},
        {"type": "shivling", "x": 600, "y": 560, "scale": 1.3},
        {"gen": "ground", "y": 525, "color": "#4b3a2a", "color2": "#251b13"},
        {"gen": "grass", "y": 528, "n": 60, "h": 18, "color": "#3a6b3a", "scroll": 3, "seed": 4},
        {"type": "bird", "x": {"lin": [-80, 1040]}, "y": {"base": 150, "amp": 18, "cycles": 3}, "scale": 1.1, "color": "#ffffff"},
        {"type": "humanoid", "style": "pilgrim", "carry": "bag", "y": 560, "scale": 1.5, "from": -60, "fade": True,
         "beats": [{"t": 0, "do": "walk", "x": 470}, {"t": 4, "do": "kneel"}, {"t": 6, "do": "pray"}]},
        {"type": "label", "text": "Har Har Mahadev", "x": 480, "y": 80, "size": 34, "color": "#ffe9b0",
         "alpha": [[0, 0], [4, 0], [5, 1], [7, 1], [7.8, 0]]},
        {"gen": "forest", "y": 700, "h": 420, "n": 4, "color": "#0f2419", "scroll": 4, "seed": 11, "style": "round"},
    ],
    "particles": [{"type": "fireflies", "count": 24, "color": "#ffe9a0", "size": 2.5}],
    "overlay": {"vignette": 0.4, "grain": 0.05},
}

SCENE_SYSTEM = (
    "You are an expert animation art director. Output ONLY one JSON object (no markdown, no comments, "
    "no code) describing a seamless looping 2D animation on a 960x640 canvas (origin top-left, y down). "
    "A fixed engine renders it, so only use the features below.\n"
    'TOP LEVEL: {"title","duration":8,"sky":{"top","mid","bottom"},"camera":{"zoom":TRACK,"x":TRACK,"y":TRACK},'
    '"scene":[...],"particles":[...],"overlay":{"vignette":0.4,"grain":0.05,"tint":{"color","alpha"}}}\n'
    '"scene" is drawn in order, first = farthest back. Items are:\n'
    'A) BACKGROUND GENERATOR {"gen":NAME,"color","color2","y","amp","h","n","seed","scroll":INTEGER}\n'
    " mountains(y=baseline,amp=height,snow:true) | hills(y,amp) | forest(y=ground,h=tree height,n,style:pine|round) | "
    "city(y,amp,lit) | waves(y=water top,n=rows,amp,cycles,line) | clouds(y,n,alpha) | stars(n,y=max y) | "
    "rocks(y,n,amp=size) | grass(y,n,h) | ground(y=top,color,color2) | fog(y,h,color,alpha) | "
    "glow(x,y,r,color,alpha: soft light halo, x/y/r may be tracks).\n"
    " scroll = integer number of screen widths the layer slides left per loop. 0 = static. Far layers 0-1, middle 2, "
    "near 3-4 gives parallax. Use scroll when the camera follows a moving subject.\n"
    'B) NODE {"shape":"rect|ellipse|circle|poly|path|line","x","y","rot","sx","sy","alpha","w","h","r","pts":[[x,y],...],'
    '"fill","stroke","lw","ax","ay","glow","children":[...]}. Children inherit the parent transform; rot is degrees, '
    "clockwise positive, pivoting at the node origin. Use ay:0 so a limb hangs from its joint. poly/path/line points are "
    "relative to the node. Build ANY custom object from these.\n"
    'C) TEMPLATE {"type":...} all take x,y,scale,flip,rot,alpha:\n'
    ' humanoid: y = feet position, scale 1.3-1.6, gait run|walk|idle|wave, cycles (integer), style '
    "pilgrim|monk|runner|child|warrior|explorer|elder|villager, carry staff|torch|lantern|bag, optional skin/shirt/pants/hair/shoes. "
    "STORY BEATS (use for ANY person/action; never hand-write override or x for people): "
    '"beats":[{"t":0,"do":"walk","x":480},{"t":4,"do":"kneel"},{"t":6.2,"do":"stand"}], optional "from":-60 (start x; with '
    '"fade":true the person fades in/out so the loop is clean). Each beat starts at second t and lasts until the next beat. '
    'Verbs: stand, walk, run (move to beat\'s "x" with real leg swing), pray, bow, kneel, sit, wave, point, jump, dance, cheer, '
    "fall, lift. Compose any story from beats: arrive, act, react, leave. Put `x` of the last move 60-120 px beside its target. "
    "Several people = several humanoid items with different style/beats/timing. "
    "override:{hip,head,armF,armB,foreF,foreB,legF,legB,shinF,shinB:{rot:TRACK,y:TRACK}} only for rare custom poses "
    "when there are no beats. Facing right: forward swing = negative rot.\n"
    " shivling(x,y,scale: stone linga on a base with flowers, wreath, glowing diya) - ALWAYS use it for Shiva worship scenes, "
    "centered in front of the temple. label(text,x,y,size,color,alpha:TRACK) = on-screen caption/name; fade it in "
    "with alpha keyframes; use it for any names, mantras or titles the user mentions. "
    " creature(color,color2,belly,flap=wing beats per loop,breath:fire|ice|none,breathFrom,breathTo in seconds): a winged "
    "long-necked flying monster with flapping wings, whipping tail and a jaw that opens to spit a flame from the mouth. Use it "
    "for dragons, wyverns, phoenix-like beasts; fly it with x/y tracks (slow drift across sky, gentle y waves), scale 1.2-2. "
    "NEVER use quadruped for fantasy creatures.\n"
    " kaiju(color,color2,belly,glow,roarFrom,roarTo in seconds,breath:atomic|none): upright bipedal giant monster (Godzilla, "
    "dinosaur-like titan) with glowing dorsal plates, thick tail, small arms; origin = between its feet, ~300px tall at scale 1 "
    "(scale 1.2-2). It roars: head tilts back, jaw opens, plates glow. To make it RISE FROM WATER animate y keyframes from far "
    "below (e.g. 700) up to the ground line, and draw a waves/fog item AFTER the kaiju so the water hides its lower body.\n"
    " For a creature use exactly one template. NEVER add an emoji or second figure of the same subject.\n"
    " campfire | lamp(color) | tent(color) | lighthouse | bench = extra props.\n"
    " quadruped: kind dog|horse|croc, color, color2, gait walk|run|idle, override:{jaw,tail,head} (jaw rot positive opens).\n"
    " bird(color,cycles) | fish | car(color,spin) | tree(color,trunk) | house(color,roof) | sun(r,color) | moon(r) | "
    "temple(color,flag) | deity (meditating figure with aura) | boat(color,sail) | whale(color).\n"
    'TRACKS for x,y,rot,sx,sy,alpha,r: number | keyframes [[sec,value],...] (smooth, loops to first key) | '
    '{"base":0,"amp":30,"cycles":4,"phase":0,"from":2,"to":5} (cycles integer unless from/to) | {"lin":[a,b]} | '
    '{"spin":n} | {"sum":[track,track]}.\n'
    'PARTICLES: [{"type":"snow|rain|embers|bubbles|fireflies","count":60,"color","size":3,"speed":1}]\n'
    "UNIVERSAL TOOLS (use these for ANYTHING not covered by a template - never draw complex things from rect/circle):\n"
    ' 1) AI BACKDROP: {"gen":"image","prompt":"<vivid 15-30 word description of the environment, mood, light and time of day>",'
    '"seed":3} as the FIRST scene item. A real painted background is generated for it, with slow camera drift. Describe the '
    "place only (no people/animals in the prompt). Then add foreground items on top: fog, glow, particles, label.\n"
    ' 2) EMOJI ACTORS: {"shape":"emoji","text":"ðŸ„","size":90,"x":TRACK,"y":TRACK,"rot":TRACK,"sx":TRACK,"flip":true} draws any '
    "object, animal or vehicle (ðŸš‚ðŸ„ðŸâš½ðŸš€ðŸ¦ŒðŸ˜ðŸ›¶ðŸŽº). Animate with tracks: travel (x keyframes), bob (y oscillator), tilt (rot), "
    "squash (sx/sy). Size 60-140. Use it for every subject that has no template, and combine several for a crowd.\n"
    "People always use humanoid templates with beats; other subjects use templates or emoji actors.\n"
    "ART DIRECTION RULES: build atmospheric depth - far layers lighter, bluer and desaturated, near layers darker and more "
    "saturated; add fog/glow between layers; a believable light source (sun/moon/lamp glow) whose color tints the sky and "
    "the haze; a harmonious 5-7 color palette matched to the mood and time of day. Use at least 5 background layers, "
    "never an empty sky (stars/clouds/mountains/sun), and a foreground silhouette layer drawn last. Main subjects are at "
    "least 20% of canvas height, ground line near y 520-560, high contrast against the background. Tell a story with "
    "distinct timed beats between 0 and 8 seconds using keyframes (not only constant looping); give subjects secondary "
    "motion (bobbing, swaying, drifting clouds, flickering lights). Use camera zoom/pan keyframes for cinematic feel. "
    "The loop must be seamless (end state = start state, or subjects leave the frame). Keep the JSON compact.\n"
    "EXAMPLE: " + json.dumps(_DEMO, separators=(",", ":"))
)


def scene_mode_enabled() -> bool:
    return os.getenv("STUDIO_RENDER_MODE", "scene").strip().lower() != "code"


def scene_task(prompt: str, current_code: str | None, feedback: str | None) -> str:
    spec = extract_spec(current_code) if current_code else None
    if spec is not None:
        return (
            "Current animation JSON:\n"
            + json.dumps(spec, separators=(",", ":"))
            + f"\n\nOriginal idea: {prompt}\nApply this change and return the FULL updated JSON only: {feedback}"
        )
    suffix = f"\nRequested change: {feedback}" if feedback else ""
    return f"Create this animation as a JSON scene:\n{prompt}{suffix}"


def extract_spec(code: str | None) -> dict | None:
    if not code or _SPEC_MARKER not in code:
        return None
    start = code.index(_SPEC_MARKER) + len(_SPEC_MARKER)
    try:
        spec, _ = json.JSONDecoder().raw_decode(code[start:])
    except json.JSONDecodeError:
        return None
    return spec if isinstance(spec, dict) else None


def _parse_json(raw: str) -> dict:
    text = re.sub(r"```(?:json)?", "", raw).strip()
    start = text.find("{")
    if start < 0:
        raise ValueError("The model did not return a JSON scene.")
    try:
        spec, _ = json.JSONDecoder().raw_decode(text[start:])
    except json.JSONDecodeError as exc:
        raise ValueError(f"The scene JSON is malformed or truncated: {exc.msg}") from exc
    if not isinstance(spec, dict):
        raise ValueError("The scene JSON root must be an object.")
    return spec


def _number(value, default: float, low: float, high: float) -> float:
    try:
        return min(high, max(low, float(value)))
    except (TypeError, ValueError):
        return default


def sanitize_spec(spec: dict) -> dict:
    scene = spec.get("scene")
    if not isinstance(scene, list):
        raise ValueError('The scene JSON needs a "scene" array.')
    items = []
    for item in scene[:_MAX_ITEMS]:
        if not isinstance(item, dict):
            continue
        if "gen" in item:
            if item["gen"] not in GENERATORS:
                continue
            if item["gen"] == "image":
                prompt = str(item.get("prompt") or "").strip()[:300]
                if not prompt:
                    continue
                seed = int(_number(item.get("seed"), 7, 0, 99999))
                item = {"gen": "image", "prompt": prompt, "zoom": item.get("zoom"), "drift": item.get("drift"),
                        "url": "https://image.pollinations.ai/prompt/" + quote(prompt + ", " + _IMAGE_STYLE)
                        + f"?width=1280&height=720&seed={seed}&nologo=true&model=flux"}
            item["scroll"] = int(_number(item.get("scroll"), 0, -6, 6))
        elif "type" in item:
            if item["type"] not in TEMPLATES:
                continue
        elif item.get("shape") not in SHAPES:
            continue
        items.append(item)

    sky = spec.get("sky") if isinstance(spec.get("sky"), dict) else {}
    sky.setdefault("top", "#223355")
    sky.setdefault("bottom", "#8899aa")
    generators = [item for item in items if "gen" in item]
    subjects = [item for item in items if "gen" not in item]
    if not subjects:
        raise ValueError("The scene has no subject; add at least one character, object or template.")

    # Quality floor: guarantee depth layers and a ground even when a weak model omits them.
    names = {item["gen"] for item in generators}
    if "image" in names:
        # A painted backdrop already provides terrain; opaque procedural layers would cover it.
        items = [i for i in items if i.get("gen") not in {"mountains", "hills", "forest", "city", "ground", "waves"}]
        generators = [i for i in items if "gen" in i]
        names = {i["gen"] for i in generators}
    floor = []
    if "image" not in names and (len(generators) < 3 or "mountains" not in names and "hills" not in names and "city" not in names and "waves" not in names):
        floor.append({"gen": "mountains", "y": 400, "amp": 170, "color": sky["bottom"], "color2": sky["top"], "scroll": 0, "seed": 3})
        floor.append({"gen": "hills", "y": 470, "amp": 50, "color": "#4f6a5a", "scroll": 1, "seed": 5})
    if not names & {"ground", "waves", "image"}:
        floor.append({"gen": "ground", "y": 525, "color": "#4b3a2a", "color2": "#251b13"})
    items = floor + items

    particles = [p for p in spec.get("particles", []) if isinstance(p, dict)][:4]
    overlay = spec.get("overlay") if isinstance(spec.get("overlay"), dict) else {}
    overlay.setdefault("vignette", 0.35)
    overlay.setdefault("grain", 0.04)
    clean = {
        "title": str(spec.get("title") or "")[:80],
        "duration": _number(spec.get("duration"), 8, 2, 12),
        "sky": sky,
        "scene": items,
        "particles": particles,
        "overlay": overlay,
    }
    if isinstance(spec.get("camera"), dict):
        clean["camera"] = spec["camera"]
    return clean


def build_sketch(raw: str) -> tuple[str, str]:
    """Return (title, p5 sketch source) for a raw model response."""
    spec = sanitize_spec(_parse_json(raw))
    payload = json.dumps(spec, separators=(",", ":")).replace("</", "<\\/")
    seconds = round(spec["duration"], 2)
    code = f"const STUDIO_LOOP_SECONDS = {seconds};\n{_SPEC_MARKER}{payload};\n\n{_ENGINE}"
    return spec["title"], code
