import json
import os
import re
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import app  # noqa: E402
import app.main as main_module  # noqa: E402
from app.providers import AnthropicProvider, CinematicQualityError, GeminiProvider, ProviderPool, _clean_code, _parse_result, _prepare_code, _validate_code  # noqa: E402
from app.schemas import ProviderError, SketchResult  # noqa: E402


client = TestClient(app)


@pytest.fixture(autouse=True)
def _legacy_code_mode(monkeypatch, request):
    if "scene" not in request.node.name:
        monkeypatch.setenv("STUDIO_RENDER_MODE", "code")


def test_story_plan_falls_back_and_builds_claude_prompts():
    response = client.post("/api/story/plan", json={"story": "A monk climbs a mountain. He prays at dawn. A dragon appears! It roars."})
    assert response.status_code == 200
    body = response.json()
    assert len(body["scenes"]) >= 2
    prompt = body["scenes"][0]["claudePrompt"]
    assert "STUDIO_LOOP_SECONDS" in prompt and "960, 640" in prompt


def test_scene_build_sketch_enforces_floor_and_roundtrips():
    from app.scene_engine import build_sketch, extract_spec

    raw = '```json\n{"duration":99,"scene":[{"gen":"bogus"},{"type":"bird","x":5,"y":5}]}\n```'
    _, code = build_sketch(raw)
    spec = extract_spec(code)
    assert "const STUDIO_LOOP_SECONDS = 12" in code and "function draw()" in code
    assert spec["duration"] == 12 and any(i.get("gen") == "ground" for i in spec["scene"])
    with pytest.raises(ValueError):
        build_sketch('{"scene":[{"gen":"hills"}]}')


def test_scene_mode_pool_and_refine_use_spec():
    from app.scene_engine import build_sketch

    seen = []

    class Provider:
        name = "gemini"

        def is_configured(self):
            return True

        def generate(self, prompt, current_code=None, feedback=None):
            from app.providers import _prepare_code as prep, _task

            seen.append(_task(prompt, current_code, feedback))
            return SketchResult(code=prep('{"scene":[{"type":"sun"}]}', prompt), provider="gemini", model="m", title="t", warning=None)

    pool = ProviderPool()
    pool.providers = [Provider()]
    first = pool.generate("sunrise")
    assert "SCENE_SPEC" in first.code
    pool.generate("sunrise", first.code, "make it bigger")
    assert "Current animation JSON" in seen[-1]


def test_health_is_visible_without_ai_provider():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["fallback"] == "local-demo"
    assert any(provider["id"] == "pollinations" for provider in response.json()["providers"])


def test_visual_library_catalog_is_available():
    response = client.get("/api/visual-library")
    assert response.status_code == 200
    categories = {category["id"]: category for category in response.json()["categories"]}
    backgrounds = {asset["id"] for asset in categories["backgrounds"]["assets"]}
    assert {"painted-sky", "docklands-photo"} <= backgrounds
    assert "cockpit" in {asset["id"] for asset in categories["foregrounds"]["assets"]}


def test_visual_asset_catalog_is_safe_to_load_from_preview():
    frontend_dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
    if not frontend_dist.exists():
        return
    response = client.get("/assets/visual-catalog.json")
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "*"


def test_scene_planner_selects_harbor_flyover_assets():
    response = client.post(
        "/api/scene-plan",
        json={"prompt": "a jet flying past the Statue of Liberty in first person view"},
    )
    assert response.status_code == 200
    plan = response.json()
    assert plan["camera"] == "flyover"
    assert plan["assets"] == ["painted-sky", "harbor", "monument", "cockpit"]
    assert plan["layers"][-1] == {
        "id": "foreground",
        "type": "foreground",
        "asset": "cockpit",
        "depth": 3,
    }
    assert plan["beats"][-1]["end"] == plan["duration"]
    assert plan["sceneGraph"]["layers"][-1]["id"] == "foreground"
    assert plan["sceneGraph"]["timeline"]["duration"] == plan["duration"]


def test_scene_planner_selects_generic_person_reference():
    plan = client.post(
        "/api/scene-plan",
        json={"prompt": "a walking man crossing a field"},
    ).json()
    subject = next(layer for layer in plan["sceneGraph"]["layers"] if layer["id"] == "subject")
    assert subject["type"] == "reference"
    assert subject["reference"] == "walking-person"
    assert "walking-person" in plan["sceneGraph"]["references"]
    subject_track = next(
        track for track in plan["sceneGraph"]["timeline"]["tracks"]
        if track["layerId"] == "subject"
    )
    assert subject_track["from"]["transform"]["x"] == -360
    assert subject_track["to"]["transform"]["x"] == 360


def test_scene_planner_keeps_unknown_subjects_custom_and_describes_motion():
    prompt = "a fish jumps from the ocean"
    plan = client.post("/api/scene-plan", json={"prompt": prompt}).json()
    subject = next(layer for layer in plan["sceneGraph"]["layers"] if layer["id"] == "subject")

    assert plan["duration"] == 12
    assert "custom-subject" in plan["assets"]
    assert "monument" not in plan["assets"]
    assert subject["type"] == "paint"
    assert subject["asset"] is None
    assert subject["options"]["description"] == prompt
    assert subject["options"]["requires_custom_rendering"] is True
    assert "jumping" in plan["beats"][1]["description"]
    assert client.post("/api/visual/validate", json={"scene": plan["sceneGraph"]}).json()["valid"]
    dance_plan = client.post(
        "/api/scene-plan",
        json={"prompt": "a dancer dances in a circle"},
    ).json()
    assert dance_plan["duration"] == 12


def test_ai_scene_planner_uses_only_gemini_and_groq(monkeypatch):
    calls = []

    class FakeProvider:
        def __init__(self, provider):
            self.provider = provider
            self.model = "test-model"

        def generate(self, prompt, current_code=None, feedback=None):
            calls.append(self.provider)
            if self.provider == "gemini":
                raise ProviderError("temporarily unavailable")
            from app.scene_planner import plan_scene

            return SketchResult(
                title="Test plan",
                code=json.dumps(plan_scene(prompt)),
                provider=self.provider,
                model=self.model,
            )

    monkeypatch.setenv("STUDIO_GENERATION_PROVIDER", "gemini")
    pool = ProviderPool()
    pool.providers = [
        FakeProvider(name)
        for name in ("anthropic", "openai", "gemini", "groq", "pollinations")
    ]

    plan = pool.generate_scene_plan("a dragon dancing above a city")

    assert calls == ["gemini", "groq"]
    assert plan["planner"]["provider"] == "groq"
    assert plan["planner"]["mode"] == "ai"


def test_scene_plan_api_uses_local_fallback_when_free_providers_fail(monkeypatch):
    def fail(_pool, _prompt):
        raise ProviderError("free providers unavailable")

    monkeypatch.setattr(ProviderPool, "generate_scene_plan", fail)
    response = client.post("/api/scene-plan", json={"prompt": "a dragon dancing above a city"})

    assert response.status_code == 200
    assert response.json()["planner"] == {
        "provider": "local",
        "model": "rule-based",
        "mode": "local",
    }


def test_forest_plan_does_not_select_desert_ground():
    plan = client.post(
        "/api/scene-plan",
        json={"prompt": "a person running through a forest and jumping over a river"},
    ).json()
    assert "dense-sand" not in plan["sceneGraph"]["references"]


def test_reference_catalog_is_bundled_and_cc0_only():
    response = client.get("/api/reference-catalog")
    assert response.status_code == 200
    catalog = response.json()
    assert catalog["references"]
    assert all(
        item["license"] in {"CC0-1.0", "Public Domain", "MIT", "ISC", "Apache-2.0"}
        for item in catalog["references"]
    )
    assert all(not item["path"].startswith(("http:", "https:", "//")) for item in catalog["references"])


def test_scene_graph_validation_rejects_unknown_references_and_targets():
    plan = client.post("/api/scene-plan", json={"prompt": "a quiet harbor"}).json()
    scene = plan["sceneGraph"]
    scene["layers"][0] = {
        **scene["layers"][0],
        "type": "reference",
        "reference": "https://example.test/untrusted.png",
        "asset": None,
    }
    scene["timeline"]["tracks"][0]["layerId"] = "missing"
    response = client.post("/api/visual/validate", json={"scene": scene})
    assert response.status_code == 200
    report = response.json()
    assert not report["valid"]
    assert any("unsafe reference" in error for error in report["errors"])
    assert any("unknown layer 'missing'" in error for error in report["errors"])


def test_planned_scene_graph_passes_validation():
    plan = client.post("/api/scene-plan", json={"prompt": "an animated woodland animal"}).json()
    response = client.post("/api/visual/validate", json={"scene": plan["sceneGraph"]})
    assert response.status_code == 200
    assert response.json() == {"valid": True, "errors": [], "warnings": []}


def test_planner_uses_only_allowlisted_reference_for_photo_scene():
    plan = client.post("/api/scene-plan", json={"prompt": "an urban street photograph with a vehicle"}).json()
    reference_layers = [
        layer for layer in plan["sceneGraph"]["layers"]
        if layer["type"] == "reference"
    ]
    assert plan["sceneGraph"]["references"] == ["docklands-photo"]
    assert reference_layers == [
        {
            **reference_layers[0],
            "reference": "docklands-photo",
            "asset": None,
        }
    ]


def test_planner_resolves_ground_texture_semantically():
    plan = client.post(
        "/api/scene-plan",
        json={"prompt": "a photographer in the desert photographing the pyramids"},
    ).json()
    ground = next(layer for layer in plan["sceneGraph"]["layers"] if layer["id"] == "ground")
    assert ground["type"] == "reference"
    assert ground["reference"] == "dense-sand"
    assert plan["sceneGraph"]["references"] == ["dense-sand", "walking-person"]
    subject = next(layer for layer in plan["sceneGraph"]["layers"] if layer["id"] == "subject")
    assert subject["reference"] == "walking-person"


def test_demo_generation_contract(monkeypatch):
    monkeypatch.setenv("STUDIO_AI_PROVIDER", "demo")
    response = client.post("/api/generate", json={"prompt": "ocean currents in ink"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["provider"] == "demo"
    assert "function setup()" in payload["code"]
    assert "function draw()" in payload["code"]
    assert "brush." in payload["code"]


def test_refine_uses_requested_prompt(monkeypatch):
    monkeypatch.setenv("STUDIO_AI_PROVIDER", "demo")
    response = client.post(
        "/api/refine",
        json={
            "prompt": "ocean currents in ink",
            "code": "function setup(){} function draw(){}",
            "feedback": "make it warmer",
        },
    )
    assert response.status_code == 200
    assert response.json()["provider"] == "demo"
    assert "function setup()" in response.json()["code"]


def test_rejects_empty_prompt(monkeypatch):
    monkeypatch.setenv("STUDIO_AI_PROVIDER", "demo")
    response = client.post("/api/generate", json={"prompt": ""})
    assert response.status_code == 422


def test_rejects_vector_arguments_for_numeric_brush_primitives():
    invalid = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() {
      brush.set("HB", "black", 1);
      brush.line([0, 0], [100, 100]);
      brush.circle([50, 50], 20);
    }
    """
    try:
        _validate_code(invalid)
    except ValueError as error:
        assert "x1, y1, x2, y2" in str(error)
    else:
        raise AssertionError("Expected invalid brush signature to be rejected")


def test_accepts_bundled_human_characters_without_brush():
    code = """
    const STUDIO_LOOP_SECONDS = 4;
    function setup() { createCanvas(960, 640); }
    function draw() {
      background("#e9e4da");
      human.draw({ preset: "adult-a", x: 480, y: 560, pose: "walk", phase: 0.25 });
    }
    """
    _validate_code(code, "a person walking")
    _validate_code(
        code.replace('human.draw({ preset: "adult-a",', 'drawHuman({ look: "villager",'),
        "a person walking",
    )


def test_unwraps_nested_provider_json():
    content = json.dumps(
        {
            "title": "Outer title",
            "code": json.dumps(
                {
                    "title": "Sunset",
                    "code": "function setup() {}\nfunction draw() {}",
                }
            ),
        }
    )
    title, code = _parse_result(content)
    assert title == "Sunset"
    assert code == "function setup() {}\nfunction draw() {}"


def test_removes_trailing_markdown_fences_from_generated_code():
    content = (
        "function setup() {}\nfunction draw() {}\n"
        "```javascript\n```\n"
    )
    code = _clean_code(content)
    assert "```" not in code


def test_unwraps_json_after_provider_preamble():
    title, code = _parse_result(
        'Here is the requested sketch:\n```json\n'
        '{"title":"Sunset","code":"function setup() {}\\nfunction draw() {}"}\n```'
    )
    assert title == "Sunset"
    assert code == "function setup() {}\nfunction draw() {}"


def test_rejects_truncated_javascript():
    invalid = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() {
      brush.set("HB", "black", 1);
      brush.spline([[10, 20], [
    """
    try:
        _validate_code(invalid)
    except ValueError as error:
        assert "truncated" in str(error)
    else:
        raise AssertionError("Expected truncated JavaScript to be rejected")


def test_rejects_p5_lifecycle_methods_on_brush():
    invalid = """
    function setup() { createCanvas(600, 400, WEBGL); brush.noLoop(); }
    function draw() { brush.set("HB", "black", 1); brush.circle(0, 0, 20); }
    """
    try:
        _validate_code(invalid)
    except ValueError as error:
        assert "Lifecycle and canvas functions" in str(error)
    else:
        raise AssertionError("Expected invalid brush lifecycle method to be rejected")


def test_rejects_uncontrolled_fill_polygon_stroke():
    invalid = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() {
      brush.set("charcoal", "green", 4);
      brush.fill("green", 220);
      brush.polygon([[-300, -100], [0, 100], [300, -100]]);
    }
    """
    try:
        _validate_code(invalid)
    except ValueError as error:
        assert "active stroke" in str(error)
    else:
        raise AssertionError("Expected uncontrolled filled polygon to be rejected")


def test_repairs_generated_fill_stroke_state():
    code = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() {
      brush.set("marker", "orange", 4);
      brush.fill("orange", 220);
      brush.circle(0, 0, 40);
    }
    """
    repaired = _prepare_code(code)
    assert "brush.noStroke(); brush.circle(0, 0, 40);" in repaired
    _validate_code(repaired)


def test_adds_loop_metadata_for_animated_prompt():
    code = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() { brush.set("HB", "blue", 1); brush.circle(0, 0, 20); }
    """
    repaired = _prepare_code(code, "a blue jet flying")
    assert repaired.startswith("const STUDIO_LOOP_SECONDS = 8;")
    _validate_code(repaired, "a blue jet flying")


def test_repairs_phase_progress_scope():
    code = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() {
      let progress = 0;
      if (frameCount < 10) {
        let progress = frameCount / 10;
      } else {
        let progress = 1;
      }
      brush.set("HB", "black", 1);
      brush.circle(progress * 10, 0, 20);
    }
    """
    repaired = _prepare_code(code)
    assert "let progress =" not in repaired
    assert repaired.count("var progress =") == 3


def test_removes_explicit_p5_lifecycle_invocation():
    code = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() { brush.set("HB", "black", 1); brush.circle(0, 0, 20); }
    [setup(), draw()];
    """
    repaired = _prepare_code(code)
    assert "[setup(), draw()]" not in repaired
    assert "function setup()" in repaired
    assert "function draw()" in repaired


def test_repairs_p5_global_name_shadowing():
    code = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() { drawThing(1); }
    function drawThing(x, y, scale) {
      push();
      scale(scale);
      brush.set("HB", "black", 1);
      brush.circle(x, y, 20);
      pop();
    }
    """
    repaired = _prepare_code(code)
    assert "function drawThing(x, y, scaleFactor)" in repaired
    assert "scale(scaleFactor)" in repaired


def test_initializes_brush_for_hatched_generated_code():
    code = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() {
      brush.noFill();
      brush.hatch(8, 45);
      brush.polygon([[-20, -20], [20, -20], [0, 20]]);
    }
    """
    repaired = _prepare_code(code)
    assert 'function draw() {' in repaired
    assert 'brush.set("HB", "#2d3038", 1);' in repaired
    assert 'brush.hatchStyle("HB", "#2d3038", 1); brush.hatch' in repaired
    _validate_code(repaired)


def test_rejects_fill_misuse_on_spline():
    invalid = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() {
      brush.set("marker", "orange", 4);
      brush.fill("orange", 220);
      brush.spline([[0, 0], [20, 20], [40, 0]], 0.6);
    }
    """
    try:
        _validate_code(invalid)
    except ValueError as error:
        assert "spline is stroke-only" in str(error).lower()
    else:
        raise AssertionError("Expected fill-on-spline misuse to be rejected")


def test_requires_loop_metadata_for_animated_prompt():
    code = """
    function setup() { createCanvas(600, 400, WEBGL); }
    function draw() {
      brush.noStroke();
      brush.fill("blue", 200);
      brush.circle(sin(millis() * 0.001) * 100, 0, 30);
    }
    """
    try:
        _validate_code(code, "a blue ball moving gently")
    except ValueError as error:
        assert "STUDIO_LOOP_SECONDS" in str(error)
    else:
        raise AssertionError("Expected loop metadata to be required")


def test_provider_failure_does_not_return_replacement_code(monkeypatch):
    class FailingProvider:
        def generate(self, *_args, **_kwargs):
            raise ProviderError("Malformed AI output")

    monkeypatch.setattr(main_module, "get_provider", lambda: FailingProvider())
    response = client.post("/api/generate", json={"prompt": "a sunset"})
    assert response.status_code == 502
    assert "code" not in response.json()
    assert response.json()["detail"]["message"] == "Malformed AI output"
    assert response.json()["detail"]["attempts"] == []


def test_refine_failure_preserves_request_code(monkeypatch):
    class FailingProvider:
        def generate(self, *_args, **_kwargs):
            raise ProviderError("Provider unavailable")

    monkeypatch.setattr(main_module, "get_provider", lambda: FailingProvider())
    original = "function setup(){} function draw(){}"
    response = client.post(
        "/api/refine",
        json={"prompt": "a sunset", "code": original, "feedback": "move the sun"},
    )
    assert response.status_code == 502
    assert original not in response.text


def test_provider_pool_uses_next_provider_after_failure():
    class QuotaProvider:
        def generate(self, *_args, **_kwargs):
            raise ProviderError("quota exhausted")

    expected = {
        "title": "Sunset",
        "code": "function setup() {} function draw() {}",
        "provider": "pollinations",
        "model": "openai-fast",
    }

    class FreeProvider:
        def generate(self, *_args, **_kwargs):
            from app.schemas import SketchResult

            return SketchResult(**expected)

    pool = ProviderPool()
    pool.providers = [QuotaProvider(), FreeProvider()]
    assert pool.generate("a sunset").model == "openai-fast"


def test_pool_prefers_refinement_provider(monkeypatch):
    calls = []

    class Provider:
        def __init__(self, provider):
            self.provider = provider

        def generate(self, *_args, **_kwargs):
            calls.append(self.provider)
            from app.schemas import SketchResult

            return SketchResult(
                title="Result",
                code="function setup(){} function draw(){}",
                provider=self.provider,
                model="free",
            )

    pool = ProviderPool()
    pool.providers = [Provider("gemini"), Provider("groq")]
    monkeypatch.setenv("STUDIO_REFINEMENT_PROVIDER", "groq")
    pool.generate("bird", "function setup(){} function draw(){}", "make bird clearer")
    assert calls == ["groq"]


def test_pool_prefers_selected_provider_but_can_fallback(monkeypatch):
    calls = []

    class Provider:
        def __init__(self, provider):
            self.provider = provider

        def generate(self, *_args, **_kwargs):
            calls.append(self.provider)
            from app.schemas import SketchResult

            return SketchResult(
                title="Result",
                code="function setup(){} function draw(){}",
                provider=self.provider,
                model="test",
            )

    monkeypatch.setenv("STUDIO_GENERATION_PROVIDER", "anthropic")
    pool = ProviderPool()
    pool.providers = [Provider("gemini"), Provider("anthropic")]
    result = pool.generate("a scene")
    assert result.provider == "anthropic"
    assert calls == ["anthropic"]


def test_pool_falls_back_after_selected_provider_billing_error(monkeypatch):
    calls = []

    class BillingProvider:
        provider = "anthropic"

        def generate(self, *_args, **_kwargs):
            calls.append("anthropic")
            raise ProviderError("Claude unavailable: credit balance")

    class AvailableProvider:
        provider = "gemini"

        def generate(self, *_args, **_kwargs):
            calls.append("gemini")
            return SketchResult(
                title="Result",
                code="function setup(){} function draw(){}",
                provider="gemini",
                model="test",
            )

    monkeypatch.setenv("STUDIO_GENERATION_PROVIDER", "anthropic")
    pool = ProviderPool()
    pool.providers = [BillingProvider(), AvailableProvider()]
    result = pool.generate("a scene")
    assert result.provider == "gemini"
    assert calls == ["anthropic", "gemini"]


def test_cinematic_prompt_allows_available_provider(monkeypatch):
    class Provider:
        provider = "gemini"

        def generate(self, *_args, **_kwargs):
            return SketchResult(
                title="Result",
                code="function setup(){} function draw(){}",
                provider="gemini",
                model="test",
            )

    pool = ProviderPool()
    pool.providers = [Provider()]
    assert pool.generate(
        "a person launches a dramatic spacecraft through a meteor field and lands on a moon"
    ).provider == "gemini"


def test_film_project_persists_export_settings(monkeypatch, tmp_path):
    monkeypatch.setattr(main_module, "PROJECTS", tmp_path)
    settings = {
        "width": 1920,
        "height": 820,
        "fps": 60,
        "subtitles": True,
        "subtitleSize": 120,
        "subtitlePosition": "middle",
        "fitMode": "cover",
        "zoom": 1.25,
    }

    response = client.put(
        "/api/projects/film-test",
        json={"name": "film-test", "story": "A story", "plan": {"title": "Film", "scenes": []}, "slots": [], "exportSettings": settings},
    )

    assert response.status_code == 200
    loaded = client.get("/api/projects/film-test")
    assert loaded.status_code == 200
    assert loaded.json()["exportSettings"] == settings


def test_film_project_normalizes_legacy_export_settings(monkeypatch, tmp_path):
    monkeypatch.setattr(main_module, "PROJECTS", tmp_path)

    response = client.put(
        "/api/projects/legacy-film",
        json={
            "name": "legacy-film",
            "plan": {"title": "Legacy Film", "scenes": []},
            "slots": [],
            "exportSettings": {
                "width": 1080,
                "height": 1920,
                "fps": 30,
                "subtitles": True,
            },
        },
    )

    assert response.status_code == 200
    loaded = client.get("/api/projects/legacy-film")
    assert loaded.status_code == 200
    assert loaded.json()["exportSettings"] == {
        "width": 1080,
        "height": 1920,
        "fps": 30,
        "subtitles": True,
        "subtitleSize": 100,
        "subtitlePosition": "bottom",
        "fitMode": "cover",
        "zoom": 1,
    }


def test_film_project_rejects_name_mismatch(monkeypatch, tmp_path):
    monkeypatch.setattr(main_module, "PROJECTS", tmp_path)

    response = client.put(
        "/api/projects/film-test",
        json={"name": "different-name", "plan": {"title": "Film", "scenes": []}},
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "The project name must match the URL."


def test_translate_narration_preserves_line_count(monkeypatch):
    def translate(_self, _prompt):
        return SketchResult(
            title="Translation",
            code='["पहली पंक्ति", "दूसरी पंक्ति"]',
            provider="gemini",
            model="test",
        )

    monkeypatch.setattr(ProviderPool, "translate_narration", translate)
    response = client.post(
        "/api/voices/translate",
        json={"language": "hindi", "lines": ["A different first line", "A different second line"]},
    )

    assert response.status_code == 200
    assert response.json() == {
        "language": "hindi",
        "lines": ["पहली पंक्ति", "दूसरी पंक्ति"],
    }


def test_translate_narration_rejects_incomplete_result(monkeypatch):
    def translate(_self, _prompt):
        return SketchResult(
            title="Translation",
            code="not valid json",
            provider="gemini",
            model="test",
        )

    monkeypatch.setattr(ProviderPool, "translate_narration", translate)
    response = client.post(
        "/api/voices/translate",
        json={"language": "hindi", "lines": ["First line", "Second line"]},
    )

    assert response.status_code == 502


def test_bundled_voice_catalog():
    response = client.get("/api/voices")
    assert response.status_code == 200
    assert {voice["id"] for voice in response.json()["voices"]} == {"english", "hindi", "telugu"}


def test_cinematic_voice_styles_are_rejected_for_unknown_values():
    response = client.post(
        "/api/voices/synthesize",
        json={"voice": "english", "text": "A test line.", "style": "robotic"},
    )
    assert response.status_code == 422


def test_elevenlabs_requires_local_api_key(monkeypatch):
    monkeypatch.delenv("ELEVENLABS_API_KEY", raising=False)
    response = client.get("/api/voices/elevenlabs")
    assert response.status_code == 401
    assert "ELEVENLABS_API_KEY" not in response.json()["detail"]


def test_film_project_cors_allows_editor_methods():
    response = client.options(
        "/api/projects/film-test",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "PUT",
        },
    )

    assert response.status_code == 200
    assert "PUT" in response.headers["access-control-allow-methods"]
    assert "DELETE" in response.headers["access-control-allow-methods"]


def test_cinematic_quality_failure_expands_with_same_provider():
    calls = []

    class Provider:
        provider = "gemini"

        def generate(self, prompt, current_code=None, feedback=None):
            calls.append((current_code, feedback))
            if not current_code:
                raise CinematicQualityError("too short", "function setup(){} function draw(){}")
            return SketchResult(
                title="Expanded",
                code="function setup(){} function draw(){}",
                provider="gemini",
                model="test",
            )

    pool = ProviderPool()
    pool.providers = [Provider()]
    result = pool.generate("a spacecraft launches, lands, tilts, then flies again")
    assert result.title == "Expanded"
    assert len(calls) == 2
    assert calls[1][0] == "function setup(){} function draw(){}"


def test_cinematic_failure_keeps_best_live_draft(monkeypatch):
    class Provider:
        provider = "gemini"
        model = "test"

        def generate(self, *_args, **_kwargs):
            raise CinematicQualityError(
                "too short",
                'function setup(){createCanvas(960,640,WEBGL);} function draw(){brush.set("HB","black",1);}',
            )

    monkeypatch.setenv("STUDIO_GENERATION_PROVIDER", "gemini")
    pool = ProviderPool()
    pool.providers = [Provider()]
    result = pool.generate("a scene runs, jumps, lands, and falls")
    assert result.warning
    assert result.provider == "gemini"
    assert "function setup()" in result.code
    assert result.attempts


def test_cinematic_task_includes_universal_quality_contract():
    from app.providers import _task

    task = _task("a spacecraft launches, crosses a meteor field, lands, and tilts", None, None)
    assert "CINEMATIC QUALITY CONTRACT" in task
    assert "layers:" in task
    assert "phases:" in task
    assert "keyframes" in task


def test_saved_template_meets_cinematic_baseline():
    template = (
        Path(__file__).resolve().parents[2]
        / "frontend"
        / "public"
        / "templates"
        / "forest-river-action.js"
    ).read_text(encoding="utf-8")
    repaired = _prepare_code(
        template,
        "a person runs, jumps over a river, lands on rocks, and falls",
    )
    assert len(repaired) >= 10000
    assert len(re.findall(r"function\s+\w+\s*\(", repaired)) >= 10


def test_cinematic_output_requires_safe_frame_tracking():
    code = (
        "const STUDIO_LOOP_SECONDS = 8;\n"
        "function setup(){createCanvas(960,640,WEBGL);}\n"
        "function draw(){let t=millis()/1000; brush.set(\"HB\",\"black\",1); "
        "if(t<2){} else if(t<4){} else if(t<6){} else {} push(); pop();}\n"
        + "\n".join(
            f"function h{i}(){{}}\n" for i in range(10)
        )
        + " " * 10050
    )
    with pytest.raises(CinematicQualityError) as error:
        _prepare_code(
            code,
            "a character runs, jumps over an obstacle, lands, and falls",
        )
    assert "safe-frame tracking" in str(error.value)


def test_kedarnath_pilgrimage_is_cinematic():
    prompt = "a person going to Kedarnath temple and taking blessings from Shiva"
    from app.providers import _requires_cinematic_quality

    assert _requires_cinematic_quality(prompt)


def test_object_motion_directive_is_always_cinematic():
    from app.providers import _requires_cinematic_quality

    assert _requires_cinematic_quality("QUALITY MODE: cinematic action. A sunset.")


def test_rejects_no_loop_and_array_brush_colors_for_cinematic_scene():
    code = (
        "const STUDIO_LOOP_SECONDS = 8;\n"
        "function setup(){createCanvas(960,640,WEBGL);noLoop();}\n"
        "function draw(){let t=millis()/1000; cameraX=0; "
        "brush.set(\"HB\",[0,0,0],1); if(t<2){} else if(t<4){} else if(t<6){} else {} "
        "brush.circle(0,0,20);}\n"
        + "\n".join(f"function h{i}(){{}}\n" for i in range(10))
        + " " * 10050
    )
    with pytest.raises(CinematicQualityError) as error:
        _prepare_code(
            code,
            "a person goes to a temple and takes a blessing",
        )
    message = str(error.value)
    assert "noLoop" in message or "disables its own loop" in message or "color arrays" in message


def test_quality_contract_is_domain_neutral():
    from app.providers import _task

    forest_task = _task("a person runs, jumps over a river, lands, and falls", None, None)
    space_task = _task("a spacecraft launches, crosses meteors, lands, and tilts", None, None)
    assert "forest" not in forest_task.split("CINEMATIC QUALITY CONTRACT:", 1)[1]
    assert "river" not in space_task.split("CINEMATIC QUALITY CONTRACT:", 1)[1]


def test_pool_uses_local_demo_when_cloud_providers_fail():
    class FailingProvider:
        def generate(self, *_args, **_kwargs):
            raise ProviderError("temporary failure")

    pool = ProviderPool()
    pool.providers = [FailingProvider()]
    result = pool.generate("a warm ocean current")

    assert result.provider == "demo"
    assert result.warning and "temporarily unavailable" in result.warning
    assert "function setup()" in result.code


def test_pool_preserves_current_code_when_refinement_providers_fail():
    class FailingProvider:
        def generate(self, *_args, **_kwargs):
            raise ProviderError("temporary failure")

    current = "function setup(){} function draw(){}"
    pool = ProviderPool()
    pool.providers = [FailingProvider()]
    result = pool.generate("a sunset", current, "make it warmer")

    assert result.provider == "demo"
    assert result.code == current
    assert result.warning


def test_pool_tries_next_gemini_model(monkeypatch):
    calls = []

    def fake_generate(self, *_args, **_kwargs):
        calls.append(self.model)
        if self.model == "gemini-3.5-flash-lite":
            raise ProviderError("timeout")
        from app.schemas import SketchResult

        return SketchResult(
            title="Fallback model",
            code="function setup(){} function draw(){}",
            provider="gemini",
            model=self.model,
        )

    monkeypatch.setattr(GeminiProvider, "generate", fake_generate)
    monkeypatch.setattr("app.providers.discover_gemini_models_for_key", lambda _key: [
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash",
    ])
    pool = ProviderPool()
    pool.providers = [GeminiProvider("key", "gemini-3.5-flash-lite")]
    result = pool.generate("a circle")

    assert result.model == "gemini-3.5-flash"
    assert calls[:2] == ["gemini-3.5-flash-lite", "gemini-3.5-flash"]


def test_pool_does_not_retry_all_groq_models_after_auth_failure(monkeypatch):
    calls = []

    def fake_generate(**kwargs):
        calls.append(kwargs["model"])
        raise ProviderError("groq unavailable: HTTP 401: authentication or access rejected")

    monkeypatch.setattr("app.providers._generate_groq_responses", fake_generate)
    pool = ProviderPool()
    pool.providers = [
        __import__("app.providers", fromlist=["OpenAICompatibleProvider"]).OpenAICompatibleProvider(
            "groq",
            "https://api.groq.com/openai/v1/chat/completions",
            "key",
            "openai/gpt-oss-20b",
        )
    ]
    result = pool.generate("a circle")

    assert result.provider == "demo"
    assert calls == ["openai/gpt-oss-20b"]


def test_settings_response_never_exposes_keys(monkeypatch, tmp_path):
    monkeypatch.setattr("app.main.set_key", lambda *args, **kwargs: None)
    monkeypatch.setattr("app.main.Path", lambda *args, **kwargs: tmp_path / "backend" / "app" / "main.py")
    response = client.post(
        "/api/settings",
        json={"geminiApiKey": "secret-value", "priority": "gemini,groq"},
    )
    assert response.status_code == 200
    assert "secret-value" not in response.text
    assert "geminiApiKey" not in response.text


def test_anthropic_provider_extracts_text(monkeypatch):
    import io

    class Response(io.BytesIO):
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            self.close()

    payload = {
        "content": [
            {
                "type": "text",
                "text": (
                    'function setup(){createCanvas(100,100,WEBGL);}'
                    'function draw(){brush.set("HB","black",1);brush.circle(0,0,10);}'
                ),
            }
        ]
    }
    monkeypatch.setattr(
        "app.providers.urllib.request.urlopen",
        lambda *_args, **_kwargs: Response(json.dumps(payload).encode()),
    )
    result = AnthropicProvider("test-key", "claude-sonnet-5-5").generate("circle")
    assert result.provider == "anthropic"
    assert result.model == "claude-sonnet-5-5"


def test_retired_gemini_alias_is_upgraded():
    assert GeminiProvider("not-a-real-key", "gemini-2.0-flash").model == "gemini-3.5-flash-lite"
    assert GeminiProvider("not-a-real-key", "gemini-flash-latest").model == "gemini-3.5-flash-lite"


def test_paid_or_specialized_gemini_models_are_not_listed(monkeypatch):
    import io

    class Response(io.BytesIO):
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            self.close()

    payload = {
        "models": [
            {"name": "models/gemini-3.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
            {"name": "models/gemini-4-carbon", "supportedGenerationMethods": ["generateContent"]},
            {"name": "models/gemini-2.5-pro", "supportedGenerationMethods": ["generateContent"]},
            {"name": "models/gemini-2.5-flash-image", "supportedGenerationMethods": ["generateContent"]},
            {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]},
        ]
    }
    monkeypatch.setattr(
        "app.providers.urllib.request.urlopen",
        lambda *_args, **_kwargs: Response(json.dumps(payload).encode()),
    )
    models = GeminiProvider("test-key", "gemini-3.5-flash-lite").list_models()
    assert models == ["gemini-3.5-flash-lite", "gemini-2.5-flash"]


def test_paid_gemini_model_is_rejected_by_settings():
    response = client.post(
        "/api/settings",
        json={"geminiModel": "gemini-4-carbon"},
    )
    assert response.status_code == 422
    assert "free-only model list" in response.json()["detail"]


def test_paid_openrouter_model_is_rejected_by_settings():
    response = client.post(
        "/api/settings",
        json={"openrouterModel": "x-ai/grok-4"},
    )
    assert response.status_code == 422
    assert ":free" in response.json()["detail"]


def test_openai_key_is_saved_for_opt_in_paid_provider(monkeypatch, tmp_path):
    monkeypatch.setattr("app.main.set_key", lambda *args, **kwargs: None)
    monkeypatch.setattr("app.main.Path", lambda *args, **kwargs: tmp_path / "backend" / "app" / "main.py")
    response = client.post(
        "/api/settings",
        json={"openaiApiKey": "secret-value", "openaiModel": "gpt-4.1"},
    )
    assert response.status_code == 200
    assert "secret-value" not in response.text


def test_default_openai_model_does_not_block_other_provider_settings(monkeypatch, tmp_path):
    monkeypatch.setattr("app.main.set_key", lambda *args, **kwargs: None)
    monkeypatch.setattr("app.main.Path", lambda *args, **kwargs: tmp_path / "backend" / "app" / "main.py")
    response = client.post(
        "/api/settings",
        json={"anthropicApiKey": "secret-value", "openaiModel": "gpt-4o-mini"},
    )
    assert response.status_code == 200
    assert "secret-value" not in response.text


def test_non_code_groq_model_is_rejected():
    response = client.post(
        "/api/settings",
        json={"groqModel": "whisper-large-v3"},
    )
    assert response.status_code == 422
    assert "free-code model list" in response.json()["detail"]


def test_extracts_groq_responses_output():
    from app.providers import _extract_responses_text

    payload = {
        "output": [
            {
                "type": "message",
                "content": [{"type": "output_text", "text": "function setup() {}"}],
            }
        ]
    }
    assert _extract_responses_text(payload) == "function setup() {}"


def test_gemini_retries_service_unavailable(monkeypatch):
    import io
    import urllib.error

    attempts = 0

    class Response(io.BytesIO):
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            self.close()

    def fake_urlopen(*_args, **_kwargs):
        nonlocal attempts
        attempts += 1
        if attempts < 3:
            raise urllib.error.HTTPError("url", 503, "Unavailable", {}, None)
        return Response(
            json.dumps(
                {
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "text": (
                                            'function setup(){createCanvas(100,100,WEBGL);}'
                                            'function draw(){brush.set("HB","black",1);brush.circle(0,0,10);}'
                                        )
                                    }
                                ]
                            }
                        }
                    ]
                }
            ).encode()
        )

    monkeypatch.setattr("app.providers.urllib.request.urlopen", fake_urlopen)
    monkeypatch.setattr("app.providers.time.sleep", lambda *_args: None)
    result = GeminiProvider("test-key", "gemini-3.5-flash-lite").generate("circle")
    assert attempts == 3
    assert result.provider == "gemini"



def test_manual_film_refine_prompt_and_import_round_trip():
    plan = {"title": "T", "scenes": [{"title": "A", "summary": "s", "duration": 5, "dialogue": "x", "claudePrompt": "BIG"}]}
    prompt = client.post("/api/story/refine-prompt", json={"story": "s", "plan": plan, "instruction": "more subtitles"}).json()["prompt"]
    assert "more subtitles" in prompt and "BIG" not in prompt
    reply = '```json\n{"title":"T","scenes":[{"title":"A","summary":"s","duration":5,"dialogue":"hello"}]}\n```'
    imported = client.post("/api/story/import", json={"text": reply})
    assert imported.status_code == 200 and imported.json()["scenes"][0]["claudePrompt"]
    assert client.post("/api/story/import", json={"text": "no json here"}).status_code == 422


def test_film_import_keeps_every_scene_and_long_durations():
    scenes = [{"title": f"S{i}", "summary": "s", "duration": 146, "dialogue": []} for i in range(20)]
    imported = client.post("/api/story/import", json={"text": json.dumps({"title": "T", "scenes": scenes})}).json()
    assert len(imported["scenes"]) == 20
    assert imported["scenes"][-1]["duration"] == 146
