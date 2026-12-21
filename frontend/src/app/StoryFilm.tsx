import { useEffect, useRef, useState } from "react";
import { clearAssets, deleteProject, downloadModel, generateSketch, listAssets, listProjects, loadProject, planStory, refineFilm, refineSketch, saveProject, searchModels, type Asset, type Candidate, type FilmExportSettings, type FilmPlan } from "../lib/api";
import { buildFilmBundle, makeFilmArtifact, parseFilmReply, readFilmBundle } from "../lib/filmArtifact";

type Model = { url: string; clip: string; camera: string; clips?: string[] };
type Slot = { code: string; status: string; model?: Model };
type FilmSnapshot = { label: string; story: string; plan: FilmPlan; slots: Slot[]; exportSettings: FilmExportSettings };

const DEFAULT_EXPORT_SETTINGS: FilmExportSettings = { width: 960, height: 640, fps: 30, subtitles: true };

function makeSceneDraft(index: number, title = `Scene ${index + 1}`): FilmPlan["scenes"][number] {
  return {
    title,
    summary: "Describe what happens in this scene.",
    direction: "",
    duration: 8,
    transition: "cut",
    dialogue: [],
    claudePrompt: `You are an expert 2D animator. Create scene ${index + 1}. Show: Describe this scene. The scene lasts 8 seconds. Keep the existing film's character designs and visual style. Return a complete p5.js 2.4 sketch with setup() and draw(). Do not draw subtitles; Astrax adds them.`,
  };
}

const SAMPLE =
  'A lonely lighthouse keeper named Mira lives on a rocky island. At dusk she lights the great lamp, and the beam sweeps across a calm, purple sea. She whispers, "Another quiet night."\n\nSuddenly a storm rolls in. Huge waves crash against the rocks and lightning splits the sky. Mira holds the lamp steady, shouting, "I won\'t let the light go out!"\n\nAt dawn the storm clears. A small fishing boat floats safely into the harbor, its sailor waving up at the lighthouse. Mira smiles and says, "Welcome home."';

export function StoryFilm() {
  const [story, setStory] = useState("");
  const [plan, setPlan] = useState<FilmPlan | null>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [sel, setSel] = useState(0);
  const [view, setView] = useState<"canvas" | "code">("canvas");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [caption, setCaption] = useState("");
  const [fade, setFade] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportSettings, setExportSettings] = useState<FilmExportSettings>(DEFAULT_EXPORT_SETTINGS);
  const [progress, setProgress] = useState("");
  const [refineText, setRefineText] = useState("");
  const [assets, setAssets] = useState<Asset[]>([]);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Candidate[]>([]);
  const [projects, setProjects] = useState<{ name: string; title: string; updated: number }[]>([]);
  const [projectName, setProjectName] = useState("");
  const [projectMessage, setProjectMessage] = useState("");
  const [filmRefineText, setFilmRefineText] = useState("");
  const [fitAnimation, setFitAnimation] = useState(true);
  const [narrate, setNarrate] = useState(false);
  const [voiceName, setVoiceName] = useState("");
  const [voiceRate, setVoiceRate] = useState(1.05);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const load = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      const preferred = ["Ryan", "Sonia", "Guy", "Aria"].map((n) => list.find((v) => v.name.includes(n) && v.name.includes("Natural"))).find(Boolean);
      if (preferred) setVoiceName((current) => current || preferred.name);
    };
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);
  const [activity, setActivity] = useState<string[]>([]);
  const [filmHistory, setFilmHistory] = useState<FilmSnapshot[]>([]);
  const [previewError, setPreviewError] = useState("");
  useEffect(() => { listAssets().then((r) => setAssets(r.assets)).catch(() => undefined); }, []);
  useEffect(() => { listProjects().then((r) => setProjects(r.projects)).catch(() => undefined); }, []);
  const frame = useRef<HTMLIFrameElement>(null);
  const stop = useRef(false);
  const pausePlayback = useRef(false);
  const artifactFile = useRef<HTMLInputElement>(null);

  const scene = plan?.scenes[sel];
  const slot = slots[sel];

  const patchScene = (i: number, patch: object) =>
    setPlan((p) => p && { ...p, scenes: p.scenes.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const patchSlot = (i: number, patch: Partial<Slot>) =>
    setSlots((s) => s.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const rememberFilm = (label: string) => {
    if (!plan) return;
    setFilmHistory((items) => [...items, { label, story, plan, slots, exportSettings }].slice(-20));
  };

  const undoFilmChange = () => {
    const previous = filmHistory[filmHistory.length - 1];
    if (!previous) return;
    setStory(previous.story);
    setPlan(previous.plan);
    setSlots(previous.slots);
    setExportSettings(previous.exportSettings);
    setFilmHistory((items) => items.slice(0, -1));
    setProjectMessage(`Undid: ${previous.label}`);
    setActivity((items) => [`Undid: ${previous.label}`, ...items].slice(0, 8));
    setError("");
  };

  const slugify = (value: string) =>
    value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "untitled-film";

  const saveCurrentProject = async () => {
    if (!plan) return;
    const name = slugify(projectName || plan.title);
    setProjectName(name); setBusy("Saving project…"); setError("");
    try {
      await saveProject(name, { story, plan, slots, exportSettings });
      setProjects((items) => [{ name, title: plan.title, updated: Date.now() }, ...items.filter((item) => item.name !== name)]);
      setProjectMessage(`Saved ${name}.`);
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      setActivity((items) => [`FAILED: ${message}`, ...items].slice(0, 8));
    }
    setBusy("");
  };

  const openProject = async (name: string) => {
    setBusy("Loading project…"); setError("");
    try {
      const project = await loadProject(name);
      setProjectName(project.name); setStory(project.story); setPlan(project.plan); setSlots(project.slots); setExportSettings(project.exportSettings ?? DEFAULT_EXPORT_SETTINGS); setSel(0);
      setProjectMessage(`Loaded ${name}. Downloaded 3D files may need to be downloaded again after a server restart.`);
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  };

  const removeProject = async () => {
    if (!projectName || !window.confirm(`Delete project "${projectName}"?`)) return;
    await deleteProject(projectName);
    setProjects((items) => items.filter((item) => item.name !== projectName));
    setProjectName(""); setProjectMessage("Project deleted.");
  };

  const addScene = () => {
    if (!plan) return;
    rememberFilm("added a scene");
    const index = plan.scenes.length;
    const nextScene = makeSceneDraft(index);
    setPlan({ ...plan, scenes: [...plan.scenes, nextScene] });
    setSlots([...slots, { code: "", status: "Needs code" }]);
    setSel(index);
    setProjectMessage(`Added scene ${index + 1}.`);
  };

  const duplicateScene = () => {
    if (!scene || !plan) return;
    rememberFilm(`duplicated scene ${sel + 1}`);
    const index = sel + 1;
    const copy = { ...scene, title: `${scene.title} (copy)`, dialogue: scene.dialogue.map((line) => ({ ...line })) };
    const nextScenes = [...plan.scenes];
    nextScenes.splice(index, 0, copy);
    const nextSlots = [...slots];
    nextSlots.splice(index, 0, { ...(slots[sel] ?? { code: "", status: "Needs code" }) });
    setPlan({ ...plan, scenes: nextScenes });
    setSlots(nextSlots);
    setSel(index);
    setProjectMessage(`Duplicated scene ${sel + 1}.`);
  };

  const moveScene = (offset: -1 | 1) => {
    if (!plan) return;
    const destination = sel + offset;
    if (destination < 0 || destination >= plan.scenes.length) return;
    rememberFilm(`moved scene ${sel + 1}`);
    const nextScenes = [...plan.scenes];
    const nextSlots = [...slots];
    [nextScenes[sel], nextScenes[destination]] = [nextScenes[destination], nextScenes[sel]];
    [nextSlots[sel], nextSlots[destination]] = [nextSlots[destination], nextSlots[sel]];
    setPlan({ ...plan, scenes: nextScenes });
    setSlots(nextSlots);
    setSel(destination);
  };

  const removeScene = () => {
    if (!plan || plan.scenes.length <= 1 || !scene) return;
    rememberFilm(`deleted scene ${sel + 1}`);
    setPlan({ ...plan, scenes: plan.scenes.filter((_, index) => index !== sel) });
    setSlots(slots.filter((_, index) => index !== sel));
    setSel(Math.min(sel, plan.scenes.length - 2));
    setProjectMessage(`Deleted scene ${sel + 1}.`);
  };

  const split = async () => {
    setBusy("Splitting your story into scenes…"); setError("");
    try {
      const result = await planStory(story);
      setPlan(result); setSel(0);
      setSlots(result.scenes.map(() => ({ code: "", status: "Needs code" })));
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  };

  const refineFilmPlan = async () => {
    if (!plan) return;
    if (!filmRefineText.trim()) { setError("Type what you want changed in the box first (for example: add more subtitle lines)."); return; }
    const request = filmRefineText.trim();
    rememberFilm("film refinement");
    setBusy("Refining the film plan and subtitles…"); setError("");
    setActivity((items) => [`Started film refinement: ${request}`, ...items].slice(0, 8));
    try {
      const revised = await refineFilm(story, plan, request);
      setPlan(revised);
      setSlots((current) => revised.scenes.map((_, index) => current[index] ?? { code: "", status: "Needs code" }));
      setFilmRefineText("");
      const source = [revised.provider, revised.model].filter(Boolean).join(" · ") || "local fallback";
      const message = `Refined by ${source}. Review the subtitles and save the project.`;
      setProjectMessage(message);
      setActivity((items) => [message, ...items].slice(0, 8));
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      setActivity((items) => [`FAILED: ${message}`, ...items].slice(0, 8));
    }
    setBusy("");
  };

  const SETTINGS_HINT =
    "Edit this film scene's settings and return ONLY the updated JSON in one ```json block. Keep the same keys. " +
    "dialogue is the subtitle script: a list of {\"t\": start-second, \"text\": line}; each line stays until the next one starts. " +
    "Every t must be increasing and less than duration (2 to 60 whole seconds). transition is fade, dissolve or cut. " +
    "Subtitles should narrate the full scene (setting, action, emotion, story meaning). Voice pacing: each line at most 14 words, spoken at about 2.5 words per second; " +
    "the next t must be >= this t + words/2.5 + 0.4 so the voice never overlaps, and duration should cover all speech plus about 1 second (shorten lines rather than overrun). " +
    "Change only what my request needs.\n\nMY REQUEST: ";

  const copySceneSettings = async () => {
    if (!scene) return;
    const settings = { title: scene.title, summary: scene.summary, direction: scene.direction ?? "", duration: scene.duration, transition: scene.transition, dialogue: scene.dialogue };
    const request = refineText.trim() || "(describe the change here)";
    try {
      await navigator.clipboard.writeText(`${SETTINGS_HINT}${request}\n\n\`\`\`json\n${JSON.stringify(settings, null, 2)}\n\`\`\``);
      setError("");
      setProgress(`Scene ${sel + 1} settings copied. Paste into any AI, then click Paste settings with its JSON reply.`);
    } catch (e) { setError((e as Error).message); }
  };

  const pasteSceneSettings = async () => {
    if (!scene) return;
    try {
      const raw = (await navigator.clipboard.readText()).replace(/```(?:json)?/g, "");
      const start = raw.indexOf("{");
      const end = raw.lastIndexOf("}");
      if (start < 0 || end <= start) throw new Error("The clipboard has no JSON settings. Copy the AI's JSON reply first.");
      const data = JSON.parse(raw.slice(start, end + 1));
      const duration = Math.min(60, Math.max(2, Math.round(Number(data.duration ?? scene.duration)) || scene.duration));
      if (data.dialogue !== undefined && !Array.isArray(data.dialogue)) throw new Error("dialogue must be a list of {t, text} lines.");
      const dialogue = (data.dialogue ?? scene.dialogue)
        .filter((line: { text?: unknown }) => line && typeof line.text === "string" && line.text.trim())
        .map((line: { t?: unknown; text: string }) => ({ t: Math.min(Math.max(0, Number(line.t) || 0), Math.max(0, duration - 0.5)), text: line.text.trim() }))
        .sort((a: { t: number }, b: { t: number }) => a.t - b.t);
      rememberFilm(`pasted settings for scene ${sel + 1}`);
      patchScene(sel, {
        title: typeof data.title === "string" && data.title.trim() ? data.title.trim() : scene.title,
        summary: typeof data.summary === "string" ? data.summary : scene.summary,
        direction: typeof data.direction === "string" ? data.direction : scene.direction,
        duration,
        transition: ["fade", "dissolve", "cut"].includes(data.transition) ? data.transition : scene.transition,
        dialogue,
      });
      const message = `Applied pasted settings to scene ${sel + 1}: ${dialogue.length} subtitle lines, ${duration}s. Use Undo last film change to revert.`;
      setError(""); setProjectMessage(message);
      setActivity((items) => [message, ...items].slice(0, 8));
    } catch (e) { setError((e as Error).message); }
  };

  const paceScene = (s: { duration: number; dialogue: { t: number; text: string }[] }) => {
    const lines = s.dialogue.filter((l) => l.text.trim());
    if (!lines.length) return null;
    let t = 0.5;
    const dialogue = lines.map((l) => {
      const words = l.text.trim().split(/\s+/).length;
      const speak = (words / 2.5 + (l.text.match(/[,.;:!?]/g)?.length ?? 0) * 0.15) / voiceRate;
      const line = { t: Math.round(t * 10) / 10, text: l.text };
      t += speak + 0.4;
      return line;
    });
    const duration = Math.min(60, Math.max(2, Math.ceil(t + 0.6)));
    return { duration, dialogue: dialogue.filter((l) => l.t < duration - 0.5) };
  };

  const autoPace = (all: boolean) => {
    if (!plan) return;
    rememberFilm(all ? "auto-paced all scenes" : `auto-paced scene ${sel + 1}`);
    let changed = 0;
    plan.scenes.forEach((s, i) => {
      if (!all && i !== sel) return;
      const paced = paceScene(s);
      if (paced) { patchScene(i, paced); changed++; }
    });
    setProjectMessage(`Auto-paced ${changed} scene(s) from estimated speech time at rate ${voiceRate}. Undo last film change reverts it.`);
  };

  const commitDuration = (value: number) => {
    if (!scene) return;
    const next = Math.min(60, Math.max(2, Math.round(value) || scene.duration));
    if (next === scene.duration) return;
    rememberFilm(`scene ${sel + 1} duration ${scene.duration}s → ${next}s`);
    const ratio = next / scene.duration;
    patchScene(sel, {
      duration: next,
      dialogue: scene.dialogue.map((line) => ({ ...line, t: Math.round(line.t * ratio * 10) / 10 })),
    });
    setProjectMessage(`Scene ${sel + 1} is now ${next}s; subtitle times were scaled to match.`);
  };

  const updateExportSettings = (value: string) => {
    const [width, height] = value.split("x").map(Number);
    if ([960, 1280, 1920].includes(width) && [640, 720, 1080].includes(height)) {
      setExportSettings((current) => ({ ...current, width: width as FilmExportSettings["width"], height: height as FilmExportSettings["height"] }));
    }
  };

  const togglePlaybackPause = () => {
    const nextPaused = !pausePlayback.current;
    pausePlayback.current = nextPaused;
    setPaused(nextPaused);
    frame.current?.contentWindow?.postMessage({ channel: "p5-brush-run", type: nextPaused ? "pause" : "play" }, "*");
    if (narrate && "speechSynthesis" in window) {
      if (nextPaused) window.speechSynthesis.pause();
      else window.speechSynthesis.resume();
    }
  };

  const stopFilm = () => {
    stop.current = true;
    pausePlayback.current = false;
    setPaused(false);
    frame.current?.contentWindow?.postMessage({ channel: "p5-brush-run", type: "play" }, "*");
    window.speechSynthesis?.cancel();
  };

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const postRun = (s: Slot, seconds?: number) =>
    new Promise<boolean>((resolve) => {
      const win = frame.current?.contentWindow;
      if (!win) return resolve(false);
      // Stretch/shrink the scene's own loop so one pass fills the scene duration instead of repeating.
      const loop = Number(s.code.match(/STUDIO_LOOP_SECONDS\s*=\s*([\d.]+)/)?.[1]);
      const tempoSpeed = fitAnimation && seconds && loop > 0 ? Math.min(1, Math.max(0.6, loop / seconds)) : 1;
      const onMsg = (ev: MessageEvent) => {
        if (ev.data?.channel === "p5-brush-preview" && ev.data.type === "error") {
          setPreviewError(String(ev.data.message || "The canvas reported an unknown error."));
          setActivity((items) => [`Canvas error: ${String(ev.data.message || "unknown error")}`, ...items].slice(0, 8));
          window.removeEventListener("message", onMsg);
          resolve(false);
        }
        if (ev.data?.channel === "p5-brush-preview" && ev.data.type === "ready") {
          setPreviewError("");
          window.removeEventListener("message", onMsg);
          // Restart the animation clock now so it lines up with the subtitle timer (setup/loading time is excluded).
          if (!s.model) win.postMessage({ channel: "p5-brush-run", type: "tempo", speed: tempoSpeed, reset: true }, "*");
          resolve(true);
        }
      };
      window.addEventListener("message", onMsg);
      if (!s.model) win.postMessage({ channel: "p5-brush-run", type: "tempo", speed: tempoSpeed }, "*");
      if (s.model) win.postMessage({ channel: "p5-brush-run", type: "model", model: s.model }, "*");
      else win.postMessage({ channel: "p5-brush-run", type: "run", code: s.code }, "*");
      setTimeout(() => { window.removeEventListener("message", onMsg); resolve(false); }, s.model ? 30000 : 6000);
    });

  const runScene = async (s: Slot, seconds: number | undefined = scene?.duration) => {
    const el = frame.current;
    if (!el || !(s.code || s.model)) return false;
    setPreviewError("");
    const want = s.model ? "/model.html" : "/preview.html?v=3";
    if (!el.src.endsWith(want)) {
      await new Promise<void>((done) => { el.onload = () => done(); el.src = want; setTimeout(done, 8000); });
    }
    return postRun(s, seconds);
  };

  const preview = async () => { setView("canvas"); if (slot) await runScene(slot); };

  const selectScene = async (index: number) => {
    if (!plan || index < 0 || index >= plan.scenes.length) return;
    setSel(index);
    const target = slots[index];
    if (target?.code || target?.model) {
      setView("canvas");
      await runScene(target, plan.scenes[index].duration);
    }
  };

  const fixPreview = async () => {
    if (!scene || !slot?.code || !previewError) return;
    const exactError = previewError;
    const originalCode = slot.code;
    rememberFilm(`fixed preview error in scene ${sel + 1}`);
    setBusy("Fixing the canvas error with AI…"); setError(""); setPreviewError("");
    setActivity((items) => [`Started AI fix for scene ${sel + 1}: ${exactError}`, ...items].slice(0, 8));
    try {
      const result = await refineSketch(
        scene.summary,
        slot.code,
        `The preview failed with this exact error: ${exactError}\n`
          + "Fix the root cause. Preserve the scene, story, composition, palette, characters, animation and timing. "
          + "Return the complete corrected p5.js program only.",
          true,
      );
      const source = [result.provider, result.model].filter(Boolean).join(" · ") || "unknown model";
      const candidate = { code: result.code, status: `Fixed by ${source}` };
      const valid = await runScene(candidate);
      if (!valid) {
        await runScene({ code: originalCode, status: "Original Claude code restored" });
        patchSlot(sel, { code: originalCode, status: "Original Claude code restored" });
        setPreviewError(exactError);
        throw new Error(`The ${source} repair failed preview validation. The original Claude code was restored.`);
      }
      patchSlot(sel, { code: result.code, status: `Fixed by ${source}`, model: undefined });
      setActivity((items) => [`Fixed scene ${sel + 1} with ${source}. Changes committed only after preview validation passed.`, ...items].slice(0, 8));
      setProjectMessage(`Scene ${sel + 1} repaired by ${source}. Original code remains available in Undo.`);
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      setActivity((items) => [`FAILED AI fix: ${message}`, ...items].slice(0, 8));
    }
    setBusy("");
  };

  const assetBlock = () =>
    assets.length
      ? "3D ASSET LIBRARY (verified downloads, played by my app's 3D player):\n" +
        assets.map((a) => `- id ${a.id}: "${a.name}" | clips: ${a.clips.join(", ") || "none (static)"} | size ${a.size.join("x") || "?"} | ${a.rigged ? "rigged" : "not rigged"}`).join("\n")
      : "3D ASSET LIBRARY: empty.";

  const copyPrompt = () => {
    if (!scene) return;
    const prompt = [
      "You are an expert 2D animator. Create one complete, polished scene for Astrax Story → Film.",
      `Film: ${plan?.title ?? "Untitled film"}`,
      `Scene ${sel + 1}: ${scene.title}`,
      `Story: ${scene.summary}`,
      scene.direction ? `Visual direction: ${scene.direction}` : "",
      `Duration: ${scene.duration} seconds. Keep STUDIO_LOOP_SECONDS equal to this duration.`,
      "Use p5.js 2.4 global mode with setup() and draw(). The first frame must be visibly composed, not blank or faded up from black. Preserve named story details and any established character design. Use deterministic setup-time randomness; no random layout changes in draw(). Do not draw subtitles; Astrax burns them in separately.",
      "Return only a complete ```javascript code block. No explanation, progress notes, or TODOs.",
      assetBlock(),
    ].filter(Boolean).join("\n\n");
    void navigator.clipboard.writeText(prompt).then(() => setProgress(`Scene ${sel + 1} animation prompt copied.`)).catch((error) => setError((error as Error).message));
  };

  const copySceneRefinePrompt = async () => {
    if (!scene || !slot?.code) { setError("This scene has no code yet. Generate or paste code before refining it."); return; }
    if (!refineText.trim()) { setError("Type what you want changed in this scene first (for example: make the waves bigger)."); return; }
    const text = [
      "You are an expert creative coder and 2D animator. Below is the CURRENT p5.js code for one scene of my animated film. Apply my requested change and return the complete updated program.",
      "",
      "=== MY REQUEST ===",
      refineText.trim(),
      "",
      "=== SCENE CONTEXT ===",
      `Film: ${plan?.title ?? ""}`,
      `Scene ${sel + 1}: ${scene.title}`,
      `Summary: ${scene.summary}`,
      scene.direction ? `Direction: ${scene.direction}` : "",
      `Duration: ${scene.duration}s (the code already loops on STUDIO_LOOP_SECONDS; keep that constant matching the duration)`,
      "",
      "=== RULES ===",
      "1. Change ONLY what my request needs. Keep every unrelated character, shape, palette constant, timing, helper function and animation beat exactly as it is. Do not simplify, shorten, rename or reorganize working code.",
      "2. Runtime is p5.js 2.4.0 in global mode with function setup() and function draw(), createCanvas(960, 640) 2D, never noLoop(). Use p5 2.x syntax only: curves take ONE point per call (bezierVertex(x1,y1); bezierVertex(x2,y2); bezierVertex(x3,y3), never the 6-argument 1.x form). No preload(), imports, external files or images.",
      "3. Do not reference brush or p5.brush. Do NOT draw subtitles, captions or titles (the app adds them).",
      "4. Keep the same studio-quality look: layered backgrounds, lighting and glow, detailed shapes, secondary motion. Keep the first line as const STUDIO_LOOP_SECONDS = <duration>;",
      "5. The result must be a complete, runnable program, not a diff or a fragment.",
      "",
      "=== CURRENT CODE ===",
      "```javascript",
      slot.code,
      "```",
      "",
      "=== OUTPUT FORMAT (strict, my app parses it automatically) ===",
      "Reply with ONE ```javascript code block containing the full updated program. No explanation before or after.",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setError("");
      setProgress("Scene refine prompt copied. Paste it into Claude or Gemini, then click Paste Claude reply.");
    } catch (e) { setError((e as Error).message); }
  };

  const [batch, setBatch] = useState(0);
  const pending = () => (plan?.scenes ?? []).map((_, i) => i).filter((i) => !(slots[i]?.code || slots[i]?.model));
  const nextBatch = () => { const p = pending(); return batch ? p.slice(0, batch) : p; };

  const filmPrompt = () => {
    if (!plan) return "";
    const todo = nextBatch();
    const doneCode = slots.find((s) => s?.code)?.code.split("\n").slice(0, 30).join("\n");
    const catalog = (plan.catalog ?? []).map((c) => `- catalog:${c.id}: ${c.label}`).join("\n");
    const scenes = todo.map((i) => [plan.scenes[i], i] as const).map(([s, i]) =>
      `=== SCENE ${i + 1} === "${s.title}" | duration ${s.duration}s\n${s.summary}\n${s.direction ? `Direction: ${s.direction}\n` : ""}`).join("\n");
    return [
      `You are an expert 2D animator and film director. Create polished, story-driven animation for scene${todo.length > 1 ? "s" : ""} ${todo.map((i) => i + 1).join(", ")} of ${plan.scenes.length} of "${plan.title}". Complete every requested scene in one reply. Do not include reasoning, progress updates, or questions.`,
      doneCode ? `CONTINUITY: earlier scenes are already done. Reuse exactly this palette/character style (start of an earlier scene):\n${doneCode}\n` : "",
      "",
      "FILM SCENES:",
      scenes,
      "",
      "HOW MY APP PLAYS EACH SCENE (choose per scene):",
      "A) p5.js sketch (default): global mode with function setup() and function draw(). No imports, no external files or images. createCanvas(960, 640) (2D renderer), never noLoop().",
      "   Runtime is p5.js 2.4.0: use p5 2.x syntax only. Curves take ONE point per call: bezierVertex(x1,y1); bezierVertex(x2,y2); bezierVertex(x3,y3) (never the 6-argument 1.x form); quadraticVertex(cx,cy); quadraticVertex(x,y). No preload() or other removed 1.x APIs. Keep full art quality; only the call syntax changes.",
      "   This is a normal 2D scene: do not reference brush or p5.brush. p5.brush is only for separate WEBGL brush scenes.",
      "   First line: const STUDIO_LOOP_SECONDS = <that scene's duration>; and drive all animation from t = (millis() / 1000) % STUDIO_LOOP_SECONDS.",
      "   Do NOT draw subtitles, captions or titles (the app adds them). Put key colors/timings in named constants at the top.",
      "   Studio-quality look: layered painted backgrounds with atmospheric depth, clear foreground/midground/background separation, motivated lighting, detailed recognizable characters, secondary motion, camera movement, and distinct visual beats.",
      "   Preserve the same character designs, costume details, proportions, and palette throughout the film. Do not replace named story events with generic scenery.",
      "   The first rendered frame must already show a visible part of the requested scene. Do not start with a blank/solid-black frame or fade up from black; Astrax validates the first frame.",
      "   Use deterministic setup-time randomness for layouts. Do not call random() in draw() for major shapes or character positions; this causes distracting flicker.",
      "B) 3D model (only when a ready model clearly is the scene's main subject): reply with ONE line of JSON instead of code:",
      '   {"asset":"<id from the lists below>","clip":"<clip name or empty>","camera":"orbit|fly|static"}',
      "",
      assetBlock(),
      "FREE CATALOG (always available; clip names unknown, leave clip empty):",
      catalog || "(none)",
      "",
      "REPLY FORMAT (strict, my app parses it automatically):",
      "For every requested scene, output exactly `=== SCENE n ===` on its own line, then one complete ```javascript code block (A) or one JSON line (B). Never add commentary between sections.",
      "After the scene code blocks, output `=== SETTINGS ===` followed by one valid JSON object per requested scene. Each object must contain title, summary, direction, duration, transition, and dialogue. dialogue is the complete subtitle narration as [{\"t\": number, \"text\": string}]. Keep subtitle lines <=14 words, strictly ordered, non-overlapping at about 2.5 words/second, and inside the scene duration. Duration must cover the spoken lines plus a short ending beat.",
      "At the very end you may add `=== MODELS ===` followed by up to 5 short Sketchfab search terms, one per line.",
    ].join("\n");
  };

  const copyFilm = async () => {
    if (!nextBatch().length) { setProgress("All scenes already have content."); return; }
    await navigator.clipboard.writeText(filmPrompt()); setError("");
    setProgress(`Copied prompt for scene${nextBatch().length > 1 ? "s" : ""} ${nextBatch().map((i) => i + 1).join(", ")} — paste into Claude.`);
  };

  const applyFilmText = async (text: string, label = "pasted AI film reply") => {
    const parsed = parseFilmReply(text);
    if (parsed.artifact) {
      rememberFilm("imported film artifact");
      setStory(parsed.artifact.story);
      setPlan(parsed.artifact.plan);
      setSlots(parsed.artifact.slots as Slot[]);
      setProjectName(parsed.artifact.name || parsed.artifact.plan.title);
      setExportSettings(parsed.artifact.exportSettings ?? DEFAULT_EXPORT_SETTINGS);
      setSel(0);
      setError("");
      setProjectMessage(`Imported ${parsed.artifact.plan.scenes.length} scenes from the project artifact.`);
      return;
    }
    if (!plan) throw new Error("Create or import a film project before pasting scene replies.");

    const highestIndex = Math.max(
      -1,
      ...parsed.codeByScene.keys(),
      ...parsed.modelByScene.keys(),
      ...parsed.settings.map((item) => item.index),
    );
    if (highestIndex < 0 && !parsed.settings.length) {
      throw new Error("No project JSON, scene code, model selection, or settings JSON was found.");
    }

    const nextScenes = [...plan.scenes];
    const nextSlots = [...slots];
    while (nextScenes.length <= highestIndex) {
      nextScenes.push(makeSceneDraft(nextScenes.length));
      nextSlots.push({ code: "", status: "Needs code" });
    }
    while (nextSlots.length < nextScenes.length) nextSlots.push({ code: "", status: "Needs code" });
    let applied = 0;

    for (const { index, settings } of parsed.settings) {
      const current = nextScenes[index];
      if (!current) continue;
      const duration = Math.min(60, Math.max(2, Math.round(Number(settings.duration) || current.duration)));
      const dialogueInput = Array.isArray(settings.dialogue) ? settings.dialogue : current.dialogue;
      const dialogue = dialogueInput
        .filter((line) => line && typeof line.text === "string" && line.text.trim())
        .map((line) => ({
          t: Math.min(Math.max(0, Number(line.t) || 0), Math.max(0, duration - 0.5)),
          text: line.text.trim(),
        }))
        .sort((a, b) => a.t - b.t);
      nextScenes[index] = {
        ...current,
        title: typeof settings.title === "string" && settings.title.trim() ? settings.title.trim() : current.title,
        summary: typeof settings.summary === "string" ? settings.summary : current.summary,
        direction: typeof settings.direction === "string" ? settings.direction : current.direction,
        duration,
        transition: ["fade", "dissolve", "cut"].includes(settings.transition ?? "") ? settings.transition! : current.transition,
        dialogue,
      };
      applied += 1;
    }

    for (const [index, code] of parsed.codeByScene) {
      if (index >= nextScenes.length) continue;
      nextSlots[index] = { code, status: "Imported AI code", model: undefined };
      applied += 1;
    }

    for (const [index, selected] of parsed.modelByScene) {
      const libraryAsset = assets.find((asset) => asset.id === selected.asset);
      const catalogAsset = plan.catalog?.find((asset) => `catalog:${asset.id}` === selected.asset);
      const camera = ["orbit", "fly", "static"].includes(selected.camera ?? "") ? selected.camera! : "fly";
      if (libraryAsset) {
        const clip = libraryAsset.clips.includes(selected.clip ?? "") ? selected.clip! : libraryAsset.clips[0] ?? "";
        nextSlots[index] = {
          code: "",
          status: `Imported 3D: ${libraryAsset.name}`,
          model: { url: libraryAsset.url, clip, camera, clips: libraryAsset.clips },
        };
        applied += 1;
      } else if (catalogAsset) {
        nextSlots[index] = {
          code: "",
          status: `Imported 3D: ${catalogAsset.label}`,
          model: { url: catalogAsset.url, clip: "", camera },
        };
        applied += 1;
      }
    }

    if (parsed.modelSearchTerms.length) {
      nextScenes[0] = {
        ...nextScenes[0],
        search: [...new Set([...(nextScenes[0].search ?? []), ...parsed.modelSearchTerms])],
      };
    }
    rememberFilm(label);
    setPlan({ ...plan, scenes: nextScenes });
    setSlots(nextSlots);
    setError("");
    setProgress(`Applied ${applied} settings, code, or model updates across ${nextScenes.length} scenes.`);
    setTimeout(() => setProgress(""), 5000);
    if (nextSlots[sel]?.code || nextSlots[sel]?.model) {
      setView("canvas");
      await runScene(nextSlots[sel], nextScenes[sel]?.duration);
    }
  };

  const pasteFilm = async () => {
    try { await applyFilmText(await navigator.clipboard.readText()); }
    catch (e) { setError((e as Error).message); }
  };

  const downloadFilmArtifact = () => {
    if (!plan) return;
    const name = slugify(projectName || plan.title);
    const artifact = makeFilmArtifact(name, story, plan, slots, exportSettings);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(artifact, null, 2)], { type: "application/json" }));
    link.download = `${name}.astrax.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setProjectMessage("Downloaded the editable film artifact with all scene settings, subtitles, and code.");
  };

  const downloadFilmBundle = async () => {
    if (!plan) return;
    const name = slugify(projectName || plan.title);
    setBusy("Bundling project and 3D assets…"); setError("");
    try {
      const artifact = makeFilmArtifact(name, story, plan, slots, exportSettings);
      const blob = await buildFilmBundle(artifact, assets);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${name}.astrax.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setProjectMessage("Downloaded the full project bundle with available 3D assets and attribution.");
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  };

  const copyFilmArtifact = async () => {
    if (!plan) return;
    const artifact = makeFilmArtifact(slugify(projectName || plan.title), story, plan, slots, exportSettings);
    const text = [
      "Edit this Astrax film project. Preserve all unrelated scene settings, subtitle timing, and code. Return the complete updated project JSON only, in one ```json block.",
      "",
      `REQUEST: ${filmRefineText.trim() || "(describe the project change here)"}`,
      "",
      "PROJECT JSON:",
      "```json",
      JSON.stringify(artifact, null, 2),
      "```",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setProgress("Copied the complete editable film artifact for AI editing.");
    } catch (e) { setError((e as Error).message); }
  };

  const importFilmFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = file.name.toLowerCase().endsWith(".zip")
        ? await readFilmBundle(file)
        : await file.text();
      await applyFilmText(text, "imported film file");
    }
    catch (e) { setError((e as Error).message); }
    event.target.value = "";
  };

  const applyAsset = async (a: Asset, camera = "fly", clip = a.clips[0] ?? "") => {
    rememberFilm(`assigned ${a.name}`);
    const model: Model = { url: a.url, clip, camera, clips: a.clips };
    patchSlot(sel, { model, status: `3D: ${a.name} (${a.license})` });
    setView("canvas");
    await runScene({ code: "", status: "", model });
  };

  const withToken = async <T,>(call: (token?: string) => Promise<T>): Promise<T> => {
    try { return await call(); }
    catch (e) {
      if ((e as { status?: number }).status !== 401) throw e;
      const token = window.prompt("Paste your Sketchfab API token (sketchfab.com → Settings → Password & API). Saved only on this computer.");
      if (!token?.trim()) throw e;
      return call(token.trim());
    }
  };

  const search = async (term = query) => {
    if (!term.trim()) return;
    setQuery(term); setBusy(`Searching Sketchfab for "${term}"…`); setError("");
    try { setFound((await withToken((t) => searchModels(term.trim(), t))).results); }
    catch (e) { setError((e as Error).message); }
    setBusy("");
  };

  const download = async (c: Candidate) => {
    setBusy(`Downloading and verifying "${c.name}"…`); setError("");
    try {
      const asset = await withToken((t) => downloadModel(c, t));
      setAssets((list) => [...list.filter((a) => a.id !== asset.id), asset]);
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  };

  const clear = async () => {
    await clearAssets();
    setAssets([]); setFound([]);
    setSlots((list) => list.map((s) => (s.model?.url.startsWith("/sketchfab-models/") ? { ...s, model: undefined, status: "Needs code" } : s)));
  };

  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text.startsWith("{") || /^```(json)?\s*\{/.test(text)) {
        const reply = JSON.parse(text.replace(/```(json)?/g, "").trim());
        if (Array.isArray(reply.search) && reply.search.length) {
          setError(""); await search(String(reply.search[0]));
          return;
        }
        const asset = assets.find((a) => a.id === reply.asset);
        if (!asset) throw new Error("Claude picked an asset that is not in your library. Download it first or re-copy the prompt.");
        const clip = asset.clips.includes(reply.clip) ? reply.clip : asset.clips[0] ?? "";
        setError(""); await applyAsset(asset, ["orbit", "fly", "static"].includes(reply.camera) ? reply.camera : "fly", clip);
        return;
      }
      const fenced = text.match(/```(?:javascript|js)?\s*\n([\s\S]*?)```/);
      const code = fenced ? fenced[1].trim() : text;
      if (!/function\s+draw/.test(code)) throw new Error("Clipboard doesn't look like p5 code (no draw() found).");
      patchSlot(sel, { code, status: "Code ready", model: undefined });
      setError(""); setView("canvas");
      await runScene({ code, status: "" });
    } catch (e) { setError((e as Error).message); }
  };

  const autoGenerate = async () => {
    if (!scene) return;
    setBusy(`Generating scene ${sel + 1} with the free models…`); setError("");
    rememberFilm(`generated scene ${sel + 1}`);
    try {
      const r = await generateSketch(scene.claudePrompt.split("REPLY FORMAT")[0].replace("{{ASSETS}}", "") + "Reply with only the code in a single javascript code block.");
      patchSlot(sel, { code: r.code, status: `Auto (${r.provider ?? "model"})`, model: undefined });
      setView("canvas");
      await runScene({ code: r.code, status: "" });
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  };

  const refine = async () => {
    if (!scene || !slot?.code) { setError("This scene has no code yet. Generate or paste code before refining it."); return; }
    if (!refineText.trim()) { setError("Type what you want changed in this scene first (for example: make the waves bigger)."); return; }
    setBusy(`Refining scene ${sel + 1}…`); setError("");
    rememberFilm(`refined scene ${sel + 1}`);
    try {
      const r = await refineSketch(scene.summary, slot.code, refineText);
      patchSlot(sel, { code: r.code, status: "Refined" });
      setRefineText("");
      await runScene({ ...slot, code: r.code });
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  };

  const pickModel = () => {
    const use = (u: string) => patchSlot(sel, { model: { url: u, clip: "", camera: "orbit" }, status: "3D model" });
    const url = window.prompt("URL of a .glb/.gltf model (leave blank to choose a file)") ?? "";
    if (url.trim()) return use(url.trim());
    const input = document.createElement("input");
    input.type = "file"; input.accept = ".glb,.gltf";
    input.onchange = () => input.files?.[0] && use(URL.createObjectURL(input.files[0]));
    input.click();
  };

  const playFilm = async (record: boolean, startAt = 0, endAt?: number) => {
    if (!plan) return;
    const allScenesReady = plan.scenes.every((_, index) => slots[index]?.code || slots[index]?.model);
    if (!allScenesReady && record) { setError("Generate or add a 2D/3D scene for every scene before exporting the full film."); return; }
    const ready = plan.scenes.map((_, i) => ({ s: slots[i], i })).filter((x) => (
      (x.s?.code || x.s?.model) && x.i >= startAt && (endAt === undefined || x.i <= endAt)
    ));
    if (!ready.length) { setError("Add code or a 3D model to a scene before playing."); return; }
    if (record && (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function")) {
      setError("Video recording is unavailable in this browser. Try a current version of Chrome or Edge.");
      return;
    }
    stop.current = false; setPlaying(true); setError(""); setView("canvas");
    pausePlayback.current = false; setPaused(false); setExporting(record);
    let recorder: MediaRecorder | null = null;
    const chunks: Blob[] = [];
    let raf = 0, current = "", alpha = 1, spoken = "";
    if (record) {
      const out = document.createElement("canvas");
      out.width = exportSettings.width; out.height = exportSettings.height;
      const ctx = out.getContext("2d")!;
      const paint = () => {
        const src = frame.current?.contentDocument?.querySelector("canvas") as HTMLCanvasElement | null;
        const { width, height } = out;
        ctx.fillStyle = "#000"; ctx.fillRect(0, 0, width, height);
        if (src) {
          const scale = Math.min(width / src.width, height / src.height);
          const drawWidth = src.width * scale, drawHeight = src.height * scale;
          ctx.globalAlpha = alpha;
          ctx.drawImage(src, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
          ctx.globalAlpha = 1;
        }
        if (current && exportSettings.subtitles) {
          const scale = Math.min(width / 960, height / 640);
          const fontSize = Math.round(28 * scale);
          const maxWidth = width * 0.9;
          ctx.font = `700 ${fontSize}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const words = current.split(/\s+/);
          const lines: string[] = [];
          let line = "";
          for (const word of words) {
            const candidate = line ? `${line} ${word}` : word;
            if (line && ctx.measureText(candidate).width > maxWidth) {
              lines.push(line);
              line = word;
            } else line = candidate;
          }
          if (line) lines.push(line);
          const lineHeight = fontSize * 1.22;
          const firstY = height * 0.91 - (lines.length - 1) * lineHeight;
          ctx.lineWidth = Math.max(3, fontSize * 0.18);
          ctx.lineJoin = "round";
          ctx.strokeStyle = "#000";
          ctx.fillStyle = "#fff";
          lines.forEach((subtitle, index) => {
            const y = firstY + index * lineHeight;
            ctx.strokeText(subtitle, width / 2, y, maxWidth);
            ctx.fillText(subtitle, width / 2, y, maxWidth);
          });
        }
        raf = requestAnimationFrame(paint);
      };
      paint();
      const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) { setPlaying(false); setExporting(false); setError("This browser does not support WebM video export."); return; }
      recorder = new MediaRecorder(out.captureStream(exportSettings.fps), { mimeType });
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.start();
    }
    for (const { s, i } of ready) {
      if (stop.current) break;
      const sc = plan.scenes[i];
      setSel(i); setProgress(`Scene ${i + 1} of ${plan.scenes.length}`);
      await runScene(s, sc.duration);
      if (pausePlayback.current) frame.current?.contentWindow?.postMessage({ channel: "p5-brush-run", type: "pause" }, "*");
      else frame.current?.contentWindow?.postMessage({ channel: "p5-brush-run", type: "play" }, "*");
      alpha = 1; setFade(0);
      let elapsed = 0;
      let last = performance.now();
      const total = sc.duration * 1000;
      const talking = () => narrate && "speechSynthesis" in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending);
      while ((elapsed < total || talking()) && !stop.current) {
        if (pausePlayback.current) {
          await sleep(80);
          last = performance.now();
          continue;
        }
        const now = performance.now();
        elapsed += now - last;
        last = now;
        const t = elapsed / 1000;
        const lineIndex = sc.dialogue.reduce((found, line, index) => (line.t <= t ? index : found), -1);
        const line = lineIndex >= 0 ? sc.dialogue[lineIndex] : undefined;
        const nextLine = lineIndex >= 0 ? sc.dialogue[lineIndex + 1] : undefined;
        current = line && (!nextLine || t < nextLine.t) ? line.text : "";
        if (current !== spoken) {
          spoken = current;
          if (narrate && current && "speechSynthesis" in window) {
            const u = new SpeechSynthesisUtterance(current);
            const v = window.speechSynthesis.getVoices().find((x) => x.name === voiceName);
            if (v) u.voice = v;
            u.rate = voiceRate;
            window.speechSynthesis.speak(u);
          }
        }
        setCaption(current);
        const left = total - elapsed;
        if (sc.transition !== "cut" && left > 0 && left < 500) { alpha = left / 500; setFade(1 - alpha); }
        await sleep(50);
      }
    }
    window.speechSynthesis?.cancel();
    current = ""; setCaption(""); setFade(0); setPlaying(false); setPaused(false); setExporting(false); setProgress("");
    pausePlayback.current = false;
    if (recorder) {
      recorder.onstop = () => {
        cancelAnimationFrame(raf);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
        a.download = `${plan.title.replace(/\W+/g, "-").toLowerCase() || "film"}.webm`;
        a.click();
      };
      recorder.stop();
    }
  };

  const readyCount = slots.filter((s) => s.code || s.model).length;
  const allScenesReady = Boolean(plan?.scenes.length && plan.scenes.every((_, index) => slots[index]?.code || slots[index]?.model));

  return (
    <div className="film-page">
      <aside className="film-side">
        <h2>Your story</h2>
        <div className="film-projects">
          <strong>Film projects</strong>
          <div className="film-row">
            <input className="film-grow" placeholder="Project name" value={projectName} onChange={(e) => setProjectName(e.target.value)} />
            <button className="button secondary" disabled={!plan || !!busy} onClick={saveCurrentProject}>Save</button>
          </div>
          <div className="film-row">
            <select className="film-grow" value="" onChange={(e) => e.target.value && openProject(e.target.value)}>
              <option value="">Open saved project…</option>
              {projects.map((project) => <option key={project.name} value={project.name}>{project.title}</option>)}
            </select>
            <button className="button secondary" disabled={!projectName || !!busy} onClick={removeProject}>Delete</button>
          </div>
          {projectMessage && <small>{projectMessage}</small>}
        </div>
        {plan?.provider && (
          <div className="film-provider">
            Story planner/refiner: <strong>{plan.provider}</strong>{plan.model ? ` · ${plan.model}` : ""}
          </div>
        )}
        <textarea rows={9} placeholder="Write or paste your whole story…" value={story} onChange={(e) => setStory(e.target.value)} />
        {plan && (
          <div className="film-refine">
            <strong>Refine this film</strong>
            <textarea rows={3} placeholder="Rewrite the complete narration/script, explain every visual beat, or change anything in the story…"
              value={filmRefineText} onChange={(e) => setFilmRefineText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && void refineFilmPlan()} />
            <button className="button secondary" disabled={!!busy} onClick={refineFilmPlan}>
              Refine complete script & film
            </button>
            <small>One model request updates the whole plan. Use the scene refine box for code changes.</small>
          </div>
        )}
        {activity.length > 0 && (
          <details className="film-activity">
            <summary>Activity log</summary>
            {activity.map((entry, index) => <div key={`${entry}-${index}`}>{entry}</div>)}
          </details>
        )}
        <div className="film-undo-row">
          <button className="button secondary" disabled={!filmHistory.length || !!busy} onClick={undoFilmChange}>
            Undo last film change
          </button>
          {filmHistory.length > 0 && <small>{filmHistory.length} version{filmHistory.length === 1 ? "" : "s"} available</small>}
        </div>
        <div className="film-actions">
          <button className="button primary" disabled={!story.trim() || !!busy} onClick={split}>Split into scenes</button>
          <button className="button secondary" onClick={() => setStory(SAMPLE)}>Sample story</button>
        </div>
        {busy && <p className="film-note">{busy}</p>}
        {error && <p className="film-error">{error}</p>}
        <div className="film-lib">
          <div className="film-row">
            <strong>3D library (temporary)</strong>
            <button className="button secondary" disabled={!assets.length} onClick={clear}>Clear all</button>
          </div>
          {assets.length === 0 && <small>Empty. Assets are one-time: stored in a temp folder, wiped on restart or Clear.</small>}
          {assets.map((a) => (
            <div key={a.id} className="film-asset">
              <span><strong>{a.name}</strong><small> {a.license} · {a.clips.length} clips · {a.rigged ? "rigged" : "static"}</small></span>
              <button className="button secondary" disabled={!plan} onClick={() => applyAsset(a)}>Use in scene {sel + 1}</button>
            </div>
          ))}
        </div>
        {plan && (
          <>
            <h3>{plan.title}</h3>
            <div className="film-row film-scene-actions">
              <button className="button primary" onClick={addScene}>Add scene</button>
              <button className="button secondary" onClick={duplicateScene}>Duplicate</button>
              <button className="button secondary" disabled={sel === 0} onClick={() => moveScene(-1)}>Move up</button>
              <button className="button secondary" disabled={sel >= plan.scenes.length - 1} onClick={() => moveScene(1)}>Move down</button>
              <button className="button secondary" disabled={plan.scenes.length <= 1} onClick={removeScene}>Delete</button>
            </div>
            <div className="film-scenes">
              {plan.scenes.map((s, i) => (
                <button key={i} className={`film-scene-btn ${i === sel ? "active" : ""}`} onClick={() => setSel(i)}>
                  <span className="film-num">{i + 1}</span>
                  <span className="film-scene-text">
                    <strong>{s.title}</strong>
                    <small>{s.duration}s · {slots[i]?.status}</small>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </aside>

      <section className="film-main">
        {error && <div className="film-error film-error-banner" role="alert"><strong>Operation failed:</strong> {error}</div>}
        {busy && (
          <div className="film-busy" role="status">
            <div className="film-progress-track"><div className="film-progress-bar" /></div>
            <span>{busy}</span>
          </div>
        )}
        <div className="film-project-bar">
          <strong>Film project</strong>
          <input placeholder="Project name" value={projectName} onChange={(e) => setProjectName(e.target.value)} />
          <button className="button secondary" disabled={!plan || !!busy} onClick={saveCurrentProject}>Save project</button>
          <select value="" onChange={(e) => e.target.value && openProject(e.target.value)}>
            <option value="">Open project…</option>
            {projects.map((project) => <option key={project.name} value={project.name}>{project.title}</option>)}
          </select>
          <button className="button secondary" disabled={!projectName || !!busy} onClick={removeProject}>Delete</button>
          <button className="button primary" disabled={!plan || !!busy} onClick={downloadFilmArtifact}>Export AI JSON</button>
          <button className="button secondary" disabled={!plan || !!busy} onClick={() => void downloadFilmBundle()}>Export full ZIP</button>
          <button className="button secondary" disabled={!plan || !!busy} onClick={copyFilmArtifact}>Copy for AI</button>
          <button className="button secondary" disabled={!!busy} onClick={() => artifactFile.current?.click()}>Import artifact / reply</button>
          <input ref={artifactFile} type="file" accept=".json,.txt,.zip,.astrax.json" hidden onChange={importFilmFile} />
          {projectMessage && <small>{projectMessage}</small>}
        </div>
        {!plan ? (
          <div className="film-empty">
            <h2>Story → Film</h2>
            <p>1. Write your story and split it into scenes.</p>
            <p>2. For each scene, copy the Claude prompt, get the code from claude.ai, and paste it back.</p>
            <p>3. Refine with the free models, edit subtitles and timing, then play or record the film.</p>
          </div>
        ) : (
          <>
            <div className="film-toolbar">
              <div className="film-tabs">
                <button className={view === "canvas" ? "active" : ""} onClick={() => setView("canvas")}>Canvas</button>
                <button className={view === "code" ? "active" : ""} onClick={() => setView("code")}>Code</button>
              </div>
              <div className="film-actions">
                {progress && <span className="film-note">{progress}</span>}
                <select value={batch} onChange={(e) => setBatch(Number(e.target.value))} title="Scenes per Claude prompt">
                  <option value={0}>All remaining scenes</option><option value={1}>1 scene per prompt</option><option value={2}>2 scenes per prompt</option><option value={3}>3 scenes per prompt</option><option value={4}>4 scenes per prompt</option>
                </select>
                <button className="button primary" onClick={copyFilm}>1. Copy Claude prompt{pending().length ? ` (${nextBatch().map((i) => i + 1).join(", ")})` : ""}</button>
                <button className="button primary" onClick={pasteFilm}>2. Paste Claude's reply</button>
                <button className="button primary" disabled={playing || !readyCount} onClick={() => playFilm(false, sel)}>Play from scene {sel + 1}</button>
                <button className="button primary" disabled={playing || !allScenesReady} onClick={() => playFilm(true, 0)}>{exporting ? "Exporting…" : "Export full WebM"}</button>
                {playing && <button className="button secondary" onClick={togglePlaybackPause}>{paused ? "Resume" : "Pause"}</button>}
                {playing && <button className="button secondary" onClick={stopFilm}>Stop</button>}
              </div>
            </div>

            <div className="film-playback-transport">
              <button className="button secondary" disabled={playing || !allScenesReady} onClick={() => playFilm(false, 0)}>Rewind / start film</button>
              <button className="button secondary" disabled={playing || sel === 0} onClick={() => void selectScene(sel - 1)}>Previous scene</button>
              <button className="button secondary" disabled={playing || !(slot?.code || slot?.model)} onClick={() => playFilm(false, sel, sel)}>Restart scene</button>
              <button className="button secondary" disabled={playing || !plan || sel >= plan.scenes.length - 1} onClick={() => void selectScene(sel + 1)}>Next scene</button>
              <span>{plan.scenes.length} scenes · {plan.scenes.reduce((total, item) => total + item.duration, 0)} seconds</span>
            </div>

            <div className="film-timeline" aria-label="Film scene timeline">
              {plan.scenes.map((item, index) => (
                <button
                  key={`${index}-${item.title}`}
                  className={index === sel ? "active" : ""}
                  style={{ flexGrow: item.duration, flexBasis: 88 }}
                  onClick={() => void selectScene(index)}
                  title={`${item.title} · ${item.duration}s`}
                >
                  <strong>{index + 1}. {item.title}</strong>
                  <small>{item.duration}s</small>
                </button>
              ))}
            </div>

            <div className="film-export-settings">
              <label>Video size
                <select value={`${exportSettings.width}x${exportSettings.height}`} onChange={(event) => updateExportSettings(event.target.value)}>
                  <option value="960x640">960 × 640 (standard)</option>
                  <option value="1280x720">1280 × 720 (HD)</option>
                  <option value="1920x1080">1920 × 1080 (Full HD)</option>
                </select>
              </label>
              <label>Frame rate
                <select value={exportSettings.fps} onChange={(event) => setExportSettings((current) => ({ ...current, fps: Number(event.target.value) as FilmExportSettings["fps"] }))}>
                  <option value={24}>24 fps</option><option value={30}>30 fps</option><option value={60}>60 fps</option>
                </select>
              </label>
              <label><input type="checkbox" checked={exportSettings.subtitles} onChange={(event) => setExportSettings((current) => ({ ...current, subtitles: event.target.checked }))} /> Burn subtitles into video</label>
              <small>WebM export includes hard-burned subtitles. All scenes need code or a 3D model.</small>
            </div>

            <div className="film-stage" style={{ display: view === "canvas" ? "block" : "none" }}>
              <iframe ref={frame} src="/preview.html?v=3" title="film preview" sandbox="allow-scripts allow-same-origin" />
              <div className="film-fade" style={{ opacity: fade }} />
              {caption && <div className="film-caption">{caption}</div>}
              {previewError && (
                <div className="film-preview-error" role="alert">
                  <strong>Canvas error</strong>
                  <pre>{previewError}</pre>
                  {slot?.code
                    ? <button className="button primary" disabled={!!busy} onClick={fixPreview}>Fix with AI</button>
                    : <small>This is a 3D/player error. Choose another model or adjust its camera/animation.</small>}
                </div>
              )}
              {!(slot?.code || slot?.model) && !playing && (
                <div className="film-placeholder">Scene {sel + 1} has no code yet. Copy the Claude prompt below.</div>
              )}
            </div>
            {view === "code" && (
              <textarea className="film-code" spellCheck={false} value={slot?.code ?? ""} placeholder="Paste or edit the p5.js code for this scene…"
                onChange={(e) => patchSlot(sel, { code: e.target.value, status: "Edited" })} />
            )}

            {scene && slot && (
              <div className="film-editor">
                <div className="film-row">
                  <input className="film-title" value={scene.title} onChange={(e) => patchScene(sel, { title: e.target.value })} />
                  <label>Seconds <input key={`${sel}-${scene.duration}`} type="number" min={2} max={60} defaultValue={scene.duration}
                    onBlur={(e) => commitDuration(Number(e.target.value))}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} /></label>
                  <label title="Stretch the scene animation so it plays once across the whole duration instead of repeating">
                    <input type="checkbox" checked={fitAnimation} onChange={(e) => setFitAnimation(e.target.checked)} /> Fit animation
                  </label>
                  <label title="Read subtitles aloud with the browser voice during Play film (not captured in recorded video)">
                    <input type="checkbox" checked={narrate} onChange={(e) => { setNarrate(e.target.checked); if (!e.target.checked) window.speechSynthesis?.cancel(); }} /> Narrate
                  </label>
                  {narrate && (
                    <>
                      <select value={voiceName} onChange={(e) => setVoiceName(e.target.value)} title="Voice">
                        <option value="">Default voice</option>
                        {voices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
                      </select>
                      <label>Rate <input type="number" min={0.6} max={1.6} step={0.1} value={voiceRate} onChange={(e) => setVoiceRate(Number(e.target.value) || 1)} style={{ width: 60 }} /></label>
                    </>
                  )}
                  <button className="button secondary" onClick={() => autoPace(false)} title="Re-time subtitles from estimated speech length and set this scene's duration to fit">Auto-pace scene</button>
                  <button className="button secondary" onClick={() => autoPace(true)} title="Auto-pace every scene">Auto-pace all</button>
                  <label>Transition <select value={scene.transition} onChange={(e) => patchScene(sel, { transition: e.target.value })}>
                    <option>fade</option><option>dissolve</option><option>cut</option>
                  </select></label>
                  <button className="button primary film-run" disabled={!(slot.code || slot.model) || playing} onClick={preview}>Run scene</button>
                </div>
                <label className="film-field">Scene summary
                  <textarea rows={3} value={scene.summary} onChange={(event) => patchScene(sel, { summary: event.target.value })} />
                </label>
                <label className="film-field">Visual direction
                  <textarea rows={3} value={scene.direction ?? ""} onChange={(event) => patchScene(sel, { direction: event.target.value })} placeholder="Camera, lighting, mood, staging, and important visual beats" />
                </label>

                <div className="film-row">
                  <button className="button primary" disabled={!!busy || playing} onClick={autoGenerate}>Auto-generate (free models)</button>
                  <button className="button secondary" onClick={copyPrompt}>Copy Claude prompt</button>
                  <button className="button secondary" onClick={paste}>Paste Claude reply</button>
                  <button className="button secondary" onClick={pickModel}>Own 3D model…</button>
                  {slot.model && (
                    <>
                      <select value={slot.model.camera} onChange={(e) => patchSlot(sel, { model: { ...slot.model!, camera: e.target.value } })}>
                        <option>orbit</option><option>fly</option><option>static</option>
                      </select>
                      {slot.model.clips?.length ? (
                        <select value={slot.model.clip} onChange={(e) => patchSlot(sel, { model: { ...slot.model!, clip: e.target.value } })}>
                          {slot.model.clips.map((c) => <option key={c}>{c}</option>)}
                        </select>
                      ) : (
                        <input placeholder="animation clip (optional)" value={slot.model.clip}
                          onChange={(e) => patchSlot(sel, { model: { ...slot.model!, clip: e.target.value } })} />
                      )}
                    </>
                  )}
                </div>

                <div className="film-row">
                  <strong>3D:</strong>
                  {(scene.search ?? []).map((term) => (
                    <button key={term} className="button secondary" disabled={!!busy} onClick={() => search(term)}>Find “{term}”</button>
                  ))}
                  {scene.model && (
                    <button className="button secondary" onClick={() => patchSlot(sel, { model: { url: scene.model!.url, clip: "", camera: "fly" }, status: `Free 3D: ${scene.model!.label}` })}>
                      Free catalog: {scene.model.label}
                    </button>
                  )}
                  <input className="film-grow" placeholder="Search Sketchfab (e.g. dragon)…" value={query}
                    onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} />
                  <button className="button secondary" disabled={!!busy || !query.trim()} onClick={() => search()}>Search</button>
                </div>
                {found.length > 0 && (
                  <div className="film-cands">
                    {found.map((c) => (
                      <div key={c.uid} className="film-cand">
                        {c.thumbnail && <img src={c.thumbnail} alt="" />}
                        <strong>{c.name}</strong>
                        <small>{c.author} · {c.license} · {(c.faces / 1000).toFixed(0)}k faces{c.animated ? " · animated" : ""}</small>
                        <button className="button secondary" disabled={!!busy} onClick={() => download(c)}>
                          {assets.some((a) => a.id === c.uid) ? "In library" : "Download & verify"}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="film-row">
                  <input className="film-grow" placeholder="Refine this scene with the free models (e.g. make the waves bigger)…"
                    value={refineText} onChange={(e) => setRefineText(e.target.value)} />
                  <button className="button secondary" disabled={!!busy} onClick={refine}>Refine</button>
                  <button className="button secondary" disabled={!!busy} onClick={copySceneRefinePrompt}>Copy code-refine prompt</button>
                  <button className="button secondary" onClick={copySceneSettings} title="Copy title, summary, direction, duration, transition and subtitles as JSON with instructions, to edit in any AI">Copy settings (JSON)</button>
                  <button className="button secondary" onClick={pasteSceneSettings}>Paste settings</button>
                </div>

                <h4>Subtitles</h4>
                {scene.dialogue.map((d, k) => (
                  <div className="film-row" key={k}>
                    <input type="number" step={0.5} min={0} style={{ width: 70 }} value={d.t}
                      onChange={(e) => patchScene(sel, { dialogue: scene.dialogue.map((x, j) => j === k ? { ...x, t: Number(e.target.value) } : x) })} />
                    <input className="film-grow" value={d.text}
                      onChange={(e) => patchScene(sel, { dialogue: scene.dialogue.map((x, j) => j === k ? { ...x, text: e.target.value } : x) })} />
                    <button className="button secondary" onClick={() => patchScene(sel, { dialogue: scene.dialogue.filter((_, j) => j !== k) })}>✕</button>
                  </div>
                ))}
                <button className="button secondary" onClick={() => patchScene(sel, { dialogue: [...scene.dialogue, { t: 0, text: "" }] })}>+ Add line</button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
