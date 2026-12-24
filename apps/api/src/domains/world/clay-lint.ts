/**
 * 黏土物件描述的检查（见 clay-objects.ts）：只算几何、不渲染，几毫秒就完。
 * 模型闭着眼写，看不见渲染出来的样子；这一步替它看一眼，有问题用一句话回给它改一轮。
 */

/** 物件名：一个英文小写单词，可以带连字符（wallet、hot-pot）。 */
export const OBJECT_NAME = /^[a-z][a-z-]{1,23}$/;

export const SHAPES = new Set(["box", "blob", "cylinder", "ring", "capsule", "arc", "cone"]);

interface Part {
  kind: string;
  size: number[];
  at: [number, number, number];
  reach: number;
  line: string;
}

function parsePart(line: string): Part | null {
  const words = line.trim().split(/\s+/);
  if (!words[0] || !SHAPES.has(words[0])) return null;
  const size: number[] = [];
  let index = 1;
  while (index < words.length && Number.isFinite(Number(words[index]))) size.push(Number(words[index++]));
  let at: [number, number, number] = [0, 0, 0];
  const atIndex = words.indexOf("at");
  if (atIndex > 0) {
    const values = words.slice(atIndex + 1, atIndex + 4).map(Number);
    if (values.length === 3 && values.every(Number.isFinite)) at = [values[0]!, values[1]!, values[2]!];
  }
  const reach = Math.max(...(size.length ? size.slice(0, 3) : [1])) / 2;
  return { kind: words[0], size, at, reach, line: line.trim() };
}

const distance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

/** 只算几何、不渲染的检查：飘着的零件、太细的杆、太碎、少了对称的另一半。返回要回给模型的问题。 */
export function lintObject(text: string): string[] {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const usesTemplate = lines.some((line) => line.startsWith("@"));
  const parts = lines.map(parsePart).filter((part): part is Part => part !== null);
  const issues: string[] = [];
  if (!usesTemplate && parts.length === 0) issues.push("没有写出任何形状，按格式写描述行");
  for (const part of parts) {
    if ((part.kind === "capsule" || part.kind === "cylinder") && (part.size[0] ?? 1) < 0.22 && (part.size[1] ?? 0) > 0.7) {
      issues.push(`「${part.line}」太细，长杆的粗细至少 0.22`);
    }
  }
  parts.forEach((part, index) => {
    const others = parts.filter((_, other) => other !== index);
    let near = others.some((other) => distance(part.at, other.at) < (part.reach + other.reach) * 1.05);
    if (usesTemplate && distance(part.at, [0, 0, 0]) < 0.9 + part.reach) near = true;
    if (!near && (others.length > 0 || usesTemplate)) issues.push(`「${part.line}」和别的零件都没挨着，飘在空中，挪过去贴住主体`);
  });
  for (const part of parts) {
    const x = part.at[0];
    if (Math.abs(x) <= 0.15 || part.reach <= 0.12) continue;
    const mirrored = parts.some((other) => other !== part && other.kind === part.kind && Math.abs(other.at[0] + x) < 0.1 && Math.abs(other.at[1] - part.at[1]) < 0.15);
    if (!mirrored) issues.push(`「${part.line}」只在一边，另一边没有对应的；是故意不对称就不用改`);
  }
  const small = parts.filter((part) => Math.max(...(part.size.length ? part.size.slice(0, 3) : [1])) < 0.24);
  if (small.length > 4) issues.push(`小零件有 ${small.length} 个，太碎了：只留眼睛鼻子这种最要紧的，最多 4 个`);
  const limit = usesTemplate ? 3 : 6;
  if (parts.length > limit) issues.push(`零件 ${parts.length} 块太多，合并成更大的块，${usesTemplate ? "模板后面加" : "从零写"}最多 ${limit} 块`);
  return issues;
}

