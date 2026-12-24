import { strFromU8, unzipSync, type Unzipped } from "fflate";
import { defineMigrations } from "@sofy/sql";
import type { FileKind, FileRef } from "@sofy/protocol";
import { log } from "../../platform/log.ts";

/**
 * 他发来的文件：原件存在 SofyAgent 自己的 SQLite 里（按 1MB 切块，单行上限 2MB），
 * 收到时就把文字抽出来另存一份，Sofy 回话时读这份文字，App 打开时取原件自己排版。
 * 照片不走这里，还是 images 那条路（模型直接看图）。
 */

/** 一个文件最大多少。手机传一次、DO 之间 RPC 一次都在这个量级以内。 */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** 抽出来的文字最多存多少字，再多的书 Sofy 一轮也读不完。 */
const MAX_STORED_CHARS = 400_000;
/** 原件切块的大小。 */
const CHUNK_BYTES = 1024 * 1024;
/** 解压 Office、EPUB 时最多读多大的内容，防止压缩炸弹。 */
const MAX_UNZIPPED_BYTES = 80 * 1024 * 1024;

export class FileTooLargeError extends Error {}

type FileRow = {
  id: string;
  name: string;
  kind: string;
  mime: string;
  size: number;
  chars: number;
  pages: number | null;
  at: string;
};

const KIND_BY_EXTENSION: Record<string, FileKind> = {
  pdf: "pdf",
  md: "markdown", markdown: "markdown", mdown: "markdown", mkd: "markdown",
  html: "html", htm: "html", xhtml: "html",
  txt: "text", text: "text", log: "text", rtf: "rtf",
  csv: "csv", tsv: "csv",
  doc: "word", docx: "word", pages: "word", odt: "word",
  xls: "excel", xlsx: "excel", numbers: "excel", ods: "excel",
  ppt: "powerpoint", pptx: "powerpoint", key: "powerpoint", odp: "powerpoint",
  epub: "epub",
  json: "code", xml: "code", yaml: "code", yml: "code", toml: "code", ini: "code", sql: "code",
  js: "code", mjs: "code", ts: "code", tsx: "code", jsx: "code", py: "code", swift: "code", kt: "code", java: "code",
  c: "code", h: "code", cpp: "code", hpp: "code", cs: "code", go: "code", rs: "code", rb: "code", php: "code",
  sh: "code", zsh: "code", css: "code", scss: "code", vue: "code", svelte: "code", lua: "code", r: "code", dart: "code",
};

const MIME_BY_KIND: Record<FileKind, string> = {
  pdf: "application/pdf",
  markdown: "text/markdown; charset=utf-8",
  html: "text/html; charset=utf-8",
  text: "text/plain; charset=utf-8",
  code: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  rtf: "application/rtf",
  word: "application/octet-stream",
  excel: "application/octet-stream",
  powerpoint: "application/octet-stream",
  epub: "application/epub+zip",
  other: "application/octet-stream",
};

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function kindOf(name: string): FileKind {
  return KIND_BY_EXTENSION[extensionOf(name)] ?? "other";
}

/** 文件名只留最后一段、去掉控制字符，最长 120 字。 */
export function cleanFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(-120);
  return cleaned || "未命名文件";
}

/** 他发来的文件：抽出来的字和原件的分块。 */
export const FILE_MIGRATIONS = defineMigrations("files", [
  {
    id: 0,
    name: "老表登记（原来在构造函数里建）",
    up(sql) {
      sql`CREATE TABLE IF NOT EXISTS files (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        text TEXT NOT NULL,
        chars INTEGER NOT NULL,
        pages INTEGER,
        at TEXT NOT NULL
      )`;
      sql`CREATE TABLE IF NOT EXISTS file_chunks (file_id TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (file_id, idx))`;
    },
  },
]);

/** 直接用 Durable Object 的 SqlStorage：Agent 的 this.sql 只收字符串和数字，存原件要 BLOB。 */
export class FileStore {
  private readonly sql: SqlStorage;

  /** 表由 FILE_MIGRATIONS 建（SofyAgent 起来时跑）。 */
  constructor(sql: SqlStorage) {
    this.sql = sql;
  }

  /** 存一个文件，顺手把文字抽出来。返回对话里显示用的信息。 */
  async save(rawName: string, bytes: Uint8Array): Promise<FileRef> {
    if (bytes.byteLength > MAX_FILE_BYTES) throw new FileTooLargeError("文件太大");
    const name = cleanFileName(rawName);
    const kind = kindOf(name);
    const { text, pages } = await extractText(kind, extensionOf(name), bytes);
    const id = crypto.randomUUID();
    for (let offset = 0, index = 0; offset < bytes.byteLength; offset += CHUNK_BYTES, index++) {
      // 复制成独立的 ArrayBuffer：SQLite 只认整块的 buffer，不认视图。
      this.sql.exec("INSERT INTO file_chunks (file_id, idx, data) VALUES (?, ?, ?)", id, index, bytes.slice(offset, offset + CHUNK_BYTES).buffer);
    }
    this.sql.exec(
      "INSERT INTO files (id, name, kind, mime, size, text, chars, pages, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, name, kind, MIME_BY_KIND[kind], bytes.byteLength, text.slice(0, MAX_STORED_CHARS), text.length, pages ?? null, new Date().toISOString(),
    );
    return { id, name, kind, size: bytes.byteLength, ...(pages ? { pages } : {}) };
  }

  private row(id: string): FileRow | undefined {
    return this.sql.exec<FileRow>("SELECT id, name, kind, mime, size, chars, pages, at FROM files WHERE id = ?", id).toArray()[0];
  }

  info(id: string): FileRef | undefined {
    const row = this.row(id);
    return row ? { id: row.id, name: row.name, kind: row.kind as FileKind, size: row.size, ...(row.pages ? { pages: row.pages } : {}) } : undefined;
  }

  /** 原件，给 GET /files/<id>。 */
  original(id: string): { name: string; mime: string; bytes: Uint8Array } | undefined {
    const row = this.row(id);
    if (!row) return undefined;
    const bytes = new Uint8Array(row.size);
    let offset = 0;
    for (const chunk of this.sql.exec<{ data: ArrayBuffer }>("SELECT data FROM file_chunks WHERE file_id = ? ORDER BY idx", id)) {
      const part = new Uint8Array(chunk.data);
      bytes.set(part, offset);
      offset += part.byteLength;
    }
    return { name: row.name, mime: row.mime, bytes };
  }

  /** 抽出来的文字，从第 from 个字开始最多 limit 个字；chars 是全文一共多少字，storedChars 是存下来的（可能被截过）。 */
  text(id: string, from = 0, limit = 20_000): { name: string; text: string; chars: number; storedChars: number } | undefined {
    const row = this.sql.exec<{ name: string; text: string; chars: number }>("SELECT name, text, chars FROM files WHERE id = ?", id).toArray()[0];
    if (!row) return undefined;
    return { name: row.name, text: row.text.slice(from, from + limit), chars: row.chars, storedChars: row.text.length };
  }
}

// MARK: 抽文字

/** 抽出来交给模型读的文字。读不出来（扫描件、老格式）就是空的，由调用方告诉模型。 */
export async function extractText(kind: FileKind, extension: string, bytes: Uint8Array): Promise<{ text: string; pages?: number }> {
  try {
    switch (kind) {
      case "text":
      case "markdown":
      case "code":
        return { text: normalize(decodeText(bytes)) };
      case "csv":
        return { text: normalize(decodeText(bytes)) };
      case "html":
        return { text: htmlToText(decodeText(bytes)) };
      case "rtf":
        return { text: rtfToText(decodeText(bytes)) };
      case "pdf":
        return await pdfToText(bytes);
      case "word":
        return extension === "docx" ? { text: docxToText(unzip(bytes)) } : extension === "odt" ? { text: odfToText(unzip(bytes)) } : { text: "" };
      case "excel":
        return extension === "xlsx" ? { text: xlsxToText(unzip(bytes)) } : extension === "ods" ? { text: odfToText(unzip(bytes)) } : { text: "" };
      case "powerpoint":
        if (extension === "pptx") {
          const slides = pptxSlides(unzip(bytes));
          return { text: slides.map((slide, index) => `【第 ${index + 1} 页】\n${slide}`).join("\n\n"), pages: slides.length };
        }
        return extension === "odp" ? { text: odfToText(unzip(bytes)) } : { text: "" };
      case "epub":
        return { text: epubToText(unzip(bytes)) };
      case "other":
        return { text: looksLikeText(bytes) ? normalize(decodeText(bytes)) : "" };
    }
  } catch (error) {
    // 坏文件、加密的 PDF：存原件，文字留空，Sofy 会照实说读不了。
    log.error("files.extract_failed", { kind }, error);
    return { text: "" };
  }
}

/** UTF-8（带不带 BOM 都行）；不是合法 UTF-8 的按 GB18030 读，国内老文本多是这个。 */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("gb18030").decode(bytes);
    } catch {
      return new TextDecoder("utf-8").decode(bytes);
    }
  }
}

/** 前 4KB 里没有 NUL 字节就当是文字。 */
function looksLikeText(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 4096);
  return head.length > 0 && !head.includes(0);
}

function normalize(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", middot: "·", copy: "©" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1]?.toLowerCase() === "x" ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/** 网页转成纯文字：去掉脚本和样式，块级标签换行，表格单元格用 | 隔开。 */
export function htmlToText(html: string): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(td|th)\s*>/gi, " | ")
    .replace(/<li\b[^>]*>/gi, "\n· ")
    .replace(/<h([1-6])\b[^>]*>/gi, (_, level: string) => `\n\n${"#".repeat(Number(level))} `)
    .replace(/<\/?(p|div|section|article|header|footer|main|aside|nav|tr|table|ul|ol|blockquote|pre|h[1-6]|figure|figcaption|dl|dt|dd)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return normalize(decodeEntities(body).replace(/[ \t ]{2,}/g, " ").replace(/\n[ \t]+/g, "\n"));
}

/** RTF 粗略转文字：去掉字体表这类不是正文的分组和控制字，\'xx 按 GBK 拼回来。够模型读懂就行，排版交给 App 的 QuickLook。 */
function rtfToText(rtf: string): string {
  const bytes: number[] = [];
  let out = "";
  const flush = () => {
    if (bytes.length) {
      out += new TextDecoder("gb18030").decode(new Uint8Array(bytes));
      bytes.length = 0;
    }
  };
  const pattern = /\\'([0-9a-f]{2})|\\u(-?\d+) ?\??|\\(par|line)\b ?|\\\r?\n|\\[a-z]+-?\d* ?|\\([{}\\])|[{}]|([^\\{}]+)/gi;
  for (const match of skipRtfDestinations(rtf).matchAll(pattern)) {
    if (match[1]) {
      bytes.push(Number.parseInt(match[1], 16));
      continue;
    }
    flush();
    if (match[2]) {
      const code = Number.parseInt(match[2], 10);
      out += String.fromCharCode(code < 0 ? code + 65536 : code);
    } else if (match[3] || match[0].startsWith("\\\n") || match[0].startsWith("\\\r")) out += "\n";
    else if (match[4]) out += match[4];
    else if (match[5]) out += match[5].replace(/\r?\n/g, "");
  }
  flush();
  return normalize(out);
}

/** 去掉 {\fonttbl …}、{\colortbl …}、{\* …} 这类整组都不是正文的分组（按括号层数找结尾）。 */
function skipRtfDestinations(rtf: string): string {
  const destination = /^\{\\(\*|fonttbl|colortbl|stylesheet|info|pict|header|footer|listtable|listoverridetable)/;
  let out = "";
  for (let index = 0; index < rtf.length; index++) {
    if (rtf[index] === "{" && destination.test(rtf.slice(index, index + 24))) {
      let depth = 0;
      for (; index < rtf.length; index++) {
        const char = rtf[index];
        if (char === "\\") index++;
        else if (char === "{") depth++;
        else if (char === "}" && --depth === 0) break;
      }
      continue;
    }
    out += rtf[index];
  }
  return out;
}

async function pdfToText(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  // pdf.js 挺大，只在真有 PDF 时才加载。
  const { extractText: extractPdf, getDocumentProxy } = await import("unpdf");
  const document = await getDocumentProxy(new Uint8Array(bytes));
  const { totalPages, text } = await extractPdf(document, { mergePages: false });
  const pages = text.map((page, index) => `【第 ${index + 1} 页】\n${normalize(unifyRadicals(page))}`);
  // 扫描件每页都没有文字：返回空的，让 Sofy 照实说。
  return { text: text.some((page) => page.trim()) ? pages.join("\n\n") : "", pages: totalPages };
}

/** PDF 里常把"一""长"存成长得一样的康熙部首（⼀ ⻓），模型和搜索都认不出：换回正常的字。只换部首区，不碰全角标点。 */
function unifyRadicals(text: string): string {
  return text.replace(/[\u2E80-\u2FDF]/g, (char) => RADICAL_SUPPLEMENT[char] ?? char.normalize("NFKC"));
}

/** 部首补充区没有兼容分解，常见的简体字手动对上。 */
const RADICAL_SUPPLEMENT: Record<string, string> = {
  "⺠": "民", "⺟": "母", "⺩": "王", "⺮": "竹", "⻅": "见", "⻆": "角", "⻉": "贝", "⻋": "车", "⻓": "长", "⻔": "门", "⻘": "青",
  "⻙": "韦", "⻚": "页", "⻛": "风", "⻜": "飞", "⻝": "食", "⻢": "马", "⻣": "骨", "⻤": "鬼", "⻥": "鱼", "⻦": "鸟", "⻧": "卤",
  "⻨": "麦", "⻩": "黄", "⻬": "齐", "⻮": "齿", "⻰": "龙", "⻳": "龟",
};

function unzip(bytes: Uint8Array, wanted?: (name: string) => boolean): Unzipped {
  let total = 0;
  return unzipSync(bytes, {
    filter: (file) => {
      if (wanted && !wanted(file.name)) return false;
      total += file.originalSize;
      if (total > MAX_UNZIPPED_BYTES) throw new Error("解压后太大");
      return true;
    },
  });
}

function xmlText(files: Unzipped, path: string): string | undefined {
  const file = files[path];
  return file ? strFromU8(file) : undefined;
}

/** Word：一段一行，表格一行一行用 | 隔开，标题样式前面加 #。 */
function docxToText(files: Unzipped): string {
  const xml = xmlText(files, "word/document.xml");
  if (!xml) return "";
  const paragraphs: string[] = [];
  for (const block of xml.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>|<w:p\b[\s\S]*?<\/w:p>/g)) {
    const chunk = block[0];
    if (chunk.startsWith("<w:tr")) {
      const cells = [...chunk.matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)].map((cell) => runsText(cell[0]).replace(/\n/g, " "));
      paragraphs.push(`| ${cells.join(" | ")} |`);
      continue;
    }
    const text = runsText(chunk);
    const heading = /<w:pStyle w:val="(?:Heading|heading|标题)\s?(\d)"/.exec(chunk);
    const listed = /<w:numPr>/.test(chunk);
    paragraphs.push(heading ? `${"#".repeat(Number(heading[1]))} ${text}` : listed ? `· ${text}` : text);
  }
  return normalize(decodeEntities(paragraphs.join("\n")));
}

function runsText(xml: string): string {
  let out = "";
  for (const match of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab)\/>|<w:(br|cr)\/>/g)) {
    if (match[2]) out += "\t";
    else if (match[3]) out += "\n";
    else out += match[1] ?? "";
  }
  return decodeEntities(out);
}

/** Excel：每张表一段，一行一行用逗号隔开，最多读 2000 行。 */
function xlsxToText(files: Unzipped): string {
  const shared = [...(xmlText(files, "xl/sharedStrings.xml") ?? "").matchAll(/<si\b[\s\S]*?<\/si>/g)].map((item) =>
    decodeEntities([...item[0].matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => t[1]).join("")),
  );
  const workbook = xmlText(files, "xl/workbook.xml") ?? "";
  const sheetNames = [...workbook.matchAll(/<sheet\b[^>]*name="([^"]*)"/g)].map((match) => decodeEntities(match[1] ?? ""));
  const sheetPaths = Object.keys(files)
    .filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1]) - Number(/(\d+)\.xml$/.exec(b)?.[1]));
  const sections: string[] = [];
  sheetPaths.forEach((path, index) => {
    const xml = xmlText(files, path) ?? "";
    const rows: string[] = [];
    for (const row of xml.matchAll(/<row\b[\s\S]*?<\/row>/g)) {
      if (rows.length >= 2000) break;
      const cells: string[] = [];
      for (const cell of row[0].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attributes = cell[1] ?? "";
        const column = /r="([A-Z]+)\d+"/.exec(attributes)?.[1];
        if (column) {
          const position = columnIndex(column);
          while (cells.length < position) cells.push("");
        }
        const inner = cell[2] ?? "";
        const type = /t="(\w+)"/.exec(attributes)?.[1];
        const value = /<v>([^<]*)<\/v>/.exec(inner)?.[1] ?? "";
        const inline = [...inner.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => t[1]).join("");
        const text = type === "s" ? (shared[Number(value)] ?? "") : type === "inlineStr" ? decodeEntities(inline) : decodeEntities(value);
        cells.push(csvCell(text));
      }
      if (cells.some(Boolean)) rows.push(cells.join(","));
    }
    if (rows.length) sections.push(`【${sheetNames[index] ?? `表 ${index + 1}`}】\n${rows.join("\n")}`);
  });
  return sections.join("\n\n");
}

function columnIndex(letters: string): number {
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

function csvCell(text: string): string {
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, "\"\"")}"` : text;
}

/** PPT：每页的文字框按顺序拼起来，备注不读。 */
function pptxSlides(files: Unzipped): string[] {
  return Object.keys(files)
    .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1]) - Number(/(\d+)\.xml$/.exec(b)?.[1]))
    .map((path) => {
      const xml = xmlText(files, path) ?? "";
      const paragraphs = [...xml.matchAll(/<a:p\b[\s\S]*?<\/a:p>/g)].map((p) =>
        decodeEntities([...p[0].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => t[1]).join("")),
      );
      return normalize(paragraphs.filter(Boolean).join("\n"));
    });
}

/** OpenDocument（odt/ods/odp）：content.xml 里的段落和单元格。 */
function odfToText(files: Unzipped): string {
  const xml = xmlText(files, "content.xml") ?? "";
  return normalize(
    decodeEntities(
      xml
        .replace(/<text:tab\/>/g, "\t")
        .replace(/<text:line-break\/>/g, "\n")
        .replace(/<\/(text:p|text:h|table:table-row)>/g, "\n")
        .replace(/<\/table:table-cell>/g, " | ")
        .replace(/<[^>]+>/g, ""),
    ),
  );
}

/** EPUB：按 spine 的顺序读每一章的 XHTML。 */
function epubToText(files: Unzipped): string {
  const container = xmlText(files, "META-INF/container.xml") ?? "";
  const opfPath = /full-path="([^"]+)"/.exec(container)?.[1];
  const opf = opfPath ? (xmlText(files, opfPath) ?? "") : "";
  const base = opfPath?.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const manifest = new Map<string, string>();
  for (const item of opf.matchAll(/<item\b[^>]*>/g)) {
    const id = /\bid="([^"]+)"/.exec(item[0])?.[1];
    const href = /\bhref="([^"]+)"/.exec(item[0])?.[1];
    if (id && href) manifest.set(id, decodeURIComponent(href));
  }
  const chapters = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)]
    .map((ref) => manifest.get(ref[1] ?? ""))
    .filter((href): href is string => Boolean(href))
    .map((href) => xmlText(files, base + href))
    .filter((xml): xml is string => Boolean(xml));
  return normalize(chapters.map(htmlToText).filter(Boolean).join("\n\n"));
}
