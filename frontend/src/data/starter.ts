import type { HistoryEntry } from "../types";

export const starter: HistoryEntry = {
  id: "starter",
  title: "Untitled canvas",
  provider: "demo",
  model: "local-demo-v1",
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
