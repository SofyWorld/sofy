import type { ComposedLayout } from "../shelf/cards/compose.ts";
import { parsePlate, type Plate, VIDEO_URL } from "../shelf/cards/plate.ts";

// 报告写完以后的收尾：编号、小标题、图（card-report.ts 写，这里只做不用模型的整理）。

/**
 * 写完收个尾：对不上出处的编号去掉（模型把记忆、对话里的条目也标成 [24][46]，App 里点了没地方去）；
 * 最后一段只是一句问话（「早上 6 点那场你看了没有？」）就去掉，详情不是对话。
 */
export function tidyReport(markdown: string, numbers: number[]): string {
  const known = new Set(numbers);
  let text = markdown.replace(/\[(\d+(?:\s*[,，、]\s*\d+)*)\]/g, (_whole, list: string) => {
    const kept = list.split(/[,，、]/).map((part) => Number(part.trim())).filter((n) => known.has(n));
    return kept.length ? `[${kept.join(",")}]` : "";
  }).replace(/[ \t]+([，。；！？、])/g, "$1").trim();
  // 不许加粗，模型还是拿整行加粗当小标题：改成真的小标题，别处的加粗去掉（App 里加粗的一行和正文挤在一起，看不出分节）。
  // 一段以加粗的一句起头（「**装法值得抄。** 一行命令……」）也是小标题：拆成小标题和正文。
  text = text
    .replace(/^\*\*([^*\n]+)\*\*[ \t]*$/gm, "## $1")
    .replace(/^\*\*([^*\n]{2,24}?)[。：:]?\*\*[ \t]*(\S[^\n]*)$/gm, "## $1\n\n$2")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    // 不用自称口吻：推断写成「可能」，「我觉得」「我认为」去掉。
    .replace(/我猜(测)?[，,]?\s*/g, "可能")
    .replace(/我(觉得|认为)[，,]?\s*/g, "");
  // 结尾的问句一句句去掉（「之前说的那层记忆，接上了没有？」）；整段都是问句就整段去掉。
  const paragraphs = text.split(/\n{2,}/);
  while (paragraphs.length > 1) {
    const last = paragraphs.at(-1)!.trim();
    if (last.startsWith("```") || !/[？?]$/.test(last)) break;
    const kept = last.replace(/[^。！!？?\n]*[？?]$/, "").trim();
    if (kept) {
      paragraphs[paragraphs.length - 1] = kept;
      if (!/[？?]$/.test(kept)) break;
    } else paragraphs.pop();
  }
  return paragraphs.join("\n\n").trim();
}

/**
 * 出处按正文里第一次出现的顺序重排成 1、2、3（编号是 1、4、7、8，中间跳号）。图的代码块里的不动。
 */
export function renumberSources<T extends { n: number }>(markdown: string, sources: T[]): { markdown: string; sources: T[] } {
  const order: number[] = [];
  const parts = markdown.split(/(```plate[^\S\n]*\n[\s\S]*?\n```)/);
  for (const [index, part] of parts.entries()) {
    if (index % 2) continue;
    for (const match of part.matchAll(/\[(\d+(?:\s*[,，、]\s*\d+)*)\]/g)) {
      for (const piece of match[1]!.split(/[,，、]/)) {
        const n = Number(piece.trim());
        if (sources.some((source) => source.n === n) && !order.includes(n)) order.push(n);
      }
    }
  }
  const next = new Map(order.map((n, index) => [n, index + 1]));
  const text = parts
    .map((part, index) => (index % 2 ? part : part.replace(/\[(\d+(?:\s*[,，、]\s*\d+)*)\]/g, (whole, list: string) => {
      const mapped = list.split(/[,，、]/).flatMap((piece) => next.get(Number(piece.trim())) ?? []);
      return mapped.length ? `[${mapped.join(",")}]` : whole;
    })))
    .join("");
  const renamed = sources.flatMap((source) => (next.has(source.n) ? [{ ...source, n: next.get(source.n)! }] : [])).sort((a, b) => a.n - b.n);
  return { markdown: text, sources: renamed };
}

/**
 * 找来的讲解视频讲的是不是这件事：卡的标题里的名字（字母数字的词）有一个在视频标题里，没有名字的要有一组实在的汉字对上。
 * 网页搜「睡眠分期 科普」找到一段 REM 皮层调控的科研讲座，放在「手表说的深睡是估的」底下，对不上题的不放。
 */
export function videoFitsCard(cardTitle: string, videoTitle: string): boolean {
  const text = videoTitle.toLowerCase().replace(/\s+/g, "");
  const names = (cardTitle.toLowerCase().match(/[a-z][a-z0-9.+-]*/g) ?? []).filter((word) => word.length >= 2);
  if (names.length) return names.some((name) => text.includes(name));
  const filler = /[的是不了说在和与就也都个这那里上下一有没得着把被对给让很还要会能吗呢吧啊比]/;
  const pairs = (cardTitle.match(/\p{Script=Han}+/gu) ?? []).flatMap((run) => [...run].slice(0, -1).map((char, index) => char + run[index + 1])).filter((pair) => !filler.test(pair));
  return pairs.some((pair) => text.includes(pair));
}

/**
 * 排不出来的图（null）连同正文里那一段 ```plate 一起去掉，剩下的按顺序对上。
 * 只有字的图（几条要点、几个日期、没有照片的几样东西）改回正文里的短列表：框起来的字不是图
 */
export function dropFailedPlates(markdown: string, plates: (ComposedLayout | null)[], versus = true): { markdown: string; plates: ComposedLayout[] } {
  let at = 0;
  const kept: ComposedLayout[] = [];
  const text = markdown.replace(/```plate[^\S\n]*\n([\s\S]*?)\n```/g, (block, raw: string) => {
    const layout = plates[at++];
    const words = textPlate(raw, versus);
    if (words !== undefined) return words;
    if (!layout) return DROPPED;
    kept.push(layout);
    return block;
  });
  return { markdown: unpoint(text).replace(/\n{3,}/g, "\n\n").trim(), plates: kept };
}

/** 去掉的图留的记号（unpoint 时清掉）。 */
const DROPPED = "\u0000dropped\u0000";

/** 一句话在指一张图：「上面是按各阶段画的样子」「下图」「图里」「这张图」。 */
const POINTS_AT_PLATE = /(上面|下面|上方|下方|如下|如上)[^。！？]{0,6}?(图|柱|横条|是按|画的|这样)|[上下]图|图[里中上]|这[张块]图|那[张块](图|柱)|画出来|画成|画的样子|如图|[只先再不就要]画|画[一这那][块张]/;

/**
 * 正文里指着图的句子都删掉
 * 图会被丢、会被后端补、位置会变，字要自己读得通。
 * 句子按句号、问号、叹号切，整段都是指图的就整段去掉。
 */
export function unpoint(text: string): string {
  const parts = text.split("\n\n");
  return parts
    .map((part) => {
      const clean = part.replaceAll(DROPPED, "").trim();
      if (clean.startsWith("#") || clean.startsWith("```")) return clean;
      return clean
        .split(/(?<=[。！？!?])/)
        .filter((sentence) => !POINTS_AT_PLATE.test(sentence) && !TODAY_IS.test(sentence))
        .join("")
        .trim();
    })
    .filter(Boolean)
    .map((part, at, all) => {
      // 冒号收尾、引着下面一样东西的一句，下面却不是列表、图（图被丢了）：这一句悬着，去掉
      const next = all[at + 1];
      if (!/[：:]$/.test(part) || (next && /^(```|- |\d+\. )/.test(next))) return part;
      return part.replace(/[^。！？!?\n]*[：:]$/, "").trim();
    })
    .filter(Boolean)
    .join("\n\n");
}

/** 正文写今天几号、星期几（「今天是 11 月 9 日」）：读着像机器报时，报告也不一定当天看。 */
const TODAY_IS = /今天是?\s*(\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*[日号]|今天是?(星期|周)[一二三四五六日天]/;

/** 一块只有字的图写成短列表；是真图（数据图、比分、照片、视频、地图、原话）回 undefined。 */
export function textPlate(raw: string, versus = true): string | undefined {
  const parsed = parsePlate(raw);
  if (!parsed) return undefined;
  // 不是替他挑的报告里，两个概念、两种做法摆成的两方（「手表推算」「脑电实测」）不画对决，
  // 排成两行小字又不像图：写回正文的两条。打完的比分照画。
  const plate: Plate = !versus && parsed.sides && !parsed.sides.result
    ? { ...parsed, sides: undefined, items: { ordered: false, list: [parsed.sides.a, parsed.sides.b].map((side) => ({ label: side.name, ...(side.value ? { note: side.value } : {}) })) } }
    : parsed;
  const pictured = plate.items?.list.length && plate.items.list.every((item) => item.image);
  const visual = plate.series || plate.change || plate.sides || plate.number || plate.quote || plate.place || plate.photo?.length || plate.pics?.length || plate.finds?.length || plate.episode || pictured;
  if (visual) return undefined;
  const rows = [
    ...(plate.items?.list ?? []).map((item) => `${item.label}${item.note ? `：${item.note}` : ""}`),
    ...(plate.facts ?? []).map((fact) => `${fact.label}：${fact.v}`),
  ];
  if (!rows.length) return "";
  return rows.map((row, index) => (plate.items?.ordered ? `${index + 1}. ${row}` : `- ${row}`)).join("\n");
}


/** 一段字里的数（1,280 当 1280）。 */
function numbersIn(text: string): number[] {
  return [...text.replace(/(\d),(\d{3})/g, "$1$2").matchAll(/\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
}

/**
 * 图里的数都在材料里出现过：
 * 模型为了把一条占比、一排柱子凑齐，会自己推算、补上材料里没有的那几块（同一张卡写两遍，REM 一次 36 一次 64）。
 * 有一个数在材料里找不到，这块图就不画，正文照留。
 */
export function groundedPlate(raw: string, material: string): boolean {
  const plate = parsePlate(raw);
  if (!plate) return true;
  const drawn = [
    ...(plate.series?.items ?? []).map((item) => item.n),
    ...(plate.change ? [...numbersIn(plate.change.was), ...numbersIn(plate.change.now)] : []),
    ...(plate.sides ? [plate.sides.a.value, plate.sides.b.value].flatMap((value) => (value ? numbersIn(value) : [])) : []),
  ];
  if (!drawn.length) return true;
  const known = numbersIn(material);
  if (!drawn.every((n) => known.some((have) => Math.abs(have - n) < 0.005))) return false;
  // 写的是百分比的占比条，几块加起来要差不多是一整条。
  if (plate.series?.kind === "share" && /^(%|％|占比|比例|百分比)$/.test(plate.series.unit ?? "")) {
    const sum = plate.series.items.reduce((total, item) => total + item.n, 0);
    if (sum < 95 || sum > 105) return false;
  }
  // 一条占比的几块：材料里写了这一块占百分之几，按画出来的几块算出来的要对得上（只画了浅睡 234、深睡 44 分钟，
  // 算出来 84%、16%，材料写的是 60%、5%：几块不是全部）。差 5 个点以上就不画。
  if (plate.series?.kind === "share" && !/^(%|％|占比|比例|百分比)$/.test(plate.series.unit ?? "")) {
    const total = plate.series.items.reduce((sum, item) => sum + item.n, 0) || 1;
    const flat = material.replace(/\s+/g, "");
    return plate.series.items.every((item) => {
      const stated = new RegExp(`${item.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^，。；\d]{0,4}?(\\d+(?:\\.\\d+)?)[%％]`).exec(flat)?.[1];
      return stated === undefined || Math.abs(Number(stated) - (item.n / total) * 100) <= 5;
    });
  }
  return true;
}

/** 数后面跟的单位：次数、时长、钱、量。年月日、百分比不在这里（日子另有来处，百分比常是按材料算的）。 */
const COUNTED = /(\d+(?:\.\d+)?)\s*(万次|万步|万|亿|次|笔|晚|夜|天|小时|时|分钟|分|秒|元|块|步|千卡|大卡|公里|千米|斤|公斤|杯|顿|个)/g;
const CHINESE_COUNT: Record<string, number> = { 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const SAME_UNIT: Record<string, string[]> = { 小时: ["小时", "时"], 时: ["时", "小时"], 分钟: ["分钟", "分"], 分: ["分", "分钟"], 晚: ["晚", "夜", "天"], 夜: ["夜", "晚", "天"], 元: ["元", "块"], 块: ["块", "元"] };

/**
 * 正文里的具体数（次数、时长、钱）在材料里对不上的句子删掉
 * 模型会自己数、自己算、记错，
 * 对不上原样的数就不是材料里的事实。一句里有一个对不上就整句去掉；小标题、图不动。
 */
export function groundNumbers(markdown: string, material: string): string {
  const known = material.replace(/(\d),(\d{3})/g, "$1$2").replace(/\s+/g, "");
  // 讲他记录里有几晚、几次（「最短的三晚」「连着五天」）：材料里没有这几晚就是模型自己数的。
  const counted = (sentence: string) =>
    [...sentence.matchAll(/(最[短长高低多少晚早]的|连着|连续|只有|其中|这)([两二三四五六七八九十]{1,2})(晚|夜|天|次|笔)/g)].every((match) => {
      const digit = CHINESE_COUNT[match[2]!];
      return known.includes(`${match[2]}${match[3]}`) || (digit !== undefined && known.includes(`${digit}${match[3]}`));
    });
  const grounded = (sentence: string) =>
    counted(sentence) &&
    [...sentence.replace(/(\d),(\d{3})/g, "$1$2").matchAll(COUNTED)].every((match) => (SAME_UNIT[match[2]!] ?? [match[2]!]).some((unit) => new RegExp(`(^|[^\\d.])${match[1]!.replace(".", "\\.")}${unit}`).test(known)));
  return keepSentences(markdown, grounded);
}

/** 一句一句过，keep 不要的句子去掉；小标题、图不动，删空了的段、列表项一起去掉。 */
function keepSentences(markdown: string, keep: (sentence: string) => boolean): string {
  return markdown
    .split("\n\n")
    .map((part) => {
      if (part.startsWith("```")) return part;
      // 小标题照样核对：对不上整个小标题去掉。
      if (part.startsWith("#")) return keep(part.replace(/^#+\s*/, "")) ? part : "";
      return part
        .split("\n")
        .map((line) => line.split(/(?<=[。！？!?])/).filter(keep).join(""))
        .filter((line) => line.trim() && !/^(- |\d+\. )$/.test(line.trim()))
        .join("\n");
    })
    .filter((part) => part.trim())
    .join("\n\n");
}

/** 这句在讲他自己的记录：你昨晚、你的、报告里、手表上、账上。 */
const HIS_RECORD = /你(昨晚|昨天|这晚|那晚|这周|上周|最近|这几天|的)|报告里|报告上|手表(上|里)|App\s*里|记录里|账上|账里/;

/**
 * 讲他自己的记录的句子，里面的次数、时长、钱只认【你自己的数】
 * 卡上、文章里有这个数也不算。没有他自己的数时不管。
 */
export function groundOwnNumbers(markdown: string, own: string | undefined): string {
  if (!own) return markdown;
  // 空白去掉，两个数之间的留着（「11/7 6时24分」不能并成「11/76时24分」）。
  const known = own.replace(/(\d),(\d{3})/g, "$1$2").replace(/(?<!\d)\s+|\s+(?!\d)/g, "");
  return keepSentences(markdown, (sentence) =>
    !HIS_RECORD.test(sentence) ||
    [...sentence.replace(/(\d),(\d{3})/g, "$1$2").matchAll(COUNTED)].every((match) => (SAME_UNIT[match[2]!] ?? [match[2]!]).some((unit) => new RegExp(`(^|[^\\d.])${match[1]!.replace(".", "\\.")}${unit}`).test(known))),
  );
}

/** 一段字里的词：中文两个字一组、英文和数字四个字符以上的词。 */
function terms(text: string): Set<string> {
  const lower = text.toLowerCase();
  const han = [...lower.matchAll(/[一-龥]{2,}/g)].flatMap((run) => [...run[0]].slice(0, -1).map((char, at) => char + run[0][at + 1]));
  return new Set([...han, ...[...lower.matchAll(/[a-z0-9.]{4,}/g)].map((match) => match[0])]);
}

/**
 * 出处要撑得住引它的那句：
 * 那句里的词在这篇的原文、摘要里（不算标题、站名）对上不到三个，这个编号就去掉。视频不查（摘要只有作者和时长）。图的代码块里的不动。
 */
export function dropUnsupportedCites<T extends { n: number; title: string; url: string; excerpt: string; content?: string }>(markdown: string, sources: T[]): string {
  const bodies = new Map(sources.map((source) => [source.n, terms(`${source.content ?? ""}\n${source.excerpt}`.split(source.title).join(" "))]));
  const supported = (n: number, sentence: string) => {
    const source = sources.find((candidate) => candidate.n === n);
    if (!source || VIDEO_URL.test(source.url)) return true;
    const body = bodies.get(n)!;
    return [...terms(sentence)].filter((term) => body.has(term)).length >= 3;
  };
  return markdown
    .split(/(```plate[^\S\n]*\n[\s\S]*?\n```)/)
    .map((part, index) =>
      index % 2
        ? part
        : part.replace(/\s*\[(\d+(?:\s*[,，、]\s*\d+)*)\]/g, (whole, list: string, offset: number) => {
            // 编号标在句号后面（「…占比。[1]」）时，那句是句号前面那一句。
            const end = part.slice(0, offset).replace(/[。！？\s]+$/, "").length;
            const sentence = part.slice(Math.max(0, ...["。", "！", "？", "\n"].map((mark) => part.lastIndexOf(mark, end - 1) + 1)), end);
            const kept = list.split(/[,，、]/).map((piece) => Number(piece.trim())).filter((n) => supported(n, sentence));
            return kept.length ? whole.replace(/\[.*\]/, `[${kept.join(",")}]`) : "";
          }),
    )
    .join("");
}

/**
 * 正文一开头就是图：开头的图挪到第一段字后面，先一两句结论再看图。
 * 只是图往后挪过一段字，几块图之间的先后不变，plates 不用跟着动。
 */
export function textFirst(markdown: string): string {
  const parts = markdown.split("\n\n");
  const isPlate = (part: string) => part.startsWith("```plate");
  const lead = parts.findIndex((part) => !part.startsWith("#"));
  if (lead < 0 || !isPlate(parts[lead]!)) return markdown;
  let end = lead;
  while (end < parts.length && isPlate(parts[end]!)) end++;
  const text = parts.findIndex((part, at) => at >= end && !isPlate(part) && !part.startsWith("#") && !/^(- |\d+\. )/.test(part));
  if (text < 0 || parts.slice(end, text).some((part) => part.startsWith("#") || isPlate(part))) return markdown;
  return [...parts.slice(0, lead), ...parts.slice(end, text + 1), ...parts.slice(lead, end), ...parts.slice(text + 1)].join("\n\n");
}

const COUNT_WORD: Record<string, number> = { 一: 1, 两: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

/**
 * 图标题里的计数要对：
 * 「几类、几项、几块」要等于图里画了几块；「几笔、几天、几次」要在材料里原样有。对不上就不要这个标题，图照画。
 */
export function checkPlateTitle(raw: string, material: string, keep: (text: string) => boolean = () => true): string {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (!value || typeof value !== "object" || typeof (value as { title?: unknown }).title !== "string") return raw;
  const plate = value as { title: string; series?: { items?: unknown[] }; change?: { what?: unknown } };
  if (!keep(plate.title)) return withoutTitle(plate);
  const items = Array.isArray(plate.series?.items) ? (plate.series!.items as { label?: unknown; n?: unknown }[]).flatMap((item) => (typeof item.label === "string" && typeof item.n === "number" ? [{ label: item.label, n: item.n }] : [])) : [];
  if (!leadersOk(plate.title, items)) return withoutTitle(plate);
  // 前后变化的标题要讲图里画的那个量：
  // 标题里没有那个量的名字（两个字以上对得上）就不要标题，图上有量的名字。
  const what = typeof plate.change?.what === "string" ? plate.change.what : "";
  const named = [...terms(what)];
  if (named.length && !named.some((term) => terms(plate.title).has(term))) return withoutTitle(plate);
  const known = material.replace(/\s+/g, "");
  const parts = plate.series?.items?.length;
  const wrong = [...plate.title.matchAll(/(\d+|[一两二三四五六七八九十])\s*(笔|项|类|样|块|段|种|天|次|晚)/g)].some((match) => {
    const n = /\d/.test(match[1]!) ? Number(match[1]) : COUNT_WORD[match[1]!]!;
    if (/[项类样块段种]/.test(match[2]!) && parts !== undefined) return n !== parts;
    return !known.includes(`${n}${match[2]}`) && !known.includes(`${match[1]}${match[2]}`) && !Object.entries(COUNT_WORD).some(([word, digit]) => digit === n && known.includes(`${word}${match[2]}`));
  });
  return wrong ? withoutTitle(plate) : raw;
}

function withoutTitle(plate: object): string {
  const rest: Record<string, unknown> = { ...plate };
  delete rest.title;
  return JSON.stringify(rest);
}

/** 两个日子差几天（YYYY-MM-DD）。 */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** 这个日子是星期几，星期一是 0。 */
function weekday(day: string): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** 「这周」「昨天」这类词说的是离今天几天到几天（含两头）；「这周」也认最近七天。 */
function relativeRange(word: string, today: string): [number, number][] {
  const sinceMonday = weekday(today);
  switch (word) {
    case "今天": case "今晚": return [[0, 0]];
    case "昨天": case "昨晚": case "昨夜": return [[0, 1]];
    case "前天": case "前晚": return [[1, 2]];
    case "这周": case "本周": case "这一周": case "这个星期": return [[0, sinceMonday], [0, 6]];
    case "上周": case "上个星期": case "上一周": return [[sinceMonday + 1, sinceMonday + 7], [7, 13]];
    default: return [];
  }
}

const RELATIVE = /今天|今晚|昨天|昨晚|昨夜|前天|前晚|这一周|这个星期|这周|本周|上一周|上个星期|上周/g;
const DATE_IN_TEXT = /(\d{1,2})\s*\/\s*(\d{1,2})(?!\s*\/)|(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/g;

/**
 * 「这周」「上周」「昨天」和同一句里写的日子对不上：
 * 按他那边的今天算，对不上就把这个词去掉，留具体日子。句子里没写日子的不动。
 */
export function fixRelativeDays(markdown: string, today: string): string {
  const year = Number(today.slice(0, 4));
  const iso = (month: number, day: number) => {
    const same = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return daysBetween(same, today) < -31 ? `${year - 1}${same.slice(4)}` : same;
  };
  return markdown
    .split(/(```plate[^\S\n]*\n[\s\S]*?\n```)/)
    .map((part, index) =>
      index % 2
        ? part
        : part.replace(/[^。！？；\n]+/g, (clause) => {
            const words = clause.match(RELATIVE);
            if (!words) return clause;
            const ago = [...clause.matchAll(DATE_IN_TEXT)].map((match) => daysBetween(iso(Number(match[1] ?? match[3]), Number(match[2] ?? match[4])), today));
            if (!ago.length) return clause;
            // 连着后面的「多」「里」「以来」「的」一起删。
            const fixed = clause.replace(new RegExp(`(${RELATIVE.source})(多)?(以来|之内|以内|当中|内|里|中)?(的)?\\s*`, "g"), (whole, word: string) => (ago.every((n) => relativeRange(word, today).some(([low, high]) => n >= low && n <= high)) ? whole : ""));
            return fixed === clause ? clause : fixed.replace(/^(\s*(?:[-*]|\d+\.)?\s*)(多|里|中|内|的|以来)+\s*/, "$1");
          }),
    )
    .join("");
}

/** 「6时20分」「5,289步」「49.08元」读成一个能比大小的数（时长按分钟）。 */
function amountValue(text: string): number | undefined {
  const clock = /(\d+)\s*(?:小时|时)\s*(?:(\d+)\s*分)?|(\d+)\s*分/.exec(text);
  if (clock) return clock[3] !== undefined ? Number(clock[3]) : Number(clock[1]) * 60 + Number(clock[2] ?? 0);
  const plain = /\d+(?:\.\d+)?/.exec(text.replace(/(\d),(\d{3})/g, "$1$2"));
  return plain ? Number(plain[0]) : undefined;
}


/** 【你自己的数】里「每天：」那几行读成一串串（日子、几号、周几、能比大小的值），三天以上的才要。 */
function ownDays(own: string, today: string): { key: string; day: string; weekend: boolean; value: number }[][] {
  const year = Number(today.slice(0, 4));
  return own
    .split("\n")
    .filter((line) => line.startsWith("每天："))
    .map((line) =>
      line
        .slice(3)
        .split("，")
        .flatMap((entry) => {
          const match = /^(\d{1,2})\/(\d{1,2})\s*\S*\s+(.+)$/.exec(entry.trim());
          const value = match ? amountValue(match[3]!) : undefined;
          if (!match || value === undefined) return [];
          let day = `${year}-${match[1]!.padStart(2, "0")}-${match[2]!.padStart(2, "0")}`;
          if (daysBetween(day, today) < -31) day = `${year - 1}${day.slice(4)}`;
          return [{ key: `${Number(match[1])}/${Number(match[2])}`, day, weekend: weekday(day) >= 5, value }];
        }),
    )
    .filter((days) => days.length >= 3);
}

/**
 * 「最短」「最长」「最低」这类说法按他自己的数核对：
 * 句子里写的日子要是【你自己的数】里这几天、或者那一周里最大（最小）的那天，一个都不是就删掉这句。没写日子的不动。
 */
export function checkSuperlatives(markdown: string, own: string | undefined, today: string): string {
  if (!own) return markdown;
  const series = ownDays(own, today);
  if (!series.length) return markdown;
  const holds = (key: string, most: boolean) =>
    series.some((days) => {
      const it = days.find((entry) => entry.key === key);
      if (!it) return false;
      const monday = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - weekday(day) * 86_400_000).toISOString().slice(0, 10);
      const week = days.filter((entry) => monday(entry.day) === monday(it.day));
      const extreme = (pool: typeof days) => (most ? pool.every((entry) => entry.value <= it.value) : pool.every((entry) => entry.value >= it.value));
      return extreme(days) || extreme(week);
    });
  return keepSentences(markdown, (sentence) => {
    const most = /最(长|多|高|大|晚|久)/.test(sentence);
    const least = /最(短|少|低|小|早|差)/.test(sentence);
    if (!most && !least) return true;
    const keys = [...sentence.matchAll(DATE_IN_TEXT)].map((match) => `${Number(match[1] ?? match[3])}/${Number(match[2] ?? match[4])}`);
    const mine = keys.filter((key) => series.some((days) => days.some((entry) => entry.key === key)));
    if (!mine.length) return true;
    return mine.some((key) => (most && holds(key, true)) || (least && holds(key, false)));
  });
}

const STAGE = /深睡|浅睡|REM|快速眼动|核心睡眠|熟睡/i;
const DURATION = /(\d+(?:\.\d+)?)\s*(小时|时|分钟|分)(?!之)/g;

/**
 * 带着他的睡眠数时，睡眠分期的时长只认他账上的
 * 一句里说到深睡、浅睡、REM，又写了几分钟几小时，这个时长不在【你自己的数】里就整句删。百分比不管。
 * 写成占位的句子（「总时长是几分几秒」）也删。
 */
export function dropStageDurations(markdown: string, own: string | undefined): string {
  return keepSentences(markdown, stageOk(own));
}

/** 一句（一个小标题、一个图标题）过不过得了分期时长这一关：dropStageDurations 和图标题共用。 */
export function stageOk(own: string | undefined): (text: string) => boolean {
  const placeholder = (sentence: string) => /几(小时|时|分|点)几(分|秒)|几分几秒/.test(sentence);
  if (!own || !/睡眠/.test(own)) return (sentence) => !placeholder(sentence);
  const known = own.replace(/(?<!\d)\s+|\s+(?!\d)/g, "");
  return (sentence) =>
    !placeholder(sentence) &&
    (!STAGE.test(sentence) || [...sentence.matchAll(DURATION)].every((match) => (SAME_UNIT[match[2]!] ?? [match[2]!]).some((unit) => new RegExp(`(^|[^\\d.])${match[1]!.replace(".", "\\.")}${unit}`).test(known))));
}

/** 说周末比工作日多（1）还是少（-1）；没说方向是 undefined。 */
function weekendDirection(sentence: string): 1 | -1 | undefined {
  const up = /周末[^。，；]{0,8}(补|长|多|高|久|晚|睡够|更多|更长)|(工作日|平日|上班日)[^。，；]{0,8}(短|少|低|不够|欠)/.test(sentence);
  const down = /周末[^。，；]{0,8}(短|少|低|不够)|(工作日|平日|上班日)[^。，；]{0,8}(长|多|高|睡够)/.test(sentence);
  return up === down ? undefined : up ? 1 : -1;
}

/**
 * 「周末补得回来，工作日容易短」这类规律按他自己的数核对：
 * 周末、工作日谁多谁少，拿【你自己的数】里周末几天和工作日几天的平均比，方向对上、差得出来（3% 以上）才留。
 * 只说某个周几总是怎样（「每到周一就睡得少」），几天的数撑不起来，删。只是建议、没说谁多谁少的不管。
 */
export function checkPatterns(markdown: string, own: string | undefined, today: string): string {
  if (!own) return markdown;
  const series = ownDays(own, today);
  if (!series.length) return markdown;
  const mean = (days: { value: number }[]) => days.reduce((sum, entry) => sum + entry.value, 0) / days.length;
  return keepSentences(markdown, (sentence) => {
    const claim = /周末|工作日|平日|上班日/.test(sentence) ? weekendDirection(sentence) : undefined;
    if (claim === undefined) return !/(每[逢到]|一到|往往|总是|通常|容易|多半)[^。，；]{0,4}周[一二三四五六日天]|周[一二三四五六日天][^。，；]{0,6}(往往|总是|通常|容易|多半)/.test(sentence);
    return series.some((days) => {
      const weekend = days.filter((entry) => entry.weekend);
      const workday = days.filter((entry) => !entry.weekend);
      if (weekend.length < 2 || workday.length < 2) return false;
      const gap = mean(weekend) - mean(workday);
      return Math.abs(gap) >= 0.03 * mean(workday) && Math.sign(gap) === claim;
    });
  });
}

const LEADS = /大头|最多|最大|最高|最贵|最重|最长|主要|大部分|一半|过半|领先|居首|第一|占多数/;
const TRAILS = /最少|最小|最低|最便宜|最轻|最短/;

/**
 * 说哪几块最大、占大头（或最少）的话，要和图上的数对得上：
 * 点名的几块得是数最大（最小）的那几块。没说谁大谁小、没点名的不管。
 */
export function leadersOk(text: string, items: readonly { label: string; n: number }[]): boolean {
  const high = LEADS.test(text), low = TRAILS.test(text);
  if ((!high && !low) || items.length < 2) return true;
  const named = items.filter((item) => item.label.length >= 1 && text.includes(item.label));
  if (!named.length) return true;
  const sorted = [...items].sort((a, b) => b.n - a.n);
  if (high && low) return named.includes(sorted[0]!) && named.includes(sorted.at(-1)!);
  const pool = high ? sorted.slice(0, named.length) : sorted.slice(-named.length);
  return named.every((item) => pool.includes(item));
}

/** 正文里说谁最大、谁占大头的句子（小标题也算），按这篇里画出来的每一条（柱子、占比）核对，对不上的删。 */
export function checkLeaders(markdown: string): string {
  const drawn = plateSourcesOf(markdown).flatMap((raw) => {
    const items = parsePlate(raw)?.series?.items;
    return items && items.length >= 2 ? [items] : [];
  });
  if (!drawn.length) return markdown;
  return keepSentences(markdown, (sentence) => drawn.every((items) => leadersOk(sentence, items)));
}

function plateSourcesOf(markdown: string): string[] {
  return [...markdown.matchAll(/```plate[^\S\n]*\n([\s\S]*?)\n```/g)].map((match) => match[1]!);
}

/**
 * 表情包、搞笑剪辑、营销号的视频不配：看标题里的说法。
 * 封面看不到，标题上的表情包、整活、引流、带货、副业赚钱这类词就够筛掉大半。
 */
export function junkVideo(title: string): boolean {
  return /熊猫头|表情包|沙雕|鬼畜|整活|搞笑|爆笑|笑死|离谱|震惊|绝绝子|yyds|蚌埠住|破防|引流|带货|涨粉|变现|副业|月入|躺赚|赚钱|私信|免费领|领取|加微|vx|wx|关注我|点赞|一键三连|求关注|广告|推广|合集|[\u{1F300}-\u{1FAFF}]{2,}|[!！?？]{2,}/iu.test(title);
}
