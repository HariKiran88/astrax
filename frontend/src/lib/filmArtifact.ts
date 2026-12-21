import JSZip from "jszip";
import type { FilmExportSettings, FilmPlan, FilmProject } from "./api";
import type { Asset } from "./api";

export type FilmArtifact = FilmProject & {
  format: "astrax-film-project";
  version: 1;
  projectName: string;
  exportSettings: FilmExportSettings;
};

export type SceneSettingsUpdate = {
  index: number;
  settings: Partial<FilmPlan["scenes"][number]>;
};

export type ParsedFilmReply = {
  artifact?: FilmProject;
  codeByScene: Map<number, string>;
  modelByScene: Map<number, { asset: string; clip?: string; camera?: string }>;
  settings: SceneSettingsUpdate[];
  modelSearchTerms: string[];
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

function parseArtifact(text: string): FilmProject | undefined {
  const candidates = extractJsonObjects(text);
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const value = candidate as Record<string, unknown>;
    const project = (value.project && typeof value.project === "object" ? value.project : value) as Record<string, unknown>;
    const plan = project.plan as FilmPlan | undefined;
    if (
      plan && Array.isArray(plan.scenes) && plan.scenes.length > 0
      && Array.isArray(project.slots) && typeof project.story === "string"
    ) {
      return {
        name: typeof project.name === "string" ? project.name : "imported-film",
        story: project.story,
        plan,
        slots: project.slots as FilmProject["slots"],
        ...(project.exportSettings ? { exportSettings: project.exportSettings } : {}),
      } as FilmProject;
    }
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
  const project = JSON.parse(await projectFile.async("text")) as FilmArtifact;

  for (const slot of project.slots ?? []) {
    const model = slot.model as (typeof slot.model & { url: string }) | undefined;
    if (!model?.url.startsWith("assets/")) continue;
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
