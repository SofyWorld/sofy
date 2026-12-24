import type { CardBody } from "@sofy/protocol";
import type { ThingTopic } from "./topic.ts";

/**
 * 卡的底色，四选一：墨 #111114、白、克莱因蓝 #002FA7、镉红 #D63A16。
 * 有主图时主图铺满，底色是没图时的样子。
 */
export type ThingGround = "ink" | "paper" | "klein" | "cadmium";

export function groundForTopic(topic: ThingTopic): ThingGround {
  switch (topic) {
    case "study":
      return "klein";
    case "work":
      return "cadmium";
    case "health":
    case "interest":
      return "ink";
    default:
      return "paper";
  }
}

/** 一张卡的用途，从后端排版（compose.layout 的 job、kind、paper）和卡本身读出来。 */
export interface GroundPurpose {
  job?: string;
  kind?: string;
  paper?: string;
  timedToday?: boolean;
  proactive?: boolean;
  external?: boolean;
}

/**
 * 一张卡自己的底色：今天要做、有时间的事红；学习和外面来的消息蓝；Sofy 自己的观察黑；其余白。
 * 后端的 paper 给了更明确的信号（剧和电影的黑卡）时听后端。
 */
export function pickGround(purpose: GroundPurpose): ThingGround {
  const { job, kind, paper } = purpose;
  if (paper === "ink" && job !== "do") return "ink";
  if (purpose.timedToday && (job === undefined || job === "do")) return "cadmium";
  if (kind === "study" || job === "know") return "klein";
  if (job === undefined && purpose.external) return "klein";
  if (purpose.proactive && (job === undefined || job === "track" || job === "keep")) return "ink";
  if (paper === "field") return kind === "life" || kind === "rest" ? "ink" : "klein";
  return "paper";
}

type Layout = { [key: string]: unknown };

function asLayout(value: unknown): Layout | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Layout) : undefined;
}

/** 卡的排版描述（compose.layout）。 */
export function composeLayout(card: CardBody): Layout | undefined {
  const compose = asLayout(card.compose);
  return asLayout(compose?.layout) ?? compose;
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** 对话或后台来的一张卡的用途。 */
export function purposeOf(card: CardBody, now: Date): GroundPurpose {
  const layout = composeLayout(card);
  const blocks = Array.isArray(layout?.blocks) ? (layout.blocks as Layout[]) : [];
  const assets = Array.isArray(layout?.assets) ? (layout.assets as Layout[]) : [];
  const whenText = card.event?.start ?? card.remind?.at;
  const when = whenText ? new Date(whenText) : undefined;
  const external =
    blocks.some((block) => block?.type === "source") ||
    assets.some((asset) => ["page", "video", "news"].includes(String(asset?.key ?? "").split("|")[0] ?? ""));
  return {
    job: typeof layout?.job === "string" ? layout.job : undefined,
    kind: typeof layout?.kind === "string" ? layout.kind : undefined,
    paper: typeof layout?.paper === "string" ? layout.paper : undefined,
    timedToday: when ? when > now && sameDay(when, now) : false,
    proactive: card.hubOnly === true,
    external,
  };
}

/**
 * 一屏的底色：红最多一张（第一张留着），三张以上全是一个色时把没照片的第二张换掉，保证混排。
 * photo 标着哪几张铺了照片（照片盖住底色，不参与换色）。
 */
export function balanceGrounds(grounds: readonly ThingGround[], photo: readonly boolean[] = []): ThingGround[] {
  const out = [...grounds];
  let redSeen = false;
  out.forEach((ground, index) => {
    if (ground !== "cadmium") return;
    if (redSeen) out[index] = "paper";
    else redSeen = true;
  });
  const painted = out.map((_, index) => index).filter((index) => !photo[index]);
  const first = painted[0];
  if (painted.length >= 3 && first !== undefined && painted.every((index) => out[index] === out[first])) {
    const color = out[first];
    out[painted[1]!] = color === "paper" ? "ink" : "paper";
    if (painted.length >= 5) out[painted[3]!] = color === "klein" ? "ink" : "klein";
  }
  return separateGrounds(out, photo);
}

/**
 * 同色不挨着：两列排，一张的左右（前一张）和上面（前两张）是邻居。和邻居撞色的深底换成邻居都没用的那一色；
 * 白纸撞白纸不换，红不动。
 */
export function separateGrounds(grounds: readonly ThingGround[], photo: readonly boolean[] = []): ThingGround[] {
  const out = [...grounds];
  const isPhoto = (index: number) => photo[index] === true;
  for (let index = 0; index < out.length; index++) {
    const ground = out[index]!;
    if (isPhoto(index) || ground === "paper" || ground === "cadmium") continue;
    const neighbours = [index - 1, index - 2].filter((at) => at >= 0 && !isPhoto(at)).map((at) => out[at]!);
    if (!neighbours.includes(ground)) continue;
    const after = index + 1 < out.length && !isPhoto(index + 1) ? out[index + 1] : undefined;
    const swap = (["ink", "klein", "paper"] as const).find((candidate) => !neighbours.includes(candidate) && candidate !== after);
    if (swap) out[index] = swap;
  }
  return out;
}
