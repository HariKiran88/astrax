"""Story-to-film helpers: scene splitting, Claude hand-off prompts, and the story-mode switch."""

import json
import math
import re
from contextvars import ContextVar

from .paths import SHARED

HUMAN_RIG_PROMPT = (SHARED / "human-rig-prompt.txt").read_text(encoding="utf-8")

STORY_MODE: ContextVar[bool] = ContextVar("studio_story_mode", default=False)
NARRATION_TRANSLATION_MODE: ContextVar[bool] = ContextVar("studio_narration_translation_mode", default=False)

STORY_SYSTEM = (
    "You are a film editor. Split the user's storyline into consecutive animated scenes: as many as the story needs, "
    "with no maximum. Output ONLY one JSON object: "
    '{"title":"short title","scenes":[{"title":"scene name","summary":"one or two sentences of exactly what happens '
    'and what is on screen (setting, characters, action, mood, time of day)","duration":8,'
    '"dialogue":[{"t":1.0,"duration":2.0,"text":"subtitle line"}],"transition":"fade|dissolve|cut"}]}. '
    "duration is usually 5-12 seconds, longer when the narration or the request needs it. dialogue is the complete narration and spoken script for the scene, not occasional "
    "captions: explain the setting, visible action, character emotion, important transitions and story meaning in "
    "natural sequential lines with t = the second each line appears. Cover the entire scene from beginning to end "
    "with as many lines as needed; use [] only when a scene genuinely has nothing to narrate. Keep the story order and continuity of "
    "characters and look. Pacing for a voice narrator: each line is at most 14 words (one spoken sentence), spoken at about 2.5 words "
    "per second, and lines are spaced so one finishes before the next t (t of next line >= t + words/2.5 + 0.4). "
    "Choose duration so all the narration fits with about 1 second spare. No markdown."
)

_TRANSITIONS = {"fade", "dissolve", "cut"}

_GLTF = "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models"
_THREE = "https://threejs.org/examples/models/gltf"
MODEL_CATALOG = {
    "fox": ("a fox (walks/runs)", f"{_GLTF}/Fox/glTF-Binary/Fox.glb"),
    "horse": ("a galloping horse", f"{_THREE}/Horse.glb"),
    "flamingo": ("a flying flamingo, bird flapping", f"{_THREE}/Flamingo.glb"),
    "parrot": ("a flying parrot, bird flapping", f"{_THREE}/Parrot.glb"),
    "stork": ("a flying stork, large bird", f"{_THREE}/Stork.glb"),
    "soldier": ("a soldier/warrior walking or running", f"{_THREE}/Soldier.glb"),
    "robot": ("an expressive cartoon robot", f"{_THREE}/RobotExpressive/RobotExpressive.glb"),
    "walker": ("a person walking (generic man)", f"{_GLTF}/CesiumMan/glTF-Binary/CesiumMan.glb"),
    "dragon": ("a static dragon statue (no motion)", f"{_GLTF}/DragonAttenuation/glTF-Binary/DragonAttenuation.glb"),
}
_CATALOG_TEXT = "; ".join(f"{key} = {desc}" for key, (desc, _) in MODEL_CATALOG.items())

STORY_SYSTEM += (
    ' Also add to each scene: "direction": 1-2 sentences of staging (camera move, framing, lighting, key beats); '
    '"search": 0-2 short Sketchfab search terms for 3D models that would genuinely help (e.g. "dragon", "knight"), else []; '
    '"model": one id from this free catalog only if the scene is mainly about that subject up close, else null '
    f"(most scenes null): {_CATALOG_TEXT}."
)

NARRATION_TRANSLATION_SYSTEM = (
    "You are a professional cinematic narrator and translator. Translate an array of English narration lines "
    "into the requested Indian language. Preserve names, facts, order, intent, emotion, and line count. "
    "Write natural spoken storytelling language, not accented English and not word-for-word glossary language. "
    "Return ONLY a valid JSON array of strings. Do not wrap it in markdown."
)


def story_task(story: str) -> str:
    return f"Storyline:\n{story.strip()}"


def narration_translation_task(prompt: str) -> str:
    return prompt.strip()


def _scene(raw: dict, index: int) -> dict:
    duration = raw.get("duration")
    try:
        duration = float(duration)
    except (TypeError, ValueError):
        duration = 8.0
    if not math.isfinite(duration) or duration <= 0:
        duration = 8.0
    duration = max(1.0, duration)
    dialogue = []
    for line in raw.get("dialogue") or []:
        if isinstance(line, dict) and str(line.get("text") or "").strip():
            try:
                at = min(duration - 0.5, max(0.0, float(line.get("t", 0))))
            except (TypeError, ValueError):
                at = 0.0
            dialogue.append({"t": round(at, 2), "text": str(line["text"]).strip()})
        elif isinstance(line, str) and line.strip():
            dialogue.append({"t": 0.0, "text": line.strip()})
    transition = str(raw.get("transition") or "fade").lower()
    model_id = str(raw.get("model") or "").lower()
    search = [str(s).strip()[:60] for s in (raw.get("search") or []) if str(s).strip()][:2]
    return {
        "direction": str(raw.get("direction") or ""),
        "search": search,
        "model": ({"id": model_id, "label": MODEL_CATALOG[model_id][0], "url": MODEL_CATALOG[model_id][1]}
                  if model_id in MODEL_CATALOG else None),
        "title": str(raw.get("title") or f"Scene {index + 1}")[:80],
        "summary": str(raw.get("summary") or ""),
        "duration": round(duration, 1),
        "dialogue": sorted(dialogue, key=lambda item: item["t"]),
        "transition": transition if transition in _TRANSITIONS else "fade",
    }


def normalize_story(raw: str) -> dict:
    text = re.sub(r"```(?:json)?", "", raw).strip()
    start = text.find("{")
    if start < 0:
        raise ValueError("No JSON story returned.")
    data, _ = json.JSONDecoder().raw_decode(text[start:])
    scenes = [_scene(item, i) for i, item in enumerate(data.get("scenes") or []) if isinstance(item, dict)]
    if not scenes:
        raise ValueError("The story has no scenes.")
    return {"title": str(data.get("title") or "Untitled film")[:80], "scenes": scenes}


def fallback_story(story: str) -> dict:
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", story.strip()) if p.strip()]
    if len(paragraphs) >= 3:
        groups = [[p] for p in paragraphs]
    else:
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", story.strip()) if s.strip()]
        groups = [sentences[i : i + 2] for i in range(0, len(sentences), 2)] or [[story.strip() or "A scene"]]
    return {
        "title": "Untitled film",
        "scenes": [
            _scene({"title": f"Scene {i + 1}", "summary": " ".join(group), "duration": 8,
                    "dialogue": [{"t": 0.8, "text": group[0][:120]}]}, i)
            for i, group in enumerate(groups)
        ],
    }


def claude_prompt(film_title: str, scene: dict, index: int, total: int) -> str:
    return (
        f'You are an expert 2D animator. Write ONE complete p5.js sketch for scene {index + 1} of {total} of the film "{film_title}".\n\n'
        f"SCENE: {scene['title']}\n{scene['summary']}\n"
        + (f"DIRECTION: {scene['direction']}\n" if scene.get("direction") else "")
        + "\n{{ASSETS}}\n\n"
        "TECHNICAL RULES (my app plays this exactly):\n"
        "- p5.js global mode with function setup() and function draw(). No imports, no external files or images.\n"
        "- createCanvas(960, 640) (2D renderer). Do not call noLoop().\n"
        "- Runtime is p5.js 2.4.0. Use p5 2.x syntax only: curves take ONE point per call, e.g. "
        "bezierVertex(x1,y1); bezierVertex(x2,y2); bezierVertex(x3,y3) (never the 6-argument 1.x form), "
        "and quadraticVertex(cx,cy); quadraticVertex(x,y). Do not use preload(), loadImage/loadModel, "
        "or other removed 1.x APIs. Keep the same art quality and detail; this only changes call syntax.\n"
        f"- First line: const STUDIO_LOOP_SECONDS = {scene['duration']};\n"
        f"- Drive all animation from t = (millis() / 1000) % STUDIO_LOOP_SECONDS so it plays for {scene['duration']} seconds and loops cleanly.\n"
        "- Do NOT draw subtitles, captions or titles (the app adds them).\n"
        "- The first rendered frame must be visibly composed and never blank, uniform, or black. Do not fade up from black or defer drawing until a timer.\n"
        "- Create major randomized layouts once in setup() with deterministic seeds; never randomize major geometry or character positions in draw().\n"
        "- Studio-quality 2D look: layered painted backgrounds with atmospheric depth, lighting and glow, characters built "
        "from many detailed shapes (not simple blobs), secondary motion, camera movement, particles, clear story beats over time.\n"
        "- Keep the same character designs and color palette across all scenes of this film.\n"
        "- Put key colors and timings in named constants at the top so they are easy to edit.\n\n"
        f"{HUMAN_RIG_PROMPT}\n"
        "REPLY FORMAT (legacy single-scene mode; the full-film UI may instead request one complete Astrax project JSON):\n"
        "A) Default: only the p5.js code in a single javascript code block.\n"
        "B) If a 3D asset from the library above is the best way to show this scene, reply ONLY with JSON: "
        '{"asset":"<asset id>","clip":"<clip name or empty>","camera":"orbit|fly|static","notes":"why and how it is staged"}.\n'
        "C) If the library has no suitable asset but a downloadable Sketchfab model would clearly help, reply ONLY with JSON: "
        '{"search":["1-3 specific Sketchfab search terms"]} and I will download and verify them, then ask again.'
    )


def with_prompts(story: dict) -> dict:
    total = len(story["scenes"])
    for index, scene in enumerate(story["scenes"]):
        scene["claudePrompt"] = claude_prompt(story["title"], scene, index, total)
    return story
