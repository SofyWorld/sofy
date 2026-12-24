/**
 * 自动给每句找上下文：在代码里找到用这句的地方，把文件名和前后几行交给模型，
 * 它就分得清这是按钮、标题，还是 Sofy 说的一句话。字表里两千来句不用一句句手写注释。
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

interface SourceFile {
  path: string;
  text: string;
  lines: string[];
}

const SKIP_DIRS = new Set(["node_modules", "build", "DerivedData", ".build", ".git", ".wrangler", "dist", "Pods", ".shots"]);
const APPLE_SPEC = /%(?:\d+\$)?[-+ #0']*(?:\d+|\*)?(?:\.(?:\d+|\*))?(?:hh|h|ll|l|q|L|z|t|j)?[@dDiuUxXoOfFeEgGcCsSpaA%]/g;

export function shouldSkip(path: string): boolean {
  return SKIP_DIRS.has(path.split("/").pop() ?? "");
}

export class CodeIndex {
  readonly #root: string;
  readonly #files: SourceFile[] = [];

  /** root 是仓库根目录；dirs 是要搜的目录（相对 root），exts 是要搜的扩展名。 */
  constructor(root: string, dirs: string[], exts: string[]) {
    this.#root = root;
    const walk = (dir: string) => {
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) walk(path);
        } else if (exts.some((ext) => entry.name.endsWith(ext))) {
          const text = readFileSync(path, "utf8");
          this.#files.push({ path, text, lines: text.split("\n") });
        }
      }
    };
    for (const dir of dirs) walk(join(root, dir));
  }

  get size(): number {
    return this.#files.length;
  }

  /**
   * 苹果字表的 key（%@ 是 Swift 里的 \(…)）：找到用它的地方。先按字面量找，开头结尾带上引号，
   * 免得「停」这种短句撞上注释和别的句子；Swift 里弯引号常写成 \u{201C}，也试一遍；都没有再不带引号找。
   */
  forAppleKey(key: string, limit = 2): string | undefined {
    const parts = key.split(APPLE_SPEC);
    const quoted = (escape: (text: string) => string) =>
      parts.map((part, index) => (index === 0 && part ? '"' : "") + escape(part) + (index === parts.length - 1 && part ? '"' : ""));
    const unicodeQuotes = (text: string) => swiftEscape(text).replace(/\u201C/g, "\\u{201C}").replace(/\u201D/g, "\\u{201D}");
    for (const fragments of [quoted(swiftEscape), quoted(unicodeQuotes), parts.map(swiftEscape)]) {
      const useful = fragments.filter((fragment) => fragment.replace(/"/g, "").trim().length > 0);
      if (useful.length === 0) return undefined;
      const found = this.#find(useful, limit);
      if (found) return found;
    }
    return undefined;
  }

  /** 消息的 id：找代码里写着这个 id 的地方。 */
  forMessageId(id: string, limit = 2): string | undefined {
    return this.#find([`"${id}"`], limit) ?? this.#find([`'${id}'`], limit);
  }

  #find(fragments: string[], limit: number): string | undefined {
    const longest = [...fragments].sort((a, b) => b.length - a.length)[0]!;
    const others = fragments.filter((fragment) => fragment !== longest && fragment.trim().length >= 2);
    const snippets: string[] = [];
    for (const file of this.#files) {
      if (!file.text.includes(longest)) continue;
      for (let index = 0; index < file.lines.length && snippets.length < limit; index++) {
        if (!file.lines[index]!.includes(longest)) continue;
        const near = file.lines.slice(Math.max(0, index - 1), index + 2).join("\n");
        if (!others.every((fragment) => near.includes(fragment))) continue;
        const from = Math.max(0, index - 2);
        const body = file.lines
          .slice(from, index + 3)
          .map((line) => line.trim().slice(0, 160))
          .join("\n");
        snippets.push(`${relative(this.#root, file.path)}:${index + 1}\n${body}`);
        break;
      }
      if (snippets.length >= limit) break;
    }
    return snippets.length > 0 ? snippets.join("\n---\n") : undefined;
  }
}

/** 字表 key 在 Swift 源码里的写法。 */
function swiftEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t");
}

/** Info.plist 里的权限说明：key 不是原文，自动写一句说明。 */
export function plistContext(key: string): string | undefined {
  if (/^NS\w+UsageDescription$/.test(key)) return `iOS system permission prompt text (Info.plist ${key}). Explains to the user why Sofy asks for this permission.`;
  if (key === "CFBundleDisplayName" || key === "CFBundleName") return "App name under the icon. Keep it as is.";
  return undefined;
}
