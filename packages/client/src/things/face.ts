import type { CardBlock, CardBody, GoalView } from "@sofy/protocol";
import type { ThingCard, ThingCorner } from "./card.ts";
import { PHOTO_BACKGROUND, decodeForm, parseNumber, type CardForm } from "./forms.ts";
import { arr, num, obj, str, text, textWidth, type JsonObject } from "./json.ts";
import type { ThingGround } from "./ground.ts";

/**
 * 一张卡的五层（照 iPhone SofyCore 的 ThingFace，卡片设计规范「一张卡由什么组成」）：底、标题、内容、左下角、右下角。
 * 有样子（form）的卡由样子画内容；没有的是兜底版，内容是几种通用块。套不上（标题是空的）就不出卡。
 */

export type FaceGround = { kind: "color"; ground: ThingGround } | { kind: "photo"; src: string } | { kind: "picture"; src: string };

/** 左上角的大标题：一个数、倒计时、钟点也排成两行（上一行是它说的事，下一行是数）。 */
export type FaceTitle =
  | { kind: "figure"; eyebrow?: string; value: string; unit?: string }
  | { kind: "countdown"; eyebrow?: string; days: number }
  | { kind: "time"; eyebrow?: string; at: Date }
  | { kind: "words"; text: string };

export type FaceContent =
  | { kind: "text"; lines: string[] }
  | { kind: "list"; items: string[] }
  | { kind: "steps"; done: number; total: number; next: string[] }
  | { kind: "rows"; rows: { time: string; title: string }[] }
  | { kind: "facts"; facts: { label: string; value: string }[] }
  | { kind: "meter"; value: number }
  | { kind: "quote"; who: string; text: string }
  | { kind: "object"; name?: string }
  | { kind: "awaiting" };

/** 左下角那句话；字由界面照语言拼。 */
export type FaceWhy = { kind: "said"; text: string } | { kind: "person"; person: string; reason: string } | { kind: "watching"; person: string };

export type FaceCorner = { kind: "action"; action: Extract<ThingCorner, { kind: "action" }>["action"] } | { kind: "sticker"; name?: string } | { kind: "none" };

export interface ThingFace {
  ground: FaceGround;
  title: FaceTitle;
  content: FaceContent[];
  why?: FaceWhy;
  corner: FaceCorner;
  form?: CardForm;
}

/** 卡上的格数：174 宽的卡上清单最多几条、时间行几行、事实几个、内容最多几块。 */
const BUDGET = { blocks: 2, list: 4, rows: 3, facts: 3, nextSteps: 2, why: 13, whyBesideButton: 7, watchingWords: 3 } as const;

function fits(width: number, besideButton: boolean): boolean {
  return width <= (besideButton ? BUDGET.whyBesideButton : BUDGET.why);
}

/** 放得进左下角就用，放不进就不用（不截成省略号）。 */
function whyOf(value: string | undefined, besideButton: boolean): FaceWhy | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return fits(textWidth(trimmed), besideButton) ? { kind: "said", text: trimmed } : undefined;
}

/**
 * 左下角那句话，挂了人的把人名并进去。leftover 是放不进左下角、要挪进内容当一段话的原因。
 */
export function whyWithPerson(reason: string | undefined, person: string | undefined, title: string, besideButton: boolean): { why?: FaceWhy; leftover?: string } {
  const cause = reason?.trim() || undefined;
  const who = person?.trim() || undefined;
  if (!who || title.includes(who) || cause?.includes(who)) {
    const why = whyOf(cause, besideButton);
    return why ? { why } : cause ? { leftover: cause } : {};
  }
  const name = textWidth(who);
  if (!cause) return fits(name + BUDGET.watchingWords, besideButton) ? { why: { kind: "watching", person: who } } : {};
  if (fits(name + textWidth(cause), besideButton)) return { why: { kind: "person", person: who, reason: cause } };
  const comma = cause.search(/[，,；;。]/);
  if (comma > 0) {
    const head = cause.slice(0, comma).trim();
    const rest = cause.slice(comma + 1).trim();
    if (head && fits(name + textWidth(head), besideButton)) return { why: { kind: "person", person: who, reason: head }, ...(rest ? { leftover: rest } : {}) };
  }
  return { ...(fits(name + BUDGET.watchingWords, besideButton) ? { why: { kind: "watching" as const, person: who } } : {}), leftover: cause };
}

function titleText(title: FaceTitle): string {
  switch (title.kind) {
    case "figure":
      return [title.eyebrow, title.value].filter(Boolean).join(" ");
    case "words":
      return title.text;
    default:
      return title.eyebrow ?? "";
  }
}

/** 左下角那句和标题说的是同一句，就不再说一遍。 */
function unrepeated(why: FaceWhy | undefined, title: FaceTitle): FaceWhy | undefined {
  if (why?.kind !== "said") return why;
  const shown = titleText(title).replace(/\s/g, "");
  return shown && why.text.replace(/\s/g, "") === shown ? undefined : why;
}

function cornerOf(card: ThingCard): FaceCorner {
  return card.corner.kind === "action" ? { kind: "action", action: card.corner.action } : { kind: "sticker", ...(card.corner.name ? { name: card.corner.name } : {}) };
}

function isButton(corner: FaceCorner): boolean {
  return corner.kind === "action";
}

// MARK: 对话来的卡

/** 卡的排版描述还新（排完以后卡没再改过）。 */
function freshLayout(card: CardBody): JsonObject | undefined {
  const compose = obj(card.compose);
  if (!compose) return undefined;
  const at = str(compose.at);
  const updated = card.updatedAt ? Date.parse(card.updatedAt) : Number.NEGATIVE_INFINITY;
  const fresh = at !== undefined && Date.parse(at) >= updated - 1000;
  return fresh ? (obj(compose.layout) ?? compose) : undefined;
}

function allAssets(card: CardBody): JsonObject[] {
  return [obj(card.compose)?.layout, card.compose, card.layout].flatMap((value) => (arr(obj(value)?.assets) ?? []).flatMap((asset) => (obj(asset) ? [obj(asset)!] : [])));
}

/** 图表、截图、示意图、文档（或者比例和方卡差得多的图）要完整显示，不铺满裁。 */
const DOCUMENT_TYPES = new Set(["chart", "screenshot", "screen", "app", "diagram", "doc", "document", "figure", "paper", "map"]);
const DOCUMENT_KINDS = new Set(["logo", "icon"]);

/** 普通照片不看比例（网页分享图 1.91、公众号头图 2.35 都铺满），只有后端本来就不收的细条完整显示。 */
function wholeImage(asset: JsonObject): boolean {
  const kind = str(asset.kind);
  const type = (str(asset.key) ?? "").split("|")[0] || kind || "";
  const ratio = num(asset.ratio) ?? 1.5;
  return DOCUMENT_TYPES.has(type) || (kind !== undefined && DOCUMENT_KINDS.has(kind)) || ratio > 2.6 || ratio < 0.38;
}

export function imageGround(src: string, card: CardBody): FaceGround {
  const asset = allAssets(card).find((candidate) => str(candidate.src) === src);
  return asset && wholeImage(asset) ? { kind: "picture", src } : { kind: "photo", src };
}

/** 卡上能铺满做底的真照片：排好的卡面取到的横图（不算机构标志），竖的书封面不铺。 */
function photoOf(card: CardBody): string | undefined {
  const landscape = (assets: unknown, needsFound: boolean) =>
    (arr(assets) ?? []).flatMap((asset) => {
      const fields = obj(asset);
      const src = str(fields?.src);
      if (!fields || !src) return [];
      if (needsFound && fields.found !== true) return [];
      if ((str(fields.key) ?? "").startsWith("org|")) return [];
      return (num(fields.ratio) ?? 0) >= 1 ? [src] : [];
    })[0];
  const compose = obj(card.compose);
  return landscape(obj(compose?.layout)?.assets ?? compose?.assets, false) ?? landscape(obj(card.layout)?.assets, true);
}

function envelopeTitle(value: unknown): FaceTitle | undefined {
  const fields = obj(value);
  const words = text(fields?.text);
  if (!words) return undefined;
  const lead = text(fields?.lead);
  const unit = text(fields?.unit);
  if (lead || unit || parseNumber(words)) return { kind: "figure", ...(lead ? { eyebrow: lead } : {}), value: words, ...(unit ? { unit } : {}) };
  return { kind: "words", text: words };
}

function envelopeGround(name: string | undefined, data: JsonObject, form: string): FaceGround | undefined {
  switch (name ?? "white") {
    case "black":
      return { kind: "color", ground: "ink" };
    case "white":
      return { kind: "color", ground: "paper" };
    case "blue":
      return { kind: "color", ground: "klein" };
    case "red":
      return { kind: "color", ground: "cadmium" };
    case "photo": {
      const image = ["image", "photo", "poster", "cover"].map((key) => str(data[key])).find(Boolean);
      return image ? { kind: "photo", src: image } : { kind: "color", ground: PHOTO_BACKGROUND[form] ?? "ink" };
    }
    default:
      return undefined;
  }
}

/** 样子信封（compose.layout 带 form）读出来；这种样子网页还没做、数据不对都是 undefined。 */
export function readEnvelope(layout: JsonObject | undefined, now: Date): { form: CardForm; ground: FaceGround; title?: FaceTitle; label?: string; corner?: "none" | { sticker?: string } } | undefined {
  const id = str(layout?.form);
  const data = obj(layout?.data);
  if (!layout || !id || !data) return undefined;
  const titleField = obj(layout.title);
  const body = decodeForm(id, data, text(titleField?.text) ?? "", now);
  if (!body) return undefined;
  const corner = obj(layout.corner);
  const buttonText = str(corner?.type) === "button" ? text(corner?.text) : undefined;
  const ground = envelopeGround(str(layout.background), data, id);
  if (!ground) return undefined;
  const title = envelopeTitle(layout.title);
  const label = text(layout.label);
  const cornerType = str(corner?.type);
  const sticker = cornerType === "sticker" ? { ...(text(corner?.object) ?? text(corner?.text) ? { sticker: text(corner?.object) ?? text(corner?.text) } : {}) } : cornerType === "none" ? ("none" as const) : undefined;
  return { form: { id, body, ...(buttonText ? { buttonText } : {}) }, ground, ...(title ? { title } : {}), ...(label ? { label } : {}), ...(sticker ? { corner: sticker } : {}) };
}

function photoFace(src: string, card: CardBody, why: FaceWhy | undefined, corner: FaceCorner): ThingFace {
  const title: FaceTitle = { kind: "words", text: card.title };
  const why_ = unrepeated(why, title);
  return { ground: imageGround(src, card), title, content: [], ...(why_ ? { why: why_ } : {}), corner, form: { id: "3.1.1", body: { kind: "photo", image: src } } };
}

function formFace(card: CardBody, thing: ThingCard, corner: FaceCorner, now: Date): ThingFace | undefined {
  const action: FaceCorner = corner.kind === "action" ? corner : { kind: "sticker", ...(card.object?.name ? { name: card.object.name } : {}) };
  const envelope = readEnvelope(obj(card.layout) && str(obj(card.layout)?.form) ? obj(card.layout) : freshLayout(card), now);
  if (!envelope) return undefined;
  const reason = whyWithPerson(card.detail, thing.person, card.title, isButton(corner)).why;
  const photo = envelope.ground.kind !== "color";
  const title = envelope.title ?? { kind: "words", text: card.title };
  const why = unrepeated(envelope.label ? { kind: "said", text: envelope.label } : reason, title);
  let faceCorner: FaceCorner;
  if (action.kind === "action") faceCorner = action;
  else if (envelope.corner === "none") faceCorner = { kind: "none" };
  else if (envelope.corner) faceCorner = photo ? { kind: "none" } : { kind: "sticker", ...((envelope.corner.sticker ?? card.object?.name) ? { name: envelope.corner.sticker ?? card.object?.name } : {}) };
  else faceCorner = photo ? { kind: "none" } : action;
  if (envelope.ground.kind === "photo" && imageGround(envelope.ground.src, card).kind === "picture") {
    return { ground: { kind: "picture", src: envelope.ground.src }, title, content: [], ...(why ? { why } : {}), corner: faceCorner, form: { id: "3.1.1", body: { kind: "photo", image: envelope.ground.src } } };
  }
  return { ground: envelope.ground, title, content: [], ...(why ? { why } : {}), corner: faceCorner, form: envelope.form };
}

function mapped(block: CardBlock): FaceContent | undefined {
  switch (block.type) {
    case "text":
      return block.text.trim() ? { kind: "text", lines: [block.text] } : undefined;
    case "rows":
    case "times":
      return block.rows.length ? { kind: "rows", rows: block.rows.slice(0, BUDGET.rows).map((row) => ({ time: row.time, title: row.title })) } : undefined;
    case "list":
      return block.items.length ? { kind: "list", items: block.items.slice(0, BUDGET.list).map((item) => item.text) } : undefined;
    case "steps": {
      if (!block.items.length) return undefined;
      const done = block.items.filter((item) => item.done === true).length;
      return { kind: "steps", done, total: block.items.length, next: block.items.filter((item) => item.done !== true).slice(0, BUDGET.nextSteps).map((item) => item.text) };
    }
    case "facts":
      return block.rows.length ? { kind: "facts", facts: block.rows.slice(0, BUDGET.facts).map((row) => ({ label: row.label, value: row.value })) } : undefined;
    case "figure":
      return { kind: "facts", facts: [{ label: block.caption ?? "", value: [block.value, block.unit].filter(Boolean).join(" ") }] };
    case "quote":
      return { kind: "quote", who: block.who, text: block.text };
    case "books":
      return block.items.length ? { kind: "list", items: block.items.slice(0, BUDGET.list).map((book) => book.title) } : undefined;
    case "goal":
      if (block.elapsed !== undefined) return { kind: "meter", value: block.elapsed };
      return block.level ? { kind: "text", lines: [block.level] } : undefined;
    default:
      return undefined;
  }
}

/** 内容是唯一一定要有的一层：没有别的内容时，黏土物件当主角放进内容。 */
function filled(content: FaceContent[], corner: FaceCorner, object?: string): FaceContent[] {
  if (content.length) return content;
  if (corner.kind === "sticker") return [{ kind: "object", ...(corner.name ? { name: corner.name } : {}) }];
  return [{ kind: "object", ...(object ? { name: object } : {}) }];
}

function emptied(corner: FaceCorner, content: FaceContent[]): FaceCorner {
  return content.length === 0 && corner.kind === "sticker" ? { kind: "none" } : corner;
}

function cardFace(card: CardBody, thing: ThingCard, now: Date): ThingFace {
  const corner = cornerOf(thing);
  const fromForm = formFace(card, thing, corner, now);
  if (fromForm) return fromForm;
  const content: FaceContent[] = [];
  let title: FaceTitle | undefined;
  for (const block of card.blocks ?? []) {
    if (content.length >= BUDGET.blocks) break;
    if (block.type === "figure" && !title && block.value.trim()) {
      title = { kind: "figure", eyebrow: block.caption ?? card.title, value: block.value, ...(block.unit ? { unit: block.unit } : {}) };
      continue;
    }
    if (block.type === "goal" && !title && block.daysLeft !== undefined) {
      title = { kind: "countdown", eyebrow: card.title, days: block.daysLeft };
      if (block.elapsed !== undefined) content.push({ kind: "meter", value: block.elapsed });
      continue;
    }
    const piece = mapped(block);
    if (piece) content.push(piece);
  }
  const at = card.event?.start ?? card.remind?.at;
  if (!title && at) title = { kind: "time", eyebrow: card.title, at: new Date(at) };
  const resolved = title ?? { kind: "words", text: card.title };
  const { why: said, leftover } = whyWithPerson(card.detail, thing.person, card.title, isButton(corner));
  const label = text(obj(card.layout)?.label) ?? text(freshLayout(card)?.label);
  const why = said ?? unrepeated(label ? { kind: "said", text: label } : undefined, resolved);
  if (leftover && content.length < BUDGET.blocks) content.unshift({ kind: "text", lines: [leftover] });
  const photo = photoOf(card);
  if (photo && resolved.kind === "words") return photoFace(photo, card, why, corner.kind === "action" ? corner : { kind: "none" });
  return { ground: { kind: "color", ground: thing.ground }, title: resolved, content: filled(content, corner, card.object?.name), ...(why ? { why } : {}), corner: emptied(corner, content) };
}

// MARK: 没有卡面的事

/** 截止日离今天还有几天。 */
export function daysLeft(deadline: string | undefined, now: Date): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(deadline ?? "");
  if (!match) return undefined;
  const day = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((day.getTime() - today.getTime()) / 86_400_000);
}

function goalFace(goal: GoalView, thing: ThingCard, now: Date): ThingFace {
  const corner = cornerOf(thing);
  const { why, leftover } = whyWithPerson(goal.nextStep, thing.person, goal.title, isButton(corner));
  const content: FaceContent[] = [];
  if (goal.level?.trim()) content.push({ kind: "text", lines: [goal.level.trim()] });
  if (leftover) content.push({ kind: "text", lines: [leftover] });
  if (!content.length && goal.rhythm?.trim()) content.push({ kind: "text", lines: [goal.rhythm.trim()] });
  const days = daysLeft(goal.deadline, now);
  const title: FaceTitle = days !== undefined && days >= 0 ? { kind: "countdown", eyebrow: goal.title, days } : { kind: "words", text: goal.title };
  const named = corner.kind === "sticker" ? corner.name : undefined;
  const ground: FaceGround = { kind: "color", ground: thing.ground };
  if (!content.length && !why && !named) return { ground, title, content: [{ kind: "awaiting" }], corner: emptied(corner, []) };
  return { ground, title, content: filled(content, corner), ...(why ? { why } : {}), corner: emptied(corner, content) };
}

function plainFace(thing: ThingCard): ThingFace {
  const content: FaceContent[] = [];
  if (thing.middle.kind === "metrics") {
    const facts = thing.middle.metrics.slice(0, BUDGET.facts).flatMap((metric) => (metric.latest === null ? [] : [{ label: metric.title, value: String(Math.round(metric.latest * 10) / 10) }]));
    if (facts.length) content.push({ kind: "facts", facts });
  } else if (thing.middle.kind === "lines") {
    content.push({ kind: "text", lines: thing.middle.lines });
  }
  const corner = cornerOf(thing);
  const title: FaceTitle = { kind: "words", text: thing.title };
  const { why } = whyWithPerson(undefined, thing.person, thing.title, isButton(corner));
  const ground: FaceGround = { kind: "color", ground: thing.ground };
  const named = corner.kind === "sticker" ? corner.name : undefined;
  if (!content.length && !why && !named) return { ground, title, content: [{ kind: "awaiting" }], corner: emptied(corner, []) };
  return { ground, title, content: filled(content, corner), ...(why ? { why } : {}), corner: emptied(corner, content) };
}

/** 这张卡的五层；套不上（标题是空的）是 null，不出这张卡。 */
export function computeFace(thing: ThingCard, now: Date): ThingFace | null {
  if (!thing.title.trim()) return null;
  const source = thing.source;
  switch (source.kind) {
    case "card":
      return cardFace(source.card, thing, now);
    case "reminder": {
      const corner = cornerOf(thing);
      const { why } = whyWithPerson(undefined, thing.person, source.reminder.text, isButton(corner));
      return { ground: { kind: "color", ground: thing.ground }, title: { kind: "time", eyebrow: source.reminder.text, at: new Date(source.reminder.at) }, content: [], ...(why ? { why } : {}), corner };
    }
    case "goal":
      return goalFace(source.goal, thing, now);
    case "achievement":
      return goalFace(source.achievement.goal, thing, now);
    case "tracked":
      return plainFace(thing);
  }
}

/** 摆好的五层，没摆过就现算。 */
export function faceOf(thing: ThingCard, now: Date): ThingFace | null {
  return thing.face !== undefined ? thing.face : computeFace(thing, now);
}

/** 底图取不到时的样子：照片做底的字样子换回它自己的纯色底；照片本身是主角的退成纯色底加大标题。 */
export function withoutPicture(face: ThingFace): ThingFace {
  const keeps = face.form ? PHOTO_BACKGROUND[face.form.id] !== undefined : false;
  const ground: FaceGround = { kind: "color", ground: (face.form && PHOTO_BACKGROUND[face.form.id]) ?? "ink" };
  if (keeps) return { ...face, ground };
  const { form: _form, ...rest } = face;
  return { ...rest, ground };
}
