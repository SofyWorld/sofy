import type { ChatMessage, ToolDefinition } from "../../../../platform/llm.ts";
import { FORM_BACKGROUNDS } from "../form-backgrounds.ts";
import { FACE_OBJECTS } from "../layout.ts";
import type { CardEnvelope } from "../envelope.ts";
import { type CatalogField, type CatalogForm, catalogForm, imageSlots, type ImageSlot, needsImage, shortUse, validateData, width } from "./catalog.ts";
import type { PlayableMedia } from "../../playable/rules.ts";
import { findSlot, mergeSpecs, parseSlotSpec, shapeOf, type SlotCandidate, type SlotContext, type SlotPick, type SlotSpec, upstreamOf } from "./slots.ts";
import type { Settled } from "./store.ts";
import type { TemplateFace } from "./stored.ts";

/**
 * 照模板填一张卡（catalog.ts 开头的说明）：写卡的模型已经按顺序挑了几个模板，这里一个个试——
 * 让模型照这个模板的字段写内容（图格写怎么找）→ 每个图格去找 → 校验 → 过了就是这张卡的样子。
 * 必填的图格找不到、校验不过，就降到下一个模板；最多问模型 MAX_TRIES 次。都不行是 undefined，交回原来的排法（envelope.ts）。
 */

/** 挑模板时排了三个、最后一个是不靠找东西也能成的保底（pick.ts），三个都试（每试一个问一次模型）。 */
export const MAX_TRIES = 3;

/** 卡上的内容多久以后就旧了：today 今天过完，days 三天，week 一周。 */
export const FRESHNESS = { today: 1, days: 3, week: 7 } as const;
export type Freshness = keyof typeof FRESHNESS;

export const FILL_TOOL_NAME = "fill_card";

export const FILL_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: FILL_TOOL_NAME,
    description: "照这个模板的字段把这张卡填好交回。",
    parameters: {
      type: "object",
      properties: {
        title: {
          type: "object",
          description: "卡左上角的大标题，每张卡都要写：一两行话放 text，两行写换行；模板写着上面带一行小字的，小字放 lead。",
          properties: { lead: { type: "string" }, text: { type: "string" } },
          required: ["text"],
        },
        label: { type: "string", description: "左下角一行小字（13 字内）：为什么今天给他看。" },
        data: { type: "object", description: "模板的字段，键名照字段表。图的格子不写网址，写怎么找（见说明）。", additionalProperties: true },
        freshness: { type: "string", enum: ["today", "days", "week"], description: "这张卡的内容多久就旧了：today 只今天有用（比分、今天的事），days 两三天（新闻、新版本），week 一周内都算数（教程、做法）。" },
      },
      required: ["title", "data", "freshness"],
    },
  },
};

const FILL_SYSTEM = `你是 Sofy，把一件事填进卡片库里一个现成的模板：排版、颜色、图的位置都定好了，你只照字段表换上真内容。
- 只写材料里有的，名字、数、时间写具体。选填的写不出就不写；必填的写不出就照实少写，系统会换模板，不要编。
- 卡上只讲这件事本身，不写 App 能做什么（「看板能翻明细」「点开看更多」这类）。讲他自己的数时，提到哪天就写那天多少。
- 左上角大标题就是这张卡要他记住的那一点（照卡的标题缩短），读了知道和自己有什么关系、想点开；不换成产品名加动作、来源名（「某某说」「某某上线了」）。卡是写给他本人看的，要称呼就用「你」，不写「他」。
- 字数照上限，宁短勿长；标题放不下就换个更短的说法。两段话分两行写换行，不用｜、·、/ 拼。左下角那句不重复标题。
- 图的格子不写网址，写怎么找，可以几样一起写，系统都去找、挑最清楚最对得上的：
  {"find": "类", "q": "全名或原名"}：讲到的那样真东西，类是 book film series music podcast game app place dish species product person org art style 之一；
  {"about": ["english words", "english words"]}：两组拍得出来的具体英文词，不写抽象概念；
  {"page": true}：原文自己的配图。
  图拍的是这张卡讲的那件事本身，不拿句子里顺带提到的钟点、地方、动作去找。拍不出对得上的，选填的图格就不写。
- 标着【可配照片】的可以多写一个 image 字段（同上的找法），找到了就拿照片做底。
调用 fill_card 交回。`;

/** 写法有讲究、给一个格式看的类型。 */
const FORMAT_TYPES = new Set(["time", "date", "datetime", "duration", "money", "percent"]);

/** 字段表：一行一个字段，「键（类型，必填，最多几个字）：说明 例：…」，清单里的每一条缩进一层。 */
export function fieldLines(fields: CatalogField[], indent = ""): string[] {
  return fields.flatMap((field) => {
    const bits = [field.type === "object" ? "小结构" : field.type === "list" ? `清单${field.min !== undefined || field.max !== undefined ? ` ${field.min ?? 0} 到 ${field.max ?? "几"} 条` : ""}` : field.type, field.required ? "必填" : "选填", field.max && field.type === "text" ? `最多 ${field.max} 字` : "", field.values ? `只能是 ${field.values.join("、")}` : ""].filter(Boolean);
    // 只给写法有讲究的类型一个格式（钟点、日子、钱、比例、几个字段的一条）；字的例子不给：具体的例子会把模型带到那一类内容上去。
    const example = field.example === undefined || !FORMAT_TYPES.has(field.type) ? "" : ` 格式：${JSON.stringify(field.example).slice(0, 60)}`;
    const head = `${indent}- ${field.key}（${bits.join("，")}）${field.note ? `：${field.note}` : ""}${example}`;
    if (field.type === "object") return [head, ...fieldLines(field.fields ?? [], `${indent}  `)];
    if (field.type !== "list") return [head];
    if (typeof field.item === "string") return [`${head}（${field.item === "text" ? "每条是一句字，写成 [\"…\", \"…\"]" : `每条是 ${field.item}`}${field.itemMax ? `，每条最多 ${field.itemMax} 字` : ""}）`];
    return [head, ...fieldLines(field.item ?? [], `${indent}  `)];
  });
}

export interface FillInput {
  /** 写好的卡：标题、一两句、卡面原料（JSON），给模型看要填什么。 */
  draft: { title: string; detail?: string; face?: unknown };
  /** 这件事的原文：标题、出处、摘录、网址。 */
  material: string;
  language?: string;
  /** 能播的样子：找到的那段视频、节目叫什么（给模型对着写标题）。 */
  playing?: string;
}

/** 能播的样子里由后端填的格子（视频、音频，和视频的封面）：不给模型看。 */
function systemFilled(form: CatalogForm, field: CatalogField): boolean {
  return field.type === "media" || (form.playable === "video" && field.key === "poster");
}

export function fillMessages(form: CatalogForm, input: FillInput): ChatMessage[] {
  const sections = [
    input.language ? `卡上的字用${input.language}写。` : "",
    `模板 ${form.id} ${form.name}${form.photoBackground ? "【可配照片】" : ""}：${shortUse(form.use)}。`,
    `左上角大标题（必写）：${form.title.note ?? ""}${/每行最多/.test(form.title.note ?? "") ? "" : `最多两行、每行最多 ${perLineOf(form)} 字。`}`,
    // 视频封面是做好的版面、多半自带一堆字，卡上的字再多就乱：标题只写一行，不重复封面上的字。
    input.playing ? `${form.playable === "video" ? "视频" : "这一段音频"}和封面系统已经找好了，不用写：「${input.playing}」。${form.playable === "video" ? "封面多半自带字，标题只写一行短的，说看了能得到什么，不重复视频标题里的字。" : "标题写这段讲的是什么、听了能得到什么。"}` : "",
    `字段表：\n${fieldLines(form.fields.filter((field) => !systemFilled(form, field))).join("\n") || "（没有要写的字段，data 交空对象）"}`,
    `这张卡：\n标题：${input.draft.title}\n${input.draft.detail ? `说明：${input.draft.detail}\n` : ""}${input.draft.face ? `卡面原料：${JSON.stringify(input.draft.face).slice(0, 900)}` : ""}`,
    `原文：\n${input.material}`,
  ].filter(Boolean);
  return [
    { role: "system", content: FILL_SYSTEM },
    { role: "user", content: `${sections.join("\n\n")}\n\n调用 fill_card。` },
  ];
}

export interface Filled {
  title: CardEnvelope["title"];
  label?: string;
  data: Record<string, unknown>;
  freshness: Freshness;
}

/** 读模型交回的 fill_card：标题一律是大标题（没写交给 completeTemplate 拦）；字不对的留给 validateData。 */
export function parseFill(raw: string): Filled | undefined {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object") return undefined;
  const input = value as Record<string, unknown>;
  const data = input.data && typeof input.data === "object" && !Array.isArray(input.data) ? (input.data as Record<string, unknown>) : undefined;
  if (!data) return undefined;
  const rawTitle = (input.title && typeof input.title === "object" ? input.title : {}) as Record<string, unknown>;
  const text = typeof rawTitle.text === "string" ? rawTitle.text.trim().slice(0, 24) : "";
  const lead = typeof rawTitle.lead === "string" ? rawTitle.lead.trim().slice(0, 10) : "";
  const title: CardEnvelope["title"] = { style: "big", text, ...(lead ? { lead } : {}) };
  const label = typeof input.label === "string" && input.label.trim() ? input.label.trim() : undefined;
  const freshness = typeof input.freshness === "string" && input.freshness in FRESHNESS ? (input.freshness as Freshness) : "days";
  return { title, ...(label ? { label } : {}), data, freshness };
}

/** 填一个模板要用的：问模型、找一格的图、把挑中的图存好。测试里换成假的。 */
export interface FillDeps {
  ask(messages: ChatMessage[]): Promise<string>;
  find(spec: SlotSpec, slot: ImageSlot, photoGround: boolean, context: SlotContext, pages: Map<string, Promise<SlotCandidate[]>>): Promise<SlotPick | undefined>;
  settle(pick: SlotPick): Promise<Settled | undefined>;
  now: Date;
}

/** 默认的找法：slots.ts 的 findSlot，按格子定形状。 */
export function defaultFind(spec: SlotSpec, slot: ImageSlot, photoGround: boolean, context: SlotContext, pages: Map<string, Promise<SlotCandidate[]>>): Promise<SlotPick | undefined> {
  return findSlot(spec, shapeOf(slot, photoGround), context, pages);
}

export interface TemplateRequest {
  /** 写卡时排好的模板，前面的先试。 */
  forms: string[];
  input: FillInput;
  pageUrl?: string;
  /** 卡的用途和类型（配底色用，见 envelope.ts 的 purposeBackground）。 */
  job: string;
  kind: string;
  timed: boolean;
  object?: string;
  options?: SlotContext["options"];
  /** 已经用过的图（同一期别的卡用了的），不再用。 */
  used?: Set<string>;
  /** 这件事取到的能播的东西（shelf/playable）：能播的样子（4.1.2、5.1.2）照它填。 */
  playable?: PlayableMedia;
  /** 每个图格都一起找的：原文的图、写卡时点名的真东西（slots.ts 的 mergeSpecs）。 */
  defaults?: SlotSpec;
  /** 找图的经过记在这里（slots.ts 的 SlotContext.trace），日志用。 */
  trace?: string[];
  /**
   * 讲他自己的数（卡引用了账上的数，face.ledgerRefs）：不铺照片底。他的睡眠、花销没有「自己的照片」，按名字、按描述找来的图
   * （手表、一碗面）都是不相干的装饰。
   */
  ownData?: boolean;
  /** 讲他自己的数的卡：填好的字和账对不上的地方（账上没有的数、讲错的分类、大标题只讲了其中一天），有就打回重填（edition/ledger-refs.ts）。 */
  ledgerCheck?: (text: string, title: string, chart: boolean) => string[];
  /** 他账上记过的类别：图上的一串是这些类别时按大小排（byValue）。 */
  categories?: string[];
}

export interface TemplateResult {
  template?: TemplateFace;
  /** 每个试过的模板为什么没成（日志用，只写短码）。 */
  tried: { form: string; reason: string }[];
}

export async function fillTemplate(request: TemplateRequest, deps: FillDeps): Promise<TemplateResult> {
  const tried: TemplateResult["tried"] = [];
  const forms = [...new Set(request.forms)].map((id) => catalogForm(id)).filter((form): form is CatalogForm => !!form);
  for (const [rank, form] of forms.slice(0, MAX_TRIES).entries()) {
    const playing = form.playable ? playableFor(form, request.playable) : undefined;
    if (playing && "reason" in playing) {
      tried.push({ form: form.id, reason: `no_media:${playing.reason}` });
      continue;
    }
    const messages = fillMessages(form, { ...request.input, ...(playing ? { playing: playing.title } : {}) });
    // 标题太长、字段不合格的，把哪里不合格告诉模型、让它改一次。
    let outcome: Awaited<ReturnType<typeof completeTemplate>> | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const fix = outcome && "fix" in outcome ? outcome.fix : undefined;
      if (attempt > 0 && !fix) break;
      const asked = fix ? messages.map((message, index) => (index === messages.length - 1 ? { ...message, content: `${message.content as string}\n\n上一次填的不合格：${fix}。改好再调用 fill_card。` } : message)) : messages;
      const raw = await deps.ask(asked).catch(() => undefined);
      const filled = raw ? parseFill(raw) : undefined;
      if (!filled) {
        // 重填没交回能用的：照第一次没成的原因记。
        outcome ??= { reason: "no_fill" };
        break;
      }
      // 没成的模板占过的图放回去，给后面的模板（和这次重填）用。
      const reserved = new Set(request.used ?? []);
      outcome = await completeTemplate(form, filled, request, deps);
      if ("reason" in outcome && request.used) {
        request.used.clear();
        for (const key of reserved) request.used.add(key);
      }
      if (!("reason" in outcome)) break;
    }
    if (!outcome || "reason" in outcome) {
      tried.push({ form: form.id, reason: outcome?.reason ?? "no_fill" });
      continue;
    }
    return { template: { ...outcome, rank }, tried };
  }
  if (!forms.length) tried.push({ form: request.forms.join(",") || "-", reason: "no_known_form" });
  return { template: undefined, tried };
}

/**
 * 模型填好的一份：找图格、换成地址、校验、配底色和角落。必填的图格没找到、校验不过是 { reason }。
 * 照片做底（photoBackground）的模板，data.image 找到了就是照片底，没找到用这个样子自己的颜色。
 */
export async function completeTemplate(form: CatalogForm, given: Filled, request: TemplateRequest, deps: FillDeps): Promise<Omit<TemplateFace, "rank"> | { reason: string; fix?: string }> {
  let filled = given;
  // 标题照卡片库的格子量：几行、每行最多几个字（forms.json title.note）。放不下就换下一个模板（先量标题，量过再去找图），不让 App 截成「睡眠分期…」。
  // 大标题本来就是两行，换成换行。
  // 每张卡都是左上角大标题：没写标题的卡说不清自己，让模型补上。
  if (!filled.title.text) return { reason: "no_title", fix: `左上角大标题必写：${form.title.note ?? "一两行话说这张卡讲什么"}` };
  filled = { ...filled, title: { ...filled.title, text: unjoin(filled.title.text) } };
  if (!titleFits(form, filled.title.text)) return { reason: "title_too_long", fix: `标题「${filled.title.text.replace(/\n/g, " ")}」放不下，大标题最多两行、每行最多 ${perLineOf(form)} 个字，换个更短的说法，分两行时写换行` };
  // 折行时最后一行只剩一个字：照两行匀开，在标点、空格处断。
  filled = { ...filled, title: { ...filled.title, text: balanceTitle(filled.title.text, perLineOf(form)) } };
  // 卡片库里这个样子没有上面那行小字（note 里没写 lead）就不加：加了挤掉下面的内容（Pando 那张第 4 条露了个头）。
  if (filled.title.lead && !/lead/.test(form.title.note ?? "")) filled = { ...filled, title: { ...filled.title, lead: undefined } };
  const slots = imageSlots(form);
  const found = form.playable ? playableFor(form, request.playable) : undefined;
  if (found && "reason" in found) return { reason: `no_media:${found.reason}` };
  const playing = found;
  // 能播的样子：视频的底就是它的封面，不另找照片做底。
  const groundSlot: ImageSlot | undefined = form.photoBackground && !form.playable && !request.ownData && !slots.some((slot) => slot.key === "image" && slot.itemKey === undefined) ? { key: "image", type: "image", required: false } : undefined;
  const all = groundSlot ? [...slots, groundSlot] : slots;
  const data: Record<string, unknown> = structuredClone(filled.data);
  for (const field of form.fields) if (systemFilled(form, field)) delete data[field.key];
  const handed = new Map<string, SlotSpec>();
  if (playing) {
    data[playing.key] = playing.value;
    // 封面只用视频自己的；没有（B站的交给 App 取）就空着，不让这一格去原文、点名的东西里找。
    handed.set("poster", { given: playing.poster ? [playing.poster] : [] });
  }
  const context: SlotContext = { ...(request.pageUrl ? { pageUrl: request.pageUrl } : {}), ...(request.options ? { options: request.options } : {}), used: request.used ?? new Set(), trace: [] };
  const pages = new Map<string, Promise<SlotCandidate[]>>();
  const media: TemplateFace["media"] = [];
  const fill = async (slot: ImageSlot, spec: unknown, path: string, photoGround: boolean): Promise<string | undefined> => {
    // 写了网址的当原文的图（模型抄了原文的网址）；别的网址不认。
    const written = typeof spec === "string" ? (request.pageUrl && spec === request.pageUrl ? { page: true } : undefined) : parseSlotSpec(spec);
    // 顶层的格子加上这张卡本来就有的图（原文、点名的真东西）一起挑；清单里一条一张的不加（几条会挑到同一批图）。
    const parsed = handed.get(path) ?? (slot.itemKey === undefined ? mergeSpecs(written, request.defaults) : written);
    if (parsed && handed.has(path) && !parsed.given?.length) return undefined;
    // 清单里一条一张的只用它自己的找法：拿原文的图补第一条，会把讲别人的图配到这一条上。
    const used = parsed;
    let pick = parsed ? await deps.find(parsed, slot, photoGround, context, pages) : undefined;
    // 挑中的那张取回来是坏的（空的、不是图），换下一张再试一次：挑过的已经记在 used 里，再找不会挑回它。
    let settled = pick ? await deps.settle(pick) : undefined;
    if (pick && !settled && used) {
      pick = await deps.find(used, slot, photoGround, context, pages);
      settled = pick ? await deps.settle(pick) : undefined;
    }
    if (!pick || !settled) return undefined;
    media.push({ slot: path, from: pick.from, stored: settled.stored, validUntil: settled.validUntil, ...(pick.stock ? { stock: true } : {}) });
    return settled.src;
  };
  // 顶层的格子一个个找（它们之间要互相避开同一张图），清单里的一条条找。
  for (const slot of all) {
    const photoGround = slot === groundSlot || (form.photoBackground && slot.key === "image" && slot.itemKey === undefined);
    if (photoGround && request.ownData) {
      delete data[slot.key];
      continue;
    }
    if (slot.itemKey === undefined) {
      const src = await fill(slot, data[slot.key], slot.key, photoGround);
      if (src) data[slot.key] = src;
      else delete data[slot.key];
      continue;
    }
    const list = Array.isArray(data[slot.key]) ? (data[slot.key] as unknown[]) : [];
    const kept: unknown[] = [];
    for (const [index, entry] of list.entries()) {
      const spec = slot.itemKey === "" ? entry : (entry as Record<string, unknown> | undefined)?.[slot.itemKey];
      const src = await fill(slot, spec, `${slot.key}[${index}]${slot.itemKey ? `.${slot.itemKey}` : ""}`, false);
      // 清单里一条的图找不到：图是选填的（横条排行行首的小图），这一条留着不带图，App 画头一个字；
      // 必填的这一条去掉（「宫格」要正好四张，少了校验会拦下，降到下一个模板）。
      if (!src) {
        if (!slot.required && slot.itemKey && entry && typeof entry === "object") {
          const { [slot.itemKey]: _dropped, ...rest } = entry as Record<string, unknown>;
          kept.push(rest);
        }
        continue;
      }
      kept.push(slot.itemKey === "" ? src : { ...(entry as Record<string, unknown>), [slot.itemKey]: src });
    }
    data[slot.key] = kept;
  }
  const trace = context.trace?.join(",") || "-";
  if (all.length) request.trace?.push(`${form.id}:${trace}`);
  // 视频卡的底就是视频的封面，没有封面能走到这里的只有 B站（App 自己取），不算缺图。
  if (needsImage(form) && !media.length && form.playable !== "video") return { reason: `no_image:${trace}` };
  const checked = validateData(groundSlot ? { ...form, fields: [...form.fields, { key: "image", type: "image", required: false }] } : form, data);
  if (checked.errors.length) {
    // 只缺图（图格找不到能用的）让模型重填也没用，不花那一次；原因里带上哪几处不合格（只有字段名和字数，没有卡上的字），排查时看 templateTrail。
    const missing = checked.errors.filter((error) => error.endsWith("没找到图"));
    if (missing.length === checked.errors.length) return { reason: `no_image:${missing.map((error) => error.split(" ")[0]).join("+")}@${trace}` };
    return { reason: `invalid:${checked.errors.slice(0, 2).join("；")}`, fix: checked.errors.slice(0, 4).join("；") };
  }
  // 按日子排的图一律从早到晚。
  if (form.id.startsWith("1.")) {
    chronological(form, checked.data);
    byValue(form, checked.data, request.categories);
  }
  if (request.ledgerCheck) {
    const problems = request.ledgerCheck([filled.title.lead, filled.title.text, filled.label, JSON.stringify(checked.data)].filter(Boolean).join("\n"), [filled.title.lead, filled.title.text].filter(Boolean).join(" "), form.id.startsWith("1."));
    if (problems.length) return { reason: "ledger", fix: `和他的账对不上：${problems.join("；")}。数照账上原值写，讲分类只说那几天真记着的类` };
  }
  // 卡上有几条要点、事实、一句原话的，不挑只放得下标题的样子。
  if (substance(request.input.draft.face) && !Object.keys(checked.data).some((key) => key !== "image") && !form.playable) return { reason: "drops_content" };
  // 图表的数要是原文、搜到的材料里写着的（查不到就降档，不编）：模型照字段表补齐了几个数，这张图就是假的。
  // 卡面原料里的数（他自己的睡眠、步数、花销这类，写卡时就带在卡上）也算有出处。
  const grounds = `${request.input.material}\n${request.input.draft.title}\n${request.input.draft.detail ?? ""}\n${request.input.draft.face === undefined ? "" : JSON.stringify(request.input.draft.face)}`;
  if (form.id.startsWith("1.") && !numbersGrounded(checked.data, grounds)) return { reason: "ungrounded" };
  // 一组数全一样、或者只是一串个位数又找不到出处（三块各「1」：数的是条目个数），画出来什么都没说。
  if (form.id.startsWith("1.") && !seriesMeaningful(checked.data, grounds)) return { reason: "flat_numbers" };
  const photo = form.playable === "video" || (typeof checked.data.image === "string" && form.backgrounds.includes("photo") && (form.photoBackground || form.backgrounds.length === 1));
  const background = photo ? "photo" : colourFor(form, request.job, request.kind, request.timed);
  // 左下角那句和标题说的是一回事就不要（「Agent 底座刚开源」配「Agent 底座开源 拆解三大模块」）：重复一遍只是占地方，视频卡还压封面。
  const label = filled.label && width(filled.label) <= 13 && !repeats(filled.label, filled.title.text) ? filled.label : undefined;
  const corner: CardEnvelope["corner"] = form.corner.none
    ? request.object && form.corner.sticker && background !== "photo" && FACE_OBJECTS.includes(request.object) ? { type: "sticker", object: request.object } : { type: "none" }
    : form.corner.buttons[0]
      ? { type: "button", action: form.corner.buttons[0].action, text: playing && form.playable === "audio" && checked.data.positionSec === undefined ? "听" : form.corner.buttons[0].text }
      : { type: "none" };
  const fetchedAt = deps.now.toISOString();
  const days = FRESHNESS[filled.freshness];
  const contentUntil = new Date(deps.now.getTime() + days * 86_400_000).toISOString();
  return {
    form: form.id,
    background: background as CardEnvelope["background"],
    title: filled.title,
    ...(label ? { label } : {}),
    corner,
    data: checked.data,
    fetchedAt,
    validUntil: contentUntil,
    media,
  };
}

/**
 * 能播的样子要的那一段。视频只在官方的嵌入播放器里播，长短都能放（不另卡时长，免钥匙的路子本来也拿不到时长）；
 * 封面只用视频自己的（卡片库 4.1.2：没有封面不做）：拿原文的图、公司标志当封面，像配错了图（混元那张配了腾讯云的标志）。
 * B站例外：Workers 的出口被 B 站风控（412），服务器读不到封面，交给 App 在手机上按 bvid 用公开接口取，
 * media 里带上 bvid，封面格空着，别的图不顶替。
 * 音频要知道多长。字段照 App 画 4.1.2、5.1.2 的那份（envelope.ts 的 playableEnvelope）。拿不出来时 reason 说为什么（日志用）。
 */
export function playableFor(form: Pick<CatalogForm, "playable">, media: PlayableMedia | undefined): { key: string; value: Record<string, unknown>; title: string; poster?: SlotCandidate } | { reason: string } {
  if (form.playable === "video") {
    const video = media?.video;
    if (!video) return { reason: media?.audio ? "audio_only" : "no_video" };
    if (!video.poster && video.provider !== "bilibili") return { reason: "no_poster" };
    const upstream = video.poster ? upstreamOf(video.poster) : undefined;
    return {
      key: "media",
      value: { url: video.embed, page: video.url, provider: video.provider, ...(video.provider === "bilibili" ? { bvid: video.id, ...(!video.poster && video.alternates?.length ? { bvids: [video.id, ...video.alternates] } : {}) } : {}), ...(video.duration !== undefined ? { duration: video.duration } : {}) },
      title: video.title,
      ...(video.poster ? { poster: { src: video.poster, ...(upstream ? { upstream } : {}), kind: "cover", from: video.provider, prior: 3.5 } } : {}),
    };
  }
  if (form.playable === "audio") {
    const audio = media?.audio;
    if (!audio) return { reason: "no_audio" };
    if (!audio.duration) return { reason: "no_duration" };
    // App 只放 https 的（订阅源里的音频常写成 http，托管的地方大多两样都给）。
    return { key: "audio", value: { url: audio.url.replace(/^http:\/\//, "https://"), durationSec: audio.duration, ...(audio.openUrl ? { openUrl: audio.openUrl } : {}), ...(audio.preview ? { preview: true } : {}) }, title: [audio.show, audio.title].filter(Boolean).join("：") };
  }
  return { reason: "not_playable" };
}

/** 写好的卡面原料里有没有标题以外要说的：几条（items、facts）、一句原话、一个数。 */
export function substance(face: unknown): boolean {
  if (!face || typeof face !== "object") return false;
  const raw = face as { items?: { list?: unknown[] } | unknown[]; facts?: unknown[]; quote?: unknown; number?: unknown };
  const items = Array.isArray(raw.items) ? raw.items : raw.items?.list;
  return (items?.length ?? 0) >= 2 || (raw.facts?.length ?? 0) >= 2 || (typeof raw.quote === "string" && !!raw.quote.trim()) || !!raw.number;
}

/**
 * 图表里的数是不是材料里写着的：每个数（去掉千分位，按原样、一位小数、整数几种写法）在材料里找得到。
 * 十以内的整数不算（第几个高亮、第几步这类序号）。至少八成找得到才算数。
 */
export function numbersGrounded(data: unknown, material: string): boolean {
  const numbers: number[] = [];
  const walk = (value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value)) numbers.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(data);
  const checked = numbers.filter((value) => !(Number.isInteger(value) && Math.abs(value) <= 10));
  if (!checked.length) return true;
  const text = material.replace(/(\d),(?=\d{3})/g, "$1");
  const found = checked.filter((value) => {
    const forms = new Set([String(value), String(Math.abs(value)), Math.abs(value).toFixed(1), String(Math.round(Math.abs(value)))]);
    return [...forms].some((form) => new RegExp(`(?<![\\d.])${form.replace(".", "\\.")}(?![\\d])`).test(text));
  }).length;
  return found / checked.length >= 0.8;
}

/**
 * 图上按日子排的一串（每条的 label 都是日子：11/5、11月5日、）排成从早到晚，highlight 跟着那一条走。
 * 模型照卡上的字的顺序填（字里先说最近一天），柱子就倒着排了。跨年的（12 月和 1 月同在）1 月算后一年。
 */
export function chronological(form: CatalogForm, data: Record<string, unknown>): void {
  for (const field of form.fields) {
    const list = data[field.key];
    if (field.type !== "list" || !Array.isArray(list) || list.length < 2) continue;
    const keys = list.map((entry) => dayKey((entry as { label?: unknown } | null)?.label));
    if (keys.some((key) => key === undefined)) continue;
    const months = keys.map((key) => Math.floor(key! / 100));
    const wraps = Math.max(...months) - Math.min(...months) > 6;
    const order = list.map((entry, index) => ({ entry, index, key: keys[index]! + (wraps && months[index]! <= 6 ? 1200 : 0) })).sort((a, b) => a.key - b.key);
    if (order.every((item, index) => item.index === index)) continue;
    data[field.key] = order.map((item) => item.entry);
    const of = form.fields.find((candidate) => candidate.key === "highlight")?.of;
    if (typeof data.highlight === "number" && (!of || of === field.key)) {
      const moved = order.findIndex((item) => item.index === data.highlight);
      if (moved >= 0) data.highlight = moved;
    }
  }
}

/**
 * 图上一串各类的数按大小从大到小排，highlight 跟着那一条走：卡片库写明「从大到小」的清单一律排；别的只在每条都是他账上记过的类别时排
 *第几节、上午下午这种有自己先后的不排。
 */
export function byValue(form: CatalogForm, data: Record<string, unknown>, categories: string[] = []): void {
  for (const field of form.fields) {
    const list = data[field.key];
    if (field.type !== "list" || !Array.isArray(list) || list.length < 2) continue;
    const rows = list as { label?: unknown; value?: unknown }[];
    if (!rows.every((row) => row && typeof row.value === "number")) continue;
    if (rows.every((row) => dayKey(row.label) !== undefined)) continue;
    const ruled = /从大到小/.test(field.note ?? "");
    const ledger = categories.length > 0 && rows.every((row) => typeof row.label === "string" && categories.includes(row.label.trim()));
    if (!ruled && !ledger) continue;
    const order = rows.map((entry, index) => ({ entry, index })).sort((a, b) => (b.entry.value as number) - (a.entry.value as number) || a.index - b.index);
    if (order.every((item, index) => item.index === index)) continue;
    data[field.key] = order.map((item) => item.entry);
    const of = form.fields.find((candidate) => candidate.key === "highlight")?.of;
    if (typeof data.highlight === "number" && (!of || of === field.key)) {
      const moved = order.findIndex((item) => item.index === data.highlight);
      if (moved >= 0) data.highlight = moved;
    }
  }
}

/** 「11/5」「11月5日」「」「周四 11/5」→ 1105；不是日子的 undefined。 */
function dayKey(label: unknown): number | undefined {
  if (typeof label !== "string") return undefined;
  const match = /(?:\d{4}[-/.年])?(\d{1,2})\s*[-/.月]\s*(\d{1,2})日?/.exec(label);
  if (!match) return undefined;
  const month = Number(match[1]);
  const day = Number(match[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? month * 100 + day : undefined;
}

/**
 * 图表那一组数有没有在说事：每条都有 value 的那组（items、bars、points 这类）至少两条时，
 * 全一样的不算（比不出高低）；全是十以内的整数时，每条的数要在材料里紧跟着它的名字出现（「规划 3 步」），
 * 不然多半是模型数了几条、或者随手填的序号。没有这样一组数的不管。
 */
export function seriesMeaningful(data: unknown, material: string): boolean {
  const series: { label: string; value: number }[][] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      const rows = value.flatMap((item) => (item && typeof item === "object" && typeof (item as { value?: unknown }).value === "number" ? [{ label: String((item as { label?: unknown; name?: unknown; text?: unknown }).label ?? (item as { name?: unknown }).name ?? (item as { text?: unknown }).text ?? ""), value: (item as { value: number }).value }] : []));
      if (rows.length >= 2) series.push(rows);
      value.forEach(walk);
    } else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(data);
  // 从零起的瀑布图（1.3.6 起点是 0）：没有起点，只是把几笔加成一个合计，合计和分项画在一起比不出什么
  const start = (data as { start?: { value?: unknown }; steps?: unknown } | undefined)?.start;
  if (start && Array.isArray((data as { steps?: unknown }).steps) && start.value === 0) return false;
  const text = material.replace(/(\d),(?=\d{3})/g, "$1");
  return series.every((rows) => {
    if (rows.every((row) => row.value === rows[0]!.value)) return false;
    if (wholeWithParts(rows.map((row) => row.value))) return false;
    if (!rows.every((row) => Number.isInteger(row.value) && Math.abs(row.value) <= 10)) return true;
    return rows.every((row) => {
      const label = row.label.trim();
      if (!label) return false;
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`${escaped}[^\\d\\n]{0,12}(?<![\\d.])${Math.abs(row.value)}(?![\\d.])`).test(text);
    });
  });
}

/**
 * 一组里有一个数正好是别的几个加起来（「¥38 买东西、¥49 三笔、¥87 两天」）：合计和分项并排，不是同一个口径，比不出什么
 * 三个以上才判，差在 1% 以内（四舍五入）算相等。
 */
export function wholeWithParts(values: number[]): boolean {
  if (values.length < 3) return false;
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.some((value) => {
    const rest = total - value;
    return value > 0 && Math.abs(value - rest) <= Math.max(1, Math.abs(value) * 0.01);
  });
}

/**
 * 四色按这张卡的用途（和 envelope.ts 的 purposeBackground 一样的规矩）：到点要做的事红，学的、外面的新消息蓝，替他记住的黑，其余白；
 * 这个模板不收这个颜色就用它的默认底（默认是红或照片时换成白）。
 */
function colourFor(form: CatalogForm, job: string, kind: string, timed: boolean): string {
  const allowed = (FORM_BACKGROUNDS[form.id] as readonly string[] | undefined) ?? form.backgrounds;
  const wanted = job === "do" && timed ? "red" : job === "know" || kind === "study" ? "blue" : job === "keep" ? "black" : "white";
  if (allowed.includes(wanted)) return wanted;
  if (form.defaultBackground !== "red" && form.defaultBackground !== "photo") return form.defaultBackground;
  return allowed.find((bg) => bg === "white") ?? allowed.find((bg) => bg !== "photo") ?? "white";
}

/** 标题里拼两段的符号（竖线、间隔点、斜杠）换成换行；只拼成两段时才换，多段的照原样（量的时候会嫌长）。 */
export function unjoin(text: string): string {
  if (text.includes("\n")) return text;
  const parts = text.split(/\s*[｜|·•／]\s*|\s+\/\s+/).map((part) => part.trim()).filter(Boolean);
  return parts.length === 2 ? parts.join("\n") : text;
}

/** 这句话是不是在重复标题：它的词（汉字两两一组、英文词）六成以上在标题里。 */
export function repeats(line: string, title: string): boolean {
  const text = title.toLowerCase().replace(/\s+/g, "");
  const words = line.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [];
  const han = (line.match(/\p{Script=Han}+/gu) ?? []).flatMap((run) => [...run].slice(0, -1).map((char, index) => char + run[index + 1]));
  const terms = [...words, ...han];
  return terms.length > 0 && terms.filter((term) => text.includes(term)).length / terms.length >= 0.6;
}

/** 大标题一行放几个字：卡片库写明了照它，没写按 7（174pt 宽的卡、大标题字号，卡片库里大多是「两行、每行最多 7 字」）。 */
export function perLineOf(form: Pick<CatalogForm, "title">): number {
  return Number(/每行最多\s*(\d+)/.exec(form.title.note ?? "")?.[1] ?? 7);
}

/**
 * 大标题折行不留单字：模型没写换行、一行放不下、最后一行只剩一个字时，照两行匀开写上换行，
 * 优先断在标点、空格（放得下的话），不然从中间断。写了换行的照它。
 */
export function balanceTitle(text: string, perLine: number): string {
  if (text.includes("\n") || width(text) <= perLine) return text;
  const chars = [...text];
  const lines = Math.ceil(width(text) / perLine);
  const last = width(text) - (lines - 1) * perLine;
  if (lines !== 2 || last > 1) return text;
  const fitsAt = (index: number) => width(chars.slice(0, index).join("")) <= perLine && width(chars.slice(index).join("").trim()) <= perLine;
  const half = width(text) / 2;
  const breaks = chars.map((char, index) => (/[\s，、：；,:;·—-]/.test(char) ? index + 1 : -1)).filter((index) => index > 0 && index < chars.length && fitsAt(index));
  const middle = chars.findIndex((_, index) => width(chars.slice(0, index + 1).join("")) >= half) + 1;
  const at = breaks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] ?? middle;
  return `${chars.slice(0, at).join("").trim()}\n${chars.slice(at).join("").trim()}`;
}

/**
 * 标题放不放得下这个模板的格子：forms.json title.note 里写着「N 行、每行最多 M 字」（英文、数字算半个字）。
 * 没写每行几个字的按两行、每行 7 字量。
 * 模型写了换行就按它的行量，没写就按总字数量。
 */
export function titleFits(form: Pick<CatalogForm, "title">, text: string): boolean {
  const note = form.title.note ?? "";
  const perLine = perLineOf(form);
  const linesText = /([1-4一二两三四])\s*(?:到\s*[1-4一二两三四]\s*)?行/.exec(note)?.[0] ?? "2 行";
  const digits: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4 };
  const counts = [...linesText.matchAll(/[1-4一二两三四]/g)].map((match) => digits[match[0]] ?? Number(match[0]));
  const lines = Math.max(...counts, 1);
  const given = text.split("\n").map((line) => line.trim()).filter(Boolean);
  if (given.length > 1) return given.length <= lines && given.every((line) => width(line) <= perLine);
  return width(text) <= lines * perLine;
}
