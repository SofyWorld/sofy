import type { Block } from "@sofy/protocol";

/**
 * Sofy 写的 Markdown（照 iPhone 的 ReplyMarkdown）。按空行拆成几块，每块按行认出小标题、段落、列表项；
 * 行内只认加粗、==高亮==、行内代码和链接，斜体不认（中文斜体是硬掰的）。
 */

export type ReplyLine =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "bullet"; text: string }
  | { kind: "numbered"; number: string; text: string }
  | { kind: "source"; symbol: string; title: string };

const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const HEADING = /^#{1,6}(?:\s+(.*))?$/;
const BULLET = /^[-*•](?:\s+(.*))?$/;
const NUMBERED = /^(\d{1,2})(?:[.．](?:\s+(.*))?|[、）)]\s*(.*))$/;

/** 按空行拆成几块，每块按行认出小标题、段落、列表项。流式中途只出来一个 "#"、"-" 的行先不显示。 */
export function replyParts(text: string): ReplyLine[][] {
  const parts: ReplyLine[][] = [];
  for (const part of text.split("\n\n")) {
    const lines: ReplyLine[] = [];
    for (const raw of part.split("\n")) {
      const line = raw.trim();
      if (!line || RULE.test(line)) continue;
      const heading = HEADING.exec(line);
      if (heading) {
        if (heading[1]) lines.push({ kind: "heading", text: heading[1] });
        continue;
      }
      const bullet = BULLET.exec(line);
      if (bullet) {
        if (bullet[1]) lines.push({ kind: "bullet", text: bullet[1] });
        continue;
      }
      const numbered = NUMBERED.exec(line);
      if (numbered) {
        const item = numbered[2] ?? numbered[3];
        if (item) lines.push({ kind: "numbered", number: numbered[1]!, text: item });
        continue;
      }
      const text = line.startsWith(">") ? line.replace(/^[> ]+/, "") : line;
      const last = lines[lines.length - 1];
      if (last?.kind === "paragraph") lines[lines.length - 1] = { kind: "paragraph", text: `${last.text}\n${text}` };
      else lines.push({ kind: "paragraph", text });
    }
    if (lines.length > 0) parts.push(lines);
  }
  return parts;
}

/**
 * Sofy 的一句话拆成几条短气泡（像朋友发微信）：空行就是另起一条；标题和它后面的第一段放在一条里；列表、来源跟着前一条。
 * 不认识的块（新版服务端加的）跳过这一块，别的照常显示。
 */
export function replyBubbles(blocks: readonly Block[]): ReplyLine[][] {
  const result: ReplyLine[][] = [];
  const add = (line: ReplyLine, newBubble: boolean) => {
    const last = result[result.length - 1];
    if (newBubble || !last) result.push([line]);
    else last.push(line);
  };
  for (const block of blocks) {
    switch (block.type) {
      case "paragraph":
        for (const part of replyParts(block.text)) {
          part.forEach((line, index) => {
            if (line.kind === "heading") add(line, true);
            else if (line.kind === "paragraph") {
              const last = result[result.length - 1];
              const afterLoneHeading = last !== undefined && last.length === 1 && last[0]!.kind === "heading";
              add(line, index === 0 && !afterLoneHeading);
            } else add(line, false);
          });
        }
        break;
      case "heading":
        add({ kind: "heading", text: block.text }, true);
        break;
      case "numbered":
        block.items.forEach((item, index) => add({ kind: "numbered", number: String(index + 1), text: item }, false));
        break;
      case "source":
        add({ kind: "source", symbol: block.symbol, title: block.title }, false);
        break;
    }
  }
  return result;
}

/** 一条气泡里上下两行之间空多少（照 iPhone）。 */
export function lineGap(previous: ReplyLine, line: ReplyLine): number {
  if (line.kind === "heading") return 14;
  if (previous.kind === "heading") return 6;
  if ((previous.kind === "bullet" && line.kind === "bullet") || (previous.kind === "numbered" && line.kind === "numbered")) return 3;
  if (line.kind === "bullet" || line.kind === "numbered" || previous.kind === "bullet" || previous.kind === "numbered" || line.kind === "source") return 6;
  return 4;
}

// MARK: 行内

/** 事卡的五个任务色，荧光笔从里面挑。 */
export type Tone = "study" | "sport" | "rest" | "life" | "done";
export const TONES: readonly Tone[] = ["study", "sport", "rest", "life", "done"];

/** 一小段字和它的样子。 */
export interface Run {
  text: string;
  /** 半粗（中文不用粗体，发闷）。 */
  strong?: boolean;
  /** ==高亮==：半粗，字的下半截被这支荧光笔划一道。 */
  mark?: Tone;
  code?: boolean;
  href?: string;
}

/** 荧光笔用哪支：按这几个字算，同一句话每次都是同一支，不会一刷新就换色。 */
export function markerTone(text: string): Tone {
  let sum = 0;
  for (const char of text) sum = (sum * 31 + char.codePointAt(0)!) & 0xffff;
  return TONES[sum % TONES.length]!;
}

/** 流式中途加粗、高亮还没闭合时，先把落单的那个记号藏起来，等闭合了再变样式。 */
function hideLoneMarkers(text: string): string {
  let source = text;
  for (const marker of ["**", "=="]) {
    if ((source.split(marker).length - 1) % 2 === 1) {
      const at = source.lastIndexOf(marker);
      source = source.slice(0, at) + source.slice(at + marker.length);
    }
  }
  return source;
}

const MARK = /^==([^=[\]\n]+?)==/;
const LINK = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/;
const AUTOLINK = /^<(https?:\/\/[^\s<>]+)>/;
const ITALIC = /^\*([^*\s\\](?:[^*\n]*[^*\s\\])?)\*/;
const ESCAPABLE = /[!-/:-@[-`{-~]/;

function parse(text: string, style: Omit<Run, "text">, out: Run[]): void {
  let plain = "";
  const flush = () => {
    if (plain) out.push({ text: plain, ...style });
    plain = "";
  };
  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);
    const char = text[index]!;
    if (char === "\\" && ESCAPABLE.test(text[index + 1] ?? "")) {
      plain += text[index + 1];
      index += 2;
      continue;
    }
    if (char === "`") {
      const fence = /^`+/.exec(rest)![0];
      const close = text.indexOf(fence, index + fence.length);
      if (close > index + fence.length) {
        flush();
        let code = text.slice(index + fence.length, close);
        if (code.length > 2 && code.startsWith(" ") && code.endsWith(" ")) code = code.slice(1, -1);
        out.push({ text: code, ...style, code: true });
        index = close + fence.length;
        continue;
      }
    }
    if (rest.startsWith("==")) {
      const match = MARK.exec(rest);
      if (match) {
        flush();
        const inner: Run[] = [];
        parse(match[1]!, { ...style, strong: true }, inner);
        const tone = markerTone(inner.map((run) => run.text).join(""));
        for (const run of inner) out.push({ ...run, mark: tone });
        index += match[0].length;
        continue;
      }
    }
    if (rest.startsWith("**")) {
      const close = text.indexOf("**", index + 2);
      if (close > index + 2) {
        flush();
        parse(text.slice(index + 2, close), { ...style, strong: true }, out);
        index = close + 2;
        continue;
      }
    }
    if (char === "[") {
      const match = LINK.exec(rest);
      if (match) {
        flush();
        out.push({ text: match[1]!, ...style, href: match[2]! });
        index += match[0].length;
        continue;
      }
    }
    if (char === "<") {
      const match = AUTOLINK.exec(rest);
      if (match) {
        flush();
        out.push({ text: match[1]!, ...style, href: match[1]! });
        index += match[0].length;
        continue;
      }
    }
    if (char === "*" && text[index + 1] !== "*") {
      const match = ITALIC.exec(rest);
      if (match) {
        flush();
        parse(match[1]!, style, out);
        index += match[0].length;
        continue;
      }
    }
    plain += char;
    index += 1;
  }
  flush();
}

/**
 * 行内 Markdown 拆成一段段带样子的字，不让星号露在气泡里。emphasis 为 false（小标题）时加粗、高亮只去掉记号、不变样子。
 * 相邻、样子一样的段并成一段。
 */
export function inlineRuns(text: string, emphasis = true): Run[] {
  const raw: Run[] = [];
  parse(hideLoneMarkers(text), {}, raw);
  const runs: Run[] = [];
  for (const run of raw) {
    const shaped: Run = { text: run.text };
    if (emphasis && run.strong) shaped.strong = true;
    if (emphasis && run.mark) shaped.mark = run.mark;
    if (run.code) shaped.code = true;
    if (run.href) shaped.href = run.href;
    const last = runs[runs.length - 1];
    if (last && last.strong === shaped.strong && last.mark === shaped.mark && last.code === shaped.code && last.href === shaped.href) last.text += shaped.text;
    else runs.push(shaped);
  }
  return runs;
}

/** 去掉行内记号的字（复制、念出来用）。 */
export function plainInline(text: string): string {
  return inlineRuns(text, false).map((run) => run.text).join("");
}

/** 复制用的一行：列表带上 "- " 和序号。 */
export function plainLine(line: ReplyLine): string {
  switch (line.kind) {
    case "heading":
    case "paragraph":
      return plainInline(line.text);
    case "bullet":
      return `- ${plainInline(line.text)}`;
    case "numbered":
      return `${line.number}. ${plainInline(line.text)}`;
    case "source":
      return line.title;
  }
}

/** 一条气泡复制出去的字：行与行换行连着。 */
export function plainBubble(lines: readonly ReplyLine[]): string {
  return lines.map(plainLine).join("\n");
}
