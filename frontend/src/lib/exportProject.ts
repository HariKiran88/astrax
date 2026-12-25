import JSZip from "jszip";
import type { HistoryEntry } from "../types";

async function asset(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not package ${url} (${response.status}).`);
  return response.text();
}

export async function exportProject(entry: HistoryEntry) {
  const [p5, p5Brush, visualLibrary, humanLibrary, humanRig, visualCatalogText, assetCredits] = await Promise.all([
    asset("/vendor/p5.min.js"),
    asset("/vendor/p5.brush.js"),
    asset("/runtime/visual-library.js"),
    asset("/runtime/human-library.js"),
    asset("/runtime/human-rig.js"),
    asset("/assets/visual-catalog.json"),
    asset("/assets/ASSETS.md"),
  ]);
  const catalog = JSON.parse(visualCatalogText);
  const referenceFiles = await Promise.all(catalog.references.map(async (reference: { id: string; path: string }) => {
    const response = await fetch(`/${reference.path}`);
    if (!response.ok) {
      throw new Error(`Could not package reference '${reference.id}' (${response.status}).`);
    }
    return { path: reference.path, blob: await response.blob() };
  }));
  const zip = new JSZip();
  zip.file("sketch.js", entry.code);
  zip.file("vendor/p5.min.js", p5);
  zip.file("vendor/p5.brush.js", p5Brush);
  zip.file("vendor/visual-library.js", visualLibrary);
  zip.file("vendor/human-library.js", humanLibrary);
  zip.file("vendor/human-rig.js", humanRig);
  zip.file("assets/visual-catalog.json", visualCatalogText);
  zip.file("assets/ASSETS.md", assetCredits);
  for (const reference of referenceFiles) {
    zip.file(reference.path, reference.blob);
  }
  zip.file(
    "index.html",
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(entry.title)}</title>
  <script src="./vendor/p5.min.js"></script>
  <script src="./vendor/p5.brush.js"></script>
  <script src="./vendor/visual-library.js"></script>
  <script src="./vendor/human-library.js"></script>
  <script src="./vendor/human-rig.js"></script>
</head>
<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#f4f0e8">
  <script src="./sketch.js"></script>
</body>
</html>
`,
  );
  const blob = await zip.generateAsync({ type: "blob" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${slugify(entry.title)}.zip`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "p5-brush-sketch";
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character]!
  ));
}
