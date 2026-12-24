/**
 * 对话里的文件（照 iPhone 的 Files/FileModels.swift）：按扩展名认类型、文件卡第二行的几样东西、字节数怎么写。
 * 给人看的字由调用的地方按界面语言拼（FileCards.tsx 的 fileSubtitle），这里不碰 i18n、不碰 DOM，测试直接跑。
 */
import type { FileKind, FileRef } from "@sofy/protocol";

const BY_EXTENSION: Record<string, FileKind> = (() => {
  const map: Record<string, FileKind> = { pdf: "pdf", rtf: "rtf", epub: "epub" };
  for (const ext of ["md", "markdown", "mdown", "mkd"]) map[ext] = "markdown";
  for (const ext of ["html", "htm", "xhtml"]) map[ext] = "html";
  for (const ext of ["txt", "text", "log"]) map[ext] = "text";
  for (const ext of ["csv", "tsv"]) map[ext] = "csv";
  for (const ext of ["doc", "docx", "pages", "odt"]) map[ext] = "word";
  for (const ext of ["xls", "xlsx", "numbers", "ods"]) map[ext] = "excel";
  for (const ext of ["ppt", "pptx", "key", "odp"]) map[ext] = "powerpoint";
  for (const ext of ["json", "xml", "yaml", "yml", "toml", "ini", "sql", "js", "mjs", "ts", "tsx", "jsx", "py", "swift", "kt", "java",
    "c", "h", "cpp", "hpp", "cs", "go", "rs", "rb", "php", "sh", "zsh", "css", "scss", "vue", "svelte", "lua", "r", "dart"]) {
    map[ext] = "code";
  }
  return map;
})();

const KINDS: readonly FileKind[] = ["pdf", "markdown", "html", "text", "code", "csv", "rtf", "word", "excel", "powerpoint", "epub", "other"];

/** 后端以后加了新的类，这一版当普通文件。 */
export function knownKind(kind: string): FileKind {
  return (KINDS as readonly string[]).includes(kind) ? (kind as FileKind) : "other";
}

/** 扩展名（小写，不带点）；没有就是空的。 */
export function fileExt(name: string): string {
  const base = name.slice(name.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** 按扩展名认，规则和后端一样。还没传上去的文件在输入框上方就要显示类型。 */
export function fileKindFromName(name: string): FileKind {
  return BY_EXTENSION[fileExt(name)] ?? "other";
}

/** 不带扩展名的名字，Sofy 写的资料卡上当标题。 */
export function fileTitle(name: string): string {
  const base = name.slice(name.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

/** 文件卡第二行要的几样：类型（Office 文件写扩展名，比如 DOCX）、页数（读得出来才有）、是不是幻灯片。 */
export interface SubtitleParts {
  /** 类型名的键：Office 文件直接写扩展名，PDF、Markdown、RTF 写英文缩写，其余要翻译。 */
  type: { literal: string } | { kind: FileKind };
  pages: number | null;
  slides: boolean;
}

export function subtitleParts(file: Pick<FileRef, "name" | "kind" | "pages">): SubtitleParts {
  const kind = knownKind(file.kind);
  const office = kind === "word" || kind === "excel" || kind === "powerpoint" ? fileExt(file.name).toUpperCase() : "";
  const literal = office || (kind === "pdf" ? "PDF" : kind === "markdown" ? "Markdown" : kind === "rtf" ? "RTF" : "");
  return {
    type: literal ? { literal } : { kind },
    pages: file.pages !== undefined && file.pages > 0 ? file.pages : null,
    slides: kind === "powerpoint",
  };
}

/**
 * 字节数（照 iPhone 的 .byteCount(style: .file)）：按 1000 进位，KB 不带小数、MB 一位、GB 两位；
 * 不到 1 KB 写「512 字节」。单位的写法交给 Intl，只把 kB 改成和 iPhone 一样的 KB。
 */
export function formatBytes(size: number, locale: string): string {
  const units = [
    ["kilobyte", 0],
    ["megabyte", 1],
    ["gigabyte", 2],
    ["terabyte", 2],
  ] as const;
  const bytes = Math.max(0, Math.round(size));
  if (bytes < 1000) return new Intl.NumberFormat(locale, { style: "unit", unit: "byte", unitDisplay: "long" }).format(bytes);
  let value = bytes / 1000;
  let index = 0;
  const rounded = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits;
  while (index < units.length - 1 && rounded(value, units[index]![1]) >= 1000) {
    value /= 1000;
    index++;
  }
  const [unit, digits] = units[index]!;
  return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: digits })
    .format(value)
    .replace("kB", "KB");
}

/** 认得出是图片的文件：在阅读器里直接显示（文件类型里没有图片这一类，按扩展名和下载回来的类型认）。 */
export function isImageFile(name: string, mime = ""): boolean {
  if (mime.startsWith("image/")) return true;
  return ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg", "heic", "heif"].includes(fileExt(name));
}

/**
 * 名字太长时从中间截掉、留住头和扩展名（iPhone 的 .truncationMode(.middle)）：keep 是留下的字数，「…」不算。
 * 一个字一个字地算（emoji、汉字都算一个）。
 */
export function middleEllipsis(text: string, keep: number): string {
  const chars = [...text];
  if (chars.length <= keep) return text;
  const tail = Math.max(1, Math.floor(keep / 2.5));
  const head = Math.max(1, keep - tail);
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - tail).join("")}`;
}

/** 文件里的文字（照 iPhone 的 decodeFileText）：UTF-8（带不带 BOM），不是就按 GB18030 读，国内的老文本多是这个。 */
export function decodeFileText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("gb18030").decode(bytes);
    } catch {
      return new TextDecoder("utf-8").decode(bytes);
    }
  }
}

/** JSON 排好缩进再看（键按字母排，和 iPhone 一样）；不是 .json 或解析不了就原样。 */
export function prettyJSON(text: string, ext: string): string {
  if (ext !== "json") return text;
  try {
    return JSON.stringify(sortKeys(JSON.parse(text)), null, 2);
  } catch {
    return text;
  }
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

/** 纯文本按空行分段（照 iPhone 的 PlainTextDocument）：\r\n 先换成 \n，只有空白的段不要。 */
export function textParagraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n\n")
    .filter((chunk) => chunk.trim() !== "");
}

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  heic: "image/heic",
  heif: "image/heif",
};

/**
 * 交给浏览器显示时用的类型：服务器回的是 application/octet-stream 这种笼统的类型时，PDF 进不了浏览器自己的阅读器、
 * 图片认不出来，所以按文件类型和扩展名补上。认不出来就用服务器给的。
 */
export function displayType(file: Pick<FileRef, "name" | "kind">, given: string): string {
  const ext = fileExt(file.name);
  if (knownKind(file.kind) === "pdf" || ext === "pdf") return "application/pdf";
  if (IMAGE_TYPES[ext]) return IMAGE_TYPES[ext]!;
  if (given && given !== "application/octet-stream") return given;
  return "application/octet-stream";
}
