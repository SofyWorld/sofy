import type { ChatMessage, ToolDefinition } from "../../../../platform/llm.ts";
import type { PlayableSubject } from "../../playable/rules.ts";
import { catalogForm, menuText } from "./catalog.ts";

/**
 * 挑模板。所有内容卡（今天页编一期写的、对话里递的、计划和日程写的）
 * 写好以后都在这里挑一次（templater.ts），挑完同一条路：按格子找视频、图、数，照模板填（fill.ts）。
 *
 * 按需加载：这一步只看短目录（catalog.ts 的 menuText，一行一个），挑中以后填的那一步才拿那一个模板的全部规格。
 */

const FORMS_FIELD = {
  type: "array",
  maxItems: 3,
  items: { type: "string" },
  description: "三个模板编号，最好的在前，最后一个不靠找东西也能成。",
};

const PLAY_FIELD = {
  type: "object",
  description: "挑了 4.1.2 或 5.1.2 才写：去哪找这一段。",
  properties: {
    kind: { type: "string", enum: ["video", "podcast", "song"] },
    q: { type: "string", description: "搜索词，用这件事里的真名字（产品、人、比赛、节目名），用卡片的语言。" },
    q_en: { type: "string", description: "q 不是英文时，同一件事的英文搜索词。" },
    by: { type: "string", description: "多半是谁发的（官方的公司、球队、节目名），不确定不写。" },
  },
  required: ["kind", "q"],
};

const NUMBERS_FIELD = { type: "string", description: "挑了图表（1.x）才写：画这张图要的那几个数去哪找，一句搜索词，按图上的空位写（哪几个月、哪几家）。" };

const APP_FIELD = { type: "string", description: "讲的是某个 App、软件、网站时写它的正式名字，配图用它的官方截图。" };

/** 挑模板时说的 App 名。 */
export function pickedApp(raw: Record<string, unknown>): string | undefined {
  return typeof raw.app === "string" && raw.app.trim() ? raw.app.trim().slice(0, 40) : undefined;
}

/** 挑的模板编号，认不出的不要。 */
export function pickedForms(raw: Record<string, unknown>): string[] {
  // 模型常把目录里那一行照抄回来（「3.1.1 照片铺满」「【要图】6.1.10」），只认里面的编号；一个字符串里写了几个也都认
  const list = Array.isArray(raw.forms) ? raw.forms : typeof raw.forms === "string" ? [raw.forms] : [];
  const ids = list.flatMap((entry) => (typeof entry === "string" ? (entry.match(/\d+\.\d+\.\d+/g) ?? []) : []));
  return [...new Set(ids)].slice(0, 3);
}

/** 挑模板时说的去哪找能播的那一段，不对的不要。 */
export function pickedPlay(raw: Record<string, unknown>): PlayableSubject | undefined {
  const play = raw.play && typeof raw.play === "object" ? (raw.play as Record<string, unknown>) : undefined;
  const q = typeof play?.q === "string" ? play.q.trim().slice(0, 80) : "";
  if (!q) return undefined;
  const by = typeof play?.by === "string" && play.by.trim() ? play.by.trim().slice(0, 60) : undefined;
  // 重套时沿用的是上次存在卡上的（PlayableSubject 的写法 qEn），模型交的是 q_en。
  const rawEn = play?.q_en ?? play?.qEn;
  const en = typeof rawEn === "string" && rawEn.trim() && rawEn.trim() !== q ? rawEn.trim().slice(0, 80) : undefined;
  return play?.kind === "podcast" ? { kind: "podcast", q } : play?.kind === "song" ? { kind: "song", q } : { kind: "video", q, ...(by ? { by } : {}), ...(en ? { qEn: en } : {}) };
}

/** 挑模板时说的找数的搜索词。 */
export function pickedNumbersQuery(raw: Record<string, unknown>): string | undefined {
  return typeof raw.numbers_q === "string" && raw.numbers_q.trim() ? raw.numbers_q.trim().slice(0, 80) : undefined;
}

export const PICK_TOOL_NAME = "pick_template";

export const PICK_TEMPLATE_TOOL: ToolDefinition = {
  type: "function",
  function: {
    name: PICK_TOOL_NAME,
    description: "交回挑的模板和去哪找素材。",
    parameters: { type: "object", properties: { forms: FORMS_FIELD, play: PLAY_FIELD, numbers_q: NUMBERS_FIELD, app: APP_FIELD }, required: ["forms"], additionalProperties: false },
  },
};

const PICK_SYSTEM = `你是 Sofy，替一张卡从卡片库里挑呈现的样子。卡片库是武器库：先想这件事用哪种样子给他看最好（一段视频、一张精致的数据图、一张好照片配一句话、一张条目卡……），挑最合适的那种；它要的视频、图、数，系统按格子去找，不看手上现在有没有。
有人拍过的事（发布会、比赛、演示、表演、教程），最好的样子多半就是那段视频（4.1.2）；一档节目就是那段音频（5.1.2）。挑了才去找。
图表要对着原料里实际有的数挑：要好几天、几周、几个月的（每天一根、走势线、日历），原料里得真有那么多天的数；只有一天、一次的（一晚分成的几段、今天的几项），挑画一次的图。他自己的数（睡眠、步数、花销）网上搜不到，原料里没有的就是没有。
卡片库：
${menuText()}`;

/**
 * 原料里的数是什么形状：最长的一组几条、涉及几天。
 * 只数不猜，告诉挑的模型，它对着目录里每个图表要的形状挑。
 */
export function materialShape(face: unknown): string | undefined {
  let longest = 0;
  let numbers = 0;
  const walk = (value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value)) numbers += 1;
    else if (Array.isArray(value)) {
      if (value.some((entry) => typeof entry === "number" || (entry && typeof entry === "object" && Object.values(entry).some((field) => typeof field === "number")))) longest = Math.max(longest, value.length);
      value.forEach(walk);
    } else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(face);
  if (!numbers) return undefined;
  const text = JSON.stringify(face);
  const days = new Set([...(text.match(/\d{4}-\d{2}-\d{2}/g) ?? []), ...(text.match(/\d{1,2}月\d{1,2}日/g) ?? [])]).size;
  return `卡面原料里有 ${numbers} 个数${longest >= 2 ? `，最长的一组 ${longest} 条` : "，没有成组的"}${days ? `，涉及 ${days} 天` : ""}。`;
}

/** 一张写好的卡：标题、一两句、卡面原料、原文；missed 是上一次挑的图表为什么没填成（templater.ts 重挑时给）。 */
export function pickTemplateMessages(card: { title: string; detail?: string; face?: unknown; url?: string }, onShelf?: Map<string, number>, missed?: string): ChatMessage[] {
  const used = [...(onShelf ?? [])].map(([form, count]) => `${form} ${catalogForm(form)?.name ?? ""}${count > 1 ? ` ×${count}` : ""}`.trim());
  const lines = [`标题：${card.title}`, card.detail ? `说明：${card.detail}` : "", card.face ? `卡面原料：${JSON.stringify(card.face).slice(0, 900)}` : "", materialShape(card.face) ?? "", card.url ? `原文：${card.url}` : "", used.length ? `主控台上别的卡已经用了：${used.join("、")}（一屏不重样）。` : "", missed ?? ""].filter(Boolean);
  return [
    { role: "system", content: PICK_SYSTEM },
    { role: "user", content: `${lines.join("\n")}\n\n调用 pick_template。` },
  ];
}

/** 图表没填成是因为数不对（原料里没有、凑出来比不出高低、条数不够），不是图、标题这类别的原因。 */
export function missedForData(reason: string): boolean {
  return reason === "ungrounded" || reason === "flat_numbers" || reason.startsWith("invalid:");
}

/** 重挑时告诉模型上一次挑的哪几个图表因为数不对没成。 */
export function missedLine(forms: string[]): string {
  return `上一次挑的 ${forms.map((id) => `${id} ${catalogForm(id)?.name ?? ""}`.trim()).join("、")} 都没画成：原料里没有它们要的那种数。照原料里实际有的数重挑，别再挑这几个。`;
}
