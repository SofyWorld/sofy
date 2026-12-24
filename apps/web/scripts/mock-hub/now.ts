import type { CardBody, EditionView, FeedBody, ReminderView, ServerMessage, TrackedMetricView } from "@sofy/protocol";
import { balanceEdition } from "../../../api/src/domains/shelf/cards/arrange.ts";
import { composeCard } from "../../../api/src/domains/shelf/cards/compose.ts";
import type { Card as ShelfCard } from "../../../api/src/domains/shelf/shelf.ts";
import type { HubMock } from "./types.ts";

/**
 * 近期的模拟数据：林一这周六考雅思，明早字节二面，周六搬家。时间都按上海算，跟着模拟后端起来的那一刻排。
 * 默认有一期（这一期的卡、今天的提醒、这几天的计划、之后的事、之前几期都有）；
 * MOCK_NOW=plain 没有编过一期（看 Sofy 递来的卡自己排的样子），MOCK_NOW=empty 什么都没有（看空态）。
 * 收起封面会把这一期收掉（和线上一样），近期退回没有一期的样子。
 */

const MODE = process.env.MOCK_NOW ?? "edition";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ZONE_OFFSET = 8 * HOUR;

/** 上海那天的零点（相对今天差几天）。 */
function dayStart(now: number, offset: number): number {
  const local = now + ZONE_OFFSET;
  return local - (local % DAY) - ZONE_OFFSET + offset * DAY;
}

/** 上海某天的几点几分。 */
function at(now: number, offset: number, hour: number, minute = 0): number {
  return dayStart(now, offset) + hour * HOUR + minute * MINUTE;
}

/** 今天还没到的一个钟点：从现在过 40 分钟到今晚 23:40 之间按比例取，整 5 分。太晚了就往后推，过了零点也不管。 */
function laterToday(now: number, share: number): number {
  const from = now + 40 * MINUTE;
  const to = Math.max(at(now, 0, 23, 40), from + 60 * MINUTE);
  const time = from + (to - from) * share;
  return Math.round(time / (5 * MINUTE)) * 5 * MINUTE;
}

/** 卡上钟贴纸写的钟点（上海时间，24 小时制，和 Sofy 写的一样）。 */
function hhmm(time: number): string {
  const local = new Date(time + ZONE_OFFSET);
  return `${String(local.getUTCHours()).padStart(2, "0")}:${String(local.getUTCMinutes()).padStart(2, "0")}`;
}

function isoDay(time: number): string {
  return new Date(time + ZONE_OFFSET).toISOString().slice(0, 10);
}

const iso = (time: number) => new Date(time).toISOString();

/** 这一期什么时候编的：晚上五点以后是今晚那期，不然是今天早上那期。 */
function slotOf(now: number): { slot: "morning" | "evening"; published: number } {
  const evening = now >= at(now, 0, 17, 30);
  return evening ? { slot: "evening", published: at(now, 0, 17, 30) } : { slot: "morning", published: Math.min(at(now, 0, 7, 30), now - 30 * MINUTE) };
}

/** 近期架上的卡（Sofy 在后台写的，只放主控台）。 */
function cards(now: number): { at: number; body: CardBody }[] {
  const { published } = slotOf(now);
  const before = published - 3 * HOUR;
  const run = laterToday(now, 0.05);
  const vocab = laterToday(now, 0.5);
  const speaking = laterToday(now, 0.78);
  const pickup = laterToday(now, 0.3);
  const shelf = (body: Omit<CardBody, "type" | "shelf" | "hubOnly">, updated = before): CardBody => ({ type: "card", shelf: "now", hubOnly: true, updatedAt: iso(updated), ...body });
  return [
    {
      at: now - 50 * MINUTE,
      body: shelf({
        key: "run-tonight",
        face: { job: "do", kind: "move", action: "沿亮马河跑一圈", facts: [{ v: "14°", label: "西北风 2 级" }] },
        title: "夜跑 5 公里",
        detail: "沿亮马河跑，配速压在 6 分以内",
        sticker: { kind: "clock", time: hhmm(run) },
        at: iso(run),
        object: { name: "shoe", hint: "跑鞋" },
        blocks: [{ type: "facts", rows: [{ label: "天气", value: "14°，西北风 2 级" }, { label: "路线", value: "亮马桥到燕莎，来回一圈" }] }],
        actions: [
          { id: "done", title: "跑完了", style: "primary", do: "reply", value: "跑完了" },
          { id: "later", title: "改到明早", style: "secondary", do: "reply", value: "今晚不跑了，改到明早" },
        ],
      }),
    },
    {
      at: now - 48 * MINUTE,
      body: shelf({
        key: "ielts-new-topics",
        report: true,
        face: { job: "know", kind: "study", context: "剑桥雅思 19", mark: "新题", items: { ordered: false, list: [{ label: "一次迟到的经历", note: "练过类似的" }, { label: "想再去的地方" }, { label: "借来的东西" }] } },
        title: "剑桥雅思 19 口语新题出来了",
        detail: "Part 2 换了 12 道，你练过的有 5 道",
        blocks: [
          {
            type: "list",
            items: [
              { text: "描述一次你迟到的经历", detail: "经历类，和你上周练的那道很像" },
              { text: "描述一个你想再去一次的地方", detail: "地点类" },
              { text: "描述一件你借来的东西", detail: "物品类" },
              { text: "描述一位让你印象深刻的老人", detail: "人物类" },
              { text: "描述一次你帮助别人的经历", detail: "经历类" },
            ],
          },
        ],
        actions: [{ id: "practice", title: "先练第一题", style: "primary", do: "reply", value: "先练「描述一次你迟到的经历」" }],
      }),
    },
    {
      at: now - 46 * MINUTE,
      body: shelf({
        key: "vocab-50",
        face: { job: "do", kind: "study", mine: true, series: { kind: "cells", done: 12, total: 14 }, action: "先过错过两次的 18 个" },
        title: "背 50 个新词",
        detail: "错过两次的那 18 个先过一遍",
        sticker: { kind: "clock", time: hhmm(vocab) },
        at: iso(vocab),
        blocks: [{ type: "facts", rows: [{ label: "已经背到", value: "3120 个" }, { label: "连续", value: "连续 12 天" }] }],
        actions: [{ id: "done", title: "背完了", style: "primary", do: "reply", value: "今天的单词背完了" }],
      }),
    },
    {
      at: now - 44 * MINUTE,
      body: shelf(
        {
          key: "weather-rain",
        face: { job: "know", kind: "life", series: { kind: "weather", items: [{ label: "今天", n: 16, note: "晴" }, { label: "明天", n: 13, note: "中雨" }, { label: "周四", n: 11, note: "多云" }, { label: "周五", n: 14, note: "晴" }] } },
          title: "明天下午有雨",
          detail: "面试结束正好赶上，包里放把伞",
          object: { name: "umbrella", hint: "伞" },
          blocks: [{ type: "facts", rows: [{ label: "下雨", value: "14:00 到 18:00，中雨" }, { label: "气温", value: "11° 到 16°" }] }],
        },
        published + 2 * MINUTE + 30_000,
      ),
    },
    {
      at: now - 42 * MINUTE,
      body: shelf({
        key: "pickup",
        face: { job: "do", kind: "life", code: { text: "8-3-2041" }, action: "22:30 前去菜鸟驿站" },
        title: "取快递",
        detail: "菜鸟驿站，22:30 关门",
        sticker: { kind: "ticket", code: "8-3-2041" },
        at: iso(pickup),
        object: { name: "gift", hint: "包裹" },
        actions: [{ id: "copy", title: "复制取件码", style: "secondary", do: "copy", value: "8-3-2041" }],
      }),
    },
    {
      at: now - 40 * MINUTE,
      body: shelf({
        key: "speaking-part2",
        face: { job: "do", kind: "study", mine: true, items: { ordered: true, list: [{ label: "写三个关键词", note: "1 分钟" }, { label: "说满两分钟", note: "录下来" }, { label: "只挑一个毛病改" }] } },
        title: "口语 Part 2 练两题",
        detail: "经历类：一次迟到、一次帮助别人",
        sticker: { kind: "clock", time: hhmm(speaking) },
        at: iso(speaking),
        blocks: [
          {
            type: "steps",
            items: [
              { text: "准备 1 分钟，写三个关键词", done: false },
              { text: "说满 2 分钟，录下来", done: false },
              { text: "听一遍，只挑一个毛病改", done: false },
            ],
          },
        ],
        actions: [{ id: "start", title: "现在开始", style: "primary", do: "reply", value: "现在开始练口语" }],
      }),
    },
    {
      at: now - 39 * MINUTE,
      body: shelf({
        key: "worlds-red-tes",
        face: { job: "know", kind: "move", context: "世界赛八强第一场", sides: { a: { name: "RED" }, b: { name: "SKY" }, mid: "五局三胜" } },
        title: "RED 碰 SKY，输了就回家",
        detail: "多数人猜打满五局",
        at: iso(at(now, 1, 6, 0)),
      }),
    },
    {
      at: now - 38 * MINUTE,
      body: shelf({
        key: "speaking-tip",
        face: { job: "keep", kind: "study", quote: "卡壳的时候说「让我想想」，比沉默强", source: "考官手册" },
        title: "Part 2 卡壳了怎么办",
        detail: "流利度扣分多半是停顿，不是用词",
      }),
    },
    // 编好这一期以后 Sofy 又找到的：排最前，写「刚刚」。
    {
      at: now - 10 * MINUTE,
      body: shelf(
        {
          key: "shoes-price",
        face: { job: "decide", kind: "life", change: { what: "Novablast 4", was: "¥799", now: "¥629" }, facts: [{ v: "42.5", label: "还有货" }] },
          title: "你等的那双鞋降价了",
          detail: "Novablast 4 现在 629，比上周便宜 170",
          object: { name: "coins", hint: "降价" },
          blocks: [{ type: "facts", rows: [{ label: "现价", value: "629 元" }, { label: "上周", value: "799 元" }, { label: "尺码", value: "42.5 还有货" }] }],
          actions: [{ id: "open", title: "去看看", style: "primary", do: "open", value: "https://www.asics.com.cn" }],
        },
        now - 10 * MINUTE,
      ),
    },
    // 明天以后的事：没有一期时收进「之后还有 N 件」。
    {
      at: now - 38 * MINUTE,
      body: shelf({
        key: "dentist",
        title: "牙医复诊",
        detail: "带上次拍的片子，提前十分钟到",
        sticker: { kind: "clock", time: "09:30" },
        at: iso(at(now, 3, 9, 30)),
      }),
    },
    {
      at: now - 36 * MINUTE,
      body: shelf({
        key: "mom-birthday",
        title: "妈妈生日",
        detail: "她念叨了好久的那条围巾，周五前要寄出",
        sticker: { kind: "calendar", date: isoDay(at(now, 4, 0)) },
        at: iso(at(now, 4, 0)),
      }),
    },
  ];
}

/** 在追的事：两周内结束的在「这几天」，长期的那件今天约好的一步在「今天」。 */
function goals(now: number): CardBody[] {
  const legs = laterToday(now, 0.2);
  const goal = (key: string, body: Omit<CardBody, "type" | "shelf" | "key">): CardBody => ({ type: "card", shelf: "now", key: `goal-${key}`, hubOnly: true, ...body });
  return [
    goal("ielts-sprint", {
      title: "雅思冲刺",
      detail: "每天一套 Part 2，录音复盘",
      blocks: [{ type: "goal", daysLeft: 3, elapsed: 0.86, next: { when: "今晚 9 点", what: "Part 2 两题" }, level: "口语 6 分" }],
    }),
    goal("move", {
      title: "搬去望京",
      detail: "货拉拉约了周六上午 9 点",
      blocks: [{ type: "goal", daysLeft: 2, elapsed: 0.7, next: { when: "下一步", what: "还差 6 个纸箱" } }],
    }),
    goal("thesis", {
      title: "论文初稿",
      detail: "第三章还差 2000 字",
      blocks: [{ type: "goal", daysLeft: 9, elapsed: 0.62, next: { when: "周四晚上", what: "写完 3.2 节" } }],
    }),
    goal("strength", {
      title: "每周三次力量训练",
      detail: "一三五晚上，每次 40 分钟",
      blocks: [{ type: "goal", daysLeft: 60, elapsed: 0.3, next: { when: "今晚", what: "练腿" } }],
      remind: { at: iso(legs), text: "今晚练腿，40 分钟" },
    }),
  ];
}

/** 明早的面试：带日程的卡并进有钟点的事，在之后那一行里。 */
function interview(now: number): CardBody {
  const start = at(now, 1, 10);
  return {
    type: "card",
    shelf: "now",
    key: "interview-bytedance",
    title: "字节二面",
    detail: "产品经理岗，面试官是上次那位",
    event: { title: "字节二面", start: iso(start), end: iso(start + HOUR), allDay: false, timezone: "Asia/Shanghai", location: "望京 SOHO T2 18 层", added: true },
    blocks: [{ type: "list", items: [{ text: "带两份打印的简历" }, { text: "准备一个做砸过的项目" }, { text: "想好为什么离开现在这家" }] }],
  };
}

function reminders(now: number): ReminderView[] {
  if (MODE === "empty") return [];
  const list: ReminderView[] = [
    { id: "r-vitamin", at: iso(laterToday(now, 0.12)), text: "吃维生素" },
    { id: "r-property", at: iso(laterToday(now, 0.4)), text: "给物业回电话，问停车位的事" },
    { id: "r-sleep", at: iso(laterToday(now, 0.96)), text: "该睡了，明天还要早起" },
    { id: "r-rent", at: iso(at(now, 1, 12)), text: "交房租", repeat: "每月 29 号" },
    { id: "r-report", at: iso(at(now, 2, 18)), text: "写周报", repeat: "每周五" },
    { id: "r-passport", at: iso(at(now, 12, 10)), text: "准备续签护照的材料" },
  ];
  return list.filter((reminder) => Date.parse(reminder.at) > now);
}

// MARK: 一期

const hidden = new Set<string>();

function editions(now: number): EditionView[] {
  if (MODE !== "edition") return [];
  const { slot, published } = slotOf(now);
  const today = isoDay(now);
  const yesterday = isoDay(now - DAY);
  const current: EditionView = {
    id: `${today}-${slot}`,
    day: today,
    slot,
    lead: slot === "evening" ? "夜跑趁现在，明早面试，今晚别熬过十二点。" : "今天先把单词背了，晚上留给口语，明早还有面试。",
    items: [
      { key: "run-tonight", title: "夜跑 5 公里", detail: "沿亮马河跑，配速压在 6 分以内" },
      { key: "ielts-new-topics", title: "剑桥雅思 19 口语新题出来了", detail: "Part 2 换了 12 道，你练过的有 5 道", pick: true },
      { key: "vocab-50", title: "背 50 个新词", detail: "错过两次的那 18 个先过一遍" },
      { key: "weather-rain", title: "明天下午有雨", detail: "面试结束正好赶上，包里放把伞" },
      { key: "pickup", title: "取快递", detail: "菜鸟驿站，22:30 关门" },
      { key: "speaking-part2", title: "口语 Part 2 练两题", detail: "经历类：一次迟到、一次帮助别人" },
      { key: "worlds-red-tes", title: "RED 碰 SKY，输了就回家", detail: "多数人猜打满五局", pick: true },
      { key: "speaking-tip", title: "Part 2 卡壳了怎么办", detail: "流利度扣分多半是停顿，不是用词" },
    ],
    publishedAt: iso(published),
  };
  const morning: EditionView = {
    id: `${today}-morning`,
    day: today,
    slot: "morning",
    lead: "昨晚只睡了五个多小时，今天别排太满。",
    items: [
      { key: "vocab-50", title: "背 50 个新词", detail: "错过两次的那 18 个先过一遍" },
      { key: "metro-limit", title: "4 号线早高峰限流", detail: "西直门站进站排到了外面，早走 15 分钟" },
      { key: "coffee-beans", title: "常买的那家咖啡豆到货了", detail: "耶加雪菲，周五前送到" },
    ],
    publishedAt: iso(at(now, 0, 7, 30)),
  };
  const lastNight: EditionView = {
    id: `${yesterday}-evening`,
    day: yesterday,
    slot: "evening",
    lead: "模考 6 分，比上周高了半分，Part 2 再多说三十秒就够了。",
    items: [
      { key: "mock-score", title: "口语模考 6 分", detail: "流利度 6.5，词汇 5.5" },
      { key: "ielts-new-topics", title: "剑桥雅思 19 口语新题出来了", pick: true },
      { key: "late-snack", title: "楼下那家粥铺开到凌晨两点", detail: "皮蛋瘦肉粥 18 块" },
    ],
    publishedAt: iso(at(now, -1, 17, 30)),
  };
  const yesterdayMorning: EditionView = { ...morning, id: `${yesterday}-morning`, day: yesterday, lead: "周六就考了，这几天每天一套 Part 2。", publishedAt: iso(at(now, -1, 7, 30)) };
  const list = slot === "evening" ? [current, lastNight] : [current, lastNight, yesterdayMorning];
  if (slot === "evening") list.splice(1, 0, morning);
  return list.filter((edition) => !hidden.has(edition.id));
}

function editionsMessage(now: number): ServerMessage {
  return {
    type: "editions",
    editions: editions(now),
    watching: ["雅思口语新题", "跑鞋降价", "望京的房租"],
    interests: [
      { id: "i-ielts", title: "雅思口语新题", why: "这周六就考了，你每天都在练 Part 2", origin: "said" },
      { id: "i-shoes", title: "跑鞋降价", why: "你说想换一双缓震好点的", origin: "said" },
      { id: "i-rent", title: "望京的房租", why: "周六搬过去，你问过两次附近的价格", origin: "seen" },
    ],
  };
}

// MARK: 他在看的数

function tracked(now: number): ServerMessage {
  const today = isoDay(now);
  const days = (values: number[]) => values.map((value, index) => ({ day: isoDay(now - (values.length - 1 - index) * DAY), value }));
  const sleep: TrackedMetricView = {
    id: "sleep",
    title: "睡眠",
    unit: "minutes",
    latest: 312,
    latestDay: today,
    usual: 435,
    days: days([440, 425, 452, 410, 398, 431, 312]),
    alert: { below: 360 },
    status: "low",
    kind: "session",
    tone: "rest",
    object: "moon",
  };
  const water: TrackedMetricView = {
    id: "c_water",
    title: "喝水",
    unit: "custom",
    unitLabel: "杯",
    latest: 8,
    latestDay: today,
    usual: 6,
    days: days([5, 6, 7, 6, 5, 7, 8]),
    alert: null,
    status: "normal",
    kind: "total",
    tone: "life",
    better: "up",
    target: { value: 8, per: "day", current: 8, share: 1 },
    object: "cup",
  };
  const steps: TrackedMetricView = {
    id: "steps",
    title: "步数",
    unit: "steps",
    latest: 6240,
    latestDay: today,
    usual: 8100,
    days: days([9200, 7800, 10400, 8100, 6900, 8800, 6240]),
    alert: null,
    status: "normal",
    kind: "total",
    tone: "sport",
  };
  return { type: "tracked", connected: true, lastSyncAt: iso(now - 20 * MINUTE), metrics: MODE === "empty" ? [] : [sleep, water, steps] };
}

// MARK: 接到模拟后端上

const OWN_KEYS = ["worlds-red-tes", "speaking-tip", "run-tonight", "ielts-new-topics", "vocab-50", "weather-rain", "pickup", "speaking-part2", "shoes-price", "dentist", "mom-birthday", "interview-bytedance", "goal-ielts-sprint", "goal-move", "goal-thesis", "goal-strength"];

/**
 * 卡面照线上排：后端写卡时就用 composeCard 按卡上的 face 排好，一期里的卡再过一遍 balanceEdition（主角、一摞、配对），
 * 结果存在卡的 compose 上。这里直接调后端那两个函数，看到的就是线上的排法。
 */
function withFaces(list: { at: number; body: CardBody }[], now: number): { at: number; body: CardBody }[] {
  const order = editions(now)[0]?.items.map((item) => item.key) ?? [];
  const layouts = new Map<string, unknown>();
  const edition = order.map((key) => list.find((entry) => entry.body.key === key)?.body).filter((body): body is CardBody => !!body);
  balanceEdition(edition.map((body) => composeCard(body as unknown as ShelfCard, "Asia/Shanghai"))).forEach((layout, index) => layouts.set(edition[index]!.key!, layout));
  return list.map((entry) => {
    const layout = layouts.get(entry.body.key ?? "") ?? composeCard(entry.body as unknown as ShelfCard, "Asia/Shanghai");
    return layout ? { ...entry, body: { ...entry.body, compose: { layout: layout as Record<string, unknown>, at: iso(now) } } } : entry;
  });
}

export const nowMock: HubMock = {
  feedCards(now) {
    if (MODE === "empty") return [];
    const shelved: { at: number; body: FeedBody }[] = [...withFaces(cards(now), now)];
    goals(now).forEach((body, index) => shelved.push({ at: now - 34 * MINUTE + index * 1000, body }));
    shelved.push({ at: now - 30 * MINUTE, body: interview(now) });
    return shelved;
  },
  onHello(now) {
    // 他在看的数归长期那一页答（list_tracked）；这里先推一份，近期「今天」里冒的那两行看得到。
    return [editionsMessage(now), tracked(now)];
  },
  handle(message, now) {
    switch (message.type) {
      case "list_upcoming":
        return [{ type: "upcoming", reminders: reminders(now) }];
      case "dismiss_card":
        // 收起一期的封面：和线上一样整期收掉，发一份新的各期。
        if (message.key.startsWith("edition-")) {
          hidden.add(message.key.slice("edition-".length));
          return [editionsMessage(now)];
        }
        if (!OWN_KEYS.includes(message.key)) return undefined;
        console.log("[mock] 收起", message.key);
        return [];
      case "open_card":
        if (!OWN_KEYS.includes(message.key)) return undefined;
        console.log("[mock] 点开", message.key);
        return [];
      default:
        return undefined;
    }
  },
};
