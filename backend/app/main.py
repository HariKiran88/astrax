import gzip
import json
import os
import re
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv, set_key, unset_key

from .paths import ENV_FILE, FRONTEND_DIST, PROJECTS

load_dotenv(ENV_FILE)

from .providers import FREE_GEMINI_MODELS, GROQ_CODE_MODELS, G4FProvider, GeminiProvider, ProviderPool, configured_providers, discover_gemini_models, discover_groq_models, get_provider  # noqa: E402
from .scene_planner import plan_scene, visual_catalog  # noqa: E402
from .schemas import ElevenLabsSynthesisRequest, FilmProject, GenerateRequest, ModelDownloadRequest, ModelFindRequest, NarrationTranslationRequest, ProviderError, ProviderSettingsUpdate, RefineRequest, ScenePlanRequest, SceneValidationRequest, SketchResult, StoryImportRequest, StoryRefineRequest, StoryRequest, VoiceSynthesisRequest  # noqa: E402
from . import models as sketchfab  # noqa: E402
from . import voice_service  # noqa: E402
from . import elevenlabs_service  # noqa: E402
from . import narration_cache  # noqa: E402
from .story import MODEL_CATALOG, fallback_story, normalize_story, with_prompts  # noqa: E402
from .visual_service import reference_catalog, validate_scene_graph  # noqa: E402

app = FastAPI(title="p5.brush AI Sketch Studio API", version="0.1.0")
origins = [item.strip() for item in os.getenv("STUDIO_CORS_ORIGINS", "http://localhost:5173").split(",")]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["content-type"],
)


@app.get("/api/health")
def health() -> dict:
    configured = os.getenv("STUDIO_AI_PROVIDER", "pool").lower().strip()
    return {
        "status": "ok",
        "configuredProvider": configured,
        "providers": configured_providers(),
        "g4fAvailable": G4FProvider.available(),
        "pollinationsModel": os.getenv("POLLINATIONS_MODEL", "openai-fast"),
        "fallback": "local-demo",
    }


@app.get("/api/models")
def models() -> dict:
    try:
        return {
            "gemini": discover_gemini_models(),
            "groq": discover_groq_models(),
        }
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/settings")
def update_settings(request: ProviderSettingsUpdate) -> dict:
    if request.geminiModel and request.geminiModel not in FREE_GEMINI_MODELS:
        raise HTTPException(
            status_code=422,
            detail=(
                "This Gemini model is not in the Studio free-only model list. "
                "Choose a Flash or Flash-Lite model shown in the selector."
            ),
        )
    if request.groqModel and request.groqModel not in GROQ_CODE_MODELS:
        raise HTTPException(
            status_code=422,
            detail="Groq model is not in the Studio free-code model list.",
        )
    if (
        request.openrouterModel
        and not request.openrouterModel.endswith(":free")
    ):
        raise HTTPException(
            status_code=422,
            detail="OpenRouter is free-only in this Studio. Select a model ending in :free.",
        )
    if request.openaiModel and not request.openaiModel.startswith(
        ("gpt-4.", "gpt-4o", "gpt-5", "o1", "o3")
    ):
        raise HTTPException(
            status_code=422,
            detail="Select a supported OpenAI GPT-4/GPT-5/o-series model.",
        )
    env_path = ENV_FILE
    env_path.parent.mkdir(parents=True, exist_ok=True)
    if not env_path.exists():
        env_path.write_text("# Local AI provider settings. Never commit this file.\n", encoding="utf-8")
    updates = {
        "GEMINI_API_KEY": request.geminiApiKey,
        "GEMINI_MODEL": request.geminiModel,
        "OPENAI_API_KEY": request.openaiApiKey,
        "OPENAI_MODEL": request.openaiModel,
        "OPENROUTER_API_KEY": request.openrouterApiKey,
        "OPENROUTER_MODEL": request.openrouterModel,
        "GROQ_API_KEY": request.groqApiKey,
        "GROQ_MODEL": request.groqModel,
        "ANTHROPIC_API_KEY": request.anthropicApiKey,
        "ANTHROPIC_MODEL": request.anthropicModel,
        "ELEVENLABS_API_KEY": request.elevenlabsApiKey,
        "SKETCHFAB_TOKEN": request.sketchfabApiKey,
        "STUDIO_PROVIDER_PRIORITY": request.priority,
        "STUDIO_GENERATION_PROVIDER": request.generationProvider,
        "STUDIO_REFINEMENT_PROVIDER": request.refinementProvider,
    }
    clear_keys = {
        "SKETCHFAB_TOKEN" if item == "sketchfab" else f"{item.upper()}_API_KEY"
        for item in request.clearKeys
    }
    for name, value in updates.items():
        if name in clear_keys:
            unset_key(str(env_path), name, quote_mode="never")
            os.environ.pop(name, None)
        elif value is not None and value.strip():
            set_key(str(env_path), name, value.strip(), quote_mode="never")
            os.environ[name] = value.strip()
    return {"status": "saved", "providers": configured_providers()}


@app.get("/api/routing")
def routing() -> dict:
    return {
        "generation": os.getenv("STUDIO_GENERATION_PROVIDER", "gemini"),
        "refinement": os.getenv("STUDIO_REFINEMENT_PROVIDER", "gemini"),
    }


@app.get("/api/voices")
def bundled_voices() -> dict:
    return {"voices": voice_service.catalog()}


@app.get("/api/voices/elevenlabs")
def elevenlabs_voices() -> dict:
    try:
        return {"voices": elevenlabs_service.voices()}
    except elevenlabs_service.ElevenLabsError as error:
        raise HTTPException(status_code=401, detail=str(error)) from error


@app.post("/api/voices/elevenlabs/synthesize")
def synthesize_elevenlabs_voice(request: ElevenLabsSynthesisRequest) -> Response:
    cached = narration_cache.read(
        "elevenlabs", request.voiceId, request.style, 1, request.text, "mp3"
    )
    if cached is not None:
        return Response(content=cached, media_type="audio/mpeg", headers={"X-Narration-Cache": "hit"})
    try:
        audio = elevenlabs_service.synthesize(request.voiceId, request.text, request.style)
    except elevenlabs_service.ElevenLabsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    narration_cache.write(
        "elevenlabs", request.voiceId, request.style, 1, request.text, "mp3", audio
    )
    return Response(content=audio, media_type="audio/mpeg", headers={"X-Narration-Cache": "miss"})


@app.post("/api/voices/translate")
def translate_narration(request: NarrationTranslationRequest) -> dict:
    language_name = "Hindi" if request.language == "hindi" else "Telugu"
    cache_key = (request.language, tuple(request.lines))
    cached = _TRANSLATION_CACHE.get(cache_key)
    if cached is not None:
        return {"language": request.language, "lines": list(cached)}
    failures = []

    def decode(lines: list[str]) -> list[str]:
        prompt = (
            f"Translate these English narration lines into natural, gripping {language_name}. "
            "Keep the meaning, names, numbers, order, and emotional delivery. Use native spoken "
            f"{language_name}; do not transliterate English words with a {language_name} accent. "
            "Return ONLY a JSON array of strings with exactly the same item count.\n\n"
            + json.dumps(lines, ensure_ascii=False)
        )
        for attempt in range(2):
            try:
                result = ProviderPool().translate_narration(prompt)
                raw = result.code.strip()
                translated = None
                for match in re.finditer(r"\[", raw):
                    try:
                        candidate, _ = json.JSONDecoder().raw_decode(raw[match.start() :])
                    except json.JSONDecodeError:
                        continue
                    if isinstance(candidate, list):
                        translated = candidate
                        break
                if translated is None:
                    raise ValueError(
                        f"{result.provider}/{result.model} returned no JSON array"
                    )
                if not isinstance(translated, list) or len(translated) != len(lines):
                    raise ValueError(
                        f"{result.provider}/{result.model} returned {len(translated) if isinstance(translated, list) else 'a non-array'} "
                        f"items for {len(lines)} source lines"
                    )
                output = [str(item).strip() for item in translated]
                if not all(output):
                    raise ValueError("The translation contained an empty line.")
                return output
            except ProviderError:
                raise
            except (ValueError, json.JSONDecodeError) as error:
                failures.append(f"attempt {attempt + 1}: {error}")
        raise ValueError("; ".join(failures[-2:]))

    try:
        try:
            lines = decode(request.lines)
        except ValueError as batch_error:
            failures.append(f"batch fallback: {batch_error}")
            lines = [decode([line])[0] for line in request.lines]
        _TRANSLATION_CACHE[cache_key] = tuple(lines)
        return {"language": request.language, "lines": lines}
    except (ProviderError, ValueError) as error:
        raise HTTPException(
            status_code=502,
            detail=f"Could not translate narration into {language_name}: {'; '.join(failures[-4:]) or error}",
        ) from error


_TRANSLATION_CACHE: dict[tuple[str, tuple[str, ...]], tuple[str, ...]] = {}


@app.post("/api/voices/synthesize")
def synthesize_voice(request: VoiceSynthesisRequest) -> Response:
    cached = narration_cache.read(
        "bundled", request.voice, request.style, request.rate, request.text, "wav"
    )
    if cached is not None:
        return Response(
            content=cached,
            media_type="audio/wav",
            headers={"X-Narration-Cache": "hit"},
        )
    try:
        audio = voice_service.synthesize(request.voice, request.text, request.rate, request.style)
    except voice_service.VoiceError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    narration_cache.write(
        "bundled", request.voice, request.style, request.rate, request.text, "wav", audio
    )
    return Response(
        content=audio,
        media_type="audio/wav",
        headers={
            "Content-Disposition": 'inline; filename="astrax-narration.wav"',
            "X-Narration-Cache": "miss",
        },
    )


@app.get("/api/visual-library")
def get_visual_library() -> dict:
    return visual_catalog()


@app.get("/api/reference-catalog")
def get_reference_catalog() -> dict:
    return reference_catalog()


@app.get("/api/visual/references", include_in_schema=False)
def get_visual_references() -> dict:
    return reference_catalog()


@app.post("/api/scene-plan")
def create_scene_plan(request: ScenePlanRequest) -> dict:
    try:
        return ProviderPool().generate_scene_plan(request.prompt)
    except ProviderError:
        plan = plan_scene(request.prompt)
        plan["planner"] = {"provider": "local", "model": "rule-based", "mode": "local"}
        return plan


@app.post("/api/visual/validate")
def validate_visual_scene(request: SceneValidationRequest) -> dict:
    return validate_scene_graph(request.scene)


@app.post("/api/scene-validate", include_in_schema=False)
def validate_scene(request: SceneValidationRequest) -> dict:
    return validate_scene_graph(request.scene)


@app.post("/api/generate", response_model=SketchResult)
def generate(request: GenerateRequest) -> SketchResult:
    try:
        return get_provider().generate(request.prompt)
    except ProviderError as exc:
        raise HTTPException(
            status_code=502,
            detail={
                "message": str(exc),
                "attempts": getattr(exc, "attempts", []),
            },
        ) from exc


@app.post("/api/refine", response_model=SketchResult)
def refine(request: RefineRequest) -> SketchResult:
    try:
        feedback = request.feedback
        if request.repair:
            feedback = (
                "REPAIR MODE — this is not a redesign. Return the original program with the smallest possible "
                "surgical change that fixes only the reported error. Preserve every character, scene beat, subject, "
                "composition, palette, camera move, animation phase, timing, helper function and p5.brush decision "
                "that is unrelated to the error. Do not simplify, rewrite, reorganize, optimize, shorten, rename, "
                "or replace working sections. If you cannot identify a necessary change, return the original code "
                "unchanged. The result must be a complete program.\n\n" + feedback
            )
            gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
            if gemini_key:
                return GeminiProvider(gemini_key, "gemini-3.5-flash").generate(request.prompt, request.code, feedback)
        return get_provider().generate(request.prompt, request.code, feedback)
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/story/plan")
def story_plan(request: StoryRequest) -> dict:
    provider_name = "local splitter"
    result = None
    try:
        provider = get_provider()
        result = provider.generate_story(request.story) if hasattr(provider, "generate_story") else None
        story = normalize_story(result.code) if result else None
        if story:
            provider_name = result.provider
    except (ProviderError, ValueError):
        story = None
    if story is None:
        story = fallback_story(request.story)
    catalog = [{"id": k, "label": v[0], "url": v[1]} for k, v in MODEL_CATALOG.items()]
    return {
        **with_prompts(story),
        "provider": provider_name,
        "model": getattr(result, "model", None) if story and result else None,
        "catalog": catalog,
    }


def _film_refine_prompt(request: StoryRefineRequest) -> str:
    lean_plan = {
        "title": request.plan.get("title"),
        "scenes": [
            {k: v for k, v in scene.items() if k != "claudePrompt"}
            for scene in request.plan.get("scenes", [])
        ],
    }
    return "\n".join([
        "You are an expert film writer and director working on a short animated film. I am giving you the "
        "current film plan as JSON. Revise it according to my request and return the full updated plan.",
        "",
        "=== MY REQUEST ===",
        request.instruction.strip(),
        "",
        "=== WHAT EACH FIELD MEANS ===",
        "- title: film title.",
        "- scenes[]: the ordered scenes. Each has:",
        "  - title, summary: what the scene is and what happens in it.",
        "  - direction: visual direction (shot, lighting, mood, camera).",
        "  - duration: scene length in whole seconds (no maximum).",
        "  - dialogue: the subtitle/narration script, a list of {\"t\": start-second-in-scene, \"duration\": optional-visible-seconds, \"text\": line}. "
        "Each line stays on screen until the next line starts. Voice pacing: each line is at most 14 words, spoken at about 2.5 words per second; "
        "the next t must be >= this t + words/2.5 + 0.4 so the voice never overlaps, and duration should cover all speech plus about 1 second.",
        "  - transition: one of fade, dissolve, cut.",
        "  - search, model: 3D asset hints. Leave unchanged unless my request is about them.",
        "",
        "=== RULES ===",
        "1. Keep the same number and order of scenes unless my request says otherwise.",
        "2. Keep titles, summaries, direction, transitions, search and model unchanged unless my request asks for a change.",
        "3. The dialogue must be the COMPLETE narration for the scene, not a few captions: setting, atmosphere, "
        "visible action, characters' thoughts and emotions, cause and effect, transitions and key story details. "
        "Spoken lines sound natural; narration is vivid and explanatory. There is no maximum number of lines or words.",
        "4. Cover the scene from its opening moment to its ending. Lines must not overlap: every t is strictly "
        "greater than the previous one and every t is less than the scene duration.",
        "5. You may change a scene's duration when my request asks, or when the narration needs more or less time "
        "(read speed about 2.5 words per second). Keep the total film length sensible.",
        "6. Do not add scenes' code, prompts or any extra fields.",
        "",
        "=== ORIGINAL STORY ===",
        request.story.strip(),
        "",
        "=== CURRENT FILM PLAN (JSON) ===",
        json.dumps(lean_plan, ensure_ascii=False, indent=1),
        "",
        "=== OUTPUT FORMAT (strict, my app parses it automatically) ===",
        "Reply with ONE JSON object only, inside a single ```json code block, with the same structure as the current "
        "plan (title and scenes[] with all the fields above for every scene). No commentary before or after.",
    ])


@app.post("/api/story/refine-prompt")
def story_refine_prompt(request: StoryRefineRequest) -> dict:
    return {"prompt": _film_refine_prompt(request)}


@app.post("/api/story/import")
def story_import(request: StoryImportRequest) -> dict:
    try:
        revised = normalize_story(request.text)
    except (ValueError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=422, detail=f"That reply is not a valid film plan JSON: {error}") from error
    if not revised.get("scenes"):
        raise HTTPException(status_code=422, detail="The pasted JSON contains no scenes.")
    catalog = [{"id": k, "label": v[0], "url": v[1]} for k, v in MODEL_CATALOG.items()]
    return {**with_prompts(revised), "provider": "manual (pasted)", "model": None, "catalog": catalog}


@app.post("/api/story/refine")
def story_refine(request: StoryRefineRequest) -> dict:
    prompt = _film_refine_prompt(request)
    try:
        provider = get_provider()
        result = provider.generate_story(prompt) if hasattr(provider, "generate_story") else None
        revised = normalize_story(result.code) if result else None
    except (ProviderError, ValueError) as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    if revised is None:
        raise HTTPException(status_code=502, detail="The film refinement provider returned no valid plan.")
    catalog = [{"id": k, "label": v[0], "url": v[1]} for k, v in MODEL_CATALOG.items()]
    return {
        **with_prompts(revised),
        "provider": result.provider,
        "model": result.model,
        "catalog": catalog,
    }



PROJECT_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,79}$")


def _project_path(name: str) -> Path:
    if not PROJECT_NAME.fullmatch(name):
        raise HTTPException(status_code=400, detail="Project name must use lowercase letters, numbers, and hyphens.")
    return PROJECTS / f"{name}.json.gz"


@app.get("/api/projects")
def list_projects() -> dict:
    PROJECTS.mkdir(parents=True, exist_ok=True)
    result = []
    for path in sorted(PROJECTS.glob("*.json.gz"), key=lambda item: item.stat().st_mtime, reverse=True):
        try:
            with gzip.open(path, "rt", encoding="utf-8") as handle:
                data = json.load(handle)
            result.append({"name": path.stem.removesuffix(".json"), "title": data.get("plan", {}).get("title", path.stem), "updated": path.stat().st_mtime})
        except (OSError, json.JSONDecodeError):
            continue
    return {"projects": result}


@app.get("/api/projects/{name}")
def load_project(name: str) -> dict:
    path = _project_path(name)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Project not found.")
    try:
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            project = FilmProject.model_validate(json.load(handle))
            return project.model_dump()
    except (OSError, json.JSONDecodeError, ValueError) as error:
        raise HTTPException(status_code=500, detail="Project file is corrupt.") from error


@app.put("/api/projects/{name}")
def save_project(name: str, project: FilmProject) -> dict:
    path = _project_path(name)
    if project.name != name:
        raise HTTPException(status_code=422, detail="The project name must match the URL.")
    PROJECTS.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    with gzip.open(temporary, "wt", encoding="utf-8", compresslevel=9) as handle:
        json.dump(project.model_dump(), handle, separators=(",", ":"))
    temporary.replace(path)
    return {"name": name, "bytes": path.stat().st_size}


@app.delete("/api/projects/{name}")
def delete_project(name: str) -> dict:
    path = _project_path(name)
    if path.exists():
        path.unlink()
    return {"deleted": name}


def _save_token(token: str | None) -> None:
    if token and token.strip():
        env_path = ENV_FILE
        if not env_path.exists():
            env_path.write_text("# Local AI provider settings. Never commit this file.\n", encoding="utf-8")
        set_key(str(env_path), "SKETCHFAB_TOKEN", token.strip(), quote_mode="never")
        os.environ["SKETCHFAB_TOKEN"] = token.strip()
    if not os.getenv("SKETCHFAB_TOKEN", "").strip():
        raise HTTPException(status_code=401, detail="Add your Sketchfab API token first.")


@app.post("/api/models/search")
def search_models(request: ModelFindRequest) -> dict:
    _save_token(request.token)
    try:
        return {"results": sketchfab.search(request.query.strip())}
    except sketchfab.ModelError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error


@app.post("/api/models/download")
def download_model(request: ModelDownloadRequest) -> dict:
    _save_token(request.token)
    try:
        return sketchfab.fetch(request.uid, request.model_dump())
    except sketchfab.ModelError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error


@app.get("/api/models/assets")
def list_assets() -> dict:
    return {"assets": sketchfab.assets()}


@app.delete("/api/models/assets")
def clear_assets() -> dict:
    sketchfab.reset()
    return {"assets": []}


sketchfab.reset()
app.mount("/sketchfab-models", StaticFiles(directory=sketchfab.CACHE), name="sketchfab-models")
frontend_dist = FRONTEND_DIST
if frontend_dist.exists():
    assets_root = (frontend_dist / "assets").resolve()

    @app.get("/assets/{asset_path:path}", include_in_schema=False)
    def preview_asset(asset_path: str) -> FileResponse:
        requested = (assets_root / asset_path).resolve()
        if assets_root != requested and assets_root not in requested.parents:
            raise HTTPException(status_code=404, detail="Asset not found")
        if not requested.is_file():
            raise HTTPException(status_code=404, detail="Asset not found")
        return FileResponse(
            requested,
            headers={"Access-Control-Allow-Origin": "*"},
        )

    @app.get("/en-US.json", include_in_schema=False)
    def preview_translation() -> FileResponse:
        return FileResponse(
            frontend_dist / "en-US.json",
            headers={"Access-Control-Allow-Origin": "*"},
        )

    @app.get("/vendor/gifenc.esm.js", include_in_schema=False)
    def gif_encoder() -> FileResponse:
        return FileResponse(
            frontend_dist / "vendor" / "gifenc.esm.js",
            media_type="text/javascript",
            headers={"Access-Control-Allow-Origin": "*"},
        )

    @app.get("/preview.html", include_in_schema=False)
    def preview_page() -> FileResponse:
        return FileResponse(
            frontend_dist / "preview.html",
            headers={"Cache-Control": "no-store"},
        )

    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="studio")

