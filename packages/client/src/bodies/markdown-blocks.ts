import { normalizeLabel, parseInline, type Run } from "./markdown-inline.ts";

/**
 * 阅读器里的 Markdown 排成能读的文章（照 iPhone 的 Files/MarkdownDocument.swift）。
 * iPhone 用系统的解析（AttributedString 的 full 语法，cmark-gfm），按每段的 PresentationIntent 拆成块；
 * 这里自己解析成同样的六种块：标题、段落、列表项、代码、表格、分隔线，引用和列表的层数记在块上。
 * 行内认加粗、斜体、删除线、行内代码、链接（含引用式链接），图片只留替代文字，<br> 当换行。
 * 和 iPhone 不同的一处：「**“中文”**后面」这种记号贴着中文标点的加粗也认（cmark 不认，界面上会露出星号）。
 * 不碰 DOM，测试直接跑；排版在 MarkdownView.tsx。
 */

export type MarkdownBlock =
  | { kind: "heading"; level: number; text: Run[] }
  | { kind: "paragraph"; text: Run[]; quote: number }
  /** marker 只在一项的第一段有，同一项后面的段落是 null、对齐到正文。 */
  | { kind: "listItem"; marker: string | null; depth: number; text: Run[]; quote: number }
  | { kind: "code"; code: string; language: string | null }
  | { kind: "table"; header: Run[][]; rows: Run[][][] }
  | { kind: "rule" };

/** 和上一块之间空多少：标题前面空得多，列表项之间空得少（第一块不空）。 */
export function spacingAbove(block: MarkdownBlock): number {
  switch (block.kind) {
    case "heading":
      return block.level <= 2 ? 32 : 24;
    case "listItem":
      return block.marker === null ? 4 : 8;
    case "rule":
      return 24;
    default:
      return 14;
  }
}

export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n").map(expandTabs);
  const refs = new Map<string, string>();
  const nodes = parseLines(lines, refs);
  const out: MarkdownBlock[] = [];
  flatten(nodes, { quote: 0, lists: 0, item: null }, out, new Set(), refs);
  return out;
}

// MARK: 块

type Node =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "code"; text: string; language: string | null }
  | { type: "rule" }
  | { type: "table"; header: string[]; rows: string[][] }
  | { type: "quote"; children: Node[] }
  | { type: "list"; ordered: boolean; start: number; items: Node[][] };

const BLANK = /^[ \t]*$/;
const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const THEMATIC = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}>/;
const LIST = /^( {0,3})([-+*]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
const SETEXT_1 = /^ {0,3}=+[ \t]*$/;
const SETEXT_2 = /^ {0,3}-+[ \t]*$/;
const DEFINITION = /^ {0,3}\[([^\]]+)\]:[ \t]*<?([^\s>]+)>?(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/;
const DELIMITER_CELL = /^:?-+:?$/;

/** 行首的制表符按 4 格展开（行中间的不动）。 */
function expandTabs(line: string): string {
  const lead = /^[ \t]*/.exec(line)![0];
  if (!lead.includes("\t")) return line;
  let width = 0;
  for (const char of lead) width = char === "\t" ? width + 4 - (width % 4) : width + 1;
  return " ".repeat(width) + line.slice(lead.length);
}

function indentOf(line: string): number {
  return /^ */.exec(line)![0].length;
}

interface Marker {
  indent: number;
  ordered: boolean;
  /** 无序是记号本身，有序是 . 或 )：换了记号就是另一个列表。 */
  kind: string;
  number: number;
  content: string;
  contentIndent: number;
}

function listMarker(line: string): Marker | null {
  const match = LIST.exec(line);
  if (!match) return null;
  const indent = match[1]!.length;
  const marker = match[2]!;
  const spaces = match[3] ?? "";
  const rest = match[4] ?? "";
  const ordered = /\d/.test(marker[0]!);
  const empty = rest.trim() === "";
  // 记号后面空了五格以上：只算一格，多出来的是内容自己的缩进（cmark 一样）。
  const gap = empty || spaces.length > 4 ? 1 : spaces.length;
  const content = spaces.length > 4 && !empty ? " ".repeat(spaces.length - 1) + rest : rest;
  return {
    indent,
    ordered,
    kind: ordered ? marker.slice(-1) : marker,
    number: ordered ? Number.parseInt(marker, 10) : 1,
    content: empty ? "" : content,
    contentIndent: indent + marker.length + gap,
  };
}

function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (char === "\\" && text[index + 1] === "|") {
      cell += "|";
      index++;
    } else if (char === "|") {
      cells.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

/** 这一行是表头、下一行是分隔行（列数一样），就是一张表。 */
function tableStarts(lines: readonly string[], index: number): boolean {
  const head = lines[index];
  const divider = lines[index + 1];
  if (head === undefined || divider === undefined || !head.includes("|") || !divider.includes("|") || !divider.includes("-")) return false;
  if (indentOf(head) > 3) return false;
  const cells = splitRow(divider);
  return cells.every((cell) => DELIMITER_CELL.test(cell)) && cells.length === splitRow(head).length;
}

function opensFence(line: string): { indent: number; fence: string; info: string } | null {
  const match = FENCE_OPEN.exec(line);
  if (!match) return null;
  const fence = match[2]!;
  const info = match[3]!.trim();
  // 反引号围栏的说明里不能再有反引号（不然是一段行内代码）。
  if (fence[0] === "`" && info.includes("`")) return null;
  return { indent: match[1]!.length, fence, info };
}

/** 段落写到一半，这一行另起了一块（标题、引用、分隔线、围栏、列表、表格），段落就到此为止。 */
function interruptsParagraph(lines: readonly string[], index: number): boolean {
  const line = lines[index]!;
  if (opensFence(line) || ATX.test(line) || THEMATIC.test(line) || QUOTE.test(line) || tableStarts(lines, index)) return true;
  const marker = listMarker(line);
  // 列表打断段落：内容不能是空的，有序的要从 1 开始（cmark 的规矩，免得「2026. 年」这种行被认成列表）。
  return marker !== null && marker.content.trim() !== "" && (!marker.ordered || marker.number === 1);
}

/** 这些行里有没有还没合上的围栏：没合上时下一行不能当懒续行接进段落。 */
function insideFence(lines: readonly string[]): boolean {
  let open: string | null = null;
  for (const line of lines) {
    if (open) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1]![0] === open[0] && close[1]!.length >= open.length) open = null;
    } else {
      const fence = opensFence(line);
      if (fence) open = fence.fence;
    }
  }
  return open !== null;
}

function parseLines(lines: readonly string[], refs: Map<string, string>): Node[] {
  const nodes: Node[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (BLANK.test(line)) {
      index++;
      continue;
    }

    const fence = opensFence(line);
    if (fence) {
      const body: string[] = [];
      index++;
      while (index < lines.length) {
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[index]!);
        if (close && close[1]![0] === fence.fence[0] && close[1]!.length >= fence.fence.length) {
          index++;
          break;
        }
        // 围栏缩进了几格，里面每行也去掉最多这么多格。
        const current = lines[index]!;
        body.push(current.slice(Math.min(fence.indent, indentOf(current))));
        index++;
      }
      const language = fence.info.split(/\s+/)[0] ?? "";
      nodes.push({ type: "code", text: trimNewlines(body.join("\n")), language: language || null });
      continue;
    }

    const heading = ATX.exec(line);
    if (heading) {
      // 结尾的一串 # 是可选的收尾记号，不算字。
      const text = (heading[2] ?? "").replace(/(?:^|[ \t]+)#+$/, "").trim();
      nodes.push({ type: "heading", level: heading[1]!.length, text });
      index++;
      continue;
    }

    if (THEMATIC.test(line)) {
      nodes.push({ type: "rule" });
      index++;
      continue;
    }

    if (QUOTE.test(line)) {
      const inner: string[] = [];
      while (index < lines.length) {
        const current = lines[index]!;
        if (QUOTE.test(current)) {
          inner.push(current.replace(/^ {0,3}> ?/, ""));
          index++;
          continue;
        }
        // 懒续行：引用里的段落没写完，下一行没写 > 也算这一段。
        const last = inner[inner.length - 1];
        if (!BLANK.test(current) && last !== undefined && !BLANK.test(last) && !insideFence(inner) && !interruptsParagraph(lines, index)) {
          inner.push(current);
          index++;
          continue;
        }
        break;
      }
      nodes.push({ type: "quote", children: parseLines(inner, refs) });
      continue;
    }

    const first = listMarker(line);
    if (first) {
      const items: Node[][] = [];
      let marker: Marker | null = first;
      while (marker) {
        const itemLines = [marker.content];
        const contentIndent = marker.contentIndent;
        index++;
        while (index < lines.length) {
          const current = lines[index]!;
          if (BLANK.test(current)) {
            // 空行之后还缩进到正文的位置，就还是这一项（同一项的第二段、嵌套的列表）。
            let next = index + 1;
            while (next < lines.length && BLANK.test(lines[next]!)) next++;
            if (next < lines.length && indentOf(lines[next]!) >= contentIndent) {
              for (; index < next; index++) itemLines.push("");
              continue;
            }
            break;
          }
          if (indentOf(current) >= contentIndent) {
            itemLines.push(current.slice(contentIndent));
            index++;
            continue;
          }
          const last = itemLines[itemLines.length - 1]!;
          if (!BLANK.test(last) && !listMarker(current) && !insideFence(itemLines) && !interruptsParagraph(lines, index)) {
            itemLines.push(current.trimStart());
            index++;
            continue;
          }
          break;
        }
        items.push(parseLines(itemLines, refs));
        // 下一项：跳过中间的空行，记号同一种才接着是这个列表。
        let next = index;
        while (next < lines.length && BLANK.test(lines[next]!)) next++;
        const following: Marker | null = next < lines.length && !THEMATIC.test(lines[next]!) ? listMarker(lines[next]!) : null;
        if (following && following.ordered === first.ordered && following.kind === first.kind && following.indent < contentIndent) {
          index = next;
          marker = following;
        } else marker = null;
      }
      nodes.push({ type: "list", ordered: first.ordered, start: first.number, items });
      continue;
    }

    if (tableStarts(lines, index)) {
      const header = splitRow(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && !BLANK.test(lines[index]!) && !interruptsParagraph(lines, index)) {
        const cells = splitRow(lines[index]!);
        rows.push(header.map((_, column) => cells[column] ?? ""));
        index++;
      }
      nodes.push({ type: "table", header, rows });
      continue;
    }

    if (indentOf(line) >= 4) {
      const body: string[] = [];
      while (index < lines.length && (indentOf(lines[index]!) >= 4 || BLANK.test(lines[index]!))) {
        body.push(lines[index]!.slice(Math.min(4, indentOf(lines[index]!))));
        index++;
      }
      nodes.push({ type: "code", text: trimNewlines(body.join("\n")), language: null });
      continue;
    }

    const definition = DEFINITION.exec(line);
    if (definition) {
      const label = normalizeLabel(definition[1]!);
      if (!refs.has(label)) refs.set(label, definition[2]!);
      index++;
      continue;
    }

    // 段落：一直到空行或者另起一块。下一行是一串 = 或 -，这一段就是标题（Setext）。
    const paragraph = [line.trimStart()];
    index++;
    let setext = 0;
    while (index < lines.length && !BLANK.test(lines[index]!)) {
      const current = lines[index]!;
      if (SETEXT_1.test(current)) setext = 1;
      else if (SETEXT_2.test(current)) setext = 2;
      if (setext) {
        index++;
        break;
      }
      if (interruptsParagraph(lines, index)) break;
      paragraph.push(current.trimStart());
      index++;
    }
    const text = paragraph.join("\n").replace(/[ \t]+$/, "");
    nodes.push(setext ? { type: "heading", level: setext, text: text.trim() } : { type: "paragraph", text });
  }
  return nodes;
}

function trimNewlines(text: string): string {
  return text.replace(/^\n+/, "").replace(/\n+$/, "");
}

interface Context {
  quote: number;
  lists: number;
  item: { id: number; marker: string } | null;
}

let itemIds = 0;

/**
 * 拆成 iPhone 的六种块：引用里的段落和列表项记上第几层引用；列表项记上嵌了几层（最外面一层是 0）；
 * 一项的第一段带记号，同一项后面的段落不带。标题、代码、表格、分隔线不跟着缩进（iPhone 也是）。
 */
function flatten(nodes: readonly Node[], context: Context, out: MarkdownBlock[], seen: Set<number>, refs: Map<string, string>): void {
  for (const node of nodes) {
    switch (node.type) {
      case "heading":
        out.push({ kind: "heading", level: node.level, text: parseInline(node.text, refs) });
        break;
      case "paragraph": {
        const text = parseInline(node.text, refs);
        if (text.length === 0) break;
        if (context.item) {
          const first = !seen.has(context.item.id);
          seen.add(context.item.id);
          out.push({ kind: "listItem", marker: first ? context.item.marker : null, depth: Math.max(context.lists - 1, 0), text, quote: context.quote });
        } else out.push({ kind: "paragraph", text, quote: context.quote });
        break;
      }
      case "code":
        out.push({ kind: "code", code: node.text, language: node.language });
        break;
      case "rule":
        out.push({ kind: "rule" });
        break;
      case "table":
        out.push({
          kind: "table",
          header: node.header.map((cell) => parseInline(cell, refs)),
          rows: node.rows.map((row) => row.map((cell) => parseInline(cell, refs))),
        });
        break;
      case "quote":
        flatten(node.children, { ...context, quote: context.quote + 1 }, out, seen, refs);
        break;
      case "list":
        node.items.forEach((item, position) => {
          const marker = node.ordered ? `${node.start + position}.` : "•";
          flatten(item, { quote: context.quote, lists: context.lists + 1, item: { id: ++itemIds, marker } }, out, seen, refs);
        });
        break;
    }
  }
}
