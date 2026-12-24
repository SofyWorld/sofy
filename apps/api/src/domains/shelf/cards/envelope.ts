import type { Card } from "../shelf.ts";
import { cut, type CardInfo } from "./info.ts";
import { FACE_OBJECTS, objectFor } from "./layout.ts";
import { FORM_BACKGROUNDS } from "./form-backgrounds.ts";

/**
 * 样子信封和兜底的样子。
 *
 * 卡都照卡片库的模板出。
 * 这里只剩两样：模板还没套好（刚放上、后台在套）或一个都套不成时，按卡上已有的字用代码出一个字的样子（fallbackEnvelope）；
 * 和整屏配色（balanceEnvelopes）。以前在这里按取到的图挑照片、封面、视频的那套删了，图和视频都归模板那条路。
 *
 * 只出 App 已经做好、字段和这里对得上的那几种（FORMS）；每种的底色、标题样式、角落、字数照 forms.json，
 * envelope.test.ts 拿 forms.json 逐条核对。
 */

export type Background = "black" | "white" | "blue" | "red" | "photo";

export interface CardEnvelope {
  form: string;
  background: Background;
  /** 左上角大标题：每张卡都有；lead 只给卡片库里写着带一行小字的样子。 */
  /** unit：大数后面的单位（App 的 CardFormEnvelope 读 title.unit），只在大数本身是标题时给。 */
  title: { style: "big"; lead?: string; text: string; unit?: string };
  label?: string;
  corner: { type: "none" } | { type: "sticker"; object: string } | { type: "button"; action: string; text: string };
  data: Record<string, unknown>;
}

interface FormRule {
  backgrounds: Background[];
  /** 这种样子在 forms.json 里的默认底。 */
  defaultBackground: Background;
  sticker: boolean;
}

/** 这里会出的样子（forms.json 的 style.background、style.default.background、corner.sticker）。 */
export const FORMS: Record<string, FormRule> = {
  "2.1.1": { backgrounds: ["white", "black", "blue", "red", "photo"], defaultBackground: "red", sticker: true },
  "2.1.2": { backgrounds: ["white", "black", "blue", "red", "photo"], defaultBackground: "black", sticker: true },
  "2.1.4": { backgrounds: ["white", "black", "blue", "red", "photo"], defaultBackground: "blue", sticker: false },
  "2.2.1": { backgrounds: ["white", "black", "blue", "photo"], defaultBackground: "white", sticker: false },
};

const length = (text: string) => [...text].length;
const fits = (text: string | undefined, max: number): text is string => !!text && length(text) <= max;

/**
 * 兜底的样子：只用卡上已有的字（一个带说明的数、几条要点、一句有出处的原话、一句大字），四色底。都放不进是 undefined，
 * App 照积木（arrange.ts）画。两方、前后变化、码、地点、天气、打卡格、进度这几种有自己专门的积木，不出信封。
 */
export function fallbackEnvelope(info: CardInfo, card: Pick<Card, "title" | "detail" | "object">, timed: boolean): CardEnvelope | undefined {
  if (info.sides || info.code || info.place || info.progress !== undefined || info.change) return undefined;
  const label = cut(info.context, 13);
  const named = card.object?.name && FACE_OBJECTS.includes(card.object.name) ? card.object.name : undefined;
  const object = objectFor(named, `${card.title} ${card.detail ?? ""} ${info.headline ?? ""} ${info.context ?? ""}`);
  const make: Make = (form, title, data) => {
    const background = purposeBackground(form, info, timed);
    return { form, background, title, ...(label ? { label } : {}), corner: object && FORMS[form]!.sticker ? { type: "sticker", object } : { type: "none" }, data };
  };
  return numberEnvelope(info, make, `${info.headline ?? ""} ${info.context ?? ""} ${card.detail ?? ""} ${card.title}`) ?? listEnvelope(info, make) ?? quoteEnvelope(info, make) ?? bigWords(info, make);
}

type Make = (form: string, title: CardEnvelope["title"], data: Record<string, unknown>) => CardEnvelope;

/** 一句要他记住的原话，知道出处才出（2.1.4 一句引语）：标题说这句话是什么，原话在下面。 */
function quoteEnvelope(info: CardInfo, make: Make): CardEnvelope | undefined {
  if (!info.quote || !fits(info.quote, 16) || !info.source || !fits(info.source, 13) || !fits(info.headline, 14)) return undefined;
  return make("2.1.4", { style: "big", text: info.headline }, { quote: info.quote, source: info.source });
}

/** 一个带单位或说明的数：2.1.2 一个大数。光一个数不当主角。 */
function numberEnvelope(info: CardInfo, make: Make, text = ""): CardEnvelope | undefined {
  const value = info.number?.value.trim();
  const lead = info.number?.label?.trim();
  if (!value || !fits(lead, 8)) return undefined;
  const kind = /^\d{1,2}:\d{2}$/.test(value) ? "clock" : /^\d{1,4}$/.test(value.replace(/[.,]/g, "")) && value.length <= 5 ? "score" : /^[0-9-]{1,8}$/.test(value) ? "code" : undefined;
  if (!kind) return undefined;
  // 光秃秃的一两位整数多半是在数条目，撑不起一张卡；比分除外。
  // 三位以上的（「今天走了 8200」）本身就是量出来的数。
  if (kind === "score" && info.kind !== "move" && value.replace(/[.,]/g, "").length < 3) return undefined;
  const subline = fits(info.headline, 13) ? info.headline : undefined;
  const unit = kind === "score" ? unitAfter(value, text) : undefined;
  return make("2.1.2", { style: "big", lead, text: value, ...(unit ? { unit } : {}) }, { kind, value, ...(subline ? { subline } : {}) });
}

/**
 * 卡上的字里这个数后面跟的单位（「38.5 元」「¥38.5」「8200 步」）：大数后面带上，不写成孤零零的「38.5」。
 * 只认常见的量词，认不出不加。
 */
export function unitAfter(value: string, text: string): string | undefined {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`[¥￥]\\s*${escaped}(?![\\d.])`).test(text)) return "元";
  const after = new RegExp(`(?<![\\d.])${escaped}\\s*(元|块|美元|分钟|小时|公里|千卡|公斤|步|次|页|个|%)`).exec(text)?.[1];
  return after === "块" ? "元" : after;
}

/** 几条没有先后的：2.2.1 要点（两到四条）。标题两行、每行七字。有先后的步骤见下面。 */
function listEnvelope(info: CardInfo, make: Make): CardEnvelope | undefined {
  const list = info.items?.list;
  if (!list || !fits(info.headline, 14)) return undefined;
  const title = { style: "big" as const, text: info.headline };
  // 纯文字的步骤（2.3.1）并进了带图的 3.3.2（卡片库合并，forms.json mergedInto）：3.3.2 每一步要一张图，
  // 这里拿不出来就不出信封，交给积木画步骤。
  if (info.items!.ordered) return undefined;
  if (list.length < 2 || !list.every((item) => fits(item.label, 10))) return undefined;
  return make("2.2.1", title, { items: list.map((item) => ({ text: item.label, ...(fits(item.note, 14) ? { detail: item.note } : {}) })) });
}

/**
 * 2.1.1 一句大字：整句八个字以内就整句；长的留第一个断处前面那半句（四到八个字），后半句写在左下角。
 * 原来一律退回纯字积木。
 */
function bigWords(info: CardInfo, make: Make): CardEnvelope | undefined {
  const headline = info.headline;
  // 一句大字只放得下标题：卡上还有几条事实、要点、原话的，不拿它把这些藏掉（发卡前的关卡）。
  if (!headline || hasSubstance(info)) return undefined;
  if (length(headline) <= 8) return make("2.1.1", { style: "big", text: headline }, {});
  const [clause, ...rest] = headline.split(/[，。；：！？,;:]/u).map((part) => part.trim());
  // 截成前半句会把别的内容（几条事实、一句原话、几条要点）一起丢掉：有这些就不截，交给积木画全（「混元 Hy4」一张空卡）。
  if (!fits(clause, 8) || length(clause) < 4) return undefined;
  const tail = cut(rest.filter(Boolean).join("，"), 13);
  const envelope = make("2.1.1", { style: "big", text: clause }, {});
  return info.context || !tail ? envelope : { ...envelope, label: tail };
}

/** 卡上除了标题还有要说的：几条事实、要点、一句原话或一个数。只出标题的样子会把这些丢掉。 */
function hasSubstance(info: CardInfo): boolean {
  return !!(info.facts?.length || info.items?.list.length || info.quote || info.number);
}

/**
 * 四色按这张卡的用途：到点要做的事红（一期只留一张，见 balanceEnvelopes），学的、外面的新消息蓝，
 * Sofy 替他留着、记住的黑，其余白。这种样子不收这个颜色就用它的默认底。
 */
function purposeBackground(form: string, info: CardInfo, timed: boolean): Background {
  const rule = FORMS[form]!;
  const wanted: Background = info.job === "do" && timed ? "red" : info.job === "know" || info.kind === "study" ? "blue" : info.job === "keep" ? "black" : "white";
  if (rule.backgrounds.includes(wanted)) return wanted;
  return rule.defaultBackground === "red" || rule.defaultBackground === "photo" ? (rule.backgrounds.find((bg) => bg === "white") ?? rule.backgrounds[0]!) : rule.defaultBackground;
}

/**
 * 整屏配色。layouts 按 App 摆的顺序。
 * 1. 红只留第一张（一屏一处红）。
 * 2. 同色不挨着：App 两列排，前一张是左右邻居，前两张是同一列上面那张，和它们哪张同色就换成这种样子收的另一种底，
 *    挑这一屏用得最少、也不和后面撞的；三色躲不开四个邻居时，先保证不和前一张、上一张撞，后面的轮到它时再换。
 * 3. 卡够多（六张以上带信封的）时黑、白、蓝都要有：缺哪色，找一张收这色、换了也不和邻居撞的卡换过去。
 * 照片底不动（照片是素材，不是配色），没有信封的卡不参与，只按顺序隔开。只在 forms.json 允许的底里换（form-backgrounds.ts）。
 */
export function balanceEnvelopes<T extends { form?: unknown; background?: unknown } | undefined>(layouts: T[]): T[] {
  const out = layouts.map((layout) => (layout ? { ...layout } : layout)) as T[];
  const colours = ["white", "black", "blue", "red"] as const;
  const allowed = (layout: T): readonly Background[] => (layout && typeof layout.form === "string" ? (FORM_BACKGROUNDS[layout.form] ?? []) : []);
  const isColour = (layout: T) => !!layout && typeof layout.form === "string" && colours.includes(layout.background as (typeof colours)[number]);
  const bgAt = (index: number) => (index >= 0 && index < out.length ? (out[index]?.background as string | undefined) : undefined);
  const counts = () => {
    const tally = new Map<string, number>();
    for (const layout of out) if (isColour(layout)) tally.set(layout!.background as string, (tally.get(layout!.background as string) ?? 0) + 1);
    return tally;
  };
  const near = (index: number) => [index - 2, index - 1, index + 1, index + 2].map(bgAt);
  const set = (index: number, background: Background) => {
    (out[index] as { background?: unknown }).background = background;
  };
  let red = false;
  out.forEach((layout, index) => {
    if (!isColour(layout) || layout!.background !== "red") return;
    if (!red) {
      red = true;
      return;
    }
    const swap = (["white", "black", "blue"] as const).find((bg) => allowed(layout).includes(bg) && bg !== bgAt(index - 1) && bg !== bgAt(index - 2)) ?? (allowed(layout).find((bg) => bg !== "red" && bg !== "photo") as Background | undefined);
    if (swap) set(index, swap);
  });
  out.forEach((layout, index) => {
    if (!isColour(layout) || (layout!.background !== bgAt(index - 1) && layout!.background !== bgAt(index - 2))) return;
    const tally = counts();
    const usable = allowed(layout).filter((bg): bg is Background => bg !== "photo" && bg !== "red");
    // 先躲开前后左右四张；不够就让着后面的（轮到它时再换），前一张和上一张一定要躲。
    const ranks = [[-2, -1, 1, 2], [-2, -1, 1], [-2, -1], [-1]].map((offsets) => usable.filter((bg) => !offsets.some((offset) => bgAt(index + offset) === bg)));
    const options = ranks.find((rank) => rank.length) ?? [];
    const pick = options.sort((a, b) => (tally.get(a) ?? 0) - (tally.get(b) ?? 0))[0];
    if (pick && pick !== layout!.background) set(index, pick);
  });
  if (out.filter(isColour).length >= 6) {
    for (const colour of ["white", "black", "blue"] as const) {
      if (counts().has(colour)) continue;
      const tally = counts();
      const index = out.findIndex((layout, at) => isColour(layout) && layout!.background !== "red" && (tally.get(layout!.background as string) ?? 0) > 1 && allowed(layout).includes(colour) && !near(at).includes(colour));
      if (index >= 0) set(index, colour);
    }
  }
  return out;
}
