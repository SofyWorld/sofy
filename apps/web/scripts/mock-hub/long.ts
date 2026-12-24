import type { CardBody, PersonView, ServerMessage, TrackedMessage, TrackedMetricView } from "@sofy/protocol";
import type { HubMock } from "./types.ts";

/**
 * 长期的模拟数据：林一自己在追的三件事（雅思口语、跑步、读书），他替女儿小雨和妈妈追的事和一张每周小结，
 * 手表和他自己报的六个数（睡眠昨晚少了、步数还在涨、心率、体重、跑步打卡、花销超了预算），七份 Sofy 理好的资料。
 * 起 mock 时 MOCK_LONG=empty 是新用户（长期空态），MOCK_LONG=few 是没连手表、只记了两样自己报的数（看「添加一项」和「连接手表」）。
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const variant = process.env.MOCK_LONG ?? "full";

/** 林一身边的人：记忆的模拟数据回 list_memories 时带的就是这一份（长期按人分组要认人）。 */
export const LONG_PEOPLE: PersonView[] = [
  { id: 1, name: "小雨", aliases: ["女儿", "闺女"], relation: "女儿", circle: "家人" },
  { id: 2, name: "妈妈", aliases: ["我妈"], relation: "妈妈", circle: "家人" },
];

/** 本地日期 YYYY-MM-DD（和后端一样按他的时区，这里就是起 mock 的这台机器）。 */
function dayKey(time: number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 近 30 天每天一个数（按天定下来，每次起 mock 都一样），最后一天是 today 给的值。 */
function series(now: number, count: number, base: number, swing: number, today: number | null, skip: (back: number) => boolean = () => false) {
  const days: { day: string; value: number }[] = [];
  for (let back = count - 1; back >= 0; back--) {
    if (skip(back)) continue;
    const wobble = Math.sin(back * 1.7) * 0.6 + Math.cos(back * 0.9) * 0.4;
    const value = back === 0 ? today : Math.round((base + wobble * swing) * 10) / 10;
    if (value !== null) days.push({ day: dayKey(now - back * DAY), value });
  }
  return days;
}

function metrics(now: number): TrackedMetricView[] {
  const today = dayKey(now);
  const yesterday = dayKey(now - DAY);
  const bedtime = new Date(now - 10 * 60 * MINUTE);
  bedtime.setHours(1, 18, 0, 0);
  const wake = new Date(bedtime.getTime() + 324 * MINUTE);
  const sleep: TrackedMetricView = {
    id: "sleep",
    title: "睡眠",
    unit: "minutes",
    latest: 312,
    latestDay: today,
    usual: 418,
    days: series(now, 30, 415, 35, 312),
    alert: { below: 360 },
    status: "low",
    kind: "session",
    tone: "rest",
    parts: [
      { label: "深睡", value: 58 },
      { label: "浅睡", value: 176 },
      { label: "快速眼动", value: 66 },
      { label: "醒着", value: 12 },
    ],
    detail: { deep: 58, light: 176, rem: 66, awake: 12, bedtime: bedtime.toISOString(), wake: wake.toISOString() },
    object: "moon",
  };
  const steps: TrackedMetricView = {
    id: "steps",
    title: "步数",
    unit: "steps",
    latest: 4210,
    latestDay: today,
    usual: 7800,
    days: series(now, 30, 7900, 1800, 4210),
    alert: null,
    status: "normal",
    kind: "total",
    tone: "sport",
  };
  const heart: TrackedMetricView = {
    id: "resting_heart_rate",
    title: "静息心率",
    unit: "bpm",
    latest: 59,
    latestDay: today,
    usual: 60,
    days: series(now, 30, 60, 2.5, 59).map((day) => ({ ...day, value: Math.round(day.value) })),
    alert: { above: 80 },
    status: "normal",
    kind: "level",
    tone: "rest",
    band: { low: 57, high: 63 },
    range: { low: 52, high: 96 },
  };
  const weight: TrackedMetricView = {
    id: "weight",
    title: "体重",
    unit: "kg",
    latest: 71.8,
    latestDay: yesterday,
    usual: null,
    // 隔几天称一次：一个月里六次。
    days: [27, 22, 17, 11, 6, 1].map((back, index) => ({ day: dayKey(now - back * DAY), value: [72.9, 72.6, 72.6, 72.3, 72.0, 71.8][index]! })),
    alert: null,
    status: "normal",
    kind: "reading",
    tone: "life",
  };
  const run: TrackedMetricView = {
    id: "c_run",
    title: "跑步",
    unit: "custom",
    unitLabel: "公里",
    latest: 5.2,
    latestDay: today,
    usual: null,
    // 跑了的天才有数：这一周跑了四天，今天也跑了。
    days: series(now, 30, 5, 1.2, 5.2, (back) => [1, 3, 4, 8, 9, 11, 13, 15, 16, 18, 20, 22, 23, 25, 27, 29].includes(back)),
    alert: null,
    status: "normal",
    kind: "activity",
    tone: "sport",
    better: "up",
    streak: 3,
    object: "shoe",
  };
  const spend: TrackedMetricView = {
    id: "c_spend",
    title: "花销",
    unit: "custom",
    unitLabel: "元",
    latest: 64,
    latestDay: today,
    usual: 105,
    days: series(now, 30, 105, 60, 64).map((day) => ({ ...day, value: Math.round(day.value) })),
    alert: null,
    status: "high",
    kind: "total",
    tone: "life",
    better: "down",
    target: { value: 3000, per: "month", current: 3240, share: 1.08 },
    parts: [
      { label: "吃饭", value: 1460 },
      { label: "购物", value: 900 },
      { label: "交通", value: 380 },
      { label: "其他", value: 500 },
    ],
    line: "这个月超了 240 元",
    object: "coins",
  };
  if (variant === "few") return [run, spend];
  return [sleep, spend, steps, heart, weight, run];
}

function tracked(now: number): TrackedMessage {
  if (variant === "empty") return { type: "tracked", connected: false, lastSyncAt: null, metrics: [] };
  const connected = variant !== "few";
  return { type: "tracked", connected, lastSyncAt: connected ? new Date(now - 5 * MINUTE).toISOString() : null, metrics: metrics(now) };
}

/** 林一在追的事和 Sofy 理好的资料。时间都压在最近一小时里，对话的最近一页（40 条）带得到。 */
function cards(now: number): { at: number; body: CardBody }[] {
  if (variant === "empty") return [];
  const tonight = new Date(now);
  tonight.setHours(19, 30, 0, 0);
  const tomorrowEvening = new Date(now + DAY);
  tomorrowEvening.setHours(20, 0, 0, 0);
  const goals: CardBody[] = [
    {
      type: "card",
      key: "goal-ielts",
      title: "雅思口语 6.5",
      detail: "每周 3 次，每次 20 分钟",
      blocks: [
        { type: "goal", daysLeft: 45, deadline: "12月12日 周六", elapsed: 0.38, next: { when: "明晚 8:00", what: "Part 2 描述一个你常去的地方" }, level: "口语 5.5，Part 2 说不满两分钟", sticking: "一紧张就想不起词" },
        { type: "facts", rows: [{ label: "这周", value: "练了 2 次，一共 40 分钟" }] },
      ],
      actions: [{ id: "start", title: "现在就开始", style: "primary", do: "reply", value: "现在就开始练 Part 2" }],
      shelf: "now",
      rank: 1,
      at: tomorrowEvening.toISOString(),
      remind: { at: tomorrowEvening.toISOString(), text: "练 Part 2：描述一个你常去的地方" },
    },
    {
      type: "card",
      key: "goal-run",
      title: "每周跑三次",
      detail: "早上跑 5 公里，配速 6 分以内",
      blocks: [{ type: "goal", next: { when: "周四早上 7:00", what: "轻松跑 5 公里" }, level: "这周跑了 2 次" }],
      shelf: "now",
      rank: 1,
      hubOnly: true,
    },
    {
      type: "card",
      key: "goal-book",
      title: "读完《置身事内》",
      detail: "每天睡前读 20 页",
      blocks: [{ type: "goal", daysLeft: 30, deadline: "11月27日 周五", elapsed: 0.52, level: "读到第五章，地方债" }],
      shelf: "now",
      rank: 1,
      hubOnly: true,
    },
  ];
  if (variant === "few") return goals.map((body, index) => ({ at: now - (40 - index * 2) * MINUTE, body }));

  const family: CardBody[] = [
    {
      type: "card",
      key: "goal-math",
      title: "小雨期中数学考 90 分",
      detail: "下周四考，还差两章没复习",
      blocks: [
        { type: "goal", daysLeft: 8, deadline: "11月5日 周四", elapsed: 0.7, next: { when: "今晚 7:30", what: "第五章的例题做一遍" }, level: "上次小测 82", who: "小雨" },
        { type: "facts", rows: [{ label: "这周", value: "练了 3 次，一共 75 分钟" }, { label: "错题", value: "今天该复习 3 道，5 道已经会了" }] },
      ],
      actions: [{ id: "review", title: "考小雨这 3 道", style: "primary", do: "reply", value: "考考小雨今天该复习的错题" }],
      shelf: "now",
      rank: 1,
      at: tonight.toISOString(),
      remind: { at: tonight.toISOString(), text: "陪小雨做第五章的例题" },
      hubOnly: true,
    },
    {
      type: "card",
      key: "goal-piano",
      title: "小雨每天练琴 30 分钟",
      detail: "周末多练一首新曲子",
      blocks: [{ type: "goal", next: { when: "周四 19:00", what: "车尔尼 599 第 20 条" }, level: "左手跟得上了，换把位还会停", who: "女儿" }],
      shelf: "now",
      rank: 2,
      hubOnly: true,
    },
    {
      type: "card",
      key: "week-math",
      title: "上周小雨数学练了 3 次",
      detail: "比前一周多一次，应用题错得少了",
      blocks: [
        { type: "facts", rows: [{ label: "计划", value: "排了 4 次，做了 3 次" }, { label: "练习", value: "练了 3 次，一共 75 分钟" }] },
        { type: "steps", items: [{ text: "周一", detail: "口算 20 道，15 分钟", done: true }, { text: "周三", detail: "应用题 6 道，30 分钟", done: true }, { text: "周六", detail: "错题重做，30 分钟", done: true }, { text: "周日", detail: "第五章预习", done: false }] },
      ],
      actions: [{ id: "plan", title: "排这周", style: "primary", do: "reply", value: "按上周的情况排一下小雨这周的数学" }],
      shelf: "now",
      rank: 2,
      hubOnly: true,
      keepUntil: new Date(now + 3 * DAY).toISOString(),
    },
    {
      type: "card",
      key: "goal-walk",
      title: "妈妈饭后散步半小时",
      detail: "医生说对血压好",
      blocks: [{ type: "goal", level: "这周走了 4 天", who: "妈妈" }],
      shelf: "now",
      rank: 2,
      hubOnly: true,
    },
  ];
  const made: CardBody[] = [
    { type: "card", key: "made-part2", title: "雅思口语 Part 2 高频话题", detail: "这一季最常考的 8 个", blocks: [{ type: "list", items: [{ text: "一个你常去的地方" }, { text: "一次难忘的旅行" }, { text: "一个你敬佩的人" }, { text: "一件你想学的技能" }, { text: "一本对你有影响的书" }, { text: "一次你帮了别人的经历" }] }], shelf: "tools", hubOnly: true },
    { type: "card", key: "made-weekend", title: "上海周末亲子去处", detail: "离家 40 分钟以内", blocks: [{ type: "list", items: [{ text: "上海自然博物馆", detail: "静安，周一闭馆" }, { text: "辰山植物园", detail: "松江，秋天的菊展" }, { text: "上海天文馆", detail: "临港，要提前约" }] }], shelf: "tools", hubOnly: true },
    { type: "card", key: "made-book", title: "《置身事内》读书笔记", detail: "前四章的要点", blocks: [{ type: "facts", rows: [{ label: "第一章", value: "地方政府的权力和事务" }, { label: "第二章", value: "财税和政府行为" }, { label: "第三章", value: "政府投融资和债务" }, { label: "第四章", value: "工业化中的政府角色" }] }], shelf: "tools", hubOnly: true },
    { type: "card", key: "made-budget", title: "十月家庭开销", detail: "吃饭占了快一半", blocks: [{ type: "facts", rows: [{ label: "吃饭", value: "1,460 元" }, { label: "购物", value: "900 元" }, { label: "交通", value: "380 元" }, { label: "其他", value: "500 元" }] }], shelf: "tools", hubOnly: true },
    { type: "card", key: "made-review", title: "小雨期中复习清单", detail: "按章排好了", blocks: [{ type: "steps", items: [{ text: "第三章 两位数乘法", done: true }, { text: "第四章 面积", done: true }, { text: "第五章 应用题", done: false }, { text: "第六章 认识分数", done: false }] }], shelf: "tools", hubOnly: true },
    { type: "card", key: "made-pace", title: "5 公里配速表", detail: "跑进 28 分钟每公里要多快", blocks: [{ type: "facts", rows: [{ label: "30 分钟", value: "每公里 6:00" }, { label: "28 分钟", value: "每公里 5:36" }, { label: "25 分钟", value: "每公里 5:00" }] }], shelf: "tools", hubOnly: true },
    { type: "card", key: "made-checkup", title: "妈妈体检报告要点", detail: "下次复查带上", blocks: [{ type: "list", items: [{ text: "血压 145/92，偏高", detail: "坚持饭后散步，少吃咸" }, { text: "血脂正常" }, { text: "三个月后复查" }] }], shelf: "tools", hubOnly: true },
  ];
  const all = [...made, ...family, ...goals];
  return all.map((body, index) => ({ at: now - (50 - index * 3) * MINUTE + 30_000, body }));
}

export const longMock: HubMock = {
  feedCards: cards,
  // 人和关于他们的记忆由记忆的模拟数据回 list_memories 时一起给（同一份 LONG_PEOPLE）。
  onHello: (now) => [tracked(now)],
  handle(message, now): ServerMessage[] | undefined {
    if (message.type === "list_tracked") return [tracked(now)];
    return undefined;
  },
};
