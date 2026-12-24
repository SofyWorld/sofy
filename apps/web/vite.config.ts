import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const here = import.meta.dirname;

/**
 * 和 iPhone 同一份的字体和卡片物件，构建时放到 /cards/ 下（不在仓库里再存一份）：
 * 宋体是界面的大标题和卡片共用的；卡片网页（/cards/runtime 的引擎）以 /cards/ 为基址找宋体和 obj/*.webp。
 */
function sharedFiles(): Map<string, string> {
  const files = new Map<string, string>();
  const fonts = join(here, "../apple/Sofy/Fonts");
  for (const name of readdirSync(fonts)) {
    if (name.endsWith(".otf") || name.endsWith(".txt")) files.set(name, join(fonts, name));
  }
  const objects = join(here, "../apple/CardAssets/obj");
  for (const name of readdirSync(objects)) {
    if (name.endsWith(".webp")) files.set(`obj/${name}`, join(objects, name));
  }
  return files;
}

const TYPES: Record<string, string> = { otf: "font/otf", webp: "image/webp", txt: "text/plain; charset=utf-8" };

function sharedAssets(): Plugin {
  const files = sharedFiles();
  return {
    name: "sofy-shared-assets",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const match = /^\/cards\/(.+)$/.exec((request.url ?? "").split("?")[0] ?? "");
        const path = match?.[1] ? files.get(decodeURIComponent(match[1])) : undefined;
        if (!path) return next();
        response.setHeader("content-type", TYPES[path.split(".").pop() ?? ""] ?? "application/octet-stream");
        response.setHeader("access-control-allow-origin", "*");
        response.end(readFileSync(path));
      });
    },
    generateBundle() {
      for (const [name, path] of files) this.emitFile({ type: "asset", fileName: `cards/${name}`, source: readFileSync(path) });
    },
  };
}

/** 构建号：构建那一刻的 yyyyMMddHHmm（UTC），和 iPhone 的构建号一个写法。本地开发不设，界面上报 dev。 */
function buildNumber(): string {
  return new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12);
}

export default defineConfig(({ command }) => ({
  plugins: [react(), sharedAssets()],
  define: command === "build" ? { "import.meta.env.VITE_BUILD": JSON.stringify(buildNumber()) } : {},
  build: { target: "es2022", assetsInlineLimit: 0 },
  server: { host: "127.0.0.1", port: 5173 },
  preview: { host: "127.0.0.1", port: 4173 },
}));
