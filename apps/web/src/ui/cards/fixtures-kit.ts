import type { CardAction, CardBody } from "@sofy/protocol";
import type { ChartModel, Eyebrow } from "@sofy/client/cards/anatomy";

/** 卡片样张共用的：样张的形状和按「现在」算时间的几个小工具。 */

export interface CardFixture {
  id: string;
  /** 样张页上这张卡在看什么（只给样张页）。 */
  note: string;
  card: CardBody;
}

/** 协议里还没有关系、结构、分布这几种块：样张直接拿图画（和 iPhone 的 LabChartCard 一样）。 */
export interface ChartFixture {
  id: string;
  note: string;
  eyebrow: Eyebrow;
  title: string;
  model: ChartModel;
}

export interface CardFixtures {
  /** 对话里的图卡：每种内容块、折叠、贴纸。 */
  chat: CardFixture[];
  /** 事卡：钟点、几号、取件码、钟和日历贴纸，五种任务色，物件和水印，按住完成，连续天数，下面接一块。 */
  events: CardFixture[];
  /** 书单、在追的事。 */
  books: CardFixture[];
  /** 按钮：回话、复制、打开链接、去世界、加日历；只有一个链接时整张卡就是入口。 */
  actions: CardFixture[];
  /** 方块：只露名字和一行灰字。 */
  tiles: CardFixture[];
  /** 主控台上的卡：底下写几点更新。 */
  hub: CardFixture[];
  /** 近期里折起来的一组。 */
  recent: { today: CardBody[]; tomorrow: CardBody[] };
  /** 点开以后的那一页。 */
  details: CardFixture[];
  /** 第一版的日程、计划、整理，经 legacyCard 读成卡。 */
  legacy: CardFixture[];
  /** 关系、结构、分布（还有步骤、柱子、进度三种在上面的卡里）。 */
  charts: ChartFixture[];
}

export function action(id: string, title: string, verb: CardAction["do"], primary = false, value?: string): CardAction {
  return { id, title, style: primary ? "primary" : "secondary", do: verb, ...(value !== undefined ? { value } : {}) };
}

/** 这台设备上某天某个钟点。 */
export function at(now: Date, days: number, hour: number, minute = 0): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, minute);
}

/** 今天这个钟点还没到就是今天，过了就是明天。 */
export function upcoming(now: Date, hour: number, minute = 0): Date {
  const today = at(now, 0, hour, minute);
  return today.getTime() > now.getTime() ? today : at(now, 1, hour, minute);
}

/** 贴纸上的 YYYY-MM-DD。 */
export function ymd(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function hoursAgo(now: Date, hours: number): string {
  return new Date(now.getTime() - hours * 3_600_000).toISOString();
}
