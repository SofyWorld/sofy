import { Converter } from "opencc-js/t2cn";

/**
 * 比对名字：卡上讲的是哪一部，取图就得是哪一部。
 * 按名字搜出来的常常是同名的别的东西、同一系列的另一部（「沙丘2」配上了 2021 年《沙丘》的海报），
 * 或者是同一部换了写法：繁体、全角、书名号、副标题、「第二部」「Part Two」「II」。
 * 先把名字化成同一种写法，再看对得上到什么程度；第几部对不上的一律不算。
 */

/** 化成同一种写法以后的名字。 */
export interface Name {
  /** 整个名字：简体、小写、去掉括号里的说明，只留字母和数字。 */
  text: string;
  /** 主标题（冒号、破折号前面那段）。 */
  base: string;
  /** 副标题，没有就是空的。 */
  sub: string;
  /** 按词隔开的写法，用来看一个名字是不是另一个名字开头的整个词。 */
  words: string;
  /** 第几部：名字里一两位的数，排好序连起来。年份那种四位数不算；没有就是空的。 */
  part: string;
}

let simplify: ((text: string) => string) | undefined;

const CHINESE_DIGITS: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

/** 一、十二、二十一 这样的中文数字。 */
function chineseNumber(text: string): number | undefined {
  if (/^\d+$/.test(text)) return Number(text);
  const ten = text.indexOf("十");
  if (ten < 0) return text.length === 1 ? CHINESE_DIGITS[text] : undefined;
  const tens = ten === 0 ? 1 : CHINESE_DIGITS[text.slice(0, ten)];
  const ones = ten === text.length - 1 ? 0 : CHINESE_DIGITS[text.slice(ten + 1)];
  return tens !== undefined && ones !== undefined ? tens * 10 + ones : undefined;
}

/**
 * 续集、分季、分卷的写法统一成数字：第二部、第3季、Part Two、Vol. 2、Chapter III 都是 2、3。
 * 单独的罗马数字只认 II 到 IX 里不像字母的那几个（V、X 常常就是个字母，比如《V字仇杀队》）。
 */
function numbered(text: string): string {
  return text
    .replace(/第\s*([\d一二两三四五六七八九十]+)\s*[部季集章卷篇弹回期册话]/g, (whole, n: string) => {
      const value = chineseNumber(n);
      return value === undefined ? whole : ` ${value} `;
    })
    .replace(/(?<![a-z0-9])(?:part|pt|chapter|vol|volume|season|book|episode)\.?\s*(\d+|[a-z]+)(?![a-z0-9])/g, (whole, n: string) => {
      const value = /^\d+$/.test(n) ? Number(n) : (WORD_NUMBERS[n] ?? ROMAN[n]);
      return value === undefined ? whole : ` ${value} `;
    })
    .replace(/(?<![a-z0-9])(ii|iii|iv|vi|vii|viii|ix)(?![a-z0-9])/g, (_whole, n: string) => ` ${ROMAN[n]} `);
}

/** 只留字母和数字。 */
function compact(text: string): string {
  return text.replace(/[^\p{L}\p{N}]+/gu, "");
}

/** 全角转半角、Ⅱ 转 II、繁体转简体。 */
export function simplified(text: string): string {
  simplify ??= Converter({ from: "t", to: "cn" });
  return simplify(text.normalize("NFKC"));
}

export function nameOf(raw: string): Name {
  // 化成简体，再去掉括号里的说明：（电影）、(2024 film)、(Remastered)。
  let text = simplified(raw).toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】|〔[^〕]*〕/g, " ")
    .replace(/[《》〈〉「」『』“”"]/g, " ");
  text = numbered(text);
  // 主标题和副标题之间的记号：冒号、竖线、斜线、波浪线、两边带空格的连字符、破折号。
  const [base = "", ...rest] = text.split(/[:|/~〜]|\s[-–—]\s|—+|–/);
  const words = text.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const part = [...new Set(words.match(/(?<!\d)\d{1,2}(?!\d)/g) ?? [])].map(Number).sort((a, b) => a - b).join(",");
  return { text: compact(text), base: compact(base), sub: compact(rest.join(" ")), words, part };
}

/** 第几部算不算同一部：一样的算；一边没写、另一边是第一部也算（《沙丘》就是 Part One，剧的第一季就是这部剧）。 */
export function samePart(a: string, b: string): boolean {
  return a === b || (a === "" && b === "1") || (a === "1" && b === "");
}

/** longer 是不是以 shorter 这几个整词开头（Claude by Anthropic 以 Claude 开头；微信读书不算以微信开头）。 */
function startsWithWords(longer: string, shorter: string): boolean {
  return longer.length > shorter.length && longer.startsWith(`${shorter} `);
}

/**
 * 候选的名字和要找的名字对得上到什么程度：
 * 4 一字不差；3 主标题或副标题对上（Notion: Notes, Docs 就是 Notion）；
 * 2 候选是要找的名字后面再加一段（Claude by Anthropic）；1 要找的名字是候选后面跟着作者（三体 刘慈欣）；0 对不上。
 */
export function likeness(wanted: string, candidate: string): number {
  const a = nameOf(wanted);
  const b = nameOf(candidate);
  if (!a.text || !b.text) return 0;
  if (!samePart(a.part, b.part)) {
    // 问的是第几部，给的是另一部或没标第几部的那部：不是这一部。
    if (a.part) return 0;
    // 没说第几部，候选是带编号的一部：只有说的就是它的副标题时才算（复仇者联盟：终局之战 → 复仇者联盟4：终局之战）。
    const digitless = (text: string) => text.replace(/\d+/g, "");
    return (a.sub && digitless(a.text) === digitless(b.text)) || (b.sub && a.text === b.sub) ? 3 : 0;
  }
  if (a.text === b.text) return 4;
  if (a.text === b.base || a.base === b.text || (b.sub && a.text === b.sub)) return 3;
  if (startsWithWords(b.words, a.words)) return 2;
  if (startsWithWords(a.words, b.words)) return 1;
  return 0;
}

/**
 * 地方、人、菜这类东西：条目名常比他说的多一两个字（京都 → 京都市）或少几个字，包含着也算，排在作品那几档后面。
 * 第几代不一样照样不算（iPhone 17 不是 iPhone 16）。
 */
export function nearness(wanted: string, candidate: string): number {
  const tier = likeness(wanted, candidate);
  if (tier) return tier;
  const a = nameOf(wanted);
  const b = nameOf(candidate);
  if (!a.text || !b.text || a.part !== b.part) return 0;
  const [short, long] = a.text.length <= b.text.length ? [a.text, b.text] : [b.text, a.text];
  return short.length >= 2 && long.includes(short) ? 0.5 : 0;
}

/** 作者、歌手对不对得上：一边包含另一边就算（周杰倫 和 周杰伦，The Beatles 和 Beatles）。 */
export function sameCreator(wanted: string, candidate: string): boolean {
  const a = nameOf(wanted).text;
  const b = nameOf(candidate).text;
  if (a.length < 2 || b.length < 2) return false;
  return a.includes(b) || b.includes(a);
}
