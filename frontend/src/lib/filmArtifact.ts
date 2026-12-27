import JSZip from "jszip";
import type { FilmExportSettings, FilmPlan, FilmProject } from "./api";
import type { Asset } from "./api";

export type FilmArtifact = FilmProject & {
  format: "astrax-film-project";
  version: 1;
  projectName: string;
  exportSettings: FilmExportSettings;
  warnings?: string[];
};

export type SceneSettingsUpdate = {
  index: number;
  settings: Partial<FilmPlan["scenes"][number]>;
};

export type ParsedFilmReply = {
  artifact?: FilmArtifact;
  codeByScene: Map<number, string>;
  modelByScene: Map<number, { asset: string; clip?: string; camera?: string }>;
  settings: SceneSettingsUpdate[];
  modelSearchTerms: string[];
};

const DEFAULT_EXPORT_SETTINGS: FilmExportSettings = {
  width: 960, height: 640, fps: 30, subtitles: true, subtitleSize: 100,
  subtitlePosition: "bottom", fitMode: "cover", zoom: 1,
};

function extractJsonObjects(text: string): unknown[] {
  const objects: unknown[] = [];
  let depth = 0;
  let start = -1;
  let quoted = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') {
      quoted = true;
      continue;
    }
    if (character === "{") {
      if (depth === 0) start = index;
      depth += 1;
    } else if (character === "}" && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        try {
          objects.push(JSON.parse(text.slice(start, index + 1)));
        } catch {
          // Ignore incomplete or non-JSON brace groups and continue to later objects.
        }
        start = -1;
      }
    }
  }
  return objects;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function normalizeExportSettings(value: unknown): FilmExportSettings {
  if (value === undefined) return { ...DEFAULT_EXPORT_SETTINGS };
  const settings = record(value);
  if (!settings) throw new Error("The film artifact has invalid export settings.");
  const width = settings.width;
  const height = settings.height;
  const fps = settings.fps;
  const sizeIsValid =
    Number.isInteger(width) && Number(width) >= 64 && Number(width) <= 7680
    && Number.isInteger(height) && Number(height) >= 64 && Number(height) <= 4320;
  if (!sizeIsValid || ![24, 30, 60].includes(Number(fps)) || typeof settings.subtitles !== "boolean") {
    throw new Error("The film artifact has unsupported video export settings.");
  }
  return {
    width: width as FilmExportSettings["width"],
    height: height as FilmExportSettings["height"],
    fps: Number(fps) as FilmExportSettings["fps"],
    subtitles: settings.subtitles,
    subtitleSize: Math.min(160, Math.max(50, Number(settings.subtitleSize) || 100)),
    subtitlePosition: ["top", "middle", "bottom"].includes(String(settings.subtitlePosition))
      ? settings.subtitlePosition as FilmExportSettings["subtitlePosition"]
      : "bottom",
    fitMode: settings.fitMode === "contain" ? "contain" : "cover",
    zoom: Math.min(2, Math.max(0.5, Number(settings.zoom) || 1)),
  };
}

function normalizeArtifact(value: Record<string, unknown>): FilmArtifact | undefined {
  const project = record(value.project) ?? value;
  const planInput = record(project.plan);
  if (!planInput || !Array.isArray(planInput.scenes) || !planInput.scenes.length) return undefined;
  if (!Array.isArray(project.slots) || typeof project.story !== "string") return undefined;
  const warnings = Array.isArray(project.warnings)
    ? project.warnings.filter((warning): warning is string => typeof warning === "string")
    : [];
  if (project.slots.length !== planInput.scenes.length) {
    warnings.push(`The file has ${planInput.scenes.length} scenes but ${project.slots.length} code slots; scenes without one need code.`);
  }

  const scenes = planInput.scenes.map((item, index) => {
    const scene = record(item);
    if (!scene || !Array.isArray(scene.dialogue)) {
      throw new Error(`Scene ${index + 1} in the film artifact is invalid.`);
    }
    // parseFloat also accepts values such as "46s".
    let rawDuration = parseFloat(String(scene.duration));
    if (!Number.isFinite(rawDuration) || rawDuration <= 0) {
      warnings.push(`Scene ${index + 1} had no usable duration (${JSON.stringify(scene.duration) ?? "missing"}), so it was set to 8s.`);
      rawDuration = 8;
    }
    const duration = Math.max(1, Math.round(rawDuration));
    const dialogue = scene.dialogue.map((item, lineIndex) => {
      const line = record(item);
      if (!line || typeof line.text !== "string" || !Number.isFinite(Number(line.t))) {
        throw new Error(`Subtitle ${lineIndex + 1} in scene ${index + 1} is invalid.`);
      }
      const start = Math.min(Math.max(0, Number(line.t)), Math.max(0, duration - 0.5));
      const explicitDuration = Number(line.duration);
      return {
        t: start,
        text: line.text.trim(),
        ...(Number.isFinite(explicitDuration) && explicitDuration > 0
          ? { duration: Math.min(explicitDuration, Math.max(0.1, duration - start)) }
          : {}),
      };
    }).filter((line) => line.text).sort((a, b) => a.t - b.t);
    const model = record(scene.model);
    return {
      title: typeof scene.title === "string" && scene.title.trim() ? scene.title.trim() : `Scene ${index + 1}`,
      summary: typeof scene.summary === "string" ? scene.summary : "",
      direction: typeof scene.direction === "string" ? scene.direction : "",
      duration,
      transition: ["fade", "dissolve", "cut"].includes(String(scene.transition)) ? String(scene.transition) : "fade",
      dialogue,
      ...(record(scene.narration)
        ? {
            narration: {
              ...(Array.isArray((scene.narration as Record<string, unknown>).hindi)
                ? { hindi: ((scene.narration as Record<string, unknown>).hindi as unknown[]).filter((line): line is string => typeof line === "string") }
                : {}),
              ...(Array.isArray((scene.narration as Record<string, unknown>).telugu)
                ? { telugu: ((scene.narration as Record<string, unknown>).telugu as unknown[]).filter((line): line is string => typeof line === "string") }
                : {}),
            },
          }
        : {}),
      claudePrompt: typeof scene.claudePrompt === "string" ? scene.claudePrompt : "",
      ...(Array.isArray(scene.search)
        ? { search: scene.search.filter((term): term is string => typeof term === "string") }
        : {}),
      ...(model && ["id", "label", "url"].every((key) => typeof model[key] === "string")
        ? { model: { id: model.id as string, label: model.label as string, url: model.url as string } }
        : {}),
    };
  });
  const slots = Array.from({ length: scenes.length }, (_, index) => {
    const slot = record(project.slots && (project.slots as unknown[])[index]) ?? {};
    const model = record(slot.model);
    const normalizedModel = model && typeof model.url === "string"
      ? {
          url: model.url,
          clip: typeof model.clip === "string" ? model.clip : "",
          camera: ["orbit", "fly", "static"].includes(String(model.camera)) ? String(model.camera) : "fly",
          ...(Array.isArray(model.clips)
            ? { clips: model.clips.filter((clip): clip is string => typeof clip === "string") }
            : {}),
        }
      : undefined;
    return {
      code: normalizedModel ? "" : typeof slot.code === "string" ? slot.code : "",
      status: typeof slot.status === "string" ? slot.status : "Imported",
      ...(normalizedModel ? { model: normalizedModel } : {}),
    };
  });
  const catalog = Array.isArray(planInput.catalog)
    ? planInput.catalog.flatMap((item) => {
        const entry = record(item);
        return entry && ["id", "label", "url"].every((key) => typeof entry[key] === "string")
          ? [{ id: entry.id as string, label: entry.label as string, url: entry.url as string }]
          : [];
      })
    : undefined;
  const name = typeof project.name === "string" && project.name.trim() ? project.name.trim() : "imported-film";
  return {
    format: "astrax-film-project",
    version: 1,
    projectName: typeof project.projectName === "string" ? project.projectName : name,
    name,
    story: project.story as string,
    plan: {
      title: typeof planInput.title === "string" && planInput.title.trim() ? planInput.title.trim() : "Imported film",
      scenes,
      ...(typeof planInput.provider === "string" ? { provider: planInput.provider } : {}),
      ...(typeof planInput.model === "string" ? { model: planInput.model } : {}),
      ...(catalog ? { catalog } : {}),
    },
    slots,
    exportSettings: normalizeExportSettings(project.exportSettings),
    ...(warnings.length ? { warnings } : {}),
  };
}

function parseArtifact(text: string): FilmArtifact | undefined {
  const candidates = extractJsonObjects(text);
  for (const candidate of candidates) {
    const value = record(candidate);
    if (!value) continue;
    const artifact = normalizeArtifact(value);
    if (artifact) return artifact;
  }
  return undefined;
}

function parseSceneBody(body: string): { code?: string; model?: { asset: string; clip?: string; camera?: string } } {
  const codeBlock = body.match(/```(?:javascript|js)?\s*\r?\n([\s\S]*?)```/i);
  const content = (codeBlock?.[1] ?? body)
    .trim()
    .replace(/^javascript\s*(?=(?:const\s|function\s))/i, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
  if (/\bfunction\s+draw\s*\(/.test(content) || /STUDIO_LOOP_SECONDS\s*=/.test(content)) {
    return { code: content };
  }

  const asset = extractJsonObjects(content).find((candidate): candidate is Record<string, unknown> => (
    Boolean(candidate && typeof candidate === "object" && typeof (candidate as Record<string, unknown>).asset === "string")
  ));
  if (asset && typeof asset.asset === "string") {
    return {
      model: {
        asset: asset.asset,
        ...(typeof asset.clip === "string" ? { clip: asset.clip } : {}),
        ...(typeof asset.camera === "string" ? { camera: asset.camera } : {}),
      },
    };
  }
  return {};
}

function parseSettings(text: string): SceneSettingsUpdate[] {
  const settingsHeader = /^===\s*SETTINGS\s*===\s*$/im.exec(text);
  if (!settingsHeader || settingsHeader.index === undefined) return [];
  const modelHeader = /^===\s*MODELS\s*===\s*$/im.exec(text.slice(settingsHeader.index + settingsHeader[0].length));
  const settingsText = text.slice(
    settingsHeader.index + settingsHeader[0].length,
    modelHeader?.index === undefined ? undefined : settingsHeader.index + settingsHeader[0].length + modelHeader.index,
  );
  return extractJsonObjects(settingsText).flatMap((value, ordinal) => {
    if (!value || typeof value !== "object") return [];
    const settings = value as Record<string, unknown>;
    if (typeof settings.title !== "string" && typeof settings.summary !== "string") return [];
    const titleIndex = typeof settings.title === "string" ? /\bscene\s+(\d+)\b/i.exec(settings.title) : null;
    const index = titleIndex ? Number(titleIndex[1]) - 1 : ordinal;
    if (!Number.isInteger(index) || index < 0) return [];
    return [{ index, settings: settings as SceneSettingsUpdate["settings"] }];
  });
}

export function parseFilmReply(text: string): ParsedFilmReply {
  const artifact = parseArtifact(text);
  const codeByScene = new Map<number, string>();
  const modelByScene = new Map<number, { asset: string; clip?: string; camera?: string }>();
  const headers = [...text.matchAll(/^===\s*SCENE\s+(\d+)\s*===([^\r\n]*)\r?\n/gim)];
  const settingsStart = /^===\s*SETTINGS\s*===\s*$/im.exec(text)?.index ?? text.length;
  const modelsStart = /^===\s*MODELS\s*===\s*$/im.exec(text)?.index ?? text.length;
  const terminal = Math.min(settingsStart, modelsStart);

  headers.forEach((header, position) => {
    const index = Number(header[1]) - 1;
    const start = (header.index ?? 0) + header[0].length;
    const nextHeader = headers[position + 1]?.index ?? text.length;
    const end = Math.min(nextHeader, terminal);
    if (!Number.isInteger(index) || index < 0 || end <= start) return;
    const parsed = parseSceneBody(text.slice(start, end));
    if (parsed.code) codeByScene.set(index, parsed.code);
    if (parsed.model) modelByScene.set(index, parsed.model);
  });

  const modelText = text.slice(modelsStart);
  const modelSearchTerms = modelText
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.replace(/^[-*\d.\s]+/, "").trim())
    .filter(Boolean)
    .slice(0, 5);

  return { artifact, codeByScene, modelByScene, settings: parseSettings(text), modelSearchTerms };
}

export function makeFilmArtifact(
  projectName: string,
  story: string,
  plan: FilmPlan,
  slots: FilmProject["slots"],
  exportSettings: FilmExportSettings,
): FilmArtifact {
  return {
    format: "astrax-film-project",
    version: 1,
    projectName,
    name: projectName,
    story,
    plan,
    slots,
    exportSettings,
  };
}

export async function buildFilmBundle(artifact: FilmArtifact, assets: Asset[]): Promise<Blob> {
  const zip = new JSZip();
  const project = JSON.parse(JSON.stringify(artifact)) as FilmArtifact;
  const credits = new Map(assets.map((asset) => [asset.url, asset]));
  const attribution = new Set<string>();

  for (const [index, slot] of project.slots.entries()) {
    const model = slot.model;
    if (!model?.url) continue;
    const sourceUrl = model.url;
    const response = await fetch(sourceUrl);
    if (!response.ok) throw new Error(`Could not include the 3D model for scene ${index + 1} in the project bundle.`);
    const blob = await response.blob();
    const isGltf = /\.gltf(?:$|[?#])/i.test(sourceUrl) || blob.type.includes("gltf+json");
    const basePath = `assets/scene-${index + 1}`;

    if (isGltf) {
      const document = JSON.parse(await blob.text()) as {
        buffers?: { uri?: string; mimeType?: string }[];
        images?: { uri?: string; mimeType?: string }[];
      };
      const dependencies = [...(document.buffers ?? []), ...(document.images ?? [])];
      for (const dependency of dependencies) {
        const uri = dependency.uri;
        if (!uri || uri.startsWith("data:")) continue;
        if (/^(?:[a-z]+:|\/|\\)/i.test(uri) || uri.split(/[\\/]/).includes("..")) {
          throw new Error(`Cannot bundle unsafe external glTF resource '${uri}'.`);
        }
        const dependencyPath = `${basePath}/${uri.replace(/\\/g, "/")}`;
        const dependencyResponse = await fetch(new URL(uri, new URL(sourceUrl, window.location.href)));
        if (!dependencyResponse.ok) throw new Error(`Could not include glTF resource '${uri}'.`);
        zip.file(dependencyPath, await dependencyResponse.blob());
      }
      const modelPath = `${basePath}/model.gltf`;
      zip.file(modelPath, JSON.stringify(document));
      model.url = modelPath;
    } else {
      const modelPath = `${basePath}/model.glb`;
      zip.file(modelPath, blob);
      model.url = modelPath;
    }

    const credit = credits.get(sourceUrl);
    if (credit?.author || credit?.license || credit?.page) {
      attribution.add(`${credit.name} by ${credit.author || "unknown creator"} (${credit.license || "license not recorded"})${credit.page ? `: ${credit.page}` : ""}`);
    }
  }

  zip.file("project.astrax.json", JSON.stringify(project, null, 2));
  zip.file(
    "ATTRIBUTION.txt",
    attribution.size ? [...attribution].join("\n") : "No downloaded model attribution metadata was recorded in the project.",
  );
  return zip.generateAsync({ type: "blob" });
}

export async function readFilmBundle(file: File): Promise<string> {
  const zip = await JSZip.loadAsync(file);
  const projectFile = zip.file("project.astrax.json") ?? zip.file("project.json");
  if (!projectFile) throw new Error("This ZIP has no project.astrax.json file.");
  const parsed = normalizeArtifact(record(JSON.parse(await projectFile.async("text"))) ?? {});
  if (!parsed) throw new Error("The project bundle contains no valid Astrax film project.");
  const project = parsed;

  for (const slot of project.slots ?? []) {
    const model = slot.model;
    if (!model?.url.startsWith("assets/") || model.url.split("/").includes("..")) continue;
    const entry = zip.file(model.url);
    if (!entry) throw new Error(`The project bundle is missing ${model.url}.`);
    if (/\.gltf$/i.test(model.url)) {
      const document = JSON.parse(await entry.async("text")) as {
        buffers?: { uri?: string; mimeType?: string }[];
        images?: { uri?: string; mimeType?: string }[];
      };
      const parent = model.url.slice(0, model.url.lastIndexOf("/"));
      for (const dependency of [...(document.buffers ?? []), ...(document.images ?? [])]) {
        const uri = dependency.uri;
        if (!uri || uri.startsWith("data:")) continue;
        const dependencyPath = `${parent}/${uri.replace(/\\/g, "/")}`;
        const dependencyEntry = zip.file(dependencyPath);
        if (!dependencyEntry) throw new Error(`The project bundle is missing ${dependencyPath}.`);
        const mime = dependency.mimeType || (uri.endsWith(".png") ? "image/png" : uri.endsWith(".jpg") || uri.endsWith(".jpeg") ? "image/jpeg" : "application/octet-stream");
        dependency.uri = `data:${mime};base64,${await dependencyEntry.async("base64")}`;
      }
      model.url = URL.createObjectURL(new Blob([JSON.stringify(document)], { type: "model/gltf+json" }));
    } else {
      model.url = URL.createObjectURL(await entry.async("blob"));
    }
  }
  return JSON.stringify(project);
}
