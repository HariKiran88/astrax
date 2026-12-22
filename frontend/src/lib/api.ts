import type { ProviderHealth, ScenePlan, SketchResult, VisualLibrary, VisualSceneGraph } from "../types";

const REFINE_TIMEOUT_MS = 150_000;
const timeoutSignal = () => AbortSignal.timeout(REFINE_TIMEOUT_MS);
const timeoutMessage = (error: unknown) =>
  error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")
    ? new Error("The AI took longer than 2.5 minutes and was stopped. Your film is unchanged; try again or pick a faster model.")
    : error;

async function request(path: string, body: unknown): Promise<SketchResult> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: timeoutSignal(),
  }).catch((error) => { throw timeoutMessage(error); });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const structuredDetail = payload.detail && typeof payload.detail === "object" && !Array.isArray(payload.detail)
      ? payload.detail
      : null;
    const detail = structuredDetail?.message || (Array.isArray(payload.detail)
      ? payload.detail.map((item: { msg?: string }) => item.msg).join("; ")
      : payload.detail || response.statusText);
    const error = new Error(`Backend error (${response.status}): ${detail}`);
    if (structuredDetail?.attempts?.length) {
      Object.assign(error, { attempts: structuredDetail.attempts });
    }
    throw error;
  }
  return payload as SketchResult;
}

export const generateSketch = (prompt: string) => request("/api/generate", { prompt });

export type Candidate = { uid: string; name: string; author: string; license: string; page: string; faces: number; animated: boolean; thumbnail: string };
export type Asset = { id: string; url: string; name: string; author: string; license: string; page: string; clips: string[]; meshes: number; size: number[]; rigged: boolean };

async function models(method: string, path: string, body?: object) {
  const response = await fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(typeof payload.detail === "string" ? payload.detail : `Request failed (${response.status}).`);
    Object.assign(error, { status: response.status });
    throw error;
  }
  return payload;
}

export const searchModels = (query: string, token?: string): Promise<{ results: Candidate[] }> =>
  models("POST", "/api/models/search", { query, token });
export const downloadModel = (c: Candidate, token?: string): Promise<Asset> =>
  models("POST", "/api/models/download", { uid: c.uid, name: c.name, author: c.author, license: c.license, page: c.page, token });
export const listAssets = (): Promise<{ assets: Asset[] }> => models("GET", "/api/models/assets");
export const clearAssets = (): Promise<{ assets: Asset[] }> => models("DELETE", "/api/models/assets");
export type FilmScene = {
  title: string; summary: string; duration: number; transition: string;
  dialogue: { t: number; text: string; duration?: number }[]; claudePrompt: string;
  narration?: { hindi?: string[]; telugu?: string[] };
  model?: { id: string; label: string; url: string } | null;
  direction?: string; search?: string[];
};
export type FilmPlan = { title: string; scenes: FilmScene[]; provider?: string; model?: string; catalog?: { id: string; label: string; url: string }[] };
export type FilmExportSettings = {
  width: number;
  height: number;
  fps: 24 | 30 | 60;
  subtitles: boolean;
  subtitleSize: number;
  subtitlePosition: "top" | "middle" | "bottom";
  fitMode: "contain" | "cover";
  zoom: number;
};
export type FilmProject = {
  name: string;
  story: string;
  plan: FilmPlan;
  slots: { code: string; status: string; model?: { url: string; clip: string; camera: string; clips?: string[] } }[];
  exportSettings?: FilmExportSettings;
};
export type BundledVoice = {
  id: "english" | "hindi" | "telugu";
  label: string;
  language: string;
  license: string;
  available: boolean;
};
export type ElevenLabsVoice = {
  id: string;
  name: string;
  category: string;
  labels: Record<string, string>;
};

export async function listBundledVoices(): Promise<BundledVoice[]> {
  const response = await fetch("/api/voices");
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.detail || "Could not load bundled narration voices.");
  return payload.voices ?? [];
}

export async function synthesizeNarration(
  voice: BundledVoice["id"],
  text: string,
  rate: number,
  style: "documentary" | "cinematic" | "intense" = "cinematic",
): Promise<Blob> {
  const response = await fetch("/api/voices/synthesize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ voice, text, rate, style }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.detail || "Could not synthesize bundled narration.");
  }
  return response.blob();
}

export async function listElevenLabsVoices(): Promise<ElevenLabsVoice[]> {
  const response = await fetch("/api/voices/elevenlabs");
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.detail || "Could not load ElevenLabs voices.");
  return payload.voices ?? [];
}

export async function synthesizeElevenLabsNarration(
  voiceId: string,
  text: string,
  style: "documentary" | "cinematic" | "intense",
): Promise<Blob> {
  const response = await fetch("/api/voices/elevenlabs/synthesize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ voiceId, text, style }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.detail || "Could not synthesize ElevenLabs narration.");
  }
  return response.blob();
}

export async function translateNarration(
  language: "hindi" | "telugu",
  lines: string[],
): Promise<string[]> {
  const response = await fetch("/api/voices/translate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ language, lines }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.detail || `Could not translate narration into ${language}.`);
  }
  if (!Array.isArray(payload.lines) || payload.lines.length !== lines.length) {
    throw new Error("The narration translation was incomplete.");
  }
  return payload.lines;
}

export const listProjects = (): Promise<{ projects: { name: string; title: string; updated: number }[] }> =>
  models("GET", "/api/projects");
export const loadProject = (name: string): Promise<FilmProject> =>
  models("GET", `/api/projects/${encodeURIComponent(name)}`);
export const saveProject = (name: string, project: Omit<FilmProject, "name">): Promise<{ name: string; bytes: number }> =>
  models("PUT", `/api/projects/${encodeURIComponent(name)}`, { ...project, name });
export const deleteProject = (name: string): Promise<{ deleted: string }> =>
  models("DELETE", `/api/projects/${encodeURIComponent(name)}`);

export async function planStory(story: string): Promise<FilmPlan> {
  const response = await fetch("/api/story/plan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ story }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const d = payload.detail;
    const msg = Array.isArray(d) ? d.map((x: { msg?: string }) => x.msg).join("; ") : typeof d === "string" ? d : "";
    throw new Error(msg || `Could not plan story (${response.status}).`);
  }
  return payload as FilmPlan;
}
export async function refineFilm(story: string, plan: FilmPlan, instruction: string): Promise<FilmPlan> {
  const response = await fetch("/api/story/refine", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ story, plan, instruction }),
    signal: timeoutSignal(),
  }).catch((error) => { throw timeoutMessage(error); });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.detail === "string" ? payload.detail : `Could not refine film (${response.status}).`);
  return payload as FilmPlan;
}
export const refineSketch = (prompt: string, code: string, feedback: string, repair = false) =>
  request("/api/refine", { prompt, code, feedback, repair });

async function postPlan(path: string, body: unknown): Promise<any> {
  const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.detail === "string" ? payload.detail : `Request failed (${response.status}).`);
  return payload;
}
export const getFilmRefinePrompt = async (story: string, plan: FilmPlan, instruction: string): Promise<string> =>
  (await postPlan("/api/story/refine-prompt", { story, plan, instruction })).prompt;
export const importFilmPlan = (text: string): Promise<FilmPlan> => postPlan("/api/story/import", { text });

export async function getVisualLibrary(): Promise<VisualLibrary> {
  const response = await fetch("/api/visual-library");
  if (!response.ok) throw new Error(`Could not load visual library (${response.status}).`);
  return response.json();
}

export async function createScenePlan(prompt: string): Promise<ScenePlan> {
  const response = await fetch("/api/scene-plan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.detail || `Could not plan scene (${response.status}).`);
  return payload as ScenePlan;
}

export async function validateVisualScene(scene: VisualSceneGraph): Promise<{
  valid: boolean;
  errors: string[];
  warnings: string[];
}> {
  const response = await fetch("/api/visual/validate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scene }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = Array.isArray(payload.detail)
      ? payload.detail.map((item: { msg?: string }) => item.msg).join("; ")
      : payload.detail || response.statusText;
    throw new Error(`Could not validate scene (${response.status}): ${detail}`);
  }
  return payload;
}

export async function getProviderHealth(): Promise<ProviderHealth> {
  const response = await fetch("/api/health");
  if (!response.ok) throw new Error(`Could not load provider settings (${response.status}).`);
  return response.json();
}

export async function saveProviderSettings(settings: Record<string, unknown>) {
  const response = await fetch("/api/settings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(settings),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.detail || `Could not save provider settings (${response.status}).`);
  }
  return payload as { status: string; providers: ProviderHealth["providers"] };
}

export async function getProviderModels(): Promise<{ gemini: string[]; groq: string[] }> {
  const response = await fetch("/api/models");
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.detail || "Could not load Gemini models.");
  return {
    gemini: payload.gemini || [],
    groq: payload.groq || [],
  };
}

export async function getRouting(): Promise<{ generation: string; refinement: string }> {
  const response = await fetch("/api/routing");
  if (!response.ok) throw new Error("Could not load provider routing.");
  return response.json();
}

