import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const frontendRoot = fileURLToPath(new URL(".", import.meta.url));
const sharedRoot = fileURLToPath(new URL("../shared", import.meta.url));

function vendorAssets() {
  return {
    name: "copy-p5-assets",
    apply: "serve" as const,
    configureServer() {
      copyAssets();
    },
  };
}

function vendorBuildAssets() {
  return {
    name: "copy-p5-assets-build",
    apply: "build" as const,
    buildStart() {
      copyAssets();
    },
  };
}

function copyAssets() {
  const target = `${frontendRoot}public/vendor`;
  mkdirSync(target, { recursive: true });
  copyFileSync(`${frontendRoot}node_modules/p5.brush/dist/p5.brush.js`, `${target}/p5.brush.js`);
  copyFileSync(
    `${frontendRoot}node_modules/p5/lib/p5.min.js`,
    `${target}/p5.min.js`,
  );
  copyFileSync(
    `${frontendRoot}node_modules/gifenc/dist/gifenc.esm.js`,
    `${target}/gifenc.esm.js`,
  );
  copyFileSync(
    `${frontendRoot}node_modules/p5/translations/en/extracted.json`,
    `${frontendRoot}public/en-US.json`,
  );
  copyFileSync(
    `${sharedRoot}/visual-library.json`,
    `${frontendRoot}public/assets/visual-catalog.json`,
  );
}

export default defineConfig({
  plugins: [vendorAssets(), vendorBuildAssets(), react()],
  server: {
    port: 5173,
    strictPort: false,
    host: true,
    allowedHosts: true,
    proxy: {
      "/api": "http://127.0.0.1:8000",
    },
  },
  preview: {
    host: true,
    allowedHosts: true,
  },
});
