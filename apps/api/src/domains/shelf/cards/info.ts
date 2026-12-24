import type { Card } from "../shelf.ts";
import type { FindRef } from "./skill.generated.js";
import type { PlayableMedia } from "../playable/rules.ts";
import { formatLocalISO } from "../../../platform/time.ts";
import { FACE_OBJECTS, guessObject } from "./layout.ts";

/**
 * 一张近期卡上的信息。
 *
 * 卡面以前是一串字（标题、说明、积木里的字），排版不知道哪个字是什么意思：同一个钟点能写三遍，属于一方的价格
 * 摆在中间，该做的事压在最底下。现在先把一件事拆成有类型的信息块（钟点、日子、双方、前后、要做的事……），
 * 每块只有一个意思；排版（arrange.ts）按这张卡的用途决定谁当主角、什么排第几，每块只放一处。
 *
 * 信息块有两个来源，排出来是同一套：
 * - 模型（compose.ts）：读这张卡和取到的图，交回 CardInfo。它只管「这件事里有什么、对他是什么用途」和把字写好。
 * - 代码（infoFromCard）：模型没排、没过检查时，按卡上已有的字段直接拆，保证每张卡都有一个排好的样子。
 */

export const JOBS = ["do", "decide", "know", "track", "keep"] as const;
export type Job = (typeof JOBS)[number];

export const INFO_KINDS = ["study", "move", "rest", "life", "done"] as const;

export interface Side {
  name: string;
  /** 这一方自己的数：比分、价格、时长。跟着这一方画，不摆到中间。 */
  value?: string;
  note?: string;
}

export interface Fact {
  v: string;
  label: string;
}

export interface CardInfo {
  /** 他拿这张卡干什么：do 到点要做一件事；decide 替他挑；know 外面发生的、出了新的；track 他自己的数；keep 记住、留着看。 */
  job: Job;
  /** 生活的哪一块，决定类型色。 */
  kind: string;
  /** 一句话说清这件事（标题）。不复述钟点、金额、比分这些已经有自己位置的东西。 */
  headline?: string;
  /** 顶上一行：出处、哪一轮、和他的关系。不写时间（时间有自己的位置）。 */
  context?: string;
  /** 一句补充：意味着什么、为什么。 */
  note?: string;
  /** 标题里最该被看到的那几个字（标题里原样有的），App 用马克笔划出来。一张卡最多一处。 */
  mark?: string;
  /** 两方：对阵、比分、二选一、出发地和到达地。 */
  sides?: { a: Side; b: Side; mid?: string; status?: string; result?: boolean; pick?: "a" | "b" };
  /** 前后：原来的、现在的、变的是什么。 */
  change?: { what?: string; was: string; now: string };
  /** 一个要读的数：金额、时长、版本号。 */
  number?: { value: string; label?: string };
  /** 用掉、做完的比例，0 到 1。 */
  progress?: number;
  /** 一串数：bars 按时间的柱子，weather 几天的最高温，cells 做成了几格。 */
  series?: { kind: "bars" | "weather"; items: { label: string; n: number; note?: string }[] } | { kind: "cells"; done: number; total: number };
  /** 要出示的码，bar 是条形码。 */
  code?: { text: string; bar?: boolean };
  /** 要去的地方，地图上搜得到的全名加城市。 */
  place?: string;
  /** 几样东西：ordered 是有先后的步骤；image 是这一条配的图（finds 里 name 一样的那张）。 */
  items?: { ordered: boolean; list: { label: string; note?: string; image?: string }[] };
  /** 要他记住的那句。 */
  quote?: string;
  /** 卡角的黏土物件（物件表里的名字）。 */
  object?: string;
  /** 哪天（绝对的：11月4日），星期几。相对的「明天」由 App 现场算。 */
  date?: { day: string; weekday?: string };
  /** 钟点（08:05）。 */
  time?: string;
  facts?: Fact[];
  /** 要他做的那一下。 */
  action?: string;
  /** 已经有了的结果（赢了、到账、签收），盖章。 */
  stamp?: string;
  /** 真的序号（第 2 周），圆章。 */
  ordinal?: { big: string; small: string };
  /** 他自己在做、在练的事，贴胶带。 */
  mine?: boolean;
  source?: string;
}

/**
 * 能取图的真东西有哪几类（resolve.ts 认得的）。page、video 的 q 是查到过的原文网址，画那一页自己的配图、视频的封面；
 * screen 是 App 的界面截图（写卡重写时漏掉了这三种，消息卡一直配不上原文的图）。
 */
export const FIND_TYPES = ["org", "app", "game", "book", "series", "film", "music", "podcast", "person", "place", "dish", "product", "page", "video", "screen", "image"];
/** q 是网址的几类。 */
export const URL_FINDS = ["page", "video"];

/**
 * 卡面原料：写卡时模型直接交的内容，存在卡上（CardBody.face）。标题、说明、日子、钟点在卡的别的字段，
 * 这里只放卡面才用的那几样；排版时和它们合成 CardInfo（infoFromFace），不再另调模型拆一遍。
 */
export type CardFace = Omit<CardInfo, "headline" | "note" | "date" | "time"> & { finds?: FindRef[]; assets?: Record<string, unknown>[]; playable?: Pick<PlayableMedia, "video" | "audio"> };

/** show_card 的 job、kind、face、finds 校验成卡面原料：只留认得的字段，字截短。 */
export function parseFace(args: Record<string, unknown>): CardFace | undefined {
  const raw = isObject(args.face) ? args.face : {};
  const parsed = parseInfo({ ...raw, job: args.job, kind: args.kind, headline: "-" });
  if (!parsed) return undefined;
  const { headline: _headline, ...content } = parsed;
  const finds = parseFinds(args.finds);
  return { ...content, ...(finds.length ? { finds } : {}) };
}

/** 要取图的真东西：认得的类别、有搜索词的才要，最多六样（推荐、比较几样东西时每样一张）。 */
export function parseFinds(value: unknown): FindRef[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    if (!isObject(entry)) return [];
    const { find, q, name } = entry;
    if (typeof find === "string" && URL_FINDS.includes(find) && !(typeof q === "string" && /^https?:\/\/\S+$/.test(q.trim()))) return [];
    return typeof find === "string" && FIND_TYPES.includes(find) && typeof q === "string" && q.trim() ? [{ find, q: q.trim().slice(0, URL_FINDS.includes(find) ? 500 : 80), name: typeof name === "string" && name.trim() ? name.trim().slice(0, 20) : q.trim().slice(0, 20) }] : [];
  }).slice(0, 6);
}

/** 写卡时交的卡面原料加上卡的标题、说明、时间，合成排版要的 CardInfo。老卡没有 face，走 infoFromCard。 */
export function infoFromFace(card: Card, timezone: string): CardInfo | undefined {
  const face = card.face as CardFace | undefined;
  if (!face) return undefined;
  const { finds: _finds, assets: _assets, ...content } = face;
  const when = card.event?.start ?? card.at;
  // 钟点只给到点要做的事和日程：消息、资料上的钟点多半是写卡的时刻，画成大钟就成了一件到点的事（「Claude Code 进桌面端」画成了 12:01）。
  const clock = card.sticker?.kind === "clock" && (face.job === "do" || card.event) ? card.sticker.time : undefined;
  const day = card.sticker?.kind === "calendar" ? dateOf(card.sticker.date, timezone, true) : when ? dateOf(when, timezone, false) : undefined;
  return parseInfo({ ...content, headline: card.title, note: card.detail, time: clock, date: day, object: content.object ?? card.object?.name }, content.kind);
}

/**
 * 截短：太长时在最后一个自然的断处截（「 · 」、逗号、空格），不把词和日子截成半截（「Hamel Husain 博客 · 10」）。
 * 前半截里没有断处才硬截。
 */
export function cut(value: unknown, max: number): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const text = value.trim();
  // 按占的宽量：英文、数字、半角符号算半个字。
  // 只对整句是英文的这么量；中英混排的照字数（字数上限本来就按混排定的）。
  if (text.length <= max || (/^[\x20-\x7e]+$/.test(text) && text.length * 0.5 <= max)) return text;
  const head = text.slice(0, max + 1);
  // 挨着字母数字的空格不算断处：英文名里的（Visit Japan Web），中文里夹英文词时两边那个也不是（「拖长了对 SKY 不利」截成「拖长了对」）。
  const latinAt = (char: string | undefined) => !!char && /[A-Za-z0-9]/.test(char);
  // 断处后面那个字照整句看（截下的这段最后一个是空格时，后面的字不在截下的这段里：「打车 26.08」的空格挨着数）。
  const spaces = [...head.matchAll(/ /g)].map((match) => match.index!).filter((at) => text[at - 1] !== "·" && text[at + 1] !== "·" && !latinAt(text[at - 1]) && !latinAt(text[at + 1]));
  const at = Math.max(...[...head.matchAll(/ [·・] /g)].map((match) => match.index!), ...["，", "、", "。", "；", "！", "？"].map((mark) => head.lastIndexOf(mark)), ...spaces, -1);
  if (at >= max / 2) return text.slice(0, at).trim();
  // 没有断处、只稍长一点（一倍半以内）：整句留着折成两行。硬截会截掉半个意思（「memhub 和 Letta」只剩「memhub」）。
  if (text.length <= max * 1.5) return text;
  // 冒号前是一整句的头（「11 月 2 日发布：Hook 存对话…」），留冒号前面，不留半截后话。
  const colon = Math.max(head.lastIndexOf("："), head.lastIndexOf(": "));
  if (colon >= max / 2) return text.slice(0, colon).trim();
  // 没有断处：不在英文名中间截，往前退到整个英文名的前面（「打开 Visit Japan Web」截不下就只留「打开」）。
  const latin = (char: string | undefined) => !!char && /[A-Za-z0-9]/.test(char);
  let end = max;
  const inName = (at: number) => (latin(text[at - 1]) && latin(text[at])) || (text[at - 1] === " " && latin(text[at - 2]) && latin(text[at])) || (latin(text[at - 1]) && text[at] === " " && latin(text[at + 1]));
  while (end > 0 && inName(end)) end -= 1;
  // 整句就是一个英文名、退到头了：留放得下的前几个整词，不截半个词。
  if (end <= 0) {
    const room = /^[\x20-\x7e]+$/.test(text) ? max * 2 : max;
    const words = text.slice(0, room + 1).lastIndexOf(" ");
    return words > 0 ? text.slice(0, words).trim() : text.slice(0, max).trim();
  }
  // 不在一个数、日子中间截：退到这个数的前面。
  const numeric = (char: string | undefined) => !!char && /[0-9./:%\-]/.test(char);
  while (end > 0 && numeric(text[end - 1]) && numeric(text[end])) end -= 1;
  // 截在连词、顿号、加号后面就是半句（「Claude Code 和」「11/5 +」）：退掉它。
  return text.slice(0, end).trim().replace(/\s*[和与跟及或、的+＋\-–—/：:，,]$/u, "").trim();
}

/**
 * 写卡的模型交回的字里，被截短了的那几处（原文比留下的长）：写卡时打回去让它换个短说法，不靠截（截了的话常是半句）。
 * 只比两边都是字的同一个位置。
 */
export function clippedFields(raw: unknown, kept: unknown, path = "face"): string[] {
  if (typeof raw === "string" && typeof kept === "string") return raw.trim().length > kept.length ? [`${path}「${raw.trim()}」放不下（最多 ${kept.length} 字左右）`] : [];
  if (Array.isArray(raw) && Array.isArray(kept)) return raw.flatMap((entry, index) => (index < kept.length ? clippedFields(entry, kept[index], `${path}[${index}]`) : []));
  if (isObject(raw) && isObject(kept)) return Object.keys(raw).flatMap((key) => (key in kept ? clippedFields(raw[key], kept[key], `${path}.${key}`) : []));
  return [];
}
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function side(value: unknown): Side | undefined {
  if (!isObject(value)) return undefined;
  const name = cut(value.name, 12);
  return name ? { name, ...optional({ value: cut(value.value ?? value.num, 12), note: cut(value.note, 16) }) } : undefined;
}

function optional<T extends Record<string, unknown>>(fields: T): Partial<T> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<T>;
}

function facts(value: unknown): Fact[] | undefined {
  const list = (Array.isArray(value) ? value : []).flatMap((fact) => {
    if (!isObject(fact)) return [];
    const v = cut(fact.v, 14);
    return v ? [{ v, label: cut(fact.label, 10) ?? "" }] : [];
  });
  return list.length ? list.slice(0, 3) : undefined;
}

/** 只留认得的、类型对的字段，字截短。连标题都没有、也没有能当主体的东西就不要。 */
export function parseInfo(value: unknown, fallbackKind?: string): CardInfo | undefined {
  if (!isObject(value)) return undefined;
  const job = (JOBS as readonly string[]).includes(value.job as string) ? (value.job as Job) : "know";
  const kind = (INFO_KINDS as readonly string[]).includes(value.kind as string) ? (value.kind as string) : fallbackKind && (INFO_KINDS as readonly string[]).includes(fallbackKind) ? fallbackKind : "life";
  const sidesRaw = isObject(value.sides) ? value.sides : undefined;
  const a = side(sidesRaw?.a), b = side(sidesRaw?.b);
  const changeRaw = isObject(value.change) ? value.change : undefined;
  const was = cut(changeRaw?.was, 12), now = cut(changeRaw?.now, 12);
  const numberRaw = isObject(value.number) ? value.number : undefined;
  const seriesRaw = isObject(value.series) ? value.series : undefined;
  const codeRaw = isObject(value.code) ? value.code : undefined;
  const itemsRaw = isObject(value.items) ? value.items : undefined;
  const dateRaw = isObject(value.date) ? value.date : undefined;
  const ordinalRaw = isObject(value.ordinal) ? value.ordinal : undefined;
  const list = (Array.isArray(itemsRaw?.list) ? itemsRaw.list : []).flatMap((item) => {
    const label = isObject(item) ? cut(item.label, 12) : undefined;
    return label ? [{ label, ...optional({ note: cut((item as Record<string, unknown>).note, 12), image: cut((item as Record<string, unknown>).image, 20) }) }] : [];
  }).slice(0, 4);
  const info: CardInfo = {
    job,
    kind,
    ...optional({
      headline: cut(value.headline, 24),
      context: cut(value.context, 14),
      note: cut(value.note, 36),
      mark: cut(value.mark, 10),
      sides: a && b ? { a, b, ...optional({ mid: cut(sidesRaw?.mid, 8), status: cut(sidesRaw?.status, 16), result: sidesRaw?.result === true ? true : undefined, pick: sidesRaw?.pick === "a" || sidesRaw?.pick === "b" ? (sidesRaw.pick as "a" | "b") : undefined }) } : undefined,
      change: was && now ? { was, now, ...optional({ what: cut(changeRaw?.what, 6) }) } : undefined,
      number: cut(numberRaw?.value, 14) ? { value: cut(numberRaw?.value, 14)!, ...optional({ label: cut(numberRaw?.label, 10) }) } : undefined,
      progress: num(value.progress) !== undefined ? Math.min(Math.max(num(value.progress)!, 0), 1) : undefined,
      series: parseSeries(seriesRaw),
      code: cut(codeRaw?.text, 24) ? { text: cut(codeRaw?.text, 24)!, ...optional({ bar: codeRaw?.bar === true ? true : undefined }) } : undefined,
      place: cut(value.place, 40),
      items: list.length >= 2 ? { ordered: itemsRaw?.ordered === true, list } : undefined,
      quote: cut(value.quote, 24),
      object: typeof value.object === "string" && FACE_OBJECTS.includes(value.object) ? value.object : undefined,
      date: cut(dateRaw?.day, 8) ? { day: cut(dateRaw?.day, 8)!, ...optional({ weekday: cut(dateRaw?.weekday, 4) }) } : undefined,
      // 钟点只认 08:05 这种写法；「上午」「晚上」不是钟点，写大了没意思。
      time: typeof value.time === "string" && /^\d{1,2}:\d{2}$/.test(value.time.trim()) ? value.time.trim() : undefined,
      facts: facts(value.facts),
      action: cut(value.action, 14),
      stamp: cut(value.stamp, 4),
      ordinal: cut(ordinalRaw?.big, 3) ? { big: cut(ordinalRaw?.big, 3)!, small: cut(ordinalRaw?.small, 4) ?? "" } : undefined,
      mine: value.mine === true ? true : undefined,
      source: cut(value.source, 20),
    }),
  };
  return info.headline || info.quote || info.sides || info.change || info.number || info.code || info.series || info.items || info.place ? info : undefined;
}

function parseSeries(raw: Record<string, unknown> | undefined): CardInfo["series"] {
  if (!raw) return undefined;
  if (raw.kind === "cells") {
    const done = num(raw.done), total = num(raw.total);
    return done !== undefined && total ? { kind: "cells", done: Math.min(done, 14), total: Math.min(Math.max(total, 1), 14) } : undefined;
  }
  const items = (Array.isArray(raw.items) ? raw.items : []).flatMap((item) => (isObject(item) && num(item.n) !== undefined ? [{ label: cut(item.label, 6) ?? "", n: num(item.n)!, ...optional({ note: cut(item.note, 4) }) }] : [])).slice(-12);
  return items.length >= 3 ? { kind: raw.kind === "weather" ? "weather" : "bars", items } : undefined;
}

/**
 * 模型没排、没过检查时的底：按卡上 Sofy 已经写好的字段直接拆成信息块，不编新的字。
 * 卡面模板（layout.t）的空位各有各的意思，这里只认会落到近期卡上的那些；别的照标题和详情排。
 */
export function infoFromCard(card: Card, timezone: string): CardInfo | undefined {
  const slots = (card.layout?.slots ?? {}) as Record<string, unknown>;
  const t = card.layout?.t;
  const str = (key: string, max = 24) => cut(slots[key], max);
  const kind = card.layout?.kind ?? "life";
  const clock = card.sticker?.kind === "clock" ? card.sticker.time : undefined;
  const when = card.event?.start ?? card.at;
  const day = card.sticker?.kind === "calendar" ? dateOf(card.sticker.date, timezone, true) : when ? dateOf(when, timezone, false) : undefined;
  const act = str("act", 14);
  const was = str("was", 12), now = str("now", 12);
  const items = (key: string, label = "label", note = "note") => (Array.isArray(slots[key]) ? (slots[key] as unknown[]) : []).flatMap((item) => (isObject(item) && cut(item[label], 12) ? [{ label: cut(item[label], 12)!, ...optional({ note: cut(item[note], 12) }) }] : [])).slice(0, 4);
  const bars = (Array.isArray(slots.bars) ? (slots.bars as unknown[]) : []).flatMap((item) => (isObject(item) && num(item.n) !== undefined ? [{ label: cut(item.label, 6) ?? "", n: num(item.n)! }] : []));
  const parts = (Array.isArray(slots.parts) ? (slots.parts as unknown[]) : []).flatMap((item) => (isObject(item) && num(item.n) !== undefined ? [{ v: cut(item.v, 12), label: cut(item.label, 8) ?? "", n: num(item.n)! }] : []));
  const lead = num(slots.lead) ?? 0;
  const sum = parts.reduce((total, part) => total + part.n, 0);
  const versus = t === "versus" ? { a: side(slots.a), b: side(slots.b) } : undefined;
  const place = isObject(slots.item) && slots.item.find === "place" ? cut(slots.item.q, 40) : undefined;
  // 到点要做：有要做的那一下，或者明说了几点、哪天（钟、日历贴纸、日程）。卡的 at 不算：消息卡的 at 是写卡那一刻，
  // 照它算会把一条消息当成要去做的事（小米机器人那条点开没有详情、卡面还铺成实心色）。
  const scheduled = !!(clock || card.sticker?.kind === "calendar" || card.event);
  const timed = scheduled || !!card.at;
  const job: Job = act || scheduled ? "do"
    // 一个大数、几份占比的模板多半是外面的一个说法（「七成人听课就好转」「一盘菜蔬菜占一半」），他自己的数在长期里。
    : t === "news" || t === "number" || t === "part" ? "know"
    : timed && (t === undefined || t === "code" || t === "countdown" || t === "poster" || t === "date") ? "do"
    : t === "versus" ? "decide"
    : t === "trend" || t === "streak" || t === "habit" ? "track"
    : t === "verse" || t === "shelf" || t === "grid" || t === "photos" || t === "gallery" || t === "thing" || t === "steps" || t === "flow" ? "keep"
    : "know";
  const info: CardInfo = {
    job,
    kind,
    ...optional({
      headline: cut(t === "news" ? (slots.head ?? card.title) : card.title, 24),
      context: cut(t === "news" ? slots.source : slots.label, 14),
      note: cut(slots.why ?? slots.say ?? slots.note ?? card.detail, 36),
      sides: versus?.a && versus.b ? { a: versus.a, b: versus.b, ...optional({ pick: slots.pick === 0 ? "a" as const : slots.pick === 1 ? "b" as const : undefined }) } : undefined,
      change: was && now ? { was, now } : undefined,
      number: str("value", 14) ? { value: str("value", 14)!, ...optional({ label: str("unit_note", 10) }) } : t === "part" && parts[lead]?.v ? { value: parts[lead]!.v!, label: parts[lead]!.label } : undefined,
      progress: t === "part" && sum > 0 ? Math.round((parts[lead]?.n ?? 0) / sum * 100) / 100 : undefined,
      series: bars.length >= 3 ? { kind: "bars" as const, items: bars.slice(-12).map((bar) => ({ label: bar.label, n: bar.n })) } : t === "streak" && num(slots.n) !== undefined ? { kind: "cells" as const, done: Math.min(num(slots.n)!, 14), total: Math.min(Math.max(num(slots.of) ?? num(slots.n)!, 1), 14) } : undefined,
      code: str("code", 24) ? { text: str("code", 24)!, bar: true } : undefined,
      place,
      items: items("items").length >= 2 && (t === "steps" || t === "rank" || t === "shelf") ? { ordered: t === "steps", list: items("items", t === "shelf" ? "name" : "label", t === "rank" ? "note" : "note") } : items("steps").length >= 2 ? { ordered: true, list: items("steps") } : undefined,
      quote: t === "verse" && Array.isArray(slots.lines) ? cut((slots.lines as unknown[]).filter((line) => typeof line === "string").join("\n"), 24) : undefined,
      object: [card.layout?.object, card.object?.name].find((name): name is string => !!name && FACE_OBJECTS.includes(name)) ?? guessObject(`${card.title} ${card.detail ?? ""}`),
      date: day,
      time: clock ?? str("time", 8),
      facts: facts(slots.facts),
      action: act,
    }),
  };
  return parseInfo(info, kind);
}

/** 「11月4日」「周三」：日历贴纸是他本地的日子（YYYY-MM-DD），at 是时刻要换成他的时区。 */
function dateOf(value: string, timezone: string, localDate: boolean): CardInfo["date"] {
  const local = localDate ? `${value}T12:00:00` : formatLocalISO(new Date(value), timezone);
  const [year, month, dayOfMonth] = local.slice(0, 10).split("-").map(Number);
  if (!year || !month || !dayOfMonth) return undefined;
  const weekday = "日一二三四五六"[new Date(Date.UTC(year, month - 1, dayOfMonth)).getUTCDay()];
  return { day: `${month}月${dayOfMonth}日`, weekday: `周${weekday}` };
}
