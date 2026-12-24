// 把 skills/**/SKILL.md 打包成 src/skills.generated.ts。改了 Skill 原文之后跑 `pnpm gen`。
// 加 --check 只比对不写（pnpm check 用）：生成的文件没跟上 skills/ 就报错。
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const skillsDir = path.join(root, "skills");
const skills = [];
for (const category of fs.readdirSync(skillsDir).sort()) {
  const categoryDir = path.join(skillsDir, category);
  if (!fs.statSync(categoryDir).isDirectory()) continue;
  for (const name of fs.readdirSync(categoryDir).sort()) {
    const file = path.join(categoryDir, name, "SKILL.md");
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, "utf8");
    const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
    if (!match) throw new Error(`${file} 缺少 front matter`);
    const meta = Object.fromEntries(match[1].split("\n").map((line) => {
      const index = line.indexOf(":");
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }));
    if (meta.name !== name) throw new Error(`${file} 的 name 应为 ${name}`);
    skills.push({ name, category, description: meta.description, body: match[2].trim() });
  }
}
const out = `// 由 scripts/gen-skills.mjs 从 skills/ 生成，不要手改。
import type { SkillDoc } from "./skills.ts";

export const SKILL_DOCS: SkillDoc[] = ${JSON.stringify(skills, null, 2)};
`;
const target = path.join(root, "src", "skills.generated.ts");
if (!process.argv.includes("--check")) {
  fs.writeFileSync(target, out);
  console.log(`打包了 ${skills.length} 个 Skill`);
} else if (fs.readFileSync(target, "utf8") !== out) {
  console.error("packages/world/src/skills.generated.ts 没跟上 skills/，跑 pnpm --filter @sofy/world gen 再提交");
  process.exit(1);
}
