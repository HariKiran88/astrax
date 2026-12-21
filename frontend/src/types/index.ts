export interface SketchResult {
  title: string;
  code: string;
  provider: "gemini" | "anthropic" | "openai" | "openrouter" | "groq" | "pollinations" | "g4f" | "demo";
  model: string;
  warning?: string | null;
  attempts?: string[];
}

export interface HistoryEntry extends SketchResult {
  id: string;
  prompt: string;
  createdAt: string;
}

export interface ProviderHealth {
  status: string;
  configuredProvider: string;
  providers: Array<{ id: string; model: string; authenticated: boolean }>;
}

export interface SceneBeat {
  id: string;
  start: number;
  end: number;
  description: string;
}

export interface SceneLayer {
  id: string;
  type: string;
  asset: string;
  depth: number;
}

export interface VisualSceneLayer {
  id: string;
  type: string;
  asset?: string | null;
  reference?: string | null;
  depth: number;
  visible: boolean;
  opacity: number;
  transform: Record<string, number>;
  options: Record<string, unknown>;
}

export interface VisualTimelineTrack {
  id: string;
  layerId: string;
  start: number;
  end?: number | null;
  easing: "linear" | "easeIn" | "easeOut" | "easeInOut" | "smoothstep";
  from: Record<string, unknown>;
  to: Record<string, unknown>;
}

export interface VisualSceneGraph {
  id: string;
  title: string;
  width: number;
  height: number;
  layers: VisualSceneLayer[];
  timeline: {
    duration: number;
    loop: boolean;
    tracks: VisualTimelineTrack[];
  };
  references: string[];
}

export interface ScenePlan {
  title: string;
  duration: number;
  camera: string;
  mood: string;
  primarySubject: string;
  assets: string[];
  layers: SceneLayer[];
  beats: SceneBeat[];
  prompt: string;
  sceneGraph: VisualSceneGraph;
  planner?: {
    provider: string;
    model: string;
    mode: "ai" | "local";
  };
}

export interface VisualLibraryAsset {
  id: string;
  label: string;
  description: string;
  runtime: string;
  options: string[];
}

export interface VisualLibrary {
  version: string;
  policy?: string;
  references?: Array<{
    id: string;
    label: string;
    path: string;
    license: string;
    creator: string;
    source: string;
    tags: string[];
  }>;
  categories: Array<{
    id: string;
    label: string;
    assets: VisualLibraryAsset[];
  }>;
}
