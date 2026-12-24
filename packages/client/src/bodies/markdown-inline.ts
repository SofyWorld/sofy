/** Markdown 的行内部分：加粗、斜体、删除线、行内代码、链接，排成一段段带样子的字（块在 markdown-blocks.ts）。 */

/** 一小段字和它的样子。 */
export interface Run {
  text: string;
  strong?: true;
  em?: true;
  del?: true;
  code?: true;
  href?: string;
  /** 硬换行（行尾两个空格、反斜杠、<br>）。 */
  br?: true;
}

// MARK: 行内

type Inline =
  | { k: "text"; s: string }
  | { k: "code"; s: string }
  | { k: "br" }
  | { k: "link"; href: string; children: Inline[] }
  | { k: "em" | "strong" | "del"; children: Inline[] }
  | Delimiter;

interface Delimiter {
  k: "delim";
  ch: "*" | "_" | "~";
  n: number;
  orig: number;
  open: boolean;
  close: boolean;
}

const ESCAPABLE = /[!-/:-@[-`{-~]/;
const WHITESPACE = /\s/u;
const PUNCTUATION = /[\p{P}\p{S}]/u;
/** 中日韩的字和全角标点：记号挨着它们也算挨着字，换行接上时中间不加空格。 */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}　-〿＀-￯]/u;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–", middot: "·", times: "×", divide: "÷", laquo: "«", raquo: "»" };

const isSpace = (char: string | undefined) => char === undefined || WHITESPACE.test(char);
const isPunct = (char: string | undefined) => char !== undefined && PUNCTUATION.test(char);
const isCJK = (char: string | undefined) => char !== undefined && CJK.test(char);

export function parseInline(source: string, refs: ReadonlyMap<string, string> = new Map()): Run[] {
  const runs: Run[] = [];
  collect(emphasize(tokenize(source, refs)), {}, runs);
  // 首尾的空白（换行接出来的）去掉。
  const first = runs[0];
  if (first && !first.br) first.text = first.text.replace(/^[ \t]+/, "");
  const last = runs[runs.length - 1];
  if (last && !last.br) last.text = last.text.replace(/[ \t]+$/, "");
  return runs.filter((run) => run.text !== "" || run.br);
}

function lastCharOf(nodes: readonly Inline[], buffer: string): string | undefined {
  if (buffer) return [...buffer].pop();
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index]!;
    if (node.k === "text" || node.k === "code") return [...node.s].pop();
    if (node.k === "delim") return node.ch;
    if (node.k === "br") return undefined;
  }
  return undefined;
}

function tokenize(source: string, refs: ReadonlyMap<string, string>): Inline[] {
  const nodes: Inline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer) nodes.push({ k: "text", s: buffer });
    buffer = "";
  };
  let index = 0;
  while (index < source.length) {
    const char = source[index]!;
    const rest = source.slice(index);

    if (char === "\\") {
      const next = source[index + 1];
      if (next === "\n") {
        flush();
        nodes.push({ k: "br" });
        index += 2;
        while (source[index] === " ") index++;
        continue;
      }
      if (next !== undefined && ESCAPABLE.test(next)) {
        buffer += next;
        index += 2;
        continue;
      }
      buffer += char;
      index++;
      continue;
    }

    if (char === "`") {
      const fence = /^`+/.exec(rest)![0];
      let close = source.indexOf(fence, index + fence.length);
      // 收尾的反引号要正好一样多。
      while (close >= 0 && (source[close + fence.length] === "`" || source[close - 1] === "`")) {
        const run = /^`+/.exec(source.slice(close))![0];
        close = source.indexOf(fence, close + run.length);
      }
      if (close >= 0) {
        flush();
        let code = source.slice(index + fence.length, close).replace(/\n/g, " ");
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim() !== "") code = code.slice(1, -1);
        nodes.push({ k: "code", s: code });
        index = close + fence.length;
        continue;
      }
      buffer += fence;
      index += fence.length;
      continue;
    }

    if (char === "\n") {
      const hard = / {2,}$/.test(buffer);
      buffer = buffer.replace(/[ \t]+$/, "");
      let next = index + 1;
      while (source[next] === " " || source[next] === "\t") next++;
      if (hard) {
        flush();
        nodes.push({ k: "br" });
      } else if (!(isCJK(lastCharOf(nodes, buffer)) && isCJK(source[next]))) buffer += " ";
      index = next;
      continue;
    }

    if (char === "<") {
      const br = /^<br\s*\/?>/i.exec(rest);
      if (br) {
        flush();
        nodes.push({ k: "br" });
        index += br[0].length;
        continue;
      }
      const auto = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/.exec(rest);
      const email = auto ? null : /^<([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/.exec(rest);
      if (auto || email) {
        flush();
        const target = (auto ?? email)![1]!;
        nodes.push({ k: "link", href: email ? `mailto:${target}` : target, children: [{ k: "text", s: target }] });
        index += (auto ?? email)![0].length;
        continue;
      }
    }

    if (char === "&") {
      const entity = /^&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/.exec(rest);
      if (entity) {
        const name = entity[1]!;
        const decoded = name.startsWith("#")
          ? safeCodePoint(name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10))
          : ENTITIES[name];
        if (decoded !== undefined) {
          buffer += decoded;
          index += entity[0].length;
          continue;
        }
      }
    }

    const image = char === "!" && source[index + 1] === "[";
    if (char === "[" || image) {
      const link = parseLink(source, image ? index + 1 : index, refs);
      if (link) {
        flush();
        // 图片在阅读器里不显示，只留替代文字（iPhone 的 Text 也是）。
        if (image) nodes.push(...emphasize(tokenize(link.text, refs)));
        else nodes.push({ k: "link", href: link.href, children: emphasize(tokenize(link.text, refs)) });
        index = link.end;
        continue;
      }
    }

    if (char === "*" || char === "_" || char === "~") {
      const run = new RegExp(`^\\${char}+`).exec(rest)![0];
      const before = lastCharOf(nodes, buffer);
      const after = source[index + run.length];
      // 左侧贴字：后面不是空白，并且后面不是标点或者前面是空白、标点、中日韩字。右侧反过来。
      const left = !isSpace(after) && (!isPunct(after) || isSpace(before) || isPunct(before) || isCJK(before));
      const right = !isSpace(before) && (!isPunct(before) || isSpace(after) || isPunct(after) || isCJK(after));
      flush();
      if (char === "~" && run.length > 2) {
        buffer += run;
      } else if (char === "_") {
        nodes.push({ k: "delim", ch: char, n: run.length, orig: run.length, open: left && (!right || isPunct(before)), close: right && (!left || isPunct(after)) });
      } else {
        nodes.push({ k: "delim", ch: char, n: run.length, orig: run.length, open: left, close: right });
      }
      index += run.length;
      continue;
    }

    buffer += char;
    index++;
  }
  flush();
  return nodes;
}

function safeCodePoint(code: number): string | undefined {
  if (!Number.isFinite(code) || code > 0x10ffff) return undefined;
  return code === 0 ? "�" : String.fromCodePoint(code);
}

/** [字](地址 "标题")、[字][标签]、[标签][]、[标签]。认不出来回 null，[ 当普通字。 */
function parseLink(source: string, open: number, refs: ReadonlyMap<string, string>): { text: string; href: string; end: number } | null {
  let depth = 0;
  let close = -1;
  for (let index = open; index < source.length; index++) {
    const char = source[index];
    if (char === "\\") {
      index++;
      continue;
    }
    if (char === "[") depth++;
    else if (char === "]") {
      depth--;
      if (depth === 0) {
        close = index;
        break;
      }
    }
  }
  if (close < 0) return null;
  const text = source.slice(open + 1, close);
  let index = close + 1;
  if (source[index] === "(") {
    index++;
    while (source[index] === " " || source[index] === "\n") index++;
    let href = "";
    if (source[index] === "<") {
      const end = source.indexOf(">", index);
      if (end < 0) return null;
      href = source.slice(index + 1, end);
      index = end + 1;
    } else {
      let parens = 0;
      while (index < source.length) {
        const char = source[index]!;
        if (char === "\\" && ESCAPABLE.test(source[index + 1] ?? "")) {
          href += source[index + 1];
          index += 2;
          continue;
        }
        if (/\s/.test(char)) break;
        if (char === "(") parens++;
        if (char === ")") {
          if (parens === 0) break;
          parens--;
        }
        href += char;
        index++;
      }
    }
    while (source[index] === " " || source[index] === "\n") index++;
    const title = /^(?:"[^"]*"|'[^']*'|\([^)]*\))/.exec(source.slice(index));
    if (title) index += title[0].length;
    while (source[index] === " " || source[index] === "\n") index++;
    if (source[index] !== ")") return null;
    return { text, href, end: index + 1 };
  }
  if (source[index] === "[") {
    const end = source.indexOf("]", index);
    if (end >= 0) {
      const label = source.slice(index + 1, end);
      const href = refs.get(normalizeLabel(label || text));
      if (href !== undefined) return { text, href, end: end + 1 };
      return null;
    }
  }
  const href = refs.get(normalizeLabel(text));
  return href !== undefined ? { text, href, end: close + 1 } : null;
}

/**
 * 配对加粗、斜体、删除线（照 CommonMark 的 process emphasis）：从左往右找能收尾的记号，往回找同一种、能开头的记号，
 * 两边都够两个就是加粗，否则斜体；中间的东西包进去，没配上的记号最后当普通字。
 */
function emphasize(nodes: Inline[]): Inline[] {
  let from = 0;
  for (;;) {
    let closerAt = -1;
    for (let index = from; index < nodes.length; index++) {
      const node = nodes[index]!;
      if (node.k === "delim" && node.close && node.n > 0) {
        closerAt = index;
        break;
      }
    }
    if (closerAt < 0) break;
    const closer = nodes[closerAt] as Delimiter;
    let openerAt = -1;
    for (let index = closerAt - 1; index >= 0; index--) {
      const node = nodes[index]!;
      if (node.k !== "delim" || !node.open || node.ch !== closer.ch || node.n === 0) continue;
      if (closer.ch === "~") {
        if (node.n !== closer.n) continue;
      } else if ((node.close || closer.open) && (node.orig + closer.orig) % 3 === 0 && !(node.orig % 3 === 0 && closer.orig % 3 === 0)) continue;
      openerAt = index;
      break;
    }
    if (openerAt < 0) {
      from = closerAt + 1;
      continue;
    }
    const opener = nodes[openerAt] as Delimiter;
    const used = closer.ch === "~" ? closer.n : opener.n >= 2 && closer.n >= 2 ? 2 : 1;
    const kind = closer.ch === "~" ? "del" : used === 2 ? "strong" : "em";
    opener.n -= used;
    closer.n -= used;
    const wrapped: Inline = { k: kind, children: nodes.slice(openerAt + 1, closerAt) };
    nodes.splice(openerAt + 1, closerAt - openerAt - 1, wrapped);
    let next = openerAt + 2;
    if (opener.n === 0) {
      nodes.splice(openerAt, 1);
      next--;
    }
    if (closer.n === 0) nodes.splice(next, 1);
    from = next;
  }
  return nodes;
}

function collect(nodes: readonly Inline[], style: Omit<Run, "text">, out: Run[]): void {
  for (const node of nodes) {
    switch (node.k) {
      case "text":
        push(out, { ...style, text: node.s });
        break;
      case "code":
        push(out, { ...style, text: node.s, code: true });
        break;
      case "br":
        out.push({ text: "\n", br: true });
        break;
      case "link":
        collect(node.children, { ...style, href: node.href }, out);
        break;
      case "em":
        collect(node.children, { ...style, em: true }, out);
        break;
      case "strong":
        collect(node.children, { ...style, strong: true }, out);
        break;
      case "del":
        collect(node.children, { ...style, del: true }, out);
        break;
      case "delim":
        if (node.n > 0) push(out, { ...style, text: node.ch.repeat(node.n) });
        break;
    }
  }
}

/** 样子一样的相邻两段并成一段。 */
function push(out: Run[], run: Run): void {
  const last = out[out.length - 1];
  if (last && !last.br && !run.br && last.strong === run.strong && last.em === run.em && last.del === run.del && last.code === run.code && last.href === run.href) {
    last.text += run.text;
  } else out.push(run);
}

/** 链接只放网页、邮件、电话：别的协议（javascript: 这类）当普通字。 */
export function safeHref(href: string): string | null {
  const trimmed = href.trim();
  return /^(https?:|mailto:|tel:)/i.test(trimmed) ? trimmed : null;
}

/** 引用式链接的标签：大小写、空白都不算。 */
export function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}
