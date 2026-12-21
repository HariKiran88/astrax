from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=12000)


class RefineRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=3000)
    code: str = Field(min_length=1, max_length=30000)
    feedback: str = Field(min_length=1, max_length=3000)
    repair: bool = False


class SketchResult(BaseModel):
    title: str
    code: str
    provider: Literal["gemini", "anthropic", "openai", "openrouter", "groq", "pollinations", "g4f", "demo"]
    model: str
    warning: str | None = None
    attempts: list[str] = Field(default_factory=list)


class ScenePlanRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=3000)


class ModelFindRequest(BaseModel):
    query: str = Field(min_length=1, max_length=120)
    token: str | None = None


class ModelDownloadRequest(BaseModel):
    uid: str = Field(min_length=32, max_length=32)
    name: str = ""
    author: str = ""
    license: str = ""
    page: str = ""
    token: str | None = None


class StoryRequest(BaseModel):
    story: str = Field(min_length=1)


class StoryImportRequest(BaseModel):
    text: str = Field(min_length=2, max_length=400000)


class VoiceSynthesisRequest(BaseModel):
    voice: Literal["english", "hindi", "telugu"]
    text: str = Field(min_length=1, max_length=1200)
    rate: float = Field(default=1.0, ge=0.6, le=1.6)
    style: Literal["documentary", "cinematic", "intense"] = "cinematic"


class ElevenLabsSynthesisRequest(BaseModel):
    voiceId: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=5000)
    style: Literal["documentary", "cinematic", "intense"] = "cinematic"


class NarrationTranslationRequest(BaseModel):
    language: Literal["hindi", "telugu"]
    lines: list[str] = Field(min_length=1, max_length=100)


class StoryRefineRequest(BaseModel):
    story: str = Field(min_length=1)
    plan: dict
    instruction: str = Field(min_length=1, max_length=3000)


class FilmExportSettings(BaseModel):
    width: int = Field(default=960, ge=64, le=7680)
    height: int = Field(default=640, ge=64, le=4320)
    fps: Literal[24, 30, 60] = 30
    subtitles: bool = True
    subtitleSize: int = Field(default=100, ge=50, le=160)
    subtitlePosition: Literal["top", "middle", "bottom"] = "bottom"
    fitMode: Literal["contain", "cover"] = "cover"
    zoom: float = Field(default=1, ge=0.5, le=2)


class FilmProject(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    story: str = ""
    plan: dict = Field(default_factory=dict)
    slots: list[dict] = Field(default_factory=list)
    exportSettings: FilmExportSettings = Field(default_factory=FilmExportSettings)


class ReferenceAsset(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    label: str = Field(min_length=1, max_length=160)
    path: str = Field(min_length=1, max_length=300)
    license: Literal["CC0-1.0", "Public Domain", "MIT", "ISC", "Apache-2.0"]
    creator: str = Field(min_length=1, max_length=160)
    source: str = Field(min_length=1, max_length=300)
    tags: list[str] = Field(default_factory=list)

    @field_validator("path")
    @classmethod
    def bundled_path_only(cls, value: str) -> str:
        normalized = value.replace("\\", "/")
        if (
            normalized.startswith(("http://", "https://", "//", "/"))
            or ".." in normalized.split("/")
        ):
            raise ValueError("Reference paths must point to a bundled relative asset.")
        return normalized


class SceneLayer(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    type: str = Field(default="paint", min_length=1, max_length=50)
    asset: str | None = Field(default=None, max_length=100)
    reference: str | None = Field(default=None, max_length=100)
    depth: int = Field(default=0, ge=-1000, le=1000)
    visible: bool = True
    opacity: float = Field(default=1, ge=0, le=1)
    transform: dict[str, float] = Field(default_factory=dict)
    options: dict[str, Any] = Field(default_factory=dict)


class TimelineTrack(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    layerId: str = Field(min_length=1, max_length=100)
    start: float = Field(default=0, ge=0)
    end: float | None = Field(default=None, gt=0)
    easing: Literal["linear", "easeIn", "easeOut", "easeInOut", "smoothstep"] = "linear"
    from_: dict[str, Any] = Field(default_factory=dict, alias="from")
    to: dict[str, Any] = Field(default_factory=dict)

    model_config = {"populate_by_name": True}


class SceneTimeline(BaseModel):
    duration: float = Field(gt=0, le=3600)
    loop: bool = True
    tracks: list[TimelineTrack] = Field(default_factory=list)


class SceneGraph(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=300)
    width: int = Field(default=960, ge=64, le=8192)
    height: int = Field(default=640, ge=64, le=8192)
    layers: list[SceneLayer] = Field(min_length=1, max_length=200)
    timeline: SceneTimeline
    references: list[str] = Field(default_factory=list)


class SceneValidationRequest(BaseModel):
    scene: SceneGraph


class ProviderError(Exception):
    pass


class ProviderSettingsUpdate(BaseModel):
    elevenlabsApiKey: str | None = Field(default=None, max_length=500)
    sketchfabApiKey: str | None = Field(default=None, max_length=500)
    geminiApiKey: str | None = Field(default=None, max_length=500)
    geminiModel: str | None = Field(default=None, max_length=150)
    openaiApiKey: str | None = Field(default=None, max_length=500)
    openaiModel: str | None = Field(default=None, max_length=150)
    openrouterApiKey: str | None = Field(default=None, max_length=500)
    openrouterModel: str | None = Field(default=None, max_length=150)
    groqApiKey: str | None = Field(default=None, max_length=500)
    groqModel: str | None = Field(default=None, max_length=150)
    anthropicApiKey: str | None = Field(default=None, max_length=500)
    anthropicModel: str | None = Field(default=None, max_length=150)
    generationProvider: str | None = Field(default=None, max_length=30)
    refinementProvider: str | None = Field(default=None, max_length=30)
    priority: str | None = Field(default=None, max_length=100)
    clearKeys: list[Literal["gemini", "anthropic", "openai", "openrouter", "groq", "elevenlabs", "sketchfab"]] = Field(default_factory=list)

