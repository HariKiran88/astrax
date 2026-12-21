import { useCallback, useEffect, useRef, useState } from "react";
import {
  Braces,
  Check,
  ChevronRight,
  Copy,
  Download,
  History,
  LoaderCircle,
  Monitor,
  Pause,
  Plus,
  Play,
  RotateCcw,
  Square,
  RefreshCw,
  Settings,
  Sparkles,
  WandSparkles,
  Video,
  WifiOff,
} from "lucide-react";
import { createScenePlan, generateSketch, getProviderModels, getProviderHealth, getRouting, getVisualLibrary, refineSketch, saveProviderSettings, validateVisualScene } from "../lib/api";
import { exportProject } from "../lib/exportProject";
import { starter } from "../data/starter";
import { StoryFilm } from "./StoryFilm";
import type { HistoryEntry, ProviderHealth, ScenePlan, SketchResult, VisualLibrary } from "../types";

const PREVIEW_CHANNEL = "p5-brush-preview";
const initialEntries = [starter];
const CONTROL_DOCK_KEY = "brushbloom-control-dock";
const STUDIO_THEME_KEY = "astrax-theme";
const PIPELINE_STAGES = [
  { id: "brief", label: "Read prompt", detail: "Subject, viewpoint, mood" },
  { id: "plan", label: "Plan scene", detail: "Layers, camera, story beats" },
  { id: "compose", label: "Compose animation", detail: "Keyframes, motion, references" },
  { id: "validate", label: "Validate output", detail: "Syntax, p5, quality, safe frame" },
  { id: "render", label: "Render preview", detail: "Run sandbox and show canvas" },
] as const;
const STUDIO_HEADER_HEIGHT = 68;

type DockLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  collapsed: boolean;
  snap: "floating" | "left" | "right" | "bottom" | "maximized";
};

export default function App() {
  const [theme, setTheme] = useState<"light" | "midnight" | "cinematic">(() => {
    const saved = localStorage.getItem(STUDIO_THEME_KEY);
    return saved === "midnight" || saved === "cinematic" ? saved : "light";
  });
  const [prompt, setPrompt] = useState("");
  const [feedback, setFeedback] = useState("");
  const [refineFocus, setRefineFocus] = useState("");
  const [versions, setVersions] = useState<{ label: string; code: string }[]>([]);
  const [lastChange, setLastChange] = useState("");
  const [entries, setEntries] = useState<HistoryEntry[]>(initialEntries);
  const [active, setActive] = useState<HistoryEntry>(starter);
  const [code, setCode] = useState(starter.code);
  const [busy, setBusy] = useState<"plan" | "generate" | "refine" | "export" | null>(null);
  const [message, setMessage] = useState<{ kind: "error" | "warning" | "success"; text: string } | null>(null);
  const [previewStatus, setPreviewStatus] = useState<"loading" | "repairing" | "ready" | "error">("loading");
  const [copied, setCopied] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingFormat, setRecordingFormat] = useState<"webm" | "gif">("webm");
  const [fps, setFps] = useState(30);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [studioFace, setStudioFace] = useState<"canvas" | "code">("canvas");
  const [selectedProvider, setSelectedProvider] = useState("auto");
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generationStage, setGenerationStage] = useState<(typeof PIPELINE_STAGES)[number]["id"] | null>(null);
  const [lastPromptSummary, setLastPromptSummary] = useState("");
  const [generationProviderLabel, setGenerationProviderLabel] = useState("Automatic provider pool");
  const [generationAttempts, setGenerationAttempts] = useState<string[]>([]);
  const [liveCodeRerun, setLiveCodeRerun] = useState(true);
  const liveRerunTimer = useRef<number | null>(null);
  const [animationMode, setAnimationMode] = useState<"atmospheric" | "object">("atmospheric");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tab, setTab] = useState<"sketch" | "film">("sketch");
  const [assetLibraryOpen, setAssetLibraryOpen] = useState(false);
  const [dockLayout, setDockLayout] = useState<DockLayout>(() => {
    try {
      const saved = localStorage.getItem(CONTROL_DOCK_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<DockLayout>;
        if (parsed.snap && parsed.x !== undefined && parsed.y !== undefined) {
          return {
            x: parsed.x,
            y: Math.max(STUDIO_HEADER_HEIGHT + 8, parsed.y),
            width: Math.min(parsed.width || 390, window.innerWidth - 24),
            height: Math.min(parsed.height || window.innerHeight - 108, window.innerHeight - 84),
            collapsed: Boolean(parsed.collapsed),
            snap: parsed.snap,
          };
        }
      }
    } catch {
      // Use the docked fallback.
    }
    return {
      x: Math.max(16, window.innerWidth - 410),
      y: 84,
      width: Math.min(390, window.innerWidth - 32),
      height: Math.max(420, window.innerHeight - 108),
      collapsed: false,
      snap: "right",
    };
  });
  const [providerHealth, setProviderHealth] = useState<ProviderHealth | null>(null);
  const [visualLibrary, setVisualLibrary] = useState<VisualLibrary | null>(null);
  const [scenePlan, setScenePlan] = useState<ScenePlan | null>(null);
  const [geminiModels, setGeminiModels] = useState<string[]>([]);
  const [groqModels, setGroqModels] = useState<string[]>([]);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [providerKeys, setProviderKeys] = useState({
    elevenlabsApiKey: "",
    sketchfabApiKey: "",
    geminiApiKey: "",
    openaiApiKey: "",
    openrouterApiKey: "",
    groqApiKey: "",
    anthropicApiKey: "",
  });
  const [providerModels, setProviderModels] = useState({
    geminiModel: "gemini-3.5-flash-lite",
    openaiModel: "gpt-4.1",
    openrouterModel: "google/gemma-3-27b-it:free",
    groqModel: "openai/gpt-oss-20b",
    anthropicModel: "claude-sonnet-5-5",
  });
  const [providerPriority, setProviderPriority] = useState("anthropic,gemini,groq,openrouter,openai");
  const [generationProvider, setGenerationProvider] = useState("gemini");
  const [refinementProvider, setRefinementProvider] = useState("gemini");
  const frame = useRef<HTMLIFrameElement>(null);
  const pendingCode = useRef(starter.code);
  const lastReadyCode = useRef(starter.code);
  const lastReadyEntry = useRef<HistoryEntry>(starter);
  const repairAttempted = useRef(new Set<string>());
  const repairInProgress = useRef(false);
  const [previewRunId, setPreviewRunId] = useState(0);
  const dockRef = useRef<HTMLElement>(null);
  const dragState = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(null);

  useEffect(() => {
    localStorage.setItem(CONTROL_DOCK_KEY, JSON.stringify(dockLayout));
  }, [dockLayout]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(STUDIO_THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (!dragState.current) return;
      setDockLayout((current) => ({
        ...current,
        x: Math.max(8, Math.min(window.innerWidth - Math.min(current.width, 360), dragState.current!.x + event.clientX - dragState.current!.pointerX)),
        y: Math.max(
          STUDIO_HEADER_HEIGHT + 8,
          Math.min(window.innerHeight - 72, dragState.current!.y + event.clientY - dragState.current!.pointerY),
        ),
      }));
    };
    const onUp = () => {
      dragState.current = null;
      document.body.classList.remove("dock-dragging");
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  const beginDockDrag = (event: React.PointerEvent) => {
    if ((event.target as HTMLElement).closest("button")) return;
    dragState.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      x: dockLayout.x,
      y: dockLayout.y,
    };
    document.body.classList.add("dock-dragging");
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const snapDock = (snap: DockLayout["snap"]) => {
    const gap = 12;
    const header = STUDIO_HEADER_HEIGHT;
    const rightWidth = Math.min(420, window.innerWidth * 0.42);
    const leftWidth = Math.min(420, window.innerWidth * 0.42);
    const bottomHeight = Math.min(420, window.innerHeight * 0.48);
    const next: Record<DockLayout["snap"], DockLayout> = {
      floating: dockLayout,
      left: { x: gap, y: header + gap, width: leftWidth, height: window.innerHeight - header - gap * 2, collapsed: false, snap },
      right: { x: window.innerWidth - rightWidth - gap, y: header + gap, width: rightWidth, height: window.innerHeight - header - gap * 2, collapsed: false, snap },
      bottom: { x: gap, y: window.innerHeight - bottomHeight - gap, width: window.innerWidth - gap * 2, height: bottomHeight, collapsed: false, snap },
      maximized: { x: gap, y: header + gap, width: window.innerWidth - gap * 2, height: window.innerHeight - header - gap * 2, collapsed: false, snap },
    };
    setDockLayout(next[snap]);
  };

  const finishDockDrag = (event: React.PointerEvent) => {
    const x = event.clientX;
    const y = event.clientY;
    const edge = 48;
    if (y < 112 && x > window.innerWidth * 0.25 && x < window.innerWidth * 0.75) {
      snapDock("maximized");
    } else if (x <= edge) {
      snapDock("left");
    } else if (x >= window.innerWidth - edge) {
      snapDock("right");
    } else if (y >= window.innerHeight - edge) {
      snapDock("bottom");
    } else {
      setDockLayout((current) => ({ ...current, snap: "floating" }));
    }
    dragState.current = null;
    document.body.classList.remove("dock-dragging");
  };

  const resetDock = () => {
    setDockLayout({
      x: Math.max(16, window.innerWidth - 410),
      y: 84,
      width: Math.min(390, window.innerWidth - 32),
      height: Math.max(420, window.innerHeight - 108),
      collapsed: false,
      snap: "right",
    });
  };

  const run = useCallback((nextCode = code) => {
    pendingCode.current = nextCode;
    setPreviewStatus("loading");
    setPreviewRunId((current) => current + 1);
  }, [code]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data?.channel !== PREVIEW_CHANNEL) return;
      if (event.data.type === "ready") {
        setPreviewStatus("ready");
        setPlaying(Boolean(event.data.playing));
        lastReadyCode.current = pendingCode.current;
        lastReadyEntry.current = active;
        if (repairInProgress.current) {
          repairInProgress.current = false;
          setMessage({ kind: "success", text: "AI repaired the preview error automatically." });
        }
      }
      if (event.data.type === "playback") setPlaying(Boolean(event.data.playing));
      if (event.data.type === "recording") {
        setRecording(true);
        setRecordingFormat(event.data.format === "gif" ? "gif" : "webm");
      }
      if (event.data.type === "record-error") {
        setRecording(false);
        setMessage({ kind: "error", text: `Export: ${event.data.message}` });
      }
      if (event.data.type === "recorded" && event.data.blob instanceof Blob) {
        setRecording(false);
        const link = document.createElement("a");
        link.href = URL.createObjectURL(event.data.blob);
        link.download = `${slugify(active.title)}.${event.data.format === "gif" ? "gif" : "webm"}`;
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        setMessage({
          kind: "success",
          text: `${event.data.format === "gif" ? "Animated GIF" : "Animation WebM"} downloaded.`,
        });
      }
      if (event.data.type === "error") {
        const brokenCode = pendingCode.current;
        const repairPrompt = active.prompt.trim() || prompt.trim() || "Maintain this existing p5.brush canvas";
        if (!repairAttempted.current.has(brokenCode)) {
          repairAttempted.current.add(brokenCode);
          repairInProgress.current = true;
          setPreviewStatus("repairing");
          setBusy("refine");
          setMessage({ kind: "warning", text: `Repairing preview automatically: ${event.data.message}` });
          void refineSketch(
            repairPrompt,
            brokenCode,
            `The code failed in the preview with this exact runtime error: ${event.data.message}. ` +
              "Repair only the invalid API usage or runtime issue. Preserve the scene, composition, animation, " +
              "palette, and all intended behavior. Use p5 lifecycle functions directly and p5.brush methods " +
              "only for brush operations. Return the complete corrected JavaScript and do not explain.",
          ).then((result) => {
            if (result.provider === "demo" || result.warning) {
              throw new Error(result.warning || "Automatic repair returned a demo result.");
            }
            acceptResult(result, repairPrompt);
          }).catch((error) => {
            repairInProgress.current = false;
            const fallback = lastReadyCode.current;
            if (fallback && fallback !== brokenCode) {
              setEntries((current) => current.filter(
                (entry) => entry.id === lastReadyEntry.current.id || entry.code !== brokenCode,
              ));
              setActive(lastReadyEntry.current);
              setCode(fallback);
              run(fallback);
            }
            setPreviewStatus(fallback ? "loading" : "error");
            setMessage({
              kind: "error",
              text: `Automatic repair failed: ${errorMessage(error)}. ${
                fallback ? "The last working sketch was restored." : ""
              }`,
            });
          }).finally(() => setBusy(null));
          return;
        }
        setPreviewStatus("error");
        setMessage({ kind: "error", text: `Preview: ${event.data.message}` });
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [active.title, code, run]);

  useEffect(() => {
    void getVisualLibrary().then(setVisualLibrary).catch(() => {
      setMessage({ kind: "error", text: "Could not load the reusable visual library." });
    });
    void getProviderHealth().then(async (health) => {
      setProviderHealth(health);
      if (health.providers.some((provider) => provider.id === "gemini")) {
        try {
          const models = await getProviderModels();
          setGeminiModels(models.gemini);
          setGroqModels(models.groq);
        } catch {
          setGeminiModels([]);
        }
      }
    }).catch(() => undefined);
  }, []);

  const sendPlayback = (type: string, detail: Record<string, unknown> = {}) => {
    frame.current?.contentWindow?.postMessage(
      { channel: "p5-brush-run", type, ...detail },
      "*",
    );
  };

  const openSettings = async () => {
    setSettingsOpen(true);
    try {
      const health = await getProviderHealth();
      setProviderHealth(health);
      try {
        const routing = await getRouting();
        setGenerationProvider(routing.generation);
        setRefinementProvider(routing.refinement);
      } catch {
        // Keep safe defaults.
      }
      try {
        const models = await getProviderModels();
        setGeminiModels(models.gemini);
        setGroqModels(models.groq);
      } catch {
        setGeminiModels([]);
      }
      setProviderModels((current) => {
        const next = { ...current };
        for (const provider of health.providers) {
          const key = `${provider.id}Model` as keyof typeof next;
          if (key in next) next[key] = provider.model;
        }
        return next;
      });
    } catch (error) {
      const attempts = error && typeof error === "object" && "attempts" in error
        ? (error as Error & { attempts?: string[] }).attempts
        : undefined;
      if (attempts?.length) setGenerationAttempts(attempts);
      setMessage({ kind: "error", text: errorMessage(error) });
    }
  };

  const onSaveSettings = async () => {
    setSettingsBusy(true);
    try {
      const saved = await saveProviderSettings({
        ...providerKeys,
        ...providerModels,
        priority: providerPriority,
        generationProvider,
        refinementProvider,
      });
      setProviderHealth((current) => current
        ? { ...current, providers: saved.providers }
        : {
          status: "ok",
          configuredProvider: "pool",
          providers: saved.providers,
        });
      setProviderKeys({
        elevenlabsApiKey: "",
        sketchfabApiKey: "",
        geminiApiKey: "",
        anthropicApiKey: "",
        openaiApiKey: "",
        openrouterApiKey: "",
        groqApiKey: "",
      });
      setMessage({ kind: "success", text: "Provider keys saved locally. New requests will use the pool immediately." });
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    } finally {
      setSettingsBusy(false);
    }
  };

  const onProviderChange = async (providerId: string) => {
    setSelectedProvider(providerId);
    if (providerId === "auto") {
      try {
        await saveProviderSettings({ priority: "anthropic,gemini,groq,openrouter,openai,pollinations" });
      } catch (error) {
        setMessage({ kind: "error", text: errorMessage(error) });
      }
      return;
    }
    const [provider, model] = providerId.split(":", 2);
    const order = providerId === "pollinations"
      ? "pollinations,gemini,groq,openrouter,openai"
      : `${provider},${providerPriority.split(",").filter((item) => item !== provider).join(",")},pollinations`;
    setProviderPriority(order);
    try {
      const modelField = provider === "gemini" ? "geminiModel"
        : provider === "groq" ? "groqModel"
          : provider === "openrouter" ? "openrouterModel"
            : provider === "openai" ? "openaiModel"
              : provider === "anthropic" ? "anthropicModel" : "";
      const saved = await saveProviderSettings({
        priority: order,
        generationProvider: provider,
        ...(modelField && model ? { [modelField]: model } : {}),
      });
      setGenerationProvider(provider);
      setProviderHealth((current) => current
        ? { ...current, providers: saved.providers }
        : null);
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    }
  };

  const createNewCanvas = () => {
    const blank: HistoryEntry = {
      id: crypto.randomUUID(),
      title: "Untitled canvas",
      provider: "demo",
      model: "local",
      prompt: "",
      createdAt: new Date().toISOString(),
      code: `function setup() {
  createCanvas(960, 640, WEBGL);
  brush.scaleBrushes(2.2);
        noLoop();
}

function draw() {
  background("#f4f0e8");
}
`,
    };
    setEntries((current) => [blank, ...current]);
    setActive(blank);
    setCode(blank.code);
    setPrompt("");
    setFeedback("");
    setStudioFace("canvas");
    run(blank.code);
    setMessage({ kind: "success", text: "Fresh canvas created." });
  };

  const importFromClipboard = async () => {
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      setMessage({ kind: "error", text: "Allow clipboard access, then copy the sketch code and try again." });
      return;
    }
    const code = text.replace(/^```(?:javascript|js)?\s*/i, "").replace(/```\s*$/, "").trim();
    if (!/function\s+(setup|draw)\b/.test(code)) {
      setMessage({ kind: "error", text: "The clipboard doesn't contain a p5.js sketch (no setup/draw function found)." });
      return;
    }
    const heading = code.match(/^\s*\/\/\s*(.+)$/m)?.[1]?.slice(0, 60);
    const imported: HistoryEntry = {
      id: crypto.randomUUID(),
      title: heading || "Imported scene",
      provider: "demo",
      model: "imported",
      prompt: "",
      createdAt: new Date().toISOString(),
      code,
    };
    setEntries((current) => [imported, ...current]);
    setActive(imported);
    setCode(code);
    setPrompt("");
    setFeedback("");
    setStudioFace("canvas");
    run(code);
    setMessage({ kind: "success", text: "Imported. Use the refine box to adjust it, then export." });
  };

  const acceptResult = (result: SketchResult, sourcePrompt: string) => {
    const next: HistoryEntry = {
      ...result,
      id: crypto.randomUUID(),
      prompt: sourcePrompt,
      createdAt: new Date().toISOString(),
    };
    setEntries((current) => [next, ...current]);
    setActive(next);
    setCode(result.code);
    setFeedback("");
    run(result.code);
    setMessage(
      result.warning
        ? { kind: "warning", text: result.warning }
        : {
            kind: "success",
            text: `${result.provider === "demo" ? "Demo" : "AI"} sketch ready.`,
          },
    );
    if (result.warning && result.provider !== "demo") {
      setStudioFace("code");
      setGenerationAttempts(result.attempts || []);
    }
  };

  const updateLiveCode = (nextCode: string) => {
    setCode(nextCode);
    if (!liveCodeRerun) return;
    if (liveRerunTimer.current) window.clearTimeout(liveRerunTimer.current);
    liveRerunTimer.current = window.setTimeout(() => run(nextCode), 650);
  };

  const onGenerate = async () => {
    if (!prompt.trim()) {
      setMessage({ kind: "error", text: "Describe the sketch you want to create." });
      return;
    }
    setBusy("generate");
    setMessage(null);
    setLastPromptSummary(prompt.trim());
    setGenerationStage("brief");
    setGenerationProgress(8);
    setGenerationAttempts([]);
    try {
      const progress = window.setInterval(
        () => setGenerationProgress((current) => Math.min(current + 6, 86)),
        500,
      );
      try {
        setGenerationStage("brief");
        await new Promise((resolve) => window.setTimeout(resolve, 180));
        let activePlan = scenePlan;
        if (!activePlan) {
          setGenerationStage("plan");
          setGenerationProgress(20);
          activePlan = await createScenePlan(prompt.trim());
          const planValidation = await validateVisualScene(activePlan.sceneGraph);
          if (!planValidation.valid) throw new Error(planValidation.errors.join("; "));
          setScenePlan(activePlan);
        }
        setGenerationStage("compose");
        setGenerationProgress(38);
        setGenerationProviderLabel(
          selectedProvider === "auto"
            ? "Automatic provider pool"
            : selectedProvider.split(":", 1)[0],
        );
        const qualityDirective = animationMode === "object"
          ? "QUALITY MODE: cinematic action. Build an extreme-quality multi-beat animation with explicit story phases, pose/keyframe interpolation, camera tracking, safe framing, parallax, foreground occlusion, and polished effects."
          : "QUALITY MODE: atmospheric. Build a polished layered scene with rich depth and subtle continuous motion.";
        const requestPrompt = activePlan
          ? `${qualityDirective}\n\n${prompt.trim()}\n\nUse this scene graph as a visual brief, not a limit on the idea. ` +
            "Preserve every subject and action from the original prompt. Reuse named catalog assets when they fit; " +
            "for custom paint layers or requires_custom_rendering, create the requested subject with custom scene elements " +
            "instead of substituting a default asset. Do not fetch references. Return code only.\n" +
            `Scene graph: ${JSON.stringify(activePlan.sceneGraph)}`
          : `${qualityDirective}\n\n${prompt.trim()}`;
        setGenerationStage("validate");
        setGenerationProgress(72);
        const result = await generateSketch(requestPrompt);
        setGenerationAttempts(result.attempts || []);
        setGenerationProgress(92);
        setGenerationStage("render");
        acceptResult(result, prompt.trim());
        setGenerationProgress(100);
      } finally {
        window.clearInterval(progress);
      }
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
      window.setTimeout(() => {
        setGenerationProgress(0);
        setGenerationStage(null);
      }, 1200);
    }
  };

  const onPlanScene = async () => {
    if (!prompt.trim()) {
      setMessage({ kind: "error", text: "Describe the scene before planning it." });
      return;
    }
    setBusy("plan");
    setMessage(null);
    setLastPromptSummary(prompt.trim());
    setGenerationStage("plan");
    setGenerationProgress(24);
    try {
      const plan = await createScenePlan(prompt.trim());
      const validation = await validateVisualScene(plan.sceneGraph);
      if (!validation.valid) {
        throw new Error(validation.errors.join("; "));
      }
      setScenePlan(plan);
      setGenerationProgress(100);
      setMessage({
        kind: "success",
        text: `Scene graph ready. Validated ${plan.sceneGraph.layers.length} generic layers and timeline tracks.`,
      });
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
      window.setTimeout(() => {
        setGenerationStage(null);
        setGenerationProgress(0);
      }, 900);
    }
  };

  const onUndoRefine = () => {
    const previous = versions[versions.length - 1];
    if (!previous) return;
    setVersions((current) => current.slice(0, -1));
    setCode(previous.code);
    setLastChange(`Undid: "${previous.label}".`);
    run(previous.code);
  };

  const onRefine = async () => {
    if (!feedback.trim()) {
      setMessage({ kind: "error", text: "Describe what should change." });
      return;
    }
    setBusy("refine");
    setMessage(null);
    setGenerationProgress(12);
    try {
      const progress = window.setInterval(
        () => setGenerationProgress((current) => Math.min(current + 7, 86)),
        550,
      );
      try {
        const request = refineFocus
          ? `Change ONLY the ${refineFocus.toLowerCase()}; keep everything else identical. ${feedback.trim()}`
          : feedback.trim();
        const before = code;
        const result = await refineSketch(active.prompt || prompt, code, request);
        setVersions((current) => [...current, { label: feedback.trim(), code: before }].slice(-15));
        setLastChange(`${describeChange(before, result.code)} Instruction: "${feedback.trim()}" via ${result.provider}.`);
        acceptResult(result, active.prompt || prompt);
        setGenerationProgress(100);
      } finally {
        window.clearInterval(progress);
      }
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
      window.setTimeout(() => setGenerationProgress(0), 900);
    }
  };

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      setMessage({ kind: "error", text: "Clipboard permission was denied. Select and copy the code manually." });
    }
  };

  const onExport = async () => {
    setBusy("export");
    try {
      await exportProject({ ...active, code, title: active.title });
      setMessage({ kind: "success", text: "Project ZIP downloaded." });
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  };

  const restore = (entry: HistoryEntry) => {
    setActive(entry);
    setCode(entry.code);
    setPrompt(entry.prompt);
    run(entry.code);
  };

  const useReference = (id: string) => {
    setPrompt((current) => `${current.trim()} use bundled reference ${id}`.trim());
    setScenePlan(null);
    setAssetLibraryOpen(false);
    setMessage({ kind: "success", text: `Added ${id} to the next scene plan.` });
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Astrax home">
          <span className="brand-mark"><Sparkles size={18} /></span>
          <span>Astrax</span>
          <span className="brand-divider" />
          <span className="brand-studio">AI Animation Studio</span>
        </a>
        <nav className="main-tabs" aria-label="Studio sections">
          <button className={tab === "sketch" ? "active" : ""} onClick={() => setTab("sketch")}>Sketch</button>
          <button className={tab === "film" ? "active" : ""} onClick={() => setTab("film")}>Story → Film</button>
        </nav>
        <label className="theme-picker" title="Application theme">
          <span>Theme</span>
          <select value={theme} onChange={(event) => setTheme(event.target.value as typeof theme)}>
            <option value="light">Light studio</option>
            <option value="midnight">Midnight</option>
            <option value="cinematic">Cinematic warm</option>
          </select>
        </label>
        <div className="topbar-actions" style={tab === "film" ? { display: "none" } : undefined}>
          <span className={`preview-chip status-${previewStatus}`}>
            <span />
            {previewStatus === "ready"
              ? "Preview live"
              : previewStatus === "repairing"
                ? "AI repairing preview"
                : previewStatus === "error"
                  ? "Preview error"
                  : "Starting preview"}
          </span>
          <button className="button secondary" onClick={onCopy}>
            {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy code"}
          </button>
          <button className="button primary export" onClick={onExport} disabled={busy !== null}>
            {busy === "export" ? <LoaderCircle className="spin" size={16} /> : <Download size={16} />}
            Export ZIP
          </button>
          <button className="button secondary" onClick={createNewCanvas}>
            <Plus size={16} /> New canvas
          </button>
          <button className="button secondary" onClick={importFromClipboard} title="Copy Claude's sketch code, then click">
            <Download size={16} /> Import from clipboard
          </button>
          <button className="button settings-button" onClick={openSettings} aria-label="AI provider settings">
            <Settings size={16} />
          </button>
          <button className="button secondary asset-library-button" onClick={() => setAssetLibraryOpen(true)}>
            Asset library
          </button>
        </div>
      </header>

      <div style={{ display: tab === "film" ? "block" : "none" }}><StoryFilm /></div>

      <main className="workspace" style={tab === "film" ? { display: "none" } : undefined}>
        <aside
          ref={dockRef}
          className={`prompt-panel control-dock snap-${dockLayout.snap} ${dockLayout.collapsed ? "collapsed" : ""}`}
          style={{
            left: dockLayout.x,
            top: dockLayout.y,
            width: dockLayout.width,
            height: dockLayout.collapsed ? 42 : dockLayout.height,
          }}
        >
          <div className="dock-handle" onPointerDown={beginDockDrag} onPointerUp={finishDockDrag}>
            <span className="dock-grip" aria-hidden="true">⠿</span>
            <strong>Scene controls</strong>
            <small>Drag to move · resize from corner</small>
            <button type="button" onClick={resetDock}>Reset</button>
            <button type="button" onClick={() => snapDock("left")} aria-label="Snap controls left">◧</button>
            <button type="button" onClick={() => snapDock("right")} aria-label="Snap controls right">◨</button>
            <button type="button" onClick={() => snapDock("bottom")} aria-label="Snap controls bottom">⬒</button>
            <button type="button" onClick={() => snapDock("maximized")} aria-label="Maximize controls">□</button>
            <button
              type="button"
              onClick={() => setDockLayout((current) => ({ ...current, collapsed: !current.collapsed }))}
              aria-label={dockLayout.collapsed ? "Expand controls" : "Collapse controls"}
            >
              {dockLayout.collapsed ? "Expand" : "Minimize"}
            </button>
          </div>
          <div className="dock-content">
          <div className="eyebrow"><WandSparkles size={14} /> Create with words</div>
          <h1>Describe a brush sketch.</h1>
          <p className="lede">Turn a visual idea into runnable p5.js code, then shape it by hand.</p>
          <div className="model-picker">
            <label htmlFor="model-select">AI model</label>
            <select
              id="model-select"
              value={selectedProvider}
              onChange={(event) => void onProviderChange(event.target.value)}
              aria-label="AI model"
            >
              <option value="auto">Automatic free-tier pool</option>
              {geminiModels.map((model) => (
                <option key={`gemini:${model}`} value={`gemini:${model}`}>
                  Gemini · {model}
                </option>
              ))}
              {groqModels.map((model) => (
                <option key={`groq:${model}`} value={`groq:${model}`}>
                  Groq · {model}
                </option>
              ))}
              {providerHealth?.providers.map((provider) => (
                provider.id === "gemini" ? null : (
                  <option key={`${provider.id}:${provider.model}`} value={provider.id}>
                    {provider.id} · {provider.model}
                  </option>
                )
              ))}
            </select>
            <small>Changing models never regenerates the canvas or spends a prompt.</small>
          </div>
          <label htmlFor="prompt">Your idea</label>
          <textarea
            id="prompt"
            className="prompt-input"
            value={prompt}
            onChange={(event) => {
              setPrompt(event.target.value);
              setScenePlan(null);
            }}
            placeholder="A windswept field of indigo ink with warm coral circles, loosely animated by a quiet flow field…"
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === "Enter") onGenerate();
            }}
          />
          <div className="prompt-hint"><span>Be specific about mood, motion and palette.</span><kbd>⌘ ↵</kbd></div>
          <section className={`pipeline-panel ${busy ? "active" : ""}`}>
            <div className="pipeline-heading">
              <strong>Generation pipeline</strong>
              <span>{generationProviderLabel}</span>
            </div>
            {lastPromptSummary && (
              <p className="pipeline-prompt" title={lastPromptSummary}>{lastPromptSummary}</p>
            )}
            <div className="pipeline-steps">
              {PIPELINE_STAGES.map((stage, index) => {
                const currentIndex = PIPELINE_STAGES.findIndex((item) => item.id === generationStage);
                const state = index < currentIndex
                  ? "done"
                  : index === currentIndex
                    ? "active"
                    : "pending";
                return (
                  <div className={`pipeline-step ${state}`} key={stage.id}>
                    <span>{state === "done" ? "✓" : index + 1}</span>
                    <div><strong>{stage.label}</strong><small>{stage.detail}</small></div>
                  </div>
                );
              })}
            </div>
            {generationAttempts.length > 0 && (
              <div className="attempt-log">
                <strong>Provider attempts</strong>
                <ol>
                  {generationAttempts.map((attempt, index) => (
                    <li key={`${attempt}-${index}`}>{attempt}</li>
                  ))}
                </ol>
              </div>
            )}
          </section>
          <button className="button plan-button" onClick={onPlanScene} disabled={busy !== null}>
            {busy === "plan" ? <LoaderCircle className="spin" size={16} /> : <WandSparkles size={16} />}
            Plan scene with reusable assets
          </button>
          {scenePlan && (
            <section className="scene-plan-card">
              <div className="scene-plan-heading">
                <strong>{scenePlan.title}</strong>
                <span>{scenePlan.duration}s · {scenePlan.camera}</span>
              </div>
              <p>{scenePlan.primarySubject} · {scenePlan.mood}</p>
              <div className="scene-plan-assets">
                {scenePlan.assets.map((asset) => <code key={asset}>{asset}</code>)}
              </div>
              <ol>
                {scenePlan.beats.map((beat) => (
                  <li key={beat.id}><strong>{beat.start}–{beat.end}s</strong> {beat.description}</li>
                ))}
              </ol>
              <small>
                {visualLibrary?.references?.length ?? 0} safe bundled references ·{" "}
                {visualLibrary?.categories.reduce((count, category) => count + category.assets.length, 0) ?? 0}
                {" "}reusable renderers available
              </small>
              {scenePlan.planner && (
                <small>
                  Plan source: {scenePlan.planner.mode === "ai"
                    ? `${scenePlan.planner.provider} · ${scenePlan.planner.model}`
                    : "local fallback"}
                </small>
              )}
            </section>
          )}
          <div className="primary-action-row">
          <button className="button generate" onClick={onGenerate} disabled={busy !== null}>
            {busy === "generate" ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={17} />}
            {animationMode === "object"
              ? "Generate cinematic animation"
              : "Generate polished scene"}
            <ChevronRight size={17} className="button-tail" />
          </button>
          </div>
          <div className="animation-mode">
            <label>Animation mode</label>
            <div className="mode-options" role="group" aria-label="Animation mode">
              <button
                className={animationMode === "atmospheric" ? "active" : ""}
                onClick={() => setAnimationMode("atmospheric")}
                disabled={busy !== null}
                type="button"
              >
                Atmospheric
                <small>Texture, glow, drifting details</small>
              </button>
              <button
                className={animationMode === "object" ? "active" : ""}
                onClick={() => setAnimationMode("object")}
                disabled={busy !== null}
                type="button"
              >
                Object motion
                <small>Sun, subject trajectory, occlusion</small>
              </button>
            </div>
            <p className="mode-note">
              One Generate action now uses the selected mode. If the preferred provider has no credits
              or is unavailable, Studio automatically tries the next configured provider.
            </p>
          </div>

          <div className="divider" />
          <div className="eyebrow"><RefreshCw size={14} /> Iterate</div>
          <label htmlFor="feedback">What should change?</label>
          <div className="focus-chips" role="group" aria-label="Refine focus">
            {["Dialogue", "Camera", "Colors", "Timing", "Motion", "Details"].map((area) => (
              <button
                key={area}
                type="button"
                className={`chip ${refineFocus === area ? "active" : ""}`}
                onClick={() => setRefineFocus(refineFocus === area ? "" : area)}
              >
                {area}
              </button>
            ))}
          </div>
          <textarea
            id="feedback"
            className="refine-box"
            rows={4}
            value={feedback}
            onChange={(event) => setFeedback(event.target.value)}
            placeholder={refineFocus ? `Only the ${refineFocus.toLowerCase()} will change. Describe how…` : "Describe the change in detail…"}
            onKeyDown={(event) => event.key === "Enter" && (event.ctrlKey || event.metaKey) && onRefine()}
          />
          <div className="quick-chips">
            {["Add more fire and glow", "Slower, smoother motion", "More detail and depth", "Make it more dramatic", "Brighter colors", "Add a caption"].map((text) => (
              <button key={text} type="button" className="chip" onClick={() => setFeedback((current) => (current ? `${current}. ${text}` : text))}>
                {text}
              </button>
            ))}
          </div>
          <div className="refine-actions">
            <button className="button primary" onClick={onRefine} disabled={busy !== null}>
              {busy === "refine" ? <LoaderCircle className="spin" size={16} /> : <ChevronRight size={16} />} Apply change
            </button>
            <button className="button secondary" onClick={onUndoRefine} disabled={busy !== null || versions.length === 0}>
              Undo{versions.length ? ` (${versions.length})` : ""}
            </button>
          </div>
          {lastChange && <p className="mode-note refine-summary">{lastChange}</p>}

          {message && (
            <div className={`notice ${message.kind}`} role={message.kind === "error" ? "alert" : "status"}>
              {message.kind === "warning" ? <WifiOff size={16} /> : message.kind === "success" ? <Check size={16} /> : <span>!</span>}
              <p>{message.text}</p>
            </div>
          )}
          {busy && generationProgress > 0 && (
            <div className="generation-progress" role="status">
              <div><span style={{ width: `${generationProgress}%` }} /></div>
              <small>
                {PIPELINE_STAGES.find((stage) => stage.id === generationStage)?.detail || "Preparing…"}
                {` · ${Math.round(generationProgress)}%`}
              </small>
            </div>
          )}

          <section className="history-section">
            <div className="section-heading"><History size={15} /> Recent iterations <span>{entries.length}</span></div>
            <div className="history-list">
              {entries.map((entry, index) => (
                <button
                  className={`history-item ${entry.id === active.id ? "active" : ""}`}
                  key={entry.id}
                  onClick={() => restore(entry)}
                >
                  <span className="history-number">{String(entries.length - index).padStart(2, "0")}</span>
                  <span><strong>{entry.title}</strong><small>{entry.provider === "demo" ? "Local demo" : "AI generated"}</small></span>
                  <ChevronRight size={15} />
                </button>
              ))}
            </div>
          </section>
          <p className="privacy-note">Anonymous · saved only in this browser tab · no account</p>
          </div>
        </aside>

        <section className={`studio-main face-${studioFace}`}>
          <div className="view-switch" role="group" aria-label="Studio view">
            <button className={studioFace === "canvas" ? "active" : ""} onClick={() => setStudioFace("canvas")}>
              <Monitor size={14} /> Canvas
            </button>
            <button className={studioFace === "code" ? "active" : ""} onClick={() => setStudioFace("code")}>
              <Braces size={14} /> Code
            </button>
          </div>
          <div className="preview-card">
            <div className="card-title">
              <span><span className="title-dot" /> Live canvas</span>
              <button className="text-button" onClick={() => run()}><RefreshCw size={14} /> Rerun</button>
            </div>
            <div className="playback-toolbar">
                <button
                  className="text-button"
                  onClick={() => sendPlayback(playing ? "pause" : "play")}
                  aria-label={playing ? "Pause animation" : "Play animation"}
                >
                  {playing ? <Pause size={14} /> : <Play size={14} fill="currentColor" />}
                  {playing ? "Pause" : "Play"}
                </button>
                <button className="text-button" onClick={() => sendPlayback("restart")} aria-label="Restart animation">
                  <RotateCcw size={14} /> Restart
                </button>
                <select
                  value={fps}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    setFps(next);
                    sendPlayback("speed", { fps: next });
                  }}
                  aria-label="Animation frame rate"
                >
                  <option value={15}>15 fps</option>
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps</option>
                </select>
                <select
                  value={playbackSpeed}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    setPlaybackSpeed(next);
                    sendPlayback("tempo", { speed: next });
                  }}
                  aria-label="Playback speed"
                >
                  <option value={0.5}>0.5× speed</option>
                  <option value={1}>1× speed</option>
                  <option value={1.5}>1.5× speed</option>
                  <option value={2}>2× speed</option>
                  <option value={4}>4× speed</option>
                </select>
                <button
                  className={`text-button record-button ${recording ? "recording" : ""}`}
                  onClick={() => sendPlayback(recording ? "stop-recording" : "record", { fps })}
                  aria-label={recording ? "Stop recording" : "Record WebM until stopped"}
                  disabled={recording && recordingFormat !== "webm"}
                >
                  {recording ? <Square size={13} fill="currentColor" /> : <Video size={14} />}
                  {recording && recordingFormat === "webm" ? "Stop WebM" : "Record WebM"}
                </button>
                <button
                  className={`text-button record-button ${recording && recordingFormat === "gif" ? "recording" : ""}`}
                  onClick={() => sendPlayback(recording ? "stop-recording" : "record-gif", { fps: Math.min(fps, 8) })}
                  aria-label={recording ? "Stop GIF recording" : "Record GIF until stopped"}
                  disabled={recording && recordingFormat !== "gif"}
                >
                  {recording && recordingFormat === "gif" ? <Square size={13} fill="currentColor" /> : <Download size={14} />}
                  {recording && recordingFormat === "gif" ? "Stop GIF" : "Record GIF"}
                </button>
                <button
                  className="text-button record-button"
                  onClick={() => sendPlayback("export-full-gif", { fps: Math.min(fps, 8) })}
                  disabled={recording}
                >
                  <Download size={14} /> Export full GIF
                </button>
            </div>
            <div className="preview-wrap">
              <iframe
                key={previewRunId}
                ref={frame}
                src={`/preview.html?v=${previewRunId}`}
                title="Sandboxed p5.brush preview"
                sandbox="allow-scripts"
                onLoad={() => {
                  frame.current?.contentWindow?.postMessage(
                    {
                      channel: "p5-brush-run",
                      type: "run",
                      code: pendingCode.current,
                      allowBlank: !active.prompt.trim(),
                    },
                    "*",
                  );
                }}
              />
              {previewStatus === "loading" && <div className="preview-loading"><LoaderCircle className="spin" size={22} /></div>}
            </div>
            <div className="canvas-footer">
              <span>{active.title}</span>
              <span>{active.provider === "demo" ? "Local demo adapter" : active.model}</span>
            </div>
          </div>

          <div className="code-card">
            <div className="card-title">
              <span><Braces size={16} /> sketch.js</span>
              <span className="code-actions">
                <span>Editable</span>
                <label className="live-rerun-toggle">
                  <input
                    type="checkbox"
                    checked={liveCodeRerun}
                    onChange={(event) => setLiveCodeRerun(event.target.checked)}
                  />
                  Live rerun
                </label>
                <button className="text-button" onClick={() => run()}><Play size={14} /> Run changes</button>
              </span>
            </div>
            <textarea
              className="code-editor"
              spellCheck={false}
              aria-label="Editable generated JavaScript"
              value={code}
              onChange={(event) => updateLiveCode(event.target.value)}
            />
          </div>
        </section>
      </main>
      {assetLibraryOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setAssetLibraryOpen(false);
        }}>
          <section className="asset-dialog" role="dialog" aria-modal="true" aria-labelledby="asset-library-title">
            <div className="settings-heading">
              <div>
                <div className="eyebrow">Reusable assets</div>
                <h2 id="asset-library-title">Visual library</h2>
              </div>
              <button className="text-button" onClick={() => setAssetLibraryOpen(false)}>Close</button>
            </div>
            <p className="settings-intro">
              Choose a bundled asset before planning. The LLM will compose and augment it instead
              of recreating the full subject or background from code.
            </p>
            <div className="asset-grid">
              {visualLibrary?.references?.map((reference) => (
                <article className="asset-card" key={reference.id}>
                  <div className="asset-preview">
                    <img src={`/${reference.path}`} alt={reference.label} />
                  </div>
                  <div className="asset-card-body">
                    <strong>{reference.label}</strong>
                    <span>{reference.license}</span>
                    <p>{reference.tags.join(" · ")}</p>
                    <button className="button" onClick={() => useReference(reference.id)}>
                      Use in next plan
                    </button>
                  </div>
                </article>
              ))}
            </div>
            <div className="renderer-list">
              {visualLibrary?.categories.map((category) => (
                <section key={category.id}>
                  <h3>{category.label}</h3>
                  <div>
                    {category.assets
                      .filter((asset) => !visualLibrary.references?.some((reference) => reference.id === asset.id))
                      .map((asset) => (
                        <div className="renderer-item" key={asset.id}>
                          <strong>{asset.label}</strong>
                          <p>{asset.description}</p>
                          <code>{asset.runtime}</code>
                        </div>
                      ))}
                  </div>
                </section>
              ))}
            </div>
          </section>
        </div>
      )}
      {settingsOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSettingsOpen(false);
        }}>
          <section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <div className="settings-heading">
              <div>
                <div className="eyebrow"><Settings size={14} /> Free-tier provider pool</div>
                <h2 id="settings-title">AI providers</h2>
              </div>
              <button className="text-button" onClick={() => setSettingsOpen(false)} aria-label="Close provider settings">Close</button>
            </div>
            <p className="settings-intro">
              Keys are saved only to this computer in the ignored backend environment file.
              They are never shown again or sent to the browser in responses.
            </p>
            <div className="provider-status">
              {providerHealth?.providers.map((provider) => (
                <div key={provider.id}>
                  <span className={provider.authenticated ? "configured" : "anonymous"} />
                  <strong>{provider.id}</strong>
                  <small>{provider.model}</small>
                </div>
              ))}
            </div>
            <label htmlFor="provider-priority">Provider priority</label>
            <input
              id="provider-priority"
              className="settings-input"
              value={providerPriority}
              onChange={(event) => setProviderPriority(event.target.value)}
              placeholder="anthropic,gemini,openai,openrouter,groq"
            />
            <p className="settings-help">Comma-separated. Unconfigured providers are skipped; Pollinations is always last.</p>
            <div className="routing-grid">
              <label>
                New generation
                <select
                  className="settings-input"
                  value={generationProvider}
                  onChange={(event) => setGenerationProvider(event.target.value)}
                >
                  {providerHealth?.providers.map((provider) => (
                    <option key={`generate-${provider.id}`} value={provider.id}>
                      {provider.id}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Refinement / repair
                <select
                  className="settings-input"
                  value={refinementProvider}
                  onChange={(event) => setRefinementProvider(event.target.value)}
                >
                  {providerHealth?.providers.map((provider) => (
                    <option key={`refine-${provider.id}`} value={provider.id}>
                      {provider.id}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="settings-help">
              Free-only pool: Gemini Flash, Groq text/code models under the developer quota, and
              OpenRouter models ending in :free. When quota is exhausted, Studio falls back without
              enabling any paid account route.
            </p>
            <div className="key-grid">
              {[
                [
                  "elevenlabsApiKey",
                  "ElevenLabs voiceover",
                  "Expressive multilingual narration; usage is billed to your ElevenLabs account",
                  "https://elevenlabs.io/app/settings/api-keys",
                  "Paste your API key. Astrax stores it locally and only sends narration text to ElevenLabs when that voice source is selected.",
                ],
                [
                  "sketchfabApiKey",
                  "Sketchfab",
                  "Required to search, download, and inspect Sketchfab models",
                  "https://sketchfab.com/settings/password",
                  "Paste your Sketchfab API token. Astrax stores it locally and never includes it in project artifacts.",
                ],
                [
                  "geminiApiKey",
                  "Gemini / Google AI Studio",
                  "Free tier available",
                  "https://aistudio.google.com/apikey",
                  "Sign in with Google, create or select a project, then create an API key.",
                ],
                [
                  "openaiApiKey",
                  "OpenAI",
                  "Paid API usage requires OpenAI billing",
                  "https://platform.openai.com/api-keys",
                  "Create your own key in the OpenAI dashboard and add API credits. Never share the key in chat.",
                ],
                [
                  "anthropicApiKey",
                  "Claude / Anthropic",
                  "Uses your Anthropic account",
                  "https://console.anthropic.com/settings/keys",
                  "Paste the key here. It is saved only in your Astrax data folder (.env) and never shown again.",
                ],
                [
                  "groqApiKey",
                  "Groq",
                  "Free developer quota",
                  "https://console.groq.com/keys",
                  "Sign in and create an API key from the API Keys page.",
                ],
                [
                  "openrouterApiKey",
                  "OpenRouter",
                  "Use a model ending in :free",
                  "https://openrouter.ai/keys",
                  "Create a key and choose a free model; paid models require credits.",
                ],
              ].map(([field, label, hint, url, help]) => (
                <label key={field}>
                  <span>
                    {label}
                    <a href={url} target="_blank" rel="noreferrer">Get a key</a>
                  </span>
                  <small className="provider-hint">{hint}</small>
                  <input
                    className="settings-input"
                    type="password"
                    autoComplete="off"
                    placeholder="Paste a new key"
                    value={providerKeys[field as keyof typeof providerKeys]}
                    onChange={(event) => setProviderKeys((current) => ({
                      ...current,
                      [field]: event.target.value,
                    }))}
                  />
                  <small className="provider-help">{help}</small>
                  {!["elevenlabsApiKey", "sketchfabApiKey"].includes(field) && <span className="model-label">Model</span>}
                  {field === "elevenlabsApiKey" || field === "sketchfabApiKey" ? null : field === "geminiApiKey" ? (
                    <select
                      className="settings-input model-input"
                      value={providerModels.geminiModel}
                      onChange={(event) => setProviderModels((current) => ({
                        ...current,
                        geminiModel: event.target.value,
                      }))}
                      aria-label="Gemini model"
                    >
                      {!geminiModels.includes(providerModels.geminiModel) && (
                        <option value={providerModels.geminiModel}>{providerModels.geminiModel}</option>
                      )}
                      {geminiModels.map((model) => <option key={model} value={model}>{model}</option>)}
                    </select>
                  ) : field === "groqApiKey" ? (
                    <select
                      className="settings-input model-input"
                      value={providerModels.groqModel}
                      onChange={(event) => setProviderModels((current) => ({
                        ...current,
                        groqModel: event.target.value,
                      }))}
                      aria-label="Groq model"
                    >
                      {!groqModels.includes(providerModels.groqModel) && (
                        <option value={providerModels.groqModel}>{providerModels.groqModel}</option>
                      )}
                      {groqModels.map((model) => <option key={model} value={model}>{model}</option>)}
                    </select>
                  ) : <input
                    className="settings-input model-input"
                    value={providerModels[`${field.replace("ApiKey", "")}Model` as keyof typeof providerModels]}
                    onChange={(event) => {
                      const modelField = `${field.replace("ApiKey", "")}Model` as keyof typeof providerModels;
                      setProviderModels((current) => ({ ...current, [modelField]: event.target.value }));
                    }}
                    aria-label={`${label} model`}
                  />}
                </label>
              ))}
            </div>
            <div className="free-priority">
              Recommended no-payment order:
              <code>anthropic,gemini,groq,openrouter,openai</code>
              <button
                className="text-button"
                onClick={() => setProviderPriority("anthropic,gemini,groq,openrouter,openai")}
                type="button"
              >
                Use this order
              </button>
            </div>
            <div className="settings-actions">
              <button className="button secondary" onClick={() => setSettingsOpen(false)}>Cancel</button>
              <button className="button primary" onClick={onSaveSettings} disabled={settingsBusy}>
                {settingsBusy ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}
                Save providers
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function describeChange(before: string, after: string) {
  const a = new Set(before.split("\n").map((line) => line.trim()));
  const b = new Set(after.split("\n").map((line) => line.trim()));
  const added = [...b].filter((line) => line && !a.has(line)).length;
  const removed = [...a].filter((line) => line && !b.has(line)).length;
  return added || removed ? `${added} lines added, ${removed} removed.` : "No code changes.";
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "p5-brush-animation";
}
