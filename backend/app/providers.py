import json
import os
import re
import socket
import time
from contextvars import ContextVar
import urllib.error
import urllib.request
from pathlib import Path

from .demo import demo_result
from .scene_engine import SCENE_MODE, SCENE_SYSTEM, build_sketch, extract_spec, scene_mode_enabled, scene_task
from .paths import SHARED, TEMPLATES
from .scene_planner import SCENE_PLAN_SYSTEM_PROMPT, normalize_ai_scene_plan, scene_plan_task
from .schemas import ProviderError, SketchResult
from .story import (
    NARRATION_TRANSLATION_MODE,
    NARRATION_TRANSLATION_SYSTEM,
    STORY_MODE,
    STORY_SYSTEM,
    HUMAN_RIG_PROMPT,
    narration_translation_task,
    normalize_story,
    story_task,
)


_CONTEXT_PATH = SHARED / "api-context.md"
_API_CONTEXT = _CONTEXT_PATH.read_text(encoding="utf-8")
_QUALITY_BASELINE_PATH = SHARED / "cinematic-baseline.json"
_QUALITY_BASELINE = json.loads(_QUALITY_BASELINE_PATH.read_text(encoding="utf-8"))
_CINEMATIC_TEMPLATE_PATH = TEMPLATES / "forest-river-action.js"
_CINEMATIC_TEMPLATE = _CINEMATIC_TEMPLATE_PATH.read_text(encoding="utf-8")
SCENE_PLAN_MODE: ContextVar[bool] = ContextVar("studio_scene_plan_mode", default=False)


def _max_output_tokens() -> int:
    return 3000 if SCENE_PLAN_MODE.get() else 9000


class CinematicQualityError(ProviderError):
    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code
PROVIDER_TIMEOUT_SECONDS = 35
FREE_GEMINI_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-flash-latest",
    "gemini-flash-lite-latest",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite",
    "gemini-3.1-flash-lite-preview",
)
GROQ_CODE_MODELS = (
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
    "qwen/qwen3.8-27b",
    "allam-2-7b",
)
ANTHROPIC_MODELS = (
    "claude-sonnet-5-5",
    "claude-haiku-5-5",
    "claude-opus-5-5",
    "claude-sonnet-5",
    "claude-opus-5",
    "claude-sonnet-4-6",
    "claude-opus-4-6",
)
_SYSTEM_PROMPT = (
    "You are a careful generative-art coding assistant. First silently identify the requested "
    "primary subjects, time sequence, motion, and required foreground/background layers; then "
    "generate code that visibly satisfies each one. Never substitute a generic or remembered scene "
    "(for example a sunset) when the user requested different subjects. The requested subjects and "
    "viewpoint are mandatory. Avoid accidental oversized polygon outlines "
    "by disabling unused stroke/fill state before each layer. Return ONLY raw JavaScript. "
    "Do not wrap the response in JSON, code fences, Markdown, explanations, or a title object. "
    "The code must run as global-mode p5.js 2.x JavaScript and use "
    "p5.brush's global brush object. It must include setup() and draw(). Never use modules, "
    "imports, network requests, DOM access, or direct image loading. Safe bundled catalog "
    "references are allowed only through visual.reference or a generalized scene graph. For simple "
    "scenes keep the result concise. For complex narrative animation, detail and structure matter "
    "more than brevity. Before finishing, verify that named subjects are recognizable, high-contrast, "
    "large enough to see, and drawn in the correct final layer. Always return the complete program, "
    "including every closing bracket and brace.\n\n"
    "For complex narrative animation, your minimum acceptable quality is the saved cinematic "
    "baseline: explicit pose/keyframe tables, at least four story phases, deterministic timing, "
    "separate background/midground/subject/effects/foreground layers, foreground occlusion, "
    "parallax, interpolation helpers, and enough code to fully direct the scene. A short sketch, "
    "single generic subject symbol, or purely procedural movement is not acceptable.\n\n"
    f"{_API_CONTEXT}\n\n{HUMAN_RIG_PROMPT}"
)


def _system_prompt() -> str:
    if NARRATION_TRANSLATION_MODE.get():
        return NARRATION_TRANSLATION_SYSTEM
    if SCENE_PLAN_MODE.get():
        return SCENE_PLAN_SYSTEM_PROMPT
    if STORY_MODE.get():
        return STORY_SYSTEM
    return SCENE_SYSTEM if SCENE_MODE.get() else _SYSTEM_PROMPT


def _task(prompt: str, current_code: str | None, feedback: str | None) -> str:
    if NARRATION_TRANSLATION_MODE.get():
        return narration_translation_task(prompt)
    if SCENE_PLAN_MODE.get():
        return scene_plan_task(prompt)
    if STORY_MODE.get():
        return story_task(prompt)
    if SCENE_MODE.get():
        return scene_task(prompt, current_code, feedback)
    if current_code:
        return (
            "REFINE, DO NOT REGENERATE FROM SCRATCH. Preserve every existing visual decision "
            "unless the requested change conflicts with it: canvas size, composition, palette, "
            "background, named subjects, geometry, animation phases, and working code. Apply the "
            "smallest complete code change necessary.\n\n"
            f"Current code:\n```javascript\n{current_code}\n```\n\n"
            f"Original idea: {prompt}\nRequested refinement: {feedback}\n"
            "Change only what is required. Do not add decorative alternatives or verbose comments. "
            "Return the entire corrected program, not a patch."
        )
    if _requires_cinematic_quality(prompt):
        return (
            f"Create a complete cinematic p5.js + p5.brush sketch for: {prompt}\n\n"
            "FOLLOW THIS UNIVERSAL CINEMATIC CONTRACT. Do not copy any particular subject or story. "
            "Use pose tables or equivalent keyframes, explicit timed phases, deterministic scene setup, "
            "layered parallax, separate draw helpers, interpolation, foreground occlusion, and complete "
            "subject/environment logic. Change every object, palette, pose, trajectory, camera, and effect "
            "to match the requested story. "
            "Return a complete standalone program, at least 10,000 characters when the scene is "
            "complex, with 10 or more focused helper functions. Do not explain the result.\n\n"
            f"CINEMATIC QUALITY CONTRACT:\n{_cinematic_contract()}\n\n"
            "If the output would be shorter than 10,000 characters, expand it with meaningful scene "
            "construction, keyframe poses, environmental detail, depth layers, and effects—not comments "
            "or whitespace. Engineering references define quality, not any specific environment or subject."
        )
    return f"Create a complete animated or static p5.js + p5.brush sketch for: {prompt}"


def _clean_code(value: str) -> str:
    text = value.strip()
    match = re.fullmatch(r"```(?:javascript|js)?\s*(.*?)```", text, re.DOTALL | re.IGNORECASE)
    if match:
        text = match.group(1).strip()
    return re.sub(
        r"(?im)^\s*```(?:javascript|js)?\s*$|^\s*```\s*$",
        "",
        text,
    ).strip()


def _parse_result(content: str) -> tuple[str, str]:
    title = "Generated sketch"
    raw = _clean_code(content)
    for _ in range(3):
        payload = None
        for match in re.finditer(r"\{", raw):
            try:
                candidate, _ = json.JSONDecoder().raw_decode(raw[match.start() :])
            except json.JSONDecodeError:
                continue
            if isinstance(candidate, dict) and isinstance(candidate.get("code"), str):
                payload = candidate
                break
        if not isinstance(payload, dict) or not isinstance(payload.get("code"), str):
            break
        title = str(payload.get("title") or title)
        raw = _clean_code(payload["code"])
    if "\\n" in raw and "\n" not in raw:
        raw = raw.replace("\\n", "\n").replace("\\t", "\t")
    return title, raw


def _prepare_code(code: str, prompt: str = "") -> str:
    if NARRATION_TRANSLATION_MODE.get():
        text = code.strip()
        if text.startswith("```"):
            text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE)
        parsed = json.loads(text)
        if not isinstance(parsed, list) or not all(isinstance(item, str) and item.strip() for item in parsed):
            raise ValueError("Narration translation must be a non-empty JSON array of strings.")
        return json.dumps(parsed, ensure_ascii=False)
    if SCENE_PLAN_MODE.get():
        return json.dumps(normalize_ai_scene_plan(code, prompt), separators=(",", ":"))
    if STORY_MODE.get():
        return json.dumps(normalize_story(code))
    if SCENE_MODE.get():
        return build_sketch(code)[1]
    repaired = _repair_brush_state(code)
    repaired = _repair_explicit_lifecycle_calls(repaired)
    repaired = _repair_phase_progress_scope(repaired)
    repaired = _repair_shadowed_p5_names(repaired)
    repaired = _ensure_brush_initialized(repaired)
    if _is_animated_prompt(prompt) and "STUDIO_LOOP_SECONDS" not in repaired:
        repaired = "const STUDIO_LOOP_SECONDS = 8;\n\n" + repaired
    if _is_animated_prompt(prompt) and re.search(r"\bnoLoop\s*\(", repaired):
        raise CinematicQualityError(
            "Animated scene called noLoop(); continuous timeline execution is required.",
            repaired,
        )
    _validate_cinematic_quality(repaired, prompt)
    _validate_code(repaired, prompt)
    return repaired


def _repair_explicit_lifecycle_calls(code: str) -> str:
    return re.sub(
        r"\[\s*setup\(\)\s*,\s*draw\(\)\s*\]\s*;?",
        "",
        code,
    )


_P5_NAMES = ("scale", "rotate", "translate", "push", "pop", "color", "lerp", "map", "frameRate")


def _repair_shadowed_p5_names(code: str) -> str:
    for name in _P5_NAMES:
        pattern = re.compile(
            rf"function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*\b{name}\b[^)]*)\)\s*\{{"
        )
        offset = 0
        while match := pattern.search(code, offset):
            brace_start = code.find("{", match.start())
            depth = 1
            index = brace_start + 1
            quote = None
            escaped = False
            while index < len(code) and depth:
                char = code[index]
                if quote:
                    if escaped:
                        escaped = False
                    elif char == "\\":
                        escaped = True
                    elif char == quote:
                        quote = None
                elif char in "\"'`":
                    quote = char
                elif char == "{":
                    depth += 1
                elif char == "}":
                    depth -= 1
                index += 1
            if depth:
                break
            replacement = f"{name}Factor"
            signature = re.sub(
                rf"\b{name}\b",
                replacement,
                match.group(0),
            )
            body = re.sub(
                rf"\b{name}\b",
                replacement,
                code[brace_start + 1:index - 1],
            )
            body = re.sub(
                rf"\b{replacement}\s*\(",
                f"{name}(",
                body,
            )
            code = (
                code[:match.start()]
                + signature
                + body
                + "}"
                + code[index:]
            )
            offset = match.start() + len(signature) + len(body) + 1
    return code


def _requires_cinematic_quality(prompt: str) -> bool:
    source = prompt.lower()
    if "quality mode: cinematic action" in source:
        return True
    action_count = sum(
        bool(re.search(pattern, source))
        for pattern in (
            r"\brun(?:s|ning)?\b",
            r"\bjump(?:s|ing)?\b",
            r"\bfall(?:s|ing)?\b",
            r"\bland(?:s|ing)?\b",
            r"\bthen\b",
            r"\bcross(?:ing)?\b",
            r"\battack(?:ing)?\b",
            r"\bfly(?:ing)?\b",
            r"\bchase\b",
            r"\blaunch(?:es|ing)?\b",
            r"\bcross(?:es|ing)?\b",
            r"\blands?\b",
            r"\btilts?\b",
            r"\bgo(?:es|ing)?\b",
            r"\bvisit(?:s|ing)?\b",
            r"\btak(?:e|es|ing)\b",
            r"\bbless(?:ing|es|ed)?\b",
            r"\bprays?\b",
            r"\bworship(?:s|ping)?\b",
            r"\bapproach(?:es|ing)?\b",
        )
    )
    scene_nouns = len(set(re.findall(
        r"\b(person|man|woman|pilgrim|temple|mountain|deity|god|shiva|river|forest|animal|vehicle|building)\b",
        source,
    )))
    return action_count >= 2 or (action_count >= 1 and scene_nouns >= 3) or bool(
        re.search(r"\b(story|sequence|cinematic|scene beats|storytelling)\b", source)
    )


def _cinematic_contract() -> str:
    quality = _QUALITY_BASELINE.get("qualityContract", {})
    lines = [
        f"{name}: {', '.join(values)}"
        for name, values in quality.items()
    ]
    return "\n".join(lines)


def _validate_cinematic_quality(code: str, prompt: str) -> None:
    if not _requires_cinematic_quality(prompt):
        return
    problems = []
    minimum_length = int(_QUALITY_BASELINE["minimumCodeLength"])
    if len(code) < minimum_length:
        problems.append(f"only {len(code)} characters; cinematic baseline requires {minimum_length}+")
    helper_count = len(re.findall(r"function\s+[A-Za-z_$][\w$]*\s*\(", code))
    minimum_helpers = int(_QUALITY_BASELINE["minimumHelperFunctions"])
    if helper_count < minimum_helpers:
        problems.append(f"only {helper_count} helper functions; requires {minimum_helpers}+")
    branch_phases = len(
        re.findall(
            r"\b(?:if|else if)\s*\([^)]*(?:t|time|progress)[^)]*(?:<|>)",
            code,
            flags=re.IGNORECASE,
        )
    )
    minimum_phases = int(_QUALITY_BASELINE["minimumScenePhases"])
    if branch_phases < minimum_phases:
        problems.append(f"only {branch_phases} timed story branches; requires {minimum_phases}+")
    for required in _QUALITY_BASELINE["requiredPatterns"]:
        if required not in code:
            problems.append(f"missing required scene structure '{required}'")
    visibility_terms = (
        "cameraX",
        "safeFrame",
        "screenX",
        "viewport",
        "constrain",
        "subjectX",
        "focalX",
    )
    if not any(term in code for term in visibility_terms):
        problems.append("missing explicit subject/camera safe-frame tracking")
    if re.search(r"\bnoLoop\s*\(", code):
        problems.append("animated scene disables its own loop")
    if re.search(r"brush\.(?:set|fill)\s*\(\s*\[", code):
        problems.append("p5.brush received color arrays instead of valid color values")
    if len(set(re.findall(r"brush\.(?:rect|circle|polygon)\s*\(", code))) == 0:
        problems.append("scene has no reusable subject/environment drawing primitives")
    duplicate_subject = len(re.findall(
        r"(?i)(?:person|pilgrim|runner).{0,120}brush\.(?:rect|circle)",
        code,
    ))
    if duplicate_subject > 2:
        problems.append("subject appears to be redrawn multiple times without a single pose renderer")
    if problems:
        raise CinematicQualityError(
            "Cinematic quality baseline not met: " + "; ".join(problems),
            code,
        )


def _repair_phase_progress_scope(code: str) -> str:
    if len(re.findall(r"\blet\s+progress\s*=", code)) > 1:
        return re.sub(r"\blet\s+progress\s*=", "var progress =", code)
    return code


def _ensure_brush_initialized(code: str) -> str:
    brush_calls = re.search(
        r"brush\.(?:line|spline|flowLine|polygon|circle|rect|hatch|dot)\s*\(",
        code,
    )
    if not brush_calls:
        return code
    initialized = 'brush.set("HB", "#2d3038", 1);'
    if re.search(rf"function\s+draw\s*\([^)]*\)\s*\{{\s*{re.escape(initialized)}", code):
        return code
    return re.sub(
        r"(function\s+draw\s*\([^)]*\)\s*\{)",
        rf"\1\n  {initialized}",
        code,
        count=1,
    )


def _repair_brush_state(code: str) -> str:
    stroke_active = False
    fill_active = False
    hatch_style_active = False
    output = []
    cursor = 0
    calls = re.compile(
        r"brush\.(set|stroke|noStroke|fill|noFill|hatchStyle|hatch|polygon|circle|rect|spline)\s*\("
    )
    for match in calls.finditer(code):
        method = match.group(1)
        if method in {"polygon", "circle", "rect"} and fill_active and stroke_active:
            output.append(code[cursor:match.start()])
            output.append("brush.noStroke(); ")
            cursor = match.start()
            stroke_active = False
        elif method == "spline" and fill_active:
            output.append(code[cursor:match.start()])
            output.append("brush.noFill(); ")
            cursor = match.start()
            fill_active = False
        elif method == "hatch" and not hatch_style_active:
            output.append(code[cursor:match.start()])
            output.append('brush.hatchStyle("HB", "#2d3038", 1); ')
            cursor = match.start()
            hatch_style_active = True

        if method in {"set", "stroke"}:
            stroke_active = True
        elif method == "noStroke":
            stroke_active = False
        elif method == "fill":
            fill_active = True
        elif method == "noFill":
            fill_active = False
        elif method == "hatchStyle":
            hatch_style_active = True
    output.append(code[cursor:])
    return "".join(output)


def _validate_code(code: str, prompt: str = "") -> None:
    if code.lstrip().startswith("{"):
        raise ValueError("The provider returned a JSON envelope instead of JavaScript.")
    required = ("function setup", "function draw")
    if missing := [item for item in required if item not in code]:
        raise ValueError(f"The generated sketch is incomplete; missing: {', '.join(missing)}")
    if not any(call in code for call in ("brush.", "drawHuman(", "human.draw(", "human.lineup(")):
        raise ValueError("The generated sketch is incomplete; missing: brush. or drawHuman()")
    _validate_balanced_code(code)
    invalid_signatures = (
        (r"brush\.line\(\s*\[", "brush.line must receive x1, y1, x2, y2."),
        (r"brush\.circle\(\s*\[", "brush.circle must receive x, y, radius."),
        (r"brush\.flowLine\(\s*\[", "brush.flowLine must receive numeric x, y, length, angle."),
        (
            r"brush\.(?:noLoop|loop|background|createCanvas|frameRate|redraw)\s*\(",
            "Lifecycle and canvas functions belong to p5, not the brush object.",
        ),
    )
    for pattern, message in invalid_signatures:
        if re.search(pattern, code):
            raise ValueError(message)
    _validate_brush_state(code)
    if _is_animated_prompt(prompt) and "STUDIO_LOOP_SECONDS" not in code:
        raise ValueError("Animated sketches must declare STUDIO_LOOP_SECONDS.")
    if prompt and re.search(
        r"\b(bird|moon|sun|animal|person|vehicle)\b", prompt, re.IGNORECASE
    ):
        _validate_subjects(code)


def _validate_brush_state(code: str) -> None:
    source = re.sub(r"//.*?$|/\*.*?\*/", "", code, flags=re.MULTILINE | re.DOTALL)
    stroke_active = False
    fill_active = False
    for line in source.splitlines():
        stripped = line.strip()
        if "brush.set(" in stripped or "brush.stroke(" in stripped:
            stroke_active = True
        if "brush.noStroke(" in stripped:
            stroke_active = False
        if "brush.fill(" in stripped:
            fill_active = True
        if "brush.noFill(" in stripped:
            fill_active = False
        if fill_active and stroke_active and re.search(
            r"brush\.(?:polygon|circle|rect)\s*\(", stripped
        ):
            raise ValueError(
                "A fill-only shape inherited an active stroke. Call brush.noStroke() immediately "
                "before filled polygons/circles/rectangles."
            )
        if re.search(r"brush\.fill\(", stripped) and re.search(r"brush\.spline\(", stripped):
            raise ValueError("brush.fill() cannot fill brush.spline(); use a polygon or circle.")
        if "brush.spline(" in stripped and fill_active:
            raise ValueError(
                "A spline is stroke-only. Call brush.noFill() after filled shapes before drawing "
                "standalone splines."
            )


def _is_animated_prompt(prompt: str) -> bool:
    return bool(
        re.search(
            r"\b(animate|animation|animated|moving|motion|fly|flying|flight|flowing|"
            r"drift|drifting|transition|later|then|nightfall|sunrise|sunset|wave|sway|flap)\b",
            prompt,
            re.IGNORECASE,
        )
    )


def _validate_subjects(code: str) -> None:
    if any(call in code for call in ("drawHuman(", "human.draw(", "human.lineup(")):
        return
    subject_shapes = len(re.findall(
        r"\b(?:brush\.)?(?:polygon|circle|ellipse|polyN|bPoly|bCirc)\s*\(",
        code,
        re.IGNORECASE,
    ))
    if subject_shapes < 3:
        raise ValueError(
            "The prompt names a primary subject, but the code has too little filled geometry "
            "to make it recognizable."
        )
    if re.search(r"\b(bird|wing|body|head)\b", code, re.IGNORECASE) and not re.search(
        r"\b(?:brush\.)?(?:polygon|circle|ellipse|polyN|bPoly|bCirc)\s*\(",
        code,
        re.IGNORECASE,
    ):
        raise ValueError("A bird-like subject must use filled body/wing/head geometry.")


def _validate_balanced_code(code: str) -> None:
    pairs = {")": "(", "]": "[", "}": "{"}
    stack: list[tuple[str, int]] = []
    quote: str | None = None
    escaped = False
    line_comment = False
    block_comment = False
    index = 0
    while index < len(code):
        char = code[index]
        next_char = code[index + 1] if index + 1 < len(code) else ""
        if line_comment:
            if char == "\n":
                line_comment = False
        elif block_comment:
            if char == "*" and next_char == "/":
                block_comment = False
                index += 1
        elif quote:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == quote:
                quote = None
        elif char == "/" and next_char == "/":
            line_comment = True
            index += 1
        elif char == "/" and next_char == "*":
            block_comment = True
            index += 1
        elif char in "\"'`":
            quote = char
        elif char in "([{":
            stack.append((char, index))
        elif char in ")]}":
            if not stack or stack[-1][0] != pairs[char]:
                raise ValueError(f"JavaScript delimiters are unbalanced near character {index}.")
            stack.pop()
        index += 1
    if quote or block_comment or stack:
        raise ValueError("The provider returned truncated JavaScript with unclosed brackets or strings.")


def _title_from_prompt(prompt: str) -> str:
    source = re.sub(r"[^a-zA-Z0-9 ]+", " ", prompt).strip()
    return " ".join(source.split()[:6]).title() or "Generated Sketch"


class G4FProvider:
    model = os.getenv("G4F_MODEL", "gpt-4o-mini")

    @staticmethod
    def available() -> bool:
        try:
            __import__("g4f")
            return True
        except ImportError:
            return False

    def generate(self, prompt: str, current_code: str | None = None, feedback: str | None = None) -> SketchResult:
        try:
            from g4f.client import Client

            response = Client().chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": _system_prompt()},
                    {"role": "user", "content": _task(prompt, current_code, feedback)},
                ],
            )
            title, code = _parse_result(response.choices[0].message.content)
            code = _prepare_code(code, prompt)
            return SketchResult(
                title=title if title != "Generated sketch" else _title_from_prompt(prompt),
                code=code,
                provider="g4f",
                model=self.model,
            )
        except CinematicQualityError:
            raise
        except Exception as exc:
            raise ProviderError(
                f"AI provider failed: {exc}. The current sketch was preserved; "
                "configure g4f or try again."
            ) from exc


class PollinationsProvider:
    endpoint = os.getenv("POLLINATIONS_ENDPOINT", "https://text.pollinations.ai/openai")
    model = os.getenv("POLLINATIONS_MODEL", "openai-fast")

    def generate(self, prompt: str, current_code: str | None = None, feedback: str | None = None) -> SketchResult:
        last_error: Exception | None = None
        for attempt in range(2):
            messages = [
                {"role": "system", "content": _system_prompt()},
                {"role": "user", "content": _task(prompt, current_code, feedback)},
            ]
            if attempt:
                messages.append(
                    {
                        "role": "user",
                        "content": (
                            "The previous response was malformed. Return ONLY a valid JSON array of translated "
                            "strings with the same item count as the source. No markdown or commentary."
                            if NARRATION_TRANSLATION_MODE.get()
                            else "The previous response was malformed or truncated. Return a shorter, complete "
                            "JavaScript program under 4,500 characters. Preserve the requested scene but "
                            "use fewer repeated details and close every bracket."
                        ),
                    }
                )
            payload = json.dumps(
                {
                    "model": self.model,
                    "messages": messages,
                    "temperature": 0.35 if attempt else 0.7,
                    "max_tokens": 1500 if NARRATION_TRANSLATION_MODE.get() else 6000 if attempt else 9000,
                }
            ).encode("utf-8")
            request = urllib.request.Request(
                self.endpoint,
                data=payload,
                headers={"Content-Type": "application/json", "Accept": "application/json"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(request, timeout=PROVIDER_TIMEOUT_SECONDS) as response:
                    result = json.load(response)
                title, code = _parse_result(result["choices"][0]["message"]["content"])
                code = _prepare_code(code, prompt)
                return SketchResult(
                    title=title if title != "Generated sketch" else _title_from_prompt(prompt),
                    code=code,
                    provider="pollinations",
                    model=self.model,
                )
            except CinematicQualityError:
                raise
            except Exception as exc:
                last_error = exc
                if isinstance(exc, urllib.error.HTTPError) and exc.code in (402, 429):
                    if NARRATION_TRANSLATION_MODE.get() and attempt == 0:
                        time.sleep(46)
                        continue
                    break

        if isinstance(last_error, urllib.error.HTTPError) and last_error.code == 402:
            reason = "The free anonymous AI limit is currently active; try again in about 45 seconds."
        else:
            reason = str(last_error)
        raise ProviderError(
            f"AI provider unavailable after retry: {reason}. "
            "The current sketch was preserved; adjust the prompt or try again."
        ) from last_error


class OpenAICompatibleProvider:
    def __init__(
        self,
        provider: str,
        endpoint: str,
        api_key: str,
        model: str,
    ) -> None:
        self.provider = provider
        self.endpoint = endpoint
        self.api_key = api_key
        self.model = (
            "openai/gpt-oss-20b"
            if provider == "groq" and model not in GROQ_CODE_MODELS
            else model
        )

    def generate(self, prompt: str, current_code: str | None = None, feedback: str | None = None) -> SketchResult:
        if self.provider == "openrouter" and not self.model.endswith(":free"):
            raise ProviderError(
                "OpenRouter refinement is disabled because the selected model is not a :free model."
            )
        if self.provider == "groq":
            return _generate_groq_responses(
                model=self.model,
                api_key=self.api_key,
                prompt=prompt,
                current_code=current_code,
                feedback=feedback,
            )
        return _generate_openai_compatible(
            provider=self.provider,
            endpoint=self.endpoint,
            api_key=self.api_key,
            model=self.model,
            prompt=prompt,
            current_code=current_code,
            feedback=feedback,
        )


class AnthropicProvider:
    provider = "anthropic"

    def __init__(self, api_key: str, model: str) -> None:
        self.api_key = api_key
        self.model = model if model in ANTHROPIC_MODELS else ANTHROPIC_MODELS[0]

    def generate(self, prompt: str, current_code: str | None = None, feedback: str | None = None) -> SketchResult:
        payload = json.dumps(
            {
                "model": self.model,
                "max_tokens": 9000,
                "temperature": 0.6,
                "system": _system_prompt(),
                "messages": [{"role": "user", "content": _task(prompt, current_code, feedback)}],
            }
        ).encode("utf-8")
        request = urllib.request.Request(
            "https://api.anthropic.com/v1/messages",
            data=payload,
            headers={
                "Content-Type": "application/json",
                "x-api-key": self.api_key,
                "anthropic-version": "2023-06-01",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=PROVIDER_TIMEOUT_SECONDS) as response:
                result = json.load(response)
            content = "\n".join(
                str(item.get("text", ""))
                for item in result.get("content", [])
                if item.get("type") == "text"
            )
            title, code = _parse_result(content)
            code = _prepare_code(code, prompt)
            return SketchResult(
                title=title if title != "Generated sketch" else _title_from_prompt(prompt),
                code=code,
                provider="anthropic",
                model=self.model,
            )
        except CinematicQualityError:
            raise
        except Exception as exc:
            if isinstance(exc, urllib.error.HTTPError):
                try:
                    api_message = json.loads(exc.read().decode("utf-8", errors="replace")).get("error", {}).get("message", "")
                except Exception:
                    api_message = ""
                if exc.code in {401, 403}:
                    reason = "authentication rejected; check the Anthropic API key"
                elif exc.code == 400 and "credit balance is too low" in api_message.lower():
                    reason = "the Anthropic account has no usable API credit balance"
                elif exc.code == 429:
                    reason = "quota or rate limit reached"
                else:
                    reason = f"HTTP {exc.code}: {api_message or exc.reason}"
            else:
                reason = str(exc)
            raise ProviderError(f"Claude unavailable: {reason}") from exc


class GeminiProvider:
    def __init__(self, api_key: str, model: str, max_attempts: int = 3) -> None:
        self.api_key = api_key
        self.max_attempts = max_attempts
        retired_aliases = {
            "gemini-flash-latest",
            "gemini-flash-lite-latest",
            "gemini-2.0-flash",
            "gemini-2.0-flash-lite",
            "gemini-1.5-flash",
            "gemini-1.5-pro",
        }
        migrated = "gemini-3.5-flash-lite" if model in retired_aliases else model
        self.model = migrated if migrated in FREE_GEMINI_MODELS else "gemini-3.5-flash-lite"

    def generate(self, prompt: str, current_code: str | None = None, feedback: str | None = None) -> SketchResult:
        endpoint = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model}:generateContent"
        )
        payload = json.dumps(
            {
                "systemInstruction": {"parts": [{"text": _system_prompt()}]},
                "contents": [{"role": "user", "parts": [{"text": _task(prompt, current_code, feedback)}]}],
                "generationConfig": {"temperature": 0.6, "maxOutputTokens": _max_output_tokens()},
            }
        ).encode("utf-8")
        request = urllib.request.Request(
            endpoint,
            data=payload,
            headers={
                "Content-Type": "application/json",
                "X-goog-api-key": self.api_key,
            },
            method="POST",
        )
        last_error: Exception | None = None
        for attempt in range(self.max_attempts):
            try:
                with urllib.request.urlopen(request, timeout=PROVIDER_TIMEOUT_SECONDS) as response:
                    result = json.load(response)
                content = result["candidates"][0]["content"]["parts"][0]["text"]
                title, code = _parse_result(content)
                code = _prepare_code(code, prompt)
                return SketchResult(
                    title=title if title != "Generated sketch" else _title_from_prompt(prompt),
                    code=code,
                    provider="gemini",
                    model=self.model,
                )
            except urllib.error.HTTPError as exc:
                last_error = exc
                if exc.code not in {429, 500, 502, 503, 504} or attempt == self.max_attempts - 1:
                    break
                time.sleep(0.75 * (attempt + 1))
            except CinematicQualityError:
                raise
            except (TimeoutError, socket.timeout, urllib.error.URLError) as exc:
                last_error = exc
                if attempt < self.max_attempts - 1:
                    time.sleep(0.75 * (attempt + 1))
                    continue
                break
            except CinematicQualityError:
                raise
            except Exception as exc:
                last_error = exc
                break

        if isinstance(last_error, urllib.error.HTTPError):
            if last_error.code == 401 or last_error.code == 403:
                reason = "authentication rejected; check the Gemini API key and project access"
            elif last_error.code == 404:
                reason = f"model '{self.model}' is unavailable for this key"
            elif last_error.code in {429, 500, 502, 503, 504}:
                reason = (
                    f"temporarily unavailable ({last_error.code}) after {self.max_attempts} "
                    f"attempt{'s' if self.max_attempts != 1 else ''}; "
                    "the key/model were accepted, so retry shortly"
                )
            else:
                reason = f"HTTP {last_error.code}: {last_error.reason}"
        else:
            reason = str(last_error)
        raise ProviderError(f"Gemini unavailable: {reason}") from last_error

    def list_models(self) -> list[str]:
        request = urllib.request.Request(
            "https://generativelanguage.googleapis.com/v1beta/models",
            headers={"X-goog-api-key": self.api_key},
            method="GET",
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                result = json.load(response)
            available = {
                model["name"].removeprefix("models/")
                for model in result.get("models", [])
                if "generateContent" in model.get("supportedGenerationMethods", [])
            }
            return [
                model
                for model in FREE_GEMINI_MODELS
                if model in available
            ]
        except CinematicQualityError:
            raise
        except Exception as exc:
            raise ProviderError(f"Could not list Gemini models: {exc}") from exc


class ProviderPool:
    def __init__(self) -> None:
        available = {
            (
                provider.provider
                if isinstance(provider, OpenAICompatibleProvider)
                else "anthropic"
                if isinstance(provider, AnthropicProvider)
                else "gemini"
            ): provider
            for provider in _configured_keyed_providers()
        }
        available["pollinations"] = PollinationsProvider()
        priority = [
            item.strip()
            for item in os.getenv(
                "STUDIO_PROVIDER_PRIORITY", "anthropic,gemini,groq,openrouter,openai,pollinations"
            ).split(",")
            if item.strip() in available
        ]
        priority.extend(provider_id for provider_id in available if provider_id not in priority)
        self.providers = [available[provider_id] for provider_id in priority]

    def generate(self, prompt: str, current_code: str | None = None, feedback: str | None = None) -> SketchResult:
        token = SCENE_MODE.set(scene_mode_enabled() and (not current_code or extract_spec(current_code) is not None))
        try:
            return self._generate(prompt, current_code, feedback)
        finally:
            SCENE_MODE.reset(token)

    def generate_scene_plan(self, prompt: str) -> dict:
        plan_token = SCENE_PLAN_MODE.set(True)
        scene_token = SCENE_MODE.set(False)
        story_token = STORY_MODE.set(False)
        try:
            result = self._generate(prompt, allowed_providers={"gemini", "groq"})
            plan = json.loads(result.code)
            plan["planner"] = {
                "provider": result.provider,
                "model": result.model,
                "mode": "ai",
            }
            return plan
        finally:
            STORY_MODE.reset(story_token)
            SCENE_MODE.reset(scene_token)
            SCENE_PLAN_MODE.reset(plan_token)

    def generate_story(self, story: str) -> SketchResult:
        token = STORY_MODE.set(True)
        scene_token = SCENE_MODE.set(False)
        try:
            return self._generate(story, None, None)
        finally:
            SCENE_MODE.reset(scene_token)
            STORY_MODE.reset(token)

    def translate_narration(self, prompt: str) -> SketchResult:
        story_token = STORY_MODE.set(True)
        translation_token = NARRATION_TRANSLATION_MODE.set(True)
        scene_token = SCENE_MODE.set(False)
        try:
            return self._generate(prompt, None, None)
        finally:
            SCENE_MODE.reset(scene_token)
            NARRATION_TRANSLATION_MODE.reset(translation_token)
            STORY_MODE.reset(story_token)

    def _generate(
        self,
        prompt: str,
        current_code: str | None = None,
        feedback: str | None = None,
        allowed_providers: set[str] | None = None,
    ) -> SketchResult:
        scene_mode = SCENE_MODE.get() or STORY_MODE.get()
        cinematic = _requires_cinematic_quality(prompt) and not scene_mode and not SCENE_PLAN_MODE.get()
        preferred = os.getenv(
            "STUDIO_REFINEMENT_PROVIDER" if current_code else "STUDIO_GENERATION_PROVIDER",
            "",
        ).strip()
        providers = list(self.providers)
        if allowed_providers is not None:
            providers = [provider for provider in providers if self._provider_id(provider) in allowed_providers]
        if preferred:
            def provider_id(provider) -> str:
                if hasattr(provider, "provider"):
                    return str(provider.provider)
                if isinstance(provider, GeminiProvider):
                    return "gemini"
                if isinstance(provider, AnthropicProvider):
                    return "anthropic"
                if isinstance(provider, PollinationsProvider):
                    return "pollinations"
                return ""

            providers.sort(key=lambda provider: 0 if provider_id(provider) == preferred else 1)
        failures = []
        attempt_trace = []
        best_draft: tuple[str, str] | None = None
        for provider in providers:
            variants = self._model_variants(provider)
            for candidate in variants:
                if NARRATION_TRANSLATION_MODE.get() and isinstance(candidate, DemoProvider):
                    continue
                provider_name = (
                    candidate.provider
                    if isinstance(candidate, OpenAICompatibleProvider)
                    else "gemini"
                    if isinstance(candidate, GeminiProvider)
                    else "pollinations"
                    if isinstance(candidate, PollinationsProvider)
                    else candidate.__class__.__name__
                )
                model = getattr(candidate, "model", "default")
                try:
                    attempt_trace.append(f"{provider_name}/{model}: attempting")
                    result = candidate.generate(prompt, current_code, feedback)
                    result.attempts = attempt_trace[:-1] + [f"{provider_name}/{model}: succeeded"]
                    return result
                except CinematicQualityError as exc:
                    failures.append(f"{provider_name}/{model}: {exc}")
                    attempt_trace[-1] = f"{provider_name}/{model}: failed quality check — {exc}"
                    if exc.code and (best_draft is None or len(exc.code) > len(best_draft[1])):
                        best_draft = (f"{provider_name}/{model}: {exc}", exc.code)
                    try:
                        return candidate.generate(
                            prompt,
                            exc.code,
                            "Expand this into a cinematic-quality scene while preserving the requested "
                            "subject and story. Add meaningful helper systems, explicit timed phases, "
                            "environment depth, foreground occlusion, keyframe poses, easing, parallax, "
                            "and effects. Return the complete 10,000+ character program, not a patch.",
                        )
                    except ProviderError as retry_exc:
                        failures.append(f"{provider_name}/{model} expansion: {retry_exc}")
                        attempt_trace.append(f"{provider_name}/{model}: expansion failed — {retry_exc}")
                        if isinstance(retry_exc, CinematicQualityError):
                            candidate_code = getattr(retry_exc, "code", "")
                            if candidate_code and (
                                best_draft is None or len(candidate_code) > len(best_draft[1])
                            ):
                                best_draft = (f"{provider_name}/{model}: {retry_exc}", candidate_code)
                except ProviderError as exc:
                    failures.append(f"{provider_name}/{model}: {exc}")
                    attempt_trace[-1] = f"{provider_name}/{model}: failed — {exc}"
                    if (
                        "authentication rejected" in str(exc)
                        or "authentication or access rejected" in str(exc)
                        or "credit balance" in str(exc)
                        or "quota or rate limit" in str(exc)
                    ):
                        break
        if SCENE_PLAN_MODE.get():
            error = ProviderError(
                "AI scene planning failed with the configured free Gemini/Groq providers. "
                + " | ".join(failures)
            )
            error.attempts = attempt_trace
            raise error
        if cinematic:
            if best_draft:
                reason, code = best_draft
                code = _repair_explicit_lifecycle_calls(code)
                code = _repair_shadowed_p5_names(code)
                code = _repair_brush_state(code)
                return SketchResult(
                    title=_title_from_prompt(prompt),
                    code=code,
                    provider=(
                        "anthropic"
                        if reason.startswith("anthropic/")
                        else "groq"
                        if reason.startswith("groq/")
                        else "gemini"
                    ),
                    model=reason.split("/", 1)[1].split(":", 1)[0],
                    warning=(
                        "The scene is live-editable, but did not yet meet the full cinematic gate. "
                        "Studio kept the strongest generated draft. " + " | ".join(failures)
                    ),
                    attempts=attempt_trace,
                )
            error = ProviderError(
                "Cinematic quality gate could not be met by any available provider. "
                "The previous sketch was preserved. "
                + " | ".join(failures)
            )
            error.attempts = attempt_trace
            raise error
        if NARRATION_TRANSLATION_MODE.get():
            error = ProviderError(
                "Narration translation failed because no configured cloud provider returned valid JSON. "
                + " | ".join(failures)
            )
            error.attempts = attempt_trace
            raise error
        warning = (
            "Cloud AI is temporarily unavailable, so Studio kept your work and used its local "
            "offline adapter. Check your provider keys or try again shortly."
        )
        if current_code:
            return SketchResult(
                title=_title_from_prompt(prompt),
                code=current_code,
                provider="demo",
                model="local-preserved-v1",
                warning=warning + " " + " | ".join(failures),
            )
        result = DemoProvider().generate(prompt)
        result.warning = warning + " " + " | ".join(failures)
        result.attempts = attempt_trace
        return result

    @staticmethod
    def _provider_id(provider) -> str:
        if hasattr(provider, "provider"):
            return str(provider.provider)
        if isinstance(provider, AnthropicProvider):
            return "anthropic"
        if isinstance(provider, GeminiProvider):
            return "gemini"
        if isinstance(provider, PollinationsProvider):
            return "pollinations"
        return ""

    @staticmethod
    def _model_variants(provider):
        if SCENE_PLAN_MODE.get():
            if isinstance(provider, GeminiProvider):
                return [GeminiProvider(provider.api_key, provider.model, max_attempts=1)]
            if isinstance(provider, OpenAICompatibleProvider) and provider.provider == "groq":
                return [OpenAICompatibleProvider(
                    provider=provider.provider,
                    endpoint=provider.endpoint,
                    api_key=provider.api_key,
                    model=provider.model,
                )]
        if isinstance(provider, GeminiProvider):
            ordered = [provider.model, *FREE_GEMINI_MODELS]
            variants = []
            seen = set()
            for model in ordered:
                candidate = GeminiProvider(provider.api_key, model, max_attempts=1)
                if candidate.model not in seen:
                    variants.append(candidate)
                    seen.add(candidate.model)
            return variants
        if isinstance(provider, OpenAICompatibleProvider) and provider.provider == "groq":
            ordered = [provider.model]
            ordered.extend(model for model in GROQ_CODE_MODELS if model not in ordered)
            return [
                OpenAICompatibleProvider(
                    provider=provider.provider,
                    endpoint=provider.endpoint,
                    api_key=provider.api_key,
                    model=model,
                )
                for model in ordered
            ]
        return [provider]


def _generate_openai_compatible(
    *,
    provider: str,
    endpoint: str,
    api_key: str,
    model: str,
    prompt: str,
    current_code: str | None,
    feedback: str | None,
) -> SketchResult:
    payload = json.dumps(
        {
            "model": model,
            "messages": [
                {"role": "system", "content": _system_prompt()},
                {"role": "user", "content": _task(prompt, current_code, feedback)},
            ],
            "temperature": 0.6,
            "max_tokens": _max_output_tokens(),
        }
    ).encode("utf-8")
    request = urllib.request.Request(
        endpoint,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=PROVIDER_TIMEOUT_SECONDS) as response:
            result = json.load(response)
        content = result["choices"][0]["message"]["content"]
        title, code = _parse_result(content)
        code = _prepare_code(code, prompt)
        return SketchResult(
            title=title if title != "Generated sketch" else _title_from_prompt(prompt),
            code=code,
            provider=provider,
            model=model,
        )
    except Exception as exc:
        if isinstance(exc, urllib.error.HTTPError):
            body = exc.read().decode("utf-8", errors="replace")
            if exc.code in {401, 403}:
                if provider == "groq" and ("1010" in body or exc.code == 403):
                    reason = "requests are blocked by Groq/Cloudflare from this network (403)"
                else:
                    reason = "authentication rejected; check the key"
            elif exc.code in {402, 429}:
                reason = "free quota is exhausted; falling back without paid usage"
            else:
                reason = f"HTTP {exc.code}: {exc.reason}"
        else:
            reason = str(exc)
        raise ProviderError(f"{provider} unavailable: {reason}") from exc


def _generate_groq_responses(
    *,
    model: str,
    api_key: str,
    prompt: str,
    current_code: str | None,
    feedback: str | None,
) -> SketchResult:
    payload = json.dumps(
        {
            "model": model,
            "instructions": _system_prompt(),
            "input": _task(prompt, current_code, feedback),
            "max_output_tokens": _max_output_tokens(),
        }
    ).encode("utf-8")
    request = urllib.request.Request(
        "https://api.groq.com/openai/v1/responses",
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Authorization": f"Bearer {api_key}",
            "User-Agent": "BrushBloom-Studio/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=PROVIDER_TIMEOUT_SECONDS) as response:
            result = json.load(response)
        content = _extract_responses_text(result)
        title, code = _parse_result(content)
        code = _prepare_code(code, prompt)
        return SketchResult(
            title=title if title != "Generated sketch" else _title_from_prompt(prompt),
            code=code,
            provider="groq",
            model=model,
        )
    except Exception as exc:
        if isinstance(exc, urllib.error.HTTPError):
            body = exc.read().decode("utf-8", errors="replace")
            if exc.code in {401, 403}:
                reason = (
                    f"HTTP {exc.code}: authentication or access rejected"
                    if "1010" not in body
                    else "HTTP 403: Groq access blocked for this request"
                )
            elif exc.code in {429, 503}:
                reason = f"service unavailable ({exc.code}); trying the next model"
            else:
                reason = f"HTTP {exc.code}: {exc.reason}"
        else:
            reason = str(exc)
        raise ProviderError(f"groq unavailable: {reason}") from exc


def _extract_responses_text(result: dict) -> str:
    if result.get("output_text"):
        return str(result["output_text"])
    parts = []
    for item in result.get("output", []):
        if item.get("type") != "message":
            continue
        for content in item.get("content", []):
            if content.get("type") in {"output_text", "text"} and content.get("text"):
                parts.append(str(content["text"]))
    if not parts:
        raise ValueError("Groq returned no output text.")
    return "\n".join(parts)


def _configured_keyed_providers() -> list[GeminiProvider | AnthropicProvider | OpenAICompatibleProvider]:
    by_id: dict[str, GeminiProvider | AnthropicProvider | OpenAICompatibleProvider] = {}
    if gemini_key := os.getenv("GEMINI_API_KEY", "").strip():
        by_id["gemini"] = GeminiProvider(
            gemini_key, os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
        )
    if anthropic_key := os.getenv("ANTHROPIC_API_KEY", "").strip():
        by_id["anthropic"] = AnthropicProvider(
            anthropic_key,
            os.getenv("ANTHROPIC_MODEL", ANTHROPIC_MODELS[0]),
        )
    for prefix, endpoint in (
        ("OPENAI", "https://api.openai.com/v1/chat/completions"),
        ("OPENROUTER", "https://openrouter.ai/api/v1/chat/completions"),
        ("GROQ", "https://api.groq.com/openai/v1/responses"),
    ):
        if api_key := os.getenv(f"{prefix}_API_KEY", "").strip():
            provider_id = prefix.lower()
            by_id[provider_id] = OpenAICompatibleProvider(
                provider=provider_id,
                endpoint=endpoint,
                api_key=api_key,
                model=os.getenv(
                    f"{prefix}_MODEL",
                    {
                        "OPENAI": "gpt-4.1",
                        "OPENROUTER": "google/gemma-3-27b-it:free",
                        "GROQ": "openai/gpt-oss-20b",
                    }[prefix],
                ),
            )
    priority = [
        item.strip()
        for item in os.getenv(
            "STUDIO_PROVIDER_PRIORITY", "anthropic,gemini,openai,openrouter,groq"
        ).split(",")
        if item.strip() in by_id
    ]
    priority.extend(provider_id for provider_id in by_id if provider_id not in priority)
    return [by_id[provider_id] for provider_id in priority]


def configured_providers() -> list[dict[str, object]]:
    configured = [
        {
            "id": provider.provider if hasattr(provider, "provider") else "gemini",
            "model": provider.model,
            "authenticated": True,
        }
        for provider in _configured_keyed_providers()
    ]
    configured.append(
        {
            "id": "pollinations",
            "model": os.getenv("POLLINATIONS_MODEL", "openai-fast"),
            "authenticated": False,
        }
    )
    return configured


def discover_gemini_models() -> list[str]:
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not gemini_key:
        return []
    return discover_gemini_models_for_key(gemini_key)


def discover_gemini_models_for_key(api_key: str) -> list[str]:
    try:
        return GeminiProvider(api_key, "gemini-3.5-flash-lite").list_models()
    except ProviderError:
        return []


def discover_groq_models() -> list[str]:
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        return []
    return discover_groq_models_for_key(api_key)


def discover_groq_models_for_key(api_key: str) -> list[str]:
    request = urllib.request.Request(
        "https://api.groq.com/openai/v1/models",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Accept": "application/json",
            "User-Agent": "curl/8.0",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            result = json.load(response)
        available = {
            item["id"]
            for item in result.get("data", [])
            if item.get("active", True)
        }
        return [model for model in GROQ_CODE_MODELS if model in available]
    except urllib.error.HTTPError as exc:
        if exc.code in {401, 403, 429}:
            return []
        raise ProviderError(f"Could not list Groq models: HTTP {exc.code}") from exc
    except Exception as exc:
        raise ProviderError(f"Could not list Groq models: {exc}") from exc


class DemoProvider:
    def generate(self, prompt: str, current_code: str | None = None, feedback: str | None = None) -> SketchResult:
        effective_prompt = f"{prompt} {feedback or ''}".strip()
        title, code = demo_result(effective_prompt)
        return SketchResult(title=title, code=code, provider="demo", model="local-demo-v1")


def get_provider() -> ProviderPool | PollinationsProvider | GeminiProvider | AnthropicProvider | G4FProvider | DemoProvider:
    provider = os.getenv("STUDIO_AI_PROVIDER", "pool").lower().strip()
    if provider == "demo":
        return DemoProvider()
    if provider == "g4f":
        return G4FProvider()
    if provider == "pool":
        return ProviderPool()
    if provider == "gemini" and (key := os.getenv("GEMINI_API_KEY", "").strip()):
        return GeminiProvider(key, os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"))
    if provider == "anthropic" and (key := os.getenv("ANTHROPIC_API_KEY", "").strip()):
        return AnthropicProvider(key, os.getenv("ANTHROPIC_MODEL", ANTHROPIC_MODELS[0]))
    return PollinationsProvider()

