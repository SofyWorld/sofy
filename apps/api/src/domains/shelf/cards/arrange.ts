import type { ComposedLayout } from "./compose.ts";
import { cut, type CardInfo, type Job } from "./info.ts";

/**
 * 把一张卡的信息块排成卡面。设计判断全在这里，模型和兜底拆出来的信息走同一条路。
 *
 * 1. 每块信息只放一处：钟点在大字或两方中间，日子在票根，相对时间（明天早上）由 App 在票根或顶上一行现场算，
 *    属于一方的数跟着那一方，已经写出来的数不再进事实行。
 * 2. 一张卡一个占满宽度的主体，按信息的样子挑第一个有的：两方、前后、码、一串数、比例、一排封面、几样东西、
 *    地图、照片、引语、一个大数、物件。
 * 3. 顺序跟着用途（job）走：到点要做的事（do），要做的那一下紧跟主体；替他挑（decide），结论紧跟主体；
 *    他自己的数（track），数最大、意思紧跟图；别的先主体后标题。
 * 4. 纸、大小、贴纸也由信息定：要做的事和自己的走势用实心色，剧和电影用黑卡；有日子贴票根，有结果盖章。
 * 整期再过 balanceEdition（实心色最多两张、不挨着，小方卡成对）。
 */

type Block = ComposedLayout["blocks"][number];
type Sticker = NonNullable<ComposedLayout["stickers"]>[number];

/** 这张卡取到的图：key 是取图时的 find|q，name 是显示名。顺序就是 App 拿到的顺序。 */
export interface ArrangeImage {
  key: string;
  name?: string;
}

export interface ArrangeContext {
  images: ArrangeImage[];
  /** 卡上有时刻（at），App 能现场算出「明天早上」。 */
  timed?: boolean;
}

const LOGO_TYPES = ["org"];
const ICON_TYPES = ["game", "app"];
const COVER_TYPES = ["book", "series", "movie", "film", "album", "music", "podcast"];
const SCREEN_TYPES = ["series", "movie", "film"];
/** 样子本身就是信息的照片，占上半张；消息配图、截图、商品放小图。 */
const PHOTO_TYPES = ["dish", "place", "art", "style", "species", "photo", "image"];
const THUMB_TYPES = ["product", "page", "video", "screen"];
const PORTRAIT_TYPES = ["person"];

/** 不画具体东西的物件（灯泡、清单）：配在卡上说不出意思，不放。物件要画的是这件事里看得见的东西。 */
const ABSTRACT_OBJECTS = ["bulb", "checklist"];

const WIDE_BLOCKS = ["faceoff", "score", "change", "weather", "sky", "images", "steps", "list", "map"];

/**
 * 一行里几样事实之间空一个全角宽（「11月4日　东航 MU5101」），不用点号拼。
 * 模型自己写进字段里的点号，排的时候也换成它（unDot）。
 */
const FACT_GAP = "　";

/** 字里用点号拼起来的几样（「东航 · MU5101」）换成空一个全角宽。 */
export function unDot(value: string): string {
  return value.replace(/\s*[·・]\s*/g, (match, offset: number, whole: string) => (offset === 0 || offset + match.length >= whole.length ? "" : FACT_GAP)).trim();
}

/**
 * 天气的几种样子，和 App 的符号（Palette.swift 的 Sky.symbol，App 按 role 认）。先认雷、雪、雨这种要紧的（「雷阵雨」是雷）。
 * 说法照 App 那份（Sky.words）抄的六种语言常见说法。
 */
export const SKY_SYMBOLS: [string, RegExp][] = [
  ["cloud.bolt.rain.fill", /雷|thunder|storm|tormenta|천둥|뇌우/i],
  ["cloud.snow.fill", /雪|snow|nieve|nevad|눈이/i],
  ["cloud.heavyrain.fill", /雨|rain|shower|drizzle|lluvi|llov|llue|비가|소나기/i],
  ["cloud.fog.fill", /雾|霾|霧|fog|haze|hazy|niebla|안개|미세먼지/i],
  ["wind", /大风|风大|台风|颱風|強風|wind|gust|viento|바람|태풍/i],
  ["cloud.sun.fill", /多云|多雲|晴时多云|partly|曇りのち晴れ|晴れ時々曇り|구름 조금|parcialmente/i],
  ["cloud.fill", /阴|陰|云|雲|曇|cloud|overcast|nublado|흐림|구름/i],
  ["sun.max.fill", /晴|sunny|clear sky|soleado|despejado|맑|快晴/i],
];

/** 一段话里的气温：「23–31°C」「23 到 31 度」写成「23–31°」，一个数写成「23°」（和 App 的 WeatherNow.temperature 同一条）。 */
export function temperatureIn(value: string): string | undefined {
  const range = /(-?\d{1,2})\s*(?:°[CF]?|℃|度)?\s*(?:–|—|-|~|～|到|至|to|a)\s*(-?\d{1,2})\s*(?:°[CF]?|℃|度)/.exec(value);
  if (range) return `${range[1]}–${range[2]}°`;
  const one = /(-?\d{1,2})\s*(?:°[CF]?|℃|度)/.exec(value);
  return one ? `${one[1]}°` : undefined;
}

/**
 * 讲天气的卡（D 线：天气卡画成了城市地图）：标题说明里认得出天气、哪儿写着气温，主体就是一块天空（sky），
 * 不是地图。text 是地名（地点全名的第一截），items 一条：v 气温，label 除了气温以外的那句（降水、风），role 是天气的符号。
 */
export function skyOf(info: CardInfo): Block | undefined {
  const symbol = SKY_SYMBOLS.find(([, words]) => words.test(`${info.headline ?? ""} ${info.note ?? ""}`))?.[0];
  const facts = info.facts ?? [];
  const temperature = temperatureIn([...facts.map((fact) => `${fact.v} ${fact.label}`), info.headline ?? "", info.note ?? ""].join(" "));
  if (!symbol || !temperature) return undefined;
  const other = facts.find((fact) => !temperatureIn(`${fact.v} ${fact.label}`));
  const line = other ? `${other.label}${other.v}` : (info.note ?? "").split(/[，,；;。]/).map((part) => part.trim()).find((part) => part && !temperatureIn(part));
  const place = info.place?.split(/[，,]/)[0]?.trim();
  return block("sky", { ...(place ? { text: place } : {}), items: [{ v: temperature, ...(line ? { label: line } : {}) }], role: symbol });
}

/**
 * 一串字里的数（去掉千分位）：日子整个算一个（11月4日 和 11 月 8 日 不是同一个数），其余两位以上、或者带冒号小数点的。
 * 单个数字太常见，不算。
 */
export function tokens(value: string): string[] {
  const dates: string[] = [];
  const rest = value.replace(/(\d),(\d{3})/g, "$1$2").replace(/(\d{1,2})\s*点(半)?/g, (_, hour: string, half?: string) => `${Number(hour)}:${half ? "30" : "00"}`).replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/g, (_, month: string, day: string) => {
    dates.push(`${Number(month)}/${Number(day)}`);
    return " ";
  });
  return [...dates, ...(rest.match(/\d+(?:[:.]\d+)?/g) ?? []).filter((token) => token.length >= 2 || /[:.]/.test(token))];
}

const typeOf = (image: ArrangeImage) => image.key.split("|")[0] ?? "";
/** 圆章里的名字最多这么宽（汉字算 1，字母数字空格符号算半个）：再长圆章里的字就被截掉。 */
const BADGE_WIDTH = 4;
const badgeWidth = (name: string) => [...name].reduce((sum, char) => sum + (/[\u0000-\u00ff]/.test(char) ? 0.5 : 1), 0);
const block = (type: string, rest: Omit<Block, "type"> = {}): Block => ({ type, ...rest }) as Block;
const text = (type: string, value: string | undefined): Block | undefined => (value ? block(type, { text: value }) : undefined);

export function arrange(info: CardInfo, { images, timed = false }: ArrangeContext): ComposedLayout {
  const used = new Set<number>();
  const take = (types: string[]) => {
    const index = images.findIndex((image, at) => !used.has(at) && types.includes(typeOf(image)));
    if (index < 0) return undefined;
    used.add(index);
    return index;
  };
  const named = (name: string) => {
    const wanted = name.toLowerCase();
    const index = images.findIndex((image, at) => !used.has(at) && ((image.name ?? "").toLowerCase() === wanted || image.key.toLowerCase().endsWith(`|${wanted}`)));
    if (index < 0) return undefined;
    used.add(index);
    return index;
  };

  // 主体：按信息的样子挑第一个有的。number、time 被主体用掉了就不再单写。
  let numberShown = false;
  let timeShown = false;
  const lead: Block[] = [];
  let thumb: number | undefined;
  let hero: number | undefined;
  const showNumber = () => {
    if (info.number) {
      numberShown = true;
      return block("display", { text: info.number.value, face: "numeral" });
    }
    if (info.time) {
      timeShown = true;
      return block("display", { text: info.time, face: "numeral" });
    }
    return undefined;
  };
  if (info.sides) {
    const { a, b, mid, status, result } = info.sides;
    const sideA = { name: a.name, image: named(a.name), ...(a.value ? { num: a.value } : {}) };
    const sideB = { name: b.name, image: named(b.name), ...(b.value ? { num: b.value } : {}) };
    if (result && a.value && b.value) {
      lead.push(block("score", { a: sideA, b: sideB, ...(status ? { text: status } : {}) }));
    } else if (sideA.image === undefined && sideB.image === undefined && (badgeWidth(a.name) > BADGE_WIDTH || badgeWidth(b.name) > BADGE_WIDTH)) {
      // 两边是两样说法、两种状态，不是有标志的两方（「静坐清醒」和「深睡 / REM」）：圆章里放不下，字被截成「深睡 / R…」，
      // 改成并排两栏，名字整个写出来。说两边的那句挪到下面一行。
      lead.push(block("split", { a: sideA, b: sideB }));
      const below = [mid, status].filter(Boolean).join(FACT_GAP);
      if (below) lead.push(block("body", { text: below }));
    } else {
      // 两方中间是大字，只放钟点、比分这种短的数；「五局三胜」这样的字挪到下面那行小字（四个汉字的大字把整页撑出屏幕）。
      const short = mid && /^[\d:：.\-–\s]{1,6}$|^vs$/i.test(mid) ? mid : undefined;
      const middle = short ?? info.time;
      if (!short && info.time) timeShown = true;
      const below = [mid && !short ? mid : undefined, status].filter(Boolean).join(FACT_GAP);
      lead.push(block("faceoff", { a: sideA, b: sideB, mid: middle ?? "vs", ...(below ? { text: below } : {}) }));
    }
  } else if (info.change) {
    thumb = take(THUMB_TYPES);
    lead.push(block("change", { a: { num: info.change.was }, b: { num: info.change.now }, ...(info.change.what ? { text: info.change.what } : {}) }));
  } else if (info.code) {
    lead.push(block("qr", { text: info.code.text, face: info.code.bar ? "bar" : "qr" }));
  } else if (info.series?.kind === "weather") {
    lead.push(block("weather", { items: info.series.items }));
  } else if (skyOf(info)) {
    // 讲天气的卡：一块天空，不画城市地图（地图只留给讲一个地方的卡）。
    lead.push(skyOf(info)!);
  } else if (info.series?.kind === "bars") {
    lead.push(...[showNumber(), block("bars", { items: info.series.items, lead: info.series.items.length - 1 })].filter((entry): entry is Block => !!entry));
  } else if (info.series?.kind === "cells") {
    const covers = coverRow();
    lead.push(...[showNumber(), covers.length >= 2 ? block("images", { list: covers }) : block("cells", { done: info.series.done, total: info.series.total })].filter((entry): entry is Block => !!entry));
  } else if (info.progress !== undefined) {
    lead.push(...[showNumber(), block("meter", { value: info.progress })].filter((entry): entry is Block => !!entry));
  } else if (coverCount() >= 2) {
    lead.push(block("images", { list: coverRow() }));
    if (info.items) lead.push(block("list", { items: info.items.list.map((item) => ({ label: item.label })) }));
  } else if (info.items) {
    // 每一条配的图（按名字对上取到的图），清单就是一排带图的条目。
    const items = info.items.list.slice(0, 3).map((item) => {
      const image = named(item.image ?? item.label);
      return { label: item.label, ...(image !== undefined ? { image } : {}) };
    });
    lead.push(block(info.items.ordered ? "steps" : "list", { items, ...(info.items.ordered ? { lead: 0 } : {}) }));
  } else if (photoCount() >= 2 && !info.quote) {
    // 两张以上的照片：照片本身就是主体，歪着叠成一手牌。
    lead.push(block("images", { list: photoRow(), face: "fan" }));
  } else if (info.place) {
    lead.push(block("map", { text: info.place }));
  } else if (images.some((image) => PHOTO_TYPES.includes(typeOf(image))) && !info.quote) {
    hero = take(PHOTO_TYPES);
  } else if (info.quote) {
    lead.push(block("quote", { text: info.quote }));
  }
  // 封面、头像：在文字左边（剧、歌、播客、人）。
  // 封面、头像在文字左边，只给以字为主的卡；已经有横着铺开的主体（比分板、步骤、天气、地图）再放一张小图，两样都挤。
  if (hero === undefined && thumb === undefined && !lead.some((entry) => WIDE_BLOCKS.includes(entry.type as string))) thumb = take([...COVER_TYPES, ...PORTRAIT_TYPES, ...THUMB_TYPES]);
  // 没有别的主体：一个大数（钟点、金额、版本号）就是主角。
  // 主体里已经有这个数（前后对比的「现在」、柱子上的读数），就不再写一遍大字。
  const leadTokens = new Set(lead.flatMap((entry) => tokens(written(entry).join(" "))));
  const pending = info.number?.value ?? info.time;
  // 一张卡只有一个主体：已经有清单、对阵、天气、地图、码、图这种主体，就不再加一个大字。
  const occupied = lead.some((entry) => [...WIDE_BLOCKS, "qr", "quote"].includes(entry.type as string)) || hero !== undefined;
  const big = !occupied && !numberShown && !timeShown && !(pending && tokens(pending).length && tokens(pending).every((token) => leadTokens.has(token))) ? showNumber() : undefined;

  // 只有一句话、留着记住的卡（keep，没有事实）：那句话就是主体，写成引语。带着事实的是一件东西，不是一句话。
  const sentence = info.job === "keep" && !info.facts && !lead.length && big === undefined && hero === undefined && thumb === undefined && !!info.headline && !info.quote;
  if (sentence) lead.push(block("quote", { text: info.headline }));

  // 格子先定，内容按格子的容量放，放不下的留在点开以后的详情里
  // 格子只看主体的形状，不看给了多少字：
  // - 横卡：主体横着铺开（两方、前后、天气、一排图、几行、地图、照片、左边一张封面），加一句标题、一行字；
  // - 方块卡：主体是一小块（大字、码、柱子、进度条、格子、引语、物件），加一行字；
  // - 简讯：没有主体的，一期里收进一张一行一件的列表（标志或物件、标题、一行字）。
  const decorated = !!(info.stamp || info.date || info.ordinal);
  const object = info.object && !ABSTRACT_OBJECTS.includes(info.object) && !lead.length && hero === undefined && thumb === undefined ? info.object : undefined;
  // 短清单（三条以内、每条八个字以内）是一小块，做方块卡；长的才铺成横卡。
  const wideVisual = lead.some((entry) => WIDE_BLOCKS.includes(entry.type as string) && !shortList(entry)) || hero !== undefined || thumb !== undefined || !!info.sides;
  const format: "wide" | "square" | "brief" = wideVisual ? "wide" : lead.length || big !== undefined || (object && !decorated) ? "square" : "brief";
  // 方块卡放不下票根：日子写进顶上那行小字。
  const dateInHead = format !== "wide" && !!info.date && !info.stamp;

  // 顶上一行：机构标志或 App 图标，然后是什么时候、哪来的（中间空一个全角宽）。有票根就不写时间（日子在票根上）。
  const icon = take(ICON_TYPES);
  const logo = icon === undefined && !info.sides ? take(LOGO_TYPES) : undefined;
  const mark = icon !== undefined ? block("image", { image: icon, role: "icon" }) : logo !== undefined ? block("image", { image: logo, role: "logo" }) : undefined;
  const head: Block[] = [
    mark,
    timed && !info.date ? block("when") : undefined,
    text("eyebrow", [dateInHead ? info.date!.day : undefined, info.context].filter(Boolean).join(FACT_GAP) || undefined),
  ].filter((entry): entry is Block => !!entry);

  // 每个数只写一处：主体、大字、顶上一行、贴纸先占；标题、说明里的数已经写过了就不要这一句（还有别的字说这件事时），
  // 事实行里写过的那条也不要。他自己的数（track）有了顶上一行，标题就是在复述。
  const shown = new Set([...head, ...lead, big].flatMap((entry) => (entry ? tokens(written(entry).join(" ")) : [])));
  for (const token of tokens([info.date?.day, info.stamp, info.ordinal?.big].filter(Boolean).join(" "))) shown.add(token);
  // 到点要做的事，要做的那一下比标题要紧：标题只是在复述它，就不要标题。
  if (info.job === "do") for (const token of tokens(info.action ?? "")) shown.add(token);
  const repeats = (value: string | undefined) => !!value && tokens(value).some((token) => shown.has(token));
  const others = (info.context ? 1 : 0) + (lead.length ? 1 : 0) + (big ? 1 : 0);
  const headlineText = sentence || (info.job === "track" && info.context && format !== "brief") || (repeats(info.headline) && others + (info.note ? 1 : 0) >= 2) ? undefined : info.headline;
  for (const token of tokens(headlineText ?? "")) shown.add(token);
  const noteText = !info.note || info.note === info.headline || (repeats(info.note) && others + (headlineText ? 1 : 0) >= 2) ? undefined : info.note;
  for (const token of tokens(noteText ?? "")) shown.add(token);
  for (const token of tokens(info.source ?? "")) shown.add(token);
  // 事实行里的一条，数已经写过了、或者整句已经在标题说明里，都不要。
  const said = [headlineText, noteText].join(" ").replace(/\s/g, "");
  const facts = (info.facts ?? []).filter((fact) => {
    const own = tokens(`${fact.v} ${fact.label}`);
    if (own.some((token) => shown.has(token))) return false;
    return ![`${fact.label}${fact.v}`, `${fact.v}${fact.label}`].some((phrase) => said.includes(phrase.replace(/\s/g, "")));
  });

  // 按格子挑字：一张卡除了主体只说一两句。要做的事，那一下最要紧；别的卡，标题之外再一句说明。
  const first = info.job === "do" ? (info.action ? "action" : noteText ? "note" : undefined) : noteText ? "note" : info.action ? "action" : undefined;
  let title = headlineText;
  let line: "action" | "note" | undefined = first;
  let factCount = 0;
  if (format === "wide") factCount = line ? 0 : 2;
  if (format === "square") {
    // 方块卡只放一行：引语卡是引语加它说的是哪件事；要做的事是那一下；自己的数是它的意思；别的是标题。
    if (lead.some((entry) => entry.type === "quote")) line = undefined;
    else if (info.job === "do" && info.action) title = undefined;
    else if (info.job === "track" && noteText) title = undefined;
    else line = title ? undefined : line;
  }
  if (format === "brief") {
    title = headlineText ?? noteText;
    line = info.job === "do" && info.action ? "action" : headlineText && noteText ? "note" : undefined;
  }
  // 卡面上的字有上限：标题 16 字、说明 22 字、要做的事 12 字，
  // 超了在自然的断处截，全文在详情里。标题里要划的那几个字（mark）还在截过的标题里才划。
  const shortTitle = cut(title, 16);
  const headline = shortTitle ? block("title", { text: shortTitle, ...(info.mark && shortTitle.includes(info.mark) ? { mark: info.mark } : {}) }) : undefined;
  const note = line === "note" ? text("body", cut(noteText, 22)) : undefined;
  const action = line === "action" ? text("act", cut(info.action, 16)) : undefined;
  const factLine = factCount && facts.length ? block("facts", { items: facts.slice(0, factCount) }) : undefined;
  const quoteLead = lead.some((entry) => entry.type === "quote");

  // 列表、步骤最多三条，只留名字，每条的说明在详情里（卡面上一条一个字号、一个颜色）。
  const trimmed = lead.map((entry) => (entry.type === "steps" || entry.type === "list" ? { ...entry, items: ((entry.items as { label?: string; image?: number }[]) ?? []).slice(0, 3).map((item) => ({ label: item.label, ...(item.image !== undefined ? { image: item.image } : {}) })) } : entry));

  const order: (Block | undefined)[] = format === "brief"
    ? [mark ?? (object ? block("object", { text: object }) : undefined), headline, note, action]
    : ({
      do: [...head, big, headline, ...trimmed, action, factLine, note],
      decide: [...head, ...trimmed, headline, note, factLine, action],
      know: [...head, ...trimmed, big, headline, note, factLine, action],
      track: [...head, big, ...trimmed, note, headline, factLine, action],
      keep: quoteLead ? [...head, ...trimmed, headline, note, factLine, action] : [...head, big, headline, ...trimmed, note, factLine, action],
    } satisfies Record<Job, (Block | undefined)[]>)[info.job];
  // 没有图和图表时，配了物件（画的就是这件事里的东西）就放上；卡角已经有票根、印章、圆章就不再放（一张卡只要一件装饰）。
  if (format !== "brief" && object && !decorated) order.push(block("object", { text: object }));
  const blocks = [
    hero !== undefined ? block("image", { image: hero, role: "hero" }) : undefined,
    thumb !== undefined ? block("image", { image: thumb, role: "thumb" }) : undefined,
    ...order,
  ].filter((entry): entry is Block => !!entry);

  const screen = thumb !== undefined && SCREEN_TYPES.includes(typeOf(images[thumb]!));
  const charted = lead.some((entry) => ["bars", "cells", "images", "meter"].includes(entry.type as string));
  // 实心色给最响的：到点要做、有时间或出了状况的事，和自己的走势。照着做的步骤、记住的话是白纸。
  // 生活（铬黄）不整张铺：大面积的黄显得廉价，黄只在白纸上做点缀。
  const urgent = info.job === "do" && !!(info.date || info.time || info.change || info.code);
  const loud = urgent || (info.job === "track" && charted && !info.stamp) || (info.job === "track" && info.series?.kind === "cells");
  // 方块卡的一个数、一排柱子也可以是实心色（认可的那页里紫色的睡眠卡）。整页几张上色由 balanceEdition 管。
  // 小卡默认上色：方块卡是实心类型色，生活类用黑卡（黄不整张铺）；
  // 引语卡照认可的那页留白纸贴胶带。整页几张上色、怎么错开由 balanceEdition 管。
  const colourSquare = format === "square" && !lead.some((entry) => entry.type === "quote");
  const paper = format === "brief" ? "white" : screen ? "ink" : colourSquare ? (info.kind === "life" ? "ink" : "field") : loud && info.kind !== "life" ? "field" : "white";

  // 黏土物件贴在卡角：卡上没用到真图、物件也没当主体时才贴，真图优先。
  // 两方居中、占满一排（对阵、比分、两栏）的卡不贴：卡角的物件会压住右边那一方。
  const sided = lead.some((entry) => ["faceoff", "score", "split"].includes(entry.type as string));
  const clay = format !== "brief" && !sided && used.size === 0 && info.object && !ABSTRACT_OBJECTS.includes(info.object) && !blocks.some((entry) => entry.type === "object") ? info.object : undefined;
  const { stickers = [] } = format === "brief" ? {} : stickersOf(info, new Set(blocks.flatMap((entry) => tokens(written(entry).join(" ")))), dateInHead);
  const all = clay ? [...stickers, { type: "clay", text: clay } as Sticker] : stickers;
  return {
    size: format,
    kind: info.kind,
    // 用途交给 App 定底色（今天要做的红、外面来的消息蓝、Sofy 自己的观察黑）。
    job: info.job,
    paper,
    blocks: blocks.map(withoutDots),
    ...(all.length ? { stickers: all } : {}),
  };

  function photoCount() {
    return images.filter((image, at) => !used.has(at) && [...PHOTO_TYPES, "product", "person"].includes(typeOf(image))).length;
  }
  function photoRow() {
    const list: number[] = [];
    for (let at = 0; at < images.length && list.length < 3; at++) {
      if (!used.has(at) && [...PHOTO_TYPES, "product", "person"].includes(typeOf(images[at]!))) {
        used.add(at);
        list.push(at);
      }
    }
    return list;
  }
  function coverCount() {
    return images.filter((image, at) => !used.has(at) && COVER_TYPES.includes(typeOf(image))).length;
  }
  function coverRow() {
    const list: number[] = [];
    for (let at = 0; at < images.length && list.length < 3; at++) {
      if (!used.has(at) && COVER_TYPES.includes(typeOf(images[at]!))) {
        used.add(at);
        list.push(at);
      }
    }
    return list;
  }
}

/** 贴纸：日子贴票根（字里没写过这一天时）（App 在票根下面现场写「明天早上」），结果盖章，序号贴圆章，自己在做的贴胶带。卡角只放一张。 */
function stickersOf(info: CardInfo, written: Set<string>, dateInHead = false): { stickers?: Sticker[] } {
  // 字里已经写了这一天（或者写进了顶上那行），票根就是在复述，不贴。票根只给落在某天要去做的事：
  // 一条消息、一份资料落在今天只是写卡那天，贴上就是张张都有的噪音（记忆层那张贴了今天的票根）。
  const dated = info.date && (info.job === "do" || !!info.time) && !dateInHead && !(tokens(info.date.day).length && tokens(info.date.day).every((token) => written.has(token)));
  const corner: Sticker | undefined = info.stamp ? ({ type: "stamp", text: info.stamp } as Sticker)
    : dated && info.date ? ({ type: "ticket", top: info.date.day, ...(info.date.weekday ? { bottom: info.date.weekday } : {}) } as Sticker)
    : info.ordinal ? ({ type: "badge", big: info.ordinal.big, small: info.ordinal.small } as Sticker)
    : undefined;
  const stickers = [corner, info.mine ? ({ type: "tape" } as Sticker) : undefined].filter((entry): entry is Sticker => !!entry);
  return stickers.length ? { stickers } : {};
}

/** 一块上写出来的字。 */
/** 一块里给人看的字去掉点号拼法：text、两方的名字和说明、几条的名字和说明。 */
function withoutDots(entry: Block): Block {
  const clean = (value: unknown) => (typeof value === "string" && /[·・]/.test(value) ? unDot(value) : value);
  const side = (value: unknown) => (value && typeof value === "object" ? { ...(value as Record<string, unknown>), name: clean((value as Record<string, unknown>).name), note: clean((value as Record<string, unknown>).note) } : value);
  const items = Array.isArray(entry.items) ? (entry.items as Record<string, unknown>[]).map((item) => ({ ...item, ...(item.label !== undefined ? { label: clean(item.label) } : {}), ...(item.note !== undefined ? { note: clean(item.note) } : {}) })) : undefined;
  return { ...entry, ...(entry.text !== undefined ? { text: clean(entry.text) } : {}), ...(entry.a ? { a: side(entry.a) } : {}), ...(entry.b ? { b: side(entry.b) } : {}), ...(items ? { items } : {}) } as Block;
}

function written(entry: Block): string[] {
  const out: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === "string") out.push(value);
  };
  if (entry.type !== "object" && entry.type !== "map") add(entry.text);
  add(entry.mid);
  for (const side of [entry.a, entry.b] as (Record<string, unknown> | undefined)[]) if (side) [side.name, side.num, side.note].forEach(add);
  for (const item of (entry.items as Record<string, unknown>[] | undefined) ?? []) [item.label, item.note, item.v].forEach(add);
  return out;
}

/** 一屏大约放几张卡：实心色、特大字在一屏里只出现一次。 */
const SCREEN = 4;

/** 能不能做成小方卡：有一样看得见的小东西（和 arrange 里同一条），主体不是横着铺开的，没有照片、小图，没贴票根。 */
function squarable(layout: ComposedLayout): boolean {
  const compact = layout.blocks.some((entry) => ["display", "qr", "bars", "cells", "meter", "quote", "object"].includes(entry.type as string) || shortList(entry));
  return compact && !layout.stickers?.some((sticker) => sticker.type === "ticket") && !layout.blocks.some((entry) => (WIDE_BLOCKS.includes(entry.type as string) && !shortList(entry)) || (entry.type === "image" && (entry.role === "hero" || entry.role === "thumb")));
}

/** 短清单：三条以内、每条八个字以内，是一小块，放得进方块卡。 */
function shortList(entry: Block): boolean {
  // 卡面上只留前三条，所以只看前三条。条目带图的要横卡，方块卡放不下图和字。
  const items = ((entry.items as { label?: string; image?: number }[]) ?? []).slice(0, 3);
  return (entry.type === "steps" || entry.type === "list") && items.every((item) => (item.label ?? "").length <= 8 && item.image === undefined);
}

/** 一张清单卡收成简讯：标志、标题，下面一行是要做的那一下，没有就是清单的头一条。 */
function toBrief(layout: ComposedLayout): ComposedLayout {
  const mark = layout.blocks.find((entry) => entry.type === "image" && (entry.role === "logo" || entry.role === "icon"));
  const title = layout.blocks.find((entry) => entry.type === "title") ?? layout.blocks.find((entry) => entry.type === "eyebrow");
  const list = layout.blocks.find((entry) => entry.type === "steps" || entry.type === "list");
  const first = (list?.items as { label?: string }[] | undefined)?.[0]?.label;
  const line = layout.blocks.find((entry) => entry.type === "act") ?? (first ? block("body", { text: first }) : undefined);
  const { stack: _stack, lead: _lead, stickers: _stickers, ...rest } = layout;
  return { ...rest, size: "brief", paper: "white", blocks: [mark, title ? block("title", { text: title.text as string }) : undefined, line].filter((entry): entry is Block => !!entry) };
}

/** 主体是哪一种东西（叠一摞时看）：对阵和比分都是比赛，几行和步骤都是清单，大字柱子进度都是一个数。 */
function familyOf(layout: ComposedLayout): string | undefined {
  const families: Record<string, string> = { faceoff: "match", score: "match", weather: "weather", sky: "weather", steps: "list", list: "list", bars: "number", cells: "number", meter: "number", display: "number", map: "place", images: "media", change: "change", qr: "code", quote: "quote" };
  if (layout.blocks.some((entry) => entry.type === "image" && (entry.role === "hero" || entry.role === "thumb"))) return "media";
  for (const entry of layout.blocks) if (families[entry.type as string]) return families[entry.type as string];
  return undefined;
}

/** 一张卡的结构：主体和字从上到下是哪几块（顶上一行、图不算）。 */
function shape(layout: ComposedLayout): string {
  return layout.blocks.filter((entry) => !["image", "when", "eyebrow", "source"].includes(entry.type as string)).map((entry) => entry.type).join(" ");
}

/**
 * 整期一起看。一张张排的时候各自按自己想，
 * 这一道按整页想，排出来一期是四样东西：
 * - 主角：头一张（对他最要紧的那件），实心色（生活类用黑卡），只有它的大字用最大一档（lead）；是简讯也撑成一张横卡。
 * - 卡：横卡一张一行，方块卡两张并排（和后面最近的一张配对）；落单的先找后面能做方的，配不上撑成横卡。实心色一屏（约 4 张）最多一次。
 * - 一摞：同一类（类型色）的横卡两张以上叠成一摞横着翻（stack），摆在头一张的位置，不再一张压一张往下排。
 * - 简讯：没有主体的（size brief），收进一张一行一件的列表，放在这一期最后。
 * 配对、一屏几张都按 App 摆出来的顺序算（简讯不在里面，一摞算一张）。
 */
export function balanceEdition(layouts: (ComposedLayout | undefined)[]): (ComposedLayout | undefined)[] {
  const out = layouts.map((layout, index): ComposedLayout | undefined => {
    if (!layout) return layout;
    const { lead: _lead, stack: _stack, ...rest } = layout;
    if (index !== 0) return rest;
    const paper = rest.paper === "ink" ? "ink" : rest.kind === "life" ? "ink" : "field";
    return { ...rest, paper, size: "wide", lead: true };
  });
  // 同一类的横卡两张以上叠成一摞（主角不进）。同一类是类型色一样、主体也是同一种东西（比赛和比赛、几行和几行）：
  // 只看类型色会把出行、电竞、NBA 叠成一摞。一摞最多四张。
  const byFamily = new Map<string, number[]>();
  out.forEach((layout, index) => {
    const family = layout && index > 0 && layout.size === "wide" ? familyOf(layout) : undefined;
    if (family) byFamily.set(`${layout!.kind}:${family}`, [...(byFamily.get(`${layout!.kind}:${family}`) ?? []), index]);
  });
  for (const [stack, members] of byFamily) if (members.length >= 2) for (const index of members.slice(0, 4)) out[index] = { ...out[index]!, stack };
  // App 摆出来的顺序：简讯拿走，一摞只算头一张。
  const visible = () => {
    const seenStacks = new Set<string>();
    return out.flatMap((layout, index) => {
      if (!layout || layout.size === "brief") return [];
      if (typeof layout.stack === "string") {
        if (seenStacks.has(layout.stack)) return [];
        seenStacks.add(layout.stack);
      }
      return [index];
    });
  };
  let shown = visible();
  // 同一天的票根一期只贴一次（出行那张和天气那张都是 11月8日）：前面那张已经写了这一天，后面的拿掉。
  const ticketDays = new Set<string>();
  shown.forEach((index) => {
    const layout = out[index]!;
    const ticket = layout.stickers?.find((sticker) => sticker.type === "ticket");
    if (!ticket || typeof ticket.top !== "string") return;
    if (!ticketDays.has(ticket.top)) {
      ticketDays.add(ticket.top);
      return;
    }
    const stickers = layout.stickers!.filter((sticker) => sticker !== ticket);
    out[index] = { ...layout, ...(stickers.length ? { stickers } : { stickers: undefined }) };
    if (!stickers.length) delete out[index]!.stickers;
  });
  // 清单（几行、几步）是最弱的主体，还是字：一屏最多一张，多的收成简讯。
  let lastList = -SCREEN;
  shown.forEach((index, at) => {
    const layout = out[index]!;
    const pictured = layout.blocks.some((entry) => (entry.type === "image" && entry.role !== "logo" && entry.role !== "icon") || ((entry.items as { image?: number }[] | undefined) ?? []).some((item) => item.image !== undefined));
    if (at === 0 || layout.stack || familyOf(layout) !== "list" || pictured) return;
    if (at - lastList < SCREEN) out[index] = toBrief(layout);
    else lastList = at;
  });
  shown = visible();
  // 挨着两张结构一样，后一张能做方的就做方的，换个样子。
  for (let at = 1; at < shown.length; at++) {
    const previous = out[shown[at - 1]!]!, current = out[shown[at]!]!;
    if (previous.size === "wide" && current.size === "wide" && !current.stack && shape(previous) === shape(current) && squarable(current)) out[shown[at]!] = { ...current, size: "square" };
  }
  // 方块卡两张并排（App 把一张方块卡和它后面最近的一张配成一对，摆在前一张的位置）：单数的话，最后那张先找后面能做方的
  // 配一对，配不上撑成横卡。
  // 落单的那张：先找后面、再找前面能做方的配一对；都没有的话，只有清单或字的收成简讯（撑成横卡又大又空，
  // 它的字已经按方块卡剪过了），有大字、图表、码的才撑成横卡。
  const squares = shown.filter((index) => out[index]?.size === "square");
  if (squares.length % 2 === 1) {
    const last = squares.at(-1)!;
    const fits = (index: number) => !out[index]!.stack && out[index]!.size === "wide" && squarable(out[index]!) && out[index]!.paper !== "ink" && !out[index]!.lead;
    const partner = shown.find((index) => index > last && fits(index)) ?? [...shown].reverse().find((index) => index < last && fits(index));
    const strong = out[last]!.blocks.some((entry) => ["display", "qr", "bars", "cells", "meter", "quote"].includes(entry.type as string));
    if (partner !== undefined) out[partner] = { ...out[partner]!, size: "square" };
    else out[last] = strong ? { ...out[last]!, size: "wide" } : toBrief(out[last]!);
  }
  // 颜色按 App 摆出来的行算（方块卡两张一行）：每行最多一张深色（实心色、黑卡），四行里最多三张；
  // 和上一张深色不同色
  // 生活类的黄不整张铺，上不了色就白纸。
  shown = visible();
  // 和 App 的 EditionCollage.units 一样：方块卡占一行、留一个空位，后面最近的一张方块卡（中间隔着横卡也算）坐进这个空位。
  const rows: number[] = [];
  let row = -1;
  let openRow: number | undefined;
  for (const index of shown) {
    if (out[index]!.size === "square" && openRow !== undefined) {
      rows.push(openRow);
      openRow = undefined;
      continue;
    }
    row += 1;
    rows.push(row);
    if (out[index]!.size === "square") openRow = row;
  }
  const solid: number[] = [];
  shown.forEach((index, at) => {
    const layout = out[index]!;
    if (layout.paper !== "field" && layout.paper !== "ink") return;
    const recent = solid.filter((other) => rows[at]! - rows[other]! < 4);
    const previous = solid.at(-1);
    const sameRow = solid.some((other) => rows[other] === rows[at]);
    const sameColour = previous !== undefined && out[shown[previous]!]!.kind === layout.kind && out[shown[previous]!]!.paper === layout.paper;
    if (at > 0 && (recent.length >= 3 || sameRow || sameColour)) out[index] = { ...layout, paper: "white" };
    else solid.push(at);
  });
  // 马克笔是例外不是装饰：一期最多两处，隔四张以上，其余的去掉。
  // 一摞里后面那几张、简讯行都不划。
  const keepMark = new Set<number>();
  let lastMark = -SCREEN;
  shown.forEach((index, at) => {
    if (keepMark.size >= 2 || !out[index]!.blocks.some((entry) => entry.type === "title" && typeof entry.mark === "string") || at - lastMark < 4) return;
    keepMark.add(index);
    lastMark = at;
  });
  out.forEach((layout, index) => {
    if (!layout || keepMark.has(index) || !layout.blocks.some((entry) => typeof entry.mark === "string")) return;
    out[index] = { ...layout, blocks: layout.blocks.map((entry) => {
      const { mark: _mark, ...rest } = entry;
      return rest as Block;
    }) };
  });
  return out;
}

/**
 * 排好的卡面过一遍信息检查（评测和测试用）：同一个数写了两处、没有主体、该做的事压在底下、块太多。
 * 返回问题列表，空就是过了。
 */
export function lintLayout(layout: ComposedLayout, info?: CardInfo): string[] {
  const problems: string[] = [];
  const seen = new Map<string, number>();
  layout.blocks.forEach((entry, index) => {
    if (entry.type === "bars" || entry.type === "weather" || entry.type === "when") return;
    for (const token of new Set(tokens(written(entry).join(" ")))) {
      const first = seen.get(token);
      if (first !== undefined && first !== index) problems.push(`「${token}」写了两处`);
      else seen.set(token, index);
    }
  });
  for (const sticker of layout.stickers ?? []) {
    for (const token of tokens(`${sticker.top ?? ""} ${sticker.bottom ?? ""} ${sticker.text ?? ""}`)) {
      if (seen.has(token)) problems.push(`「${token}」卡上和贴纸上都写了`);
    }
  }
  // 只有一句标题（加一行小字、一句说明）的卡，标题就是主体：一张排字的卡。
  const typographic = layout.blocks.some((entry) => entry.type === "title") && layout.blocks.every((entry) => ["title", "eyebrow", "when", "body", "source", "act", "facts", "image"].includes(entry.type as string));
  const visual = typographic || layout.blocks.some((entry) => ["faceoff", "score", "change", "qr", "weather", "sky", "bars", "cells", "meter", "images", "steps", "list", "map", "quote", "display", "object"].includes(entry.type as string) || (entry.type === "image" && (entry.role === "hero" || entry.role === "thumb")));
  if (!visual) problems.push("没有主体");
  if (info?.job === "do") {
    const at = layout.blocks.findIndex((entry) => entry.type === "act");
    const text = layout.blocks.filter((entry) => !["image", "when", "eyebrow"].includes(entry.type as string));
    if (at >= 0 && text.indexOf(layout.blocks[at]!) > 3) problems.push("要做的事压在底下");
  }
  if (layout.blocks.length > 7) problems.push("块太多");
  return problems;
}
