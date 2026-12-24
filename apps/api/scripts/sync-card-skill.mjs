#!/usr/bin/env node
/**
 * 卡片 skill 的同步：模板库、引擎、提示词和样式在 card-skill/ 下，
 * 这里把它们拼成后端能 import 的一个模块，外加 App 卡片容器要跑的那份运行时（模板 + 引擎 + 样式，原文）。
 *
 *   node scripts/sync-card-skill.mjs                 只按 card-skill/ 重新生成
 *   node scripts/sync-card-skill.mjs <设计稿目录>     先把那个目录里的新版复制进 card-skill/ 再生成
 *
 * 设计稿目录里认这些名字：templates.js、engine*.js（取版本号最大的）、prompt*.js（同上）、diagram.js、card.css（后两个可选）。
 * card-skill/base.css 是我们自己加在样式前面的底子（字体、盒模型），不会被覆盖。
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skill = join(root, "card-skill");
const source = process.argv[2];

if (source) {
  const from = existsSync(join(source, "engine", "templates.js")) ? join(source, "engine") : source;
  const names = readdirSync(from);
  const latest = (prefix) => names.filter((name) => new RegExp(`^${prefix}\\d*\\.js$`).test(name)).sort((a, b) => (parseInt(a.slice(prefix.length)) || 0) - (parseInt(b.slice(prefix.length)) || 0)).pop();
  const picks = {
    "templates.js": "templates.js",
    "engine.js": latest("engine"),
    "prompt.js": latest("prompt"),
    "diagram.js": names.includes("diagram.js") ? "diagram.js" : undefined,
    "card.css": names.includes("card.css") ? "card.css" : undefined,
  };
  for (const [to, name] of Object.entries(picks)) {
    if (!name) continue;
    copyFileSync(join(from, name), join(skill, to));
    console.log(`card-skill/${to} ← ${name}`);
  }
}

const read = (name) => readFileSync(join(skill, name), "utf8");
const templates = read("templates.js");
const engine = read("engine.js");
const prompt = read("prompt.js");
// 图引擎（2.0 起有）要先于模板库加载。
const diagram = existsSync(join(skill, "diagram.js")) ? read("diagram.js") : "";
const css = `${read("base.css")}\n${read("card.css")}`;
for (const [name, text, marker] of [["templates.js", templates, "const SofyT="], ["engine.js", engine, "const Sofy="], ["prompt.js", prompt, "const SOFY_PROMPT="]]) {
  if (!text.includes(marker)) throw new Error(`card-skill/${name} 里没有 ${marker}，接口变了，先对一下再同步`);
}
// 卡片的设计宽度（pt）：App 的卡片容器按它排版再缩放到信息流的宽。设计稿换了卡宽就改 card-skill/skill.json。
const meta = JSON.parse(read("skill.json"));
if (!Number.isFinite(meta.cardWidth)) throw new Error("card-skill/skill.json 里要有 cardWidth");
const runtime = `${diagram}\n${templates}\n${engine}`;
const version = createHash("sha256").update(runtime).update(css).update(String(meta.cardWidth)).digest("hex").slice(0, 12);
// 原文在 Node 里单独跑时会 require 模板库；拼成一个模块后模板库就在同一个作用域里，这个 require 用不到，
// 但打包工具会去解析它，换掉。
const promptModule = prompt.replace(/require\(["']\.\/templates\.js["']\)/g, "SofyT");
// 原文末尾给 Node 用的 module.exports 在 ES 模块里用不到，打包工具还会警告，拿掉。
const noCommonJS = (text) => text.replace(/if\s*\(typeof module\s*!==?\s*["']undefined["']\)\s*module\.exports\s*=[^\n]*\n?/g, "");
const out = `/* 由 scripts/sync-card-skill.mjs 生成，不要手改。改 card-skill/ 下的原文再跑一遍。 */
/* eslint-disable */
// @ts-nocheck
${noCommonJS(diagram)}
${noCommonJS(templates)}
${noCommonJS(engine)}
${noCommonJS(promptModule)}
export const SKILL_VERSION = ${JSON.stringify(version)};
export const RUNTIME_JS = ${JSON.stringify(runtime)};
export const RUNTIME_CSS = ${JSON.stringify(css)};
export const CARD_WIDTH = ${meta.cardWidth};
export { SofyT, Sofy, SOFY_PROMPT };
`;
writeFileSync(join(root, "src/domains/shelf/cards/skill.generated.js"), out);
console.log(`src/domains/shelf/cards/skill.generated.js（版本 ${version}）`);
if (!existsSync(join(root, "src/domains/shelf/cards/skill.generated.d.ts"))) console.warn("缺 src/domains/shelf/cards/skill.generated.d.ts");
