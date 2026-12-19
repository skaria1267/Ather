import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
mkdirSync("dist", { recursive: true });
execFileSync(
  process.execPath,
  [
    "node_modules/@tauri-apps/cli/tauri.js",
    "icon",
    "ui/logo.svg",
    "-o",
    "src-tauri/icons",
  ],
  { stdio: "inherit" },
);
await build({
  entryPoints: ["ui/main.tsx"],
  bundle: true,
  format: "esm",
  outfile: "dist/app.js",
  minify: true,
  target: "es2022",
});
writeFileSync(
  "dist/index.html",
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Aether</title><link rel="stylesheet" href="./app.css"></head><body><div id="root"></div><script type="module" src="./app.js"></script></body></html>',
);
