import type { Card } from "../shelf.ts";
import { formatLocalISO } from "../../../platform/time.ts";
import { arrange, SKY_SYMBOLS, type ArrangeImage } from "./arrange.ts";
import { infoFromCard, infoFromFace, JOBS } from "./info.ts";
import { FACE_OBJECTS } from "./layout.ts";
import { type CardEnvelope, fallbackEnvelope } from "./envelope.ts";
import { storedTemplate } from "./template/stored.ts";

/**
 * 近期卡面：写卡时模型交的内容（CardBody.face，info.ts）由代码直接排成卡面（arrange.ts），
 * 不再另调模型拆一遍（重写：原来写卡一次、排版再拆一次，两套格式、两份提示词）。
 * 老卡没有 face，按卡上已有的字段拆（infoFromCard），同一套排法。
 */

export const COMPOSE_KINDS = ["study", "move", "rest", "life", "done"];
export const COMPOSE_PAPERS = ["field", "white", "ink"];
const STICKER_TYPES = new Set(["ticket", "stamp", "tape", "badge", "clay"]);
const BLOCK_TYPES = new Set(["when", "eyebrow", "display", "title", "body", "quote", "image", "images", "map", "sky", "qr", "object", "score", "weather", "change", "act", "facts", "figures", "media", "bars", "shares", "cells", "meter", "steps", "list", "faceoff", "split", "code", "source"]);

/** 这张卡取到的图（只算取到了的），按 App 拿到的顺序：写卡时取的在 face.assets，老卡在 layout.assets。 */
export function cardImages(card: Card): ArrangeImage[] {
  return cardAssets(card).filter((asset) => asset.found && asset.key).map((asset) => ({ key: asset.key as string, ...(typeof asset.name === "string" ? { name: asset.name } : {}) }));
}

function cardAssets(card: Card): Record<string, unknown>[] {
  const face = card.face as { assets?: Record<string, unknown>[] } | undefined;
  return face?.assets ?? ((card.layout?.assets ?? []) as Record<string, unknown>[]);
}

/** 排卡面的规则改了就加一：还摆着的卡开机时按新规则重排一遍（SofyAgent.recomposeShelf）。 */
export const COMPOSE_VERSION = "2026-11-09a";

/**
 * 一张卡排成卡面，取到的图记进卡面（layout.assets），App 画的时候按序号取。排不出来是 undefined。
 * 每张图：key、name、kind、src、ratio、found；网页的另带 icon（方的站点图标，一期的行里用它，见 resolve.ts 的 Asset）。
 */
export function composeCard(card: Card, timezone: string): ComposedLayout | undefined {
  const info = infoFromFace(card, timezone) ?? infoFromCard(card, timezone);
  if (!info) return undefined;
  const timed = !!(card.event?.start ?? card.at);
  const found = cardAssets(card).filter((asset) => asset.found && typeof asset.src === "string");
  // 照模板填好的（shelf/templater.ts，卡放上以后在后台套）就照它画；还没套好、套不成的用代码按字出的兜底样子（envelope.ts）。
  // 有样子信封 App 照信封画，没有照下面的积木画。积木照样排，老版本 App 用它。
  const template = storedTemplate(card.face);
  const envelope: CardEnvelope | undefined = template
    ? { form: template.form, background: template.background, title: template.title, ...(template.label ? { label: template.label } : {}), corner: template.corner, data: template.data }
    : fallbackEnvelope(info, card, timed);
  // 套过模板没套成（图都被挑图的规矩拒了：图库照片、截图、和题目对不上的）：写卡时按名字取来的图也不交给 App，
  // 不然 App 拿它铺底，同一张卡一会儿是色底、一会儿是一张不相干的照片。
  const judged = !template && !!(card.face as { templateTrail?: unknown } | undefined)?.templateTrail;
  const layout = parseComposed(arrange(info, { images: judged ? [] : cardImages(card), timed }), info.kind) ?? (envelope ? { size: "square", kind: info.kind, paper: "white", blocks: [] } : undefined);
  const assets = (judged ? [] : found).map(({ key, name, kind, src, ratio, found, icon }) => ({ key, name, kind, src, ratio, found, ...(typeof icon === "string" ? { icon } : {}) }));
  if (!layout) return undefined;
  return { ...layout, ...(assets.length ? { assets } : {}), ...(envelope ?? {}) };
}

/** 这张卡排的时候手里有哪些素材、用了哪种样子（edition.composed 的统计用）。 */
export function composeStats(card: Card, layout: ComposedLayout | undefined): { form: string; image: boolean; cover: boolean; place: boolean; playable: boolean } {
  const assets = cardAssets(card).filter((asset) => asset.found);
  const face = card.face as { place?: string; playable?: unknown } | undefined;
  return {
    form: typeof layout?.form === "string" ? layout.form : layout ? "blocks" : "none",
    image: assets.some((asset) => asset.kind !== "cover" && asset.kind !== "logo" && asset.kind !== "icon"),
    cover: assets.some((asset) => asset.kind === "cover"),
    place: !!face?.place,
    playable: !!face?.playable || layout?.form === "4.1.2" || layout?.form === "5.1.2",
  };
}

/** 排版描述：只留认得的积木和字段，字截短，贴纸最多三张（卡角一张、胶带、黏土物件）。一块能画的都没有就不要。 */
export type ComposedLayout = Record<string, unknown> & { size: string; kind: string; paper: string; blocks: Record<string, unknown>[]; stickers?: Record<string, unknown>[] } & Partial<CardEnvelope>;

const cut = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

/** 没有的字段不写（排版描述存在卡上、发给 App，不带一串 undefined）。 */
function defined(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}

function cleanItem(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const item = value as Record<string, unknown>;
  // 说明放到 40 字：卡面上的说明排的时候已经截到 12 字，这里只给详情里的图（plate.ts）留出一句完整的话。
  const out = defined({ label: cut(item.label, 24), note: cut(item.note, 40), v: cut(item.v, 16), n: num(item.n), image: num(item.image) });
  return Object.keys(out).length ? out : undefined;
}

function cleanSide(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const side = value as Record<string, unknown>;
  return defined({ name: cut(side.name, 12), num: cut(side.num, 12), note: cut(side.note, 20), image: num(side.image) });
}

export function parseComposed(value: unknown, fallbackKind?: string): ComposedLayout | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const blocks = (Array.isArray(raw.blocks) ? raw.blocks : []).flatMap((entry): Record<string, unknown>[] => {
    if (!entry || typeof entry !== "object") return [];
    const block = entry as Record<string, unknown>;
    if (typeof block.type !== "string" || !BLOCK_TYPES.has(block.type)) return [];
    const out: Record<string, unknown> = { type: block.type };
    const text = cut(block.text, block.type === "body" ? 60 : block.type === "title" ? 32 : block.type === "map" ? 40 : 24);
    if (text) out.text = text;
    // time：步骤是一条时间线（每条的名字是日子），App 左边写日子、不写序号。
    if (block.face === "numeral" || block.face === "serif" || block.face === "qr" || block.face === "bar" || block.face === "fan" || block.face === "time" || block.face === "video" || block.face === "audio" || block.face === "goal") out.face = block.face;
    // 视频：点了去看的原文网址，只认 http、https。
    if (block.type === "media" && typeof block.url === "string" && /^https?:\/\/\S+$/.test(block.url)) out.url = block.url.slice(0, 500);
    // 物件只能是物件表里的，认不出就不要这块。
    if (block.type === "object" && !(typeof block.text === "string" && (FACE_OBJECTS as readonly string[]).includes(block.text))) return [];
    if (Array.isArray(block.items)) out.items = block.items.map(cleanItem).filter(Boolean).slice(0, 12);
    for (const field of ["lead", "done", "total", "value", "pick", "image"] as const) if (num(block[field]) !== undefined) out[field] = num(block[field]);
    if (Array.isArray(block.list)) out.list = block.list.filter((index): index is number => typeof index === "number").slice(0, 4);
    if (block.role === "hero" || block.role === "thumb" || block.role === "logo" || block.role === "icon") out.role = block.role;
    // 天空那块的 role 是天气的符号（arrange.ts 的 SKY_SYMBOLS）。
    if (block.type === "sky" && typeof block.role === "string" && SKY_SYMBOLS.some(([symbol]) => symbol === block.role)) out.role = block.role;
    // 标题里用马克笔划的那几个字，得是标题里原样有的。
    const mark = cut(block.mark, 10);
    if (mark && typeof out.text === "string" && out.text.includes(mark)) out.mark = mark;
    if (block.a) out.a = cleanSide(block.a);
    if (block.b) out.b = cleanSide(block.b);
    const mid = cut(block.mid, 10);
    if (mid) out.mid = mid;
    return [out];
  }).slice(0, 7);
  if (!blocks.some((block) => block.type !== "when" && block.type !== "eyebrow" && block.type !== "source")) return undefined;
  const stickers = (Array.isArray(raw.stickers) ? raw.stickers : []).flatMap((entry): Record<string, unknown>[] => {
    if (!entry || typeof entry !== "object") return [];
    const sticker = entry as Record<string, unknown>;
    if (typeof sticker.type !== "string" || !STICKER_TYPES.has(sticker.type)) return [];
    if (sticker.type === "clay" && !(typeof sticker.text === "string" && FACE_OBJECTS.includes(sticker.text))) return [];
    const out: Record<string, unknown> = { type: sticker.type };
    for (const field of ["text", "top", "bottom", "big", "small"] as const) {
      const text = cut(sticker[field], 16);
      if (text) out[field] = text;
    }
    return [out];
  }).slice(0, 3);
  return {
    size: raw.size === "square" || raw.size === "brief" ? raw.size : "wide",
    kind: typeof raw.kind === "string" && COMPOSE_KINDS.includes(raw.kind) ? raw.kind : fallbackKind && COMPOSE_KINDS.includes(fallbackKind) ? fallbackKind : "life",
    paper: typeof raw.paper === "string" && COMPOSE_PAPERS.includes(raw.paper) ? raw.paper : "white",
    ...(typeof raw.job === "string" && (JOBS as readonly string[]).includes(raw.job) ? { job: raw.job } : {}),
    blocks,
    ...(stickers.length ? { stickers } : {}),
    ...(raw.lead === true ? { lead: true } : {}),
    ...(typeof raw.stack === "string" && raw.stack ? { stack: raw.stack.slice(0, 20) } : {}),
    // 排的时候新取的图：接在卡原来的图后面的整份，App 用它画这张卡面。
    ...(Array.isArray(raw.assets) ? { assets: (raw.assets as Record<string, unknown>[]).filter((asset) => asset && typeof asset.src === "string" && typeof asset.key === "string").slice(0, 8) } : {}),
  };
}


/** 「现在是 星期二 09:00」：要模型写绝对日子时给它的今天。 */
export function composeNow(now: Date, timezone: string): string {
  const local = formatLocalISO(now, timezone);
  const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "long", timeZone: timezone }).format(now);
  return `现在是 ${local.slice(0, 10)} ${weekday} ${local.slice(11, 16)}（${timezone}）。`;
}
