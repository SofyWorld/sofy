import { parseComposed, type ComposedLayout } from "./compose.ts";
import { cut, FIND_TYPES, parseFinds } from "./info.ts";
import { resolveFinds, type Asset } from "./resolve.ts";

/**
 * 详情里的一块图。
 *
 * 卡面和点开以后是同一套原子：卡面是这件事的一张图，详情是一篇话中间插几张图，每张图都是一张小卡面，
 * 用和卡面一样的积木（两方、前后、一串数、几样东西、地图、照片）、同一个渲染器画，白纸、没有贴纸。
 * 模型写报告时在正文里插 ```plate 段，写这一块的信息；这里校验、取图，排成 ComposedLayout，和卡面走同一个 parseComposed。
 * 和卡面的 arrange 不同：一块图只画一个主体，不挑格子、不截条目（详情里条目要全）。
 */

export interface Plate {
  title?: string;
  note?: string;
  sides?: { a: PlateSide; b: PlateSide; mid?: string; result?: boolean };
  /** goal：now 是还没到的目标、预计（画成「现在 → 目标」，现在的数不划掉）。 */
  change?: { what?: string; was: string; now: string; goal?: boolean };
  number?: { value: string; label?: string };
  series?: { kind: "bars" | "weather" | "share"; items: { label: string; n: number }[]; unit?: string };
  items?: { ordered: boolean; list: { label: string; note?: string; image?: string }[] };
  facts?: { v: string; label: string }[];
  quote?: { text: string; who?: string };
  place?: string;
  finds?: ReturnType<typeof parseFinds>;
  /** 出处编号：插那一篇原文自己的配图（视频就是视频的封面，能点开看）。 */
  photo?: number[];
  /** 写之前先配好的图（报告的【配图】），按名字。 */
  pics?: string[];
  /** 一档播客的某一集：在它的订阅源里按标题找这一集的音频，App 里直接听。 */
  episode?: string;
  source?: string;
}

/** 是一段视频的网址：配封面、点了去看。 */
export const VIDEO_URL = /^https?:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be|bilibili\.com|b23\.tv|v\.qq\.com|ixigua\.com|douyin\.com|vimeo\.com)\//i;

interface PlateSide {
  name: string;
  value?: string;
}

/**
 * 详情里能配的真东西：都是有自己样子的。
 * 图库里按描述搜的示意图（image）和界面截图（screen）不要：一篇报告讲的多半是接口、版本、策略这类没有样子的事，
 * 按几个英文词去图库里碰，碰出来的是和这件事毫无关系的照片。原文配图、视频按出处编号插（photo），不在这里。
 */
export const PLATE_FINDS = FIND_TYPES.filter((find) => find !== "image" && find !== "screen" && find !== "page" && find !== "video");

/** 详情里一条的说明放得下一句完整的话（卡面上 12 字，这里折行读）。 */
const NOTE_CHARS = 40;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

/** 图里的字不带出处编号（[8]、[2,5]）：出处在正文里标，图上是给眼睛看的。 */
const uncite = (value: unknown) => (typeof value === "string" ? value.replace(/\s*\[\d+(?:\s*[,，、]\s*\d+)*\]/g, "").trim() : value);

function side(value: unknown): PlateSide | undefined {
  if (!isObject(value)) return undefined;
  const name = cut(value.name, 12);
  if (!name) return undefined;
  const own = cut(value.value ?? value.num, 12);
  return own ? { name, value: own } : { name };
}

/**
 * 模型有时写成「type 加平铺的字段」（{"type":"photo","source":2}、{"type":"change","what":…,"was":…}），
 * 四块里三块是这样：认出 type，把字段收进主体的名字底下，和正规写法走同一条路。
 */
function normalize(value: Record<string, unknown>): Record<string, unknown> {
  // 没写 type、少了一层的：{"ordered":true,"list":[…]} 是几样东西，{"kind":"bars","items":[…]} 是一串数。
  if (value.type === undefined && Array.isArray(value.list) && value.items === undefined) return { ...value, items: { ordered: value.ordered, list: value.list } };
  if (value.type === undefined && (value.kind === "bars" || value.kind === "weather" || value.kind === "share") && Array.isArray(value.items)) return { ...value, series: { kind: value.kind, items: value.items, unit: value.unit }, items: undefined };
  const kind = value.type;
  if (typeof kind !== "string" || kind in value) return value;
  const pick = (...keys: string[]) => Object.fromEntries(keys.filter((key) => value[key] !== undefined).map((key) => [key, value[key]]));
  switch (kind) {
    case "photo":
      return { ...value, photo: value.source ?? value.n ?? value.photos ?? value.sources };
    case "pics":
    case "pic":
      return { ...value, pics: value.names ?? value.name ?? value.pic };
    case "place":
      return { ...value, place: [value.name ?? value.text, value.city].filter((part) => typeof part === "string" && part).join(" ") };
    case "quote":
      return { ...value, quote: pick("text", "who") };
    case "change":
      return { ...value, change: pick("what", "was", "now", "goal") };
    case "sides":
      return { ...value, sides: pick("a", "b", "mid", "result") };
    case "items":
      return { ...value, items: { ordered: value.ordered, list: value.list } };
    case "series":
      return { ...value, series: { kind: value.kind ?? value.style, items: value.items, unit: value.unit } };
    case "number":
      return { ...value, number: pick("value", "label") };
    default:
      return value;
  }
}

/** 模型写的一块图：只留认得的字段，字截短。一个主体都没有就不要。 */
export function parsePlate(raw: string): Plate | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw, (_key, value: unknown) => uncite(value));
  } catch {
    return undefined;
  }
  if (!isObject(parsed)) return undefined;
  const value = normalize(parsed);
  const plate: Plate = {};
  const title = cut(value.title, 24);
  if (title) plate.title = title;
  const note = cut(value.note, 60);
  if (note) plate.note = note;
  const source = cut(value.source, 20);
  if (source) plate.source = source;

  if (isObject(value.sides)) {
    const a = side(value.sides.a), b = side(value.sides.b);
    if (a && b) plate.sides = { a, b, ...(cut(value.sides.mid, 6) ? { mid: cut(value.sides.mid, 6) } : {}), ...(value.sides.result === true ? { result: true } : {}) };
  }
  if (isObject(value.change)) {
    const was = cut(value.change.was, 12), now = cut(value.change.now, 12);
    if (was && now) plate.change = { was, now, ...(cut(value.change.what, 6) ? { what: cut(value.change.what, 6) } : {}), ...(value.change.goal === true ? { goal: true } : {}) };
  }
  if (isObject(value.number) && cut(value.number.value, 14)) plate.number = { value: cut(value.number.value, 14)!, ...(cut(value.number.label, 12) ? { label: cut(value.number.label, 12) } : {}) };
  if (isObject(value.series)) {
    const items = (Array.isArray(value.series.items) ? value.series.items : []).flatMap((item) => (isObject(item) && num(item.n) !== undefined ? [{ label: cut(item.label, 6) ?? "", n: num(item.n)! }] : [])).slice(-12);
    // 一串数得真有起伏才画（混元那张：一排 1 和 2 的柱子，什么也没比）：至少三个不同的数。
    // 也得是同一个单位的量（clone 次数、年化收入、年底目标画成一排柱子；几家的发布日 2、5、31 号当成数画）：
    // 柱子要写单位，日期不是量。没写单位的不画。
    const unit = cut(value.series.unit, 8);
    const quantity = !!unit && !/^(日|号|月|年|月份|日期|时间)$/.test(unit) && !/[、和与]|次\/|\/次/.test(unit);
    // 几块合起来是一个整体（花销的几样、睡眠的几段、占比）：画成一条 100% 的横条，不画柱子。
    // 模型说了 share，或者单位是百分比、几个数加起来差不多 100。两块就够。
    const share = items.length >= 2 && items.every((item) => item.n >= 0) && (value.series.kind === "share" || (!!unit && /^(%|％|占比|比例|百分比)$/.test(unit) && Math.abs(items.reduce((sum, item) => sum + item.n, 0) - 100) <= 5));
    if (share) plate.series = { kind: "share", items, ...(unit ? { unit } : {}) };
    else if (items.length >= 3 && new Set(items.map((item) => item.n)).size >= 3 && (quantity || value.series.kind === "weather")) plate.series = { kind: value.series.kind === "weather" ? "weather" : "bars", items, ...(unit ? { unit } : {}) };
  }
  // 模型有时把 items 直接写成一串（少了 ordered、list 那一层），照样认。
  const itemsRaw = Array.isArray(value.items) ? { list: value.items } : isObject(value.items) ? value.items : undefined;
  if (itemsRaw) {
    const list = (Array.isArray(itemsRaw.list) ? itemsRaw.list : []).flatMap((item) => {
      if (typeof item === "string") return cut(item, 24) ? [{ label: cut(item, 24)! }] : [];
      if (!isObject(item)) return [];
      const label = cut(item.label ?? item.name ?? item.text, 40);
      if (!label) return [];
      const note = cut(item.note ?? item.detail, NOTE_CHARS), image = cut(item.image, 60);
      return [{ label, ...(note ? { note } : {}), ...(image ? { image } : {}) }];
    }).slice(0, 12);
    if (list.length >= 2) plate.items = { ordered: itemsRaw.ordered === true, list };
  }
  if (Array.isArray(value.facts)) {
    const facts = value.facts.flatMap((fact) => (isObject(fact) && cut(fact.v ?? fact.value, 14) ? [{ v: cut(fact.v ?? fact.value, 14)!, label: cut(fact.label, 16) ?? "" }] : [])).slice(0, 8);
    if (facts.length) plate.facts = facts;
  }
  // 原话也可能只写了一句字。
  const quoteRaw = typeof value.quote === "string" ? { text: value.quote } : isObject(value.quote) ? value.quote : undefined;
  if (quoteRaw && cut(quoteRaw.text, 60)) plate.quote = { text: cut(quoteRaw.text, 60)!, ...(cut(quoteRaw.who, 12) ? { who: cut(quoteRaw.who, 12) } : {}) };
  const place = cut(value.place, 40);
  if (place) plate.place = place;
  const finds = parseFinds(value.finds).filter((find) => PLATE_FINDS.includes(find.find));
  if (finds.length) plate.finds = finds;
  const photo = (Array.isArray(value.photo) ? value.photo : [value.photo]).filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0).slice(0, 3);
  if (photo.length) plate.photo = photo;
  const pics = (Array.isArray(value.pics) ? value.pics : [value.pics]).flatMap((name) => (cut(name, 20) ? [cut(name, 20)!] : [])).slice(0, 4);
  if (pics.length) plate.pics = pics;
  const episode = cut(value.episode, 60);
  if (episode) plate.episode = episode;

  const bodies = [plate.sides, plate.change, plate.number, plate.series, plate.items, plate.facts, plate.quote, plate.place, plate.finds, plate.photo, plate.pics];
  return bodies.some((body) => body !== undefined) ? plate : undefined;
}

/** 像日子的名字：带年、月、日、季度、上下半年，或者 2026-03、10/30、11/1–3 这样的写法（一段日子也算）。 */
const DATE_LABEL = /^(\d{1,2}[/-]\d{1,2}(\s*[–—~-]\s*\d{1,2}(\/\d{1,2})?)?|\d{4}([-./年]\d{1,2})?([-./月]\d{1,2})?[日号]?|(\d{4}\s*年\s*)?\d{1,2}\s*月(\s*\d{1,2}\s*[日号])?([上中下]旬)?|(\d{4}\s*(年\s*)?)?(年[初中底末]|[上下]半年|Q[1-4]|第?[一二三四1-4]季度?)|\d{4}\s*年|\d{1,2}\s*[日号]|今天|昨天|明天|上周|本周|下周)$/;

/** 样子本身就是信息的照片（菜、地方、人），叠成一手牌；封面、商品排成一排。和卡面 arrange 的分法一样。 */
const PHOTO_TYPES = new Set(["dish", "place", "person", "species", "art", "page", "image"]);

/** 一块图排成卡面：标题（这块图的结论）、一个主体、一句补充、出处。取到的图按 App 拿到的顺序放进 assets。 */
export function plateLayout(plate: Plate, kind: string, assets: Asset[], audio?: { url: string; title: string }): ComposedLayout | undefined {
  const index = (name: string | undefined) => {
    if (!name) return undefined;
    const wanted = name.toLowerCase();
    const at = assets.findIndex((asset) => asset.name.toLowerCase() === wanted || asset.key.toLowerCase().endsWith(`|${wanted}`));
    return at < 0 ? undefined : at;
  };
  const withImage = (fields: Record<string, unknown>, name: string | undefined) => {
    const image = index(name);
    return image === undefined ? fields : { ...fields, image };
  };

  // 原文的配图（page）、讲到的那个地方的照片（place）、视频（video）：没有别的主体时它们就是主体；
  // 有别的主体时，第一张照片铺在这块图的顶上。已经配给某一条、某一方的图不算。
  const named = new Set([...(plate.items?.list ?? []).map((item) => (item.image ?? item.label).toLowerCase()), ...(plate.sides ? [plate.sides.a.name, plate.sides.b.name].map((name) => name.toLowerCase()) : [])]);
  const photos = assets.map((asset, at) => ({ asset, at })).filter(({ asset }) => (asset.type === "page" || asset.type === "place" || asset.type === "image") && !named.has(asset.name.toLowerCase()));
  const videos = assets.map((asset, at) => ({ asset, at })).filter(({ asset }) => asset.type === "video");
  const main: Record<string, unknown>[] = [];
  if (plate.sides) {
    const { a, b, mid, result } = plate.sides;
    const sideA = withImage({ name: a.name, ...(a.value ? { num: a.value } : {}) }, a.name);
    const sideB = withImage({ name: b.name, ...(b.value ? { num: b.value } : {}) }, b.name);
    main.push(result && a.value && b.value ? { type: "score", a: sideA, b: sideB } : { type: "faceoff", a: sideA, b: sideB, mid: mid ?? "vs" });
  } else if (plate.change) {
    main.push({ type: "change", a: { num: plate.change.was }, b: { num: plate.change.now }, ...(plate.change.what ? { text: plate.change.what } : {}), ...(plate.change.goal ? { face: "goal" } : {}) });
  } else if (plate.series) {
    if (plate.number) main.push({ type: "display", text: plate.number.value, face: "numeral" });
    main.push(plate.series.kind === "weather" ? { type: "weather", items: plate.series.items } : seriesBlock(plate.series, plate.title));
  } else if (plate.items) {
    const items = plate.items.list.map((item) => withImage({ label: item.label, ...(item.note ? { note: item.note } : {}) }, item.image ?? item.label));
    // 有先后、每条的名字都是日子（2026-03、7 月 16 日、2026 年中、Q3）：是一条时间线，左边写日子，不写 1 2 3。
    const timeline = plate.items.ordered && plate.items.list.every((item) => DATE_LABEL.test(item.label));
    main.push({ type: plate.items.ordered ? "steps" : "list", items, ...(timeline ? { face: "time" } : {}) });
  } else if (plate.facts) {
    // 几个关键数排成一格一个：数大、说的是什么在下面（卡面上的事实行是一行小字，详情里数自己说话）。只有一个就是一个大数。
    main.push(plate.facts.length === 1 ? { type: "display", text: plate.facts[0]!.v, face: "numeral" } : { type: "figures", items: plate.facts });
    if (plate.facts.length === 1 && plate.facts[0]!.label) main.push({ type: "body", text: plate.facts[0]!.label });
  } else if (plate.quote) {
    main.push({ type: "quote", text: plate.quote.text });
  } else if (plate.place) {
    main.push({ type: "map", text: plate.place });
  } else if (plate.number) {
    main.push({ type: "display", text: plate.number.value, face: "numeral" });
  } else if (audio || assets.some((asset) => asset.type === "podcast" && asset.link)) {
    // 一档播客：找到了那一集就在 App 里直接听这一集；没有就点了去播客 App 里听这一档。
    const at = assets.findIndex((asset) => asset.type === "podcast");
    const podcast = assets[at];
    main.push({ type: "media", face: "audio", url: audio?.url ?? podcast?.link, ...(at >= 0 ? { image: at } : {}), text: audio?.title ?? podcast?.name });
  } else if (videos.length) {
    // 一段视频：封面加一个播放的记号，点了去看（App 在应用内打开）。
    const { asset, at } = videos[0]!;
    // B 站的封面服务器取不到（412），没有封面时带上 BV 号，App 在手机上按它取封面（和卡面的视频一样）。
    const url = asset.key.slice("video|".length);
    const bvid = /\b(BV[0-9A-Za-z]{10})\b/.exec(url)?.[1];
    main.push({ type: "media", ...(asset.src ? { image: at } : {}), face: "video", url, ...(bvid ? { bvid } : {}), ...(asset.name && !/^s\d+$/.test(asset.name) ? { text: asset.name } : {}) });
  } else if (photos.length === 1) {
    main.push({ type: "image", image: photos[0]!.at, role: "hero" });
  } else if (assets.length === 1 && (assets[0]!.kind === "photo" || assets[0]!.kind === "avatar")) {
    // 只有一张照片（一个人、一台机器、一个场面）：铺满顶上，不缩成一张竖的封面。
    main.push({ type: "image", image: 0, role: "hero" });
  } else if (assets.length) {
    const list = assets.slice(0, 4).map((_, at) => at);
    const photos = assets.slice(0, 4).every((asset) => PHOTO_TYPES.has(asset.type));
    main.push({ type: "images", list, ...(photos ? { face: "fan" } : {}) });
  }
  if (!main.length) return undefined;

  // 有别的主体时，原文的头一张照片铺在顶上（卡面的 hero，和近期照片卡一个样子）。
  if (photos.length && !main.some((entry) => entry.type === "image" || entry.type === "images" || entry.type === "media")) main.unshift({ type: "image", image: photos[0]!.at, role: "hero" });
  const caption = main[0]?.type === "quote" && plate.quote?.who ? `—— ${plate.quote.who}` : undefined;
  const label = plate.number && !plate.series ? plate.number.label : undefined;
  // 铺在顶上的照片排在最前（和卡面 arrange 一样，App 认第一块 hero 画在卡的上半）。
  const hero = main.filter((entry) => entry.type === "image" && entry.role === "hero");
  const blocks = [
    ...hero,
    plate.title ? { type: "title", text: plate.title } : undefined,
    ...main.filter((entry) => !hero.includes(entry)),
    label ? { type: "body", text: label } : undefined,
    caption ? { type: "body", text: caption } : undefined,
    // 出处在正文里标，图下面不再写一行出处、一行单位；单位写在柱子的数上。
    plate.note ? { type: "body", text: plate.note } : undefined,
  ].filter((entry): entry is Record<string, unknown> => !!entry);
  const layout = parseComposed({ size: "wide", kind, paper: "white", blocks }, kind);
  if (!layout) return undefined;
  const found = assets.map(({ key, name, kind: assetKind, src, ratio, found: ok }) => ({ key, name, kind: assetKind, src, ratio, found: ok }));
  return found.length ? { ...layout, assets: found } : layout;
}

/** 柱子上写的数：去掉多余的零，短单位（小时、元、%、万美元）跟在后面，长的不写（标题说了是什么）。 */
export function seriesValue(n: number, unit?: string): string {
  const text = Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en-US") : String(Number(n.toFixed(Math.abs(n) >= 10 ? 1 : 2)));
  return unit && [...unit].length <= 3 ? `${text}${unit === "％" ? "%" : unit}` : text;
}

/**
 * 一串数里哪一根是主角：
 * 标题点到名字的那一根；按日子排的是最后一根（最近）；几样东西比的是最大的那一根。
 */
export function seriesLead(items: { label: string; n: number }[], title?: string): number {
  const named = title ? items.findIndex((item) => item.label.length >= 1 && title.includes(item.label.replace(/\s*等$/, ""))) : -1;
  if (named >= 0) return named;
  // 标题说的是最短、最少的那根（「七晚睡眠时长，最短 6.3 小时」）：亮最小的；说最长、最多的亮最大的。
  const low = items.reduce((best, item, at) => (item.n < items[best]!.n ? at : best), 0);
  const high = items.reduce((best, item, at) => (item.n > items[best]!.n ? at : best), 0);
  if (title && /最(短|少|低|小|晚)/.test(title)) return low;
  if (title && /最(长|多|高|大|早)/.test(title)) return high;
  if (items.every((item) => DATE_LABEL.test(item.label))) return items.length - 1;
  return high;
}

/** 柱子或 100% 横条：每一根带上要写的数，标出主角。占比写百分之几（按几块的和算）。 */
function seriesBlock(raw: NonNullable<Plate["series"]>, title?: string): Record<string, unknown> {
  // 占比的几块从大到小排，和卡面一样。柱子按原来的先后（多是日子）。
  const series = raw.kind === "share" ? { ...raw, items: [...raw.items].sort((a, b) => b.n - a.n) } : raw;
  const lead = seriesLead(series.items, title);
  if (series.kind === "share") {
    const total = series.items.reduce((sum, item) => sum + item.n, 0) || 1;
    const percent = /^(%|％|占比|比例|百分比)$/.test(series.unit ?? "");
    // 写的是百分比：照写的数，不按几块的和重算（只给了浅睡 60%、深睡 5%，重算成 92%、8% 就错了）；
    // 整条按 100 画（total），没写到的那截空着。
    const whole = percent ? Math.max(total, 100) : total;
    return { type: "shares", lead, ...(percent ? { total: Math.round(whole) } : {}), items: series.items.map((item) => ({ label: item.label, n: item.n, v: `${Math.round((item.n / whole) * 100)}%`, ...(percent ? {} : { note: seriesValue(item.n, series.unit) }) })) };
  }
  return { type: "bars", lead, items: series.items.map((item) => ({ label: item.label, n: item.n, v: seriesValue(item.n, series.unit) })) };
}

/**
 * 厂商的帮助页、商品页：配图是它家的产品照，
 * 讲的是一类东西时放别家的产品是错的。这种原文的配图不取，字照样能引。
 */
export const VENDOR_PAGE = /^https?:\/\/(support|help|helpcenter|store|shop|buy)\.[^/]+\/|^https?:\/\/[^/]+\/([a-z]{2}(-[a-z]{2,4})?\/)?(support|help|products?|shop|store|buy)(\/|\?|$)/i;

/**
 * 校验、取图、排版，一步到底。排不出来是 null（App 那一处什么都不画）。
 * sourceUrl：出处编号对应的原文网址（photo 用它），只认这篇报告的出处，模型编不出别的网址。
 */
export async function buildPlate(raw: string, kind: string, sourceUrl: (n: number) => string | undefined = () => undefined, pictures: Map<string, Asset> = new Map(), options: { versus?: boolean } = {}): Promise<ComposedLayout | null> {
  const parsed = parsePlate(raw);
  if (!parsed) return null;
  const plate = options.versus === false ? withoutVersus(parsed) : parsed;
  // 先配好的图按名字取，不再查一遍。模型常把后面括号里的来源一起抄进来（「靠墙静蹲（维基共享资源）」），去掉再对。
  const bare = (name: string) => name.replace(/\s*[（(][^）)]*[）)]\s*$/, "").trim().toLowerCase();
  // 图里点到名字的（pics、每一条的 image 和名字、两方的名字）都去先配好的图里找。
  const mentioned = [...(plate.pics ?? []), ...(plate.items?.list ?? []).flatMap((item) => [item.image, item.label]), ...(plate.sides ? [plate.sides.a.name, plate.sides.b.name] : [])].filter((name): name is string => !!name);
  const ready = [...new Set(mentioned.flatMap((name) => {
    const asset = pictures.get(name) ?? [...pictures.values()].find((candidate) => bare(candidate.name) === bare(name));
    return asset ? [asset] : [];
  }))];
  const fromSources = (plate.photo ?? []).flatMap((n) => {
    const url = sourceUrl(n);
    return url && !VENDOR_PAGE.test(url) ? [{ find: VIDEO_URL.test(url) ? "video" : "page", q: url, name: `s${n}` }] : [];
  });
  // 讲到一个地方，就去取那个地方的照片，铺在地图上面：图不靠模型记得配。
  const placePhoto = plate.place && !plate.finds?.some((find) => find.find === "place") ? [{ find: "place", q: plate.place, name: plate.place.slice(0, 20) }] : [];
  // 先配好了的不再取一遍。
  const finds = [...fromSources, ...(plate.finds ?? []).filter((find) => !ready.some((asset) => bare(asset.name) === bare(find.name))), ...placePhoto];
  const fetched = finds.length ? await resolveFinds(finds).catch(() => [] as Asset[]) : [];
  const assets = [...ready, ...fetched.filter((asset) => !ready.some((have) => have.key === asset.key))];
  const audio = plate.episode ? await episodeAudio(assets, plate.episode) : undefined;
  return plateLayout(plate, kind, assets, audio) ?? null;
}

/** 订阅源最多读多少字节、等多久：大的播客几千集，标题在前面，读到够找就停。 */
const FEED_BYTES = 3_000_000;
const FEED_MS = 5000;

/** 播客某一集的音频：在它的订阅源里按标题找（包含着他说的那几个字，或者那几个字包含着标题），拿 enclosure 的地址。 */
export async function episodeAudio(assets: Asset[], episode: string): Promise<{ url: string; title: string } | undefined> {
  const feed = assets.find((asset) => asset.type === "podcast" && asset.feed)?.feed;
  if (!feed) return undefined;
  try {
    const response = await fetch(feed, { signal: AbortSignal.timeout(FEED_MS), headers: { "user-agent": "Sofy/1.0 (https://example.com)" } });
    const reader = response.body?.getReader();
    if (!response.ok || !reader) return undefined;
    let xml = "";
    const decoder = new TextDecoder();
    while (xml.length < FEED_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      xml += decoder.decode(value, { stream: true });
    }
    void reader.cancel().catch(() => undefined);
    return pickEpisode(xml, episode);
  } catch {
    return undefined;
  }
}

/** 从订阅源的正文里挑出那一集。 */
export function pickEpisode(xml: string, episode: string): { url: string; title: string } | undefined {
  const plain = (text: string) => text.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/\s+/g, "").toLowerCase();
  const wanted = plain(episode);
  for (const [item] of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)) {
    const title = /<title[^>]*>([\s\S]*?)<\/title>/.exec(item)?.[1]?.trim();
    const url = /<enclosure[^>]*\burl="([^"]+)"/.exec(item)?.[1];
    if (!title || !url || !/^https?:\/\//.test(url)) continue;
    const have = plain(title);
    if (have.includes(wanted) || wanted.includes(have)) return { url: url.replace(/&amp;/g, "&"), title: title.replace(/<!\[CDATA\[|\]\]>/g, "").trim().slice(0, 60) };
  }
  return undefined;
}

/**
 * 不是替他挑的报告里，两方只留打完的比分：
 * 模型爱把两个概念、两种做法、两个阶段摆成「A vs B」（手表 vs 睡眠监测、浅睡 vs 深睡），那不是对决。
 * 这种两方改成并排的两条（items），名字和数照旧，不画 vs。
 */
export function withoutVersus(plate: Plate): Plate {
  if (!plate.sides || plate.sides.result) return plate;
  const { sides, ...rest } = plate;
  if (rest.items) return rest;
  const row = (side: PlateSide) => ({ label: side.name, ...(side.value ? { note: side.value } : {}) });
  return { ...rest, items: { ordered: false, list: [row(sides.a), row(sides.b)] } };
}

/** 正文里写完了的图（```plate 开头、``` 结尾的一段），按出现的顺序；App 按同一个顺序对上 plates。 */
export function plateSources(markdown: string): string[] {
  return [...markdown.matchAll(/```plate[^\S\n]*\n([\s\S]*?)\n```/g)].map((match) => match[1]!.trim());
}

/** 写给模型的那一段：能画哪几种图、怎么写。和卡面同一套原子，字段名也一样。 */
export const PLATE_GUIDE = `图：只画字讲不清、一眼就能看懂的东西，像好的新闻客户端、健康 App 正文里插的那种：一张数据图、一个前后变化、一个比分、一段视频、几张真东西的照片、一张地图。图单独成段，写法：
\`\`\`plate
{"title":"这张图说的结论，一句","series":{"kind":"bars","unit":"万台","items":[{"label":"9月","n":120},{"label":"10月","n":95},{"label":"11月","n":60}]}}
\`\`\`
字段名就是主体的名字，不写 type。一块图只画一样主体：
- series 同一种东西、同一个单位的一串数，三个以上（几天的时长、几家的分数；次数和收入不放一张图，日期不是数）：{"kind":"bars","unit":"小时","items":[{"label":"9月","n":120}]}，unit 必写，可以配 number 写最新那个数
- series 几块合起来是一个整体（钱花在哪几样、一晚睡眠的几段、几家的份额）：{"kind":"share","unit":"元","items":[{"label":"打车","n":28.1}]}，画成一条按比例分开的横条，比柱子好懂。几块合起来要是全部，材料里只有其中几块就不画
- change 一个数前后变了：{"what":"票价","was":"¥1,280","now":"¥860"}；从现在到目标（还没发生的）加 "goal":true：{"what":"年化收入","was":"3600万美元","now":"1亿美元","goal":true}
- sides 已经打完的比分、要二选一的两样：{"a":{"name","value"},"b":{"name","value"},"result":true 是打完的比分}。两个概念、两种做法放一起说的不画
- items 几样带照片的真东西：{"list":[{"label":"名字","note":"一句","image":"finds 里的 name"}]}，每一样都要有图
- pics 先配好的图、视频：["配图的名字"]，用【配图】里的
- photo 原文的配图：[出处编号]，只挑标了「有配图」「视频」的，而且这一节讲的就是那篇原文里的事；视频会画成能点开看的封面。厂商帮助页、商品页的产品照不用
- place 一个地方：地图上搜得到的全名加城市
- quote 一句分量重的原话：{"text":"原话","who":"谁说的"}，全篇最多一句
- 一档播客的某一集：finds 里写这档播客（podcast），再写 episode（这一集标题里的几个字），App 里能直接听
- 只给 finds 是一组照片或封面
finds 是讲到的那样真东西本身的样子（find 只能是 ${PLATE_FINDS.join(" ")}）：具体的一本书、一部片、一家店、一道菜、一个地方、一件摸得着的产品、一个人、一个公司的标志。q 写它的全名，不写它所属的公司、品类。
不画成图的：几个要点、几个日期、几样没有照片的东西、几个步骤、一条时间线，写成正文里的短列表（「- 」开头，有先后的用「1. 」），一行一条，名字在前。接口、功能、版本、策略、趋势、概念没有样子，不配照片，别拿公司照片、办公楼、图库示意图去凑；配错的图比没有图更糟。
图里的名字、标签要短：中文六个字以内，英文两三个词。不是在比大小、看走势的数不画柱子。图里的数只用材料里有的；JSON 写在一行或几行都行，不要注释。`;
