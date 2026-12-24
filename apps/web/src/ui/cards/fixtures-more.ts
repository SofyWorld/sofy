import type { CardBody, EventBody, NotesBody, PlanBody } from "@sofy/protocol";
import { legacyCard } from "@sofy/client/feed";
import { labeled, t } from "../i18n.ts";
import { action, at, ymd } from "./fixtures-kit.ts";

/** 按钮：回话、复制、打开链接、去世界。 */
export function actionCards() {
  const rent: CardBody = {
    type: "card",
    title: "房租 10 月 27 日前交",
    sticker: { kind: "stamp", text: "到期" },
    blocks: [
      {
        type: "facts",
        rows: [
          { label: "金额", value: "6,800 元" },
          { label: "收款", value: "王姐，招行尾号 2231" },
          { label: "备注", value: "写上 11 月房租" },
        ],
      },
    ],
    actions: [action("paid", "交好了", "reply", true), action("copy", "复制账号", "copy", false, "6222 0000 0000 2231")],
  };

  const speaking: CardBody = {
    type: "card",
    title: "口语陪练开好了",
    detail: "按你上次卡住的 Part 2 出题，练完我帮你打分",
    actions: [action("go", "去练习", "world", true, "ielts-speaking"), action("other", "换个话题", "reply")],
  };

  const hotel: CardBody = {
    type: "card",
    title: "大阪这两家离地铁最近",
    detail: "都在难波站步行 5 分钟内",
    blocks: [
      {
        type: "list",
        items: [
          { text: "难波站前的连锁酒店", detail: "双床 680 元一晚，含早" },
          { text: "道顿堀河边的民宿", detail: "大床 520 元一晚，能做饭" },
        ],
      },
    ],
    actions: [action("open", "看房型", "open", true, "https://example.com/osaka-hotels"), action("cheaper", "再便宜点的", "reply")],
  };

  const rebook: CardBody = {
    type: "card",
    title: "高铁票能改签到下午",
    detail: "开车前都能改，差价多退少补",
    actions: [action("open", "去改签", "open", false, "https://example.com/rebook")],
  };
  return { rent, speaking, hotel, rebook };
}

/** 方块。 */
export function tileCards(meetingDay: Date) {
  const iso = (date: Date) => date.toISOString();
  const parcelTile: CardBody = { type: "card", size: "tile", title: "快递到了", detail: "东门丰巢 4208", sticker: { kind: "ticket", code: "4208" } };
  const meetingTile: CardBody = {
    type: "card",
    size: "tile",
    title: "周会",
    detail: "后天 10:00",
    sticker: { kind: "calendar", date: ymd(meetingDay) },
    at: iso(meetingDay),
  };
  const sleepTile: CardBody = {
    type: "card",
    size: "tile",
    title: "这周睡眠",
    detail: "平均 6.4 小时，周三最少",
    blocks: [
      {
        type: "facts",
        rows: [
          { label: "周一", value: "6.8" },
          { label: "周二", value: "7.1" },
          { label: "周三", value: "4.1" },
        ],
      },
    ],
  };
  const ieltsTile: CardBody = {
    type: "card",
    size: "tile",
    title: "雅思口语",
    detail: "还有 44 天",
    blocks: [{ type: "steps", items: [{ text: "Part 1", done: true }, { text: "Part 2" }, { text: "Part 3" }] }],
  };
  const vaccineTile: CardBody = { type: "card", size: "tile", title: "豆包的疫苗本", detail: "书房抽屉第二层" };
  return { parcelTile, meetingTile, sleepTile, ieltsTile, vaccineTile };
}

/** 点开以后的那一页。 */
export function detailCards() {
  const pantry: CardBody = {
    type: "card",
    title: "家里要补的东西",
    detail: "周末去超市一次买齐",
    blocks: [
      {
        type: "list",
        items: [
          { text: "鸡蛋", detail: "一盒 30 个" },
          { text: "牛奶", detail: "两升装" },
          { text: "挂面" },
          { text: "生抽", detail: "快见底了" },
          { text: "洗衣液" },
          { text: "卷纸", detail: "大包的" },
          { text: "垃圾袋" },
          { text: "猫砂", detail: "豆腐砂" },
          { text: "咖啡豆", detail: "中烘" },
          { text: "燕麦片" },
          { text: "番茄", detail: "4 个" },
          { text: "洗洁精" },
          { text: "电池", detail: "5 号，遥控器用" },
          { text: "保鲜膜" },
          { text: "冻饺子", detail: "猪肉白菜" },
        ],
      },
    ],
  };
  return { pantry };
}

/** 第一版的日程、计划、整理，经 legacyCard 读成卡。 */
export function legacyCards(now: Date) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const iso = (date: Date) => date.toISOString();
  const legacyLabels = {
    addToCalendar: t("card.legacy.addToCalendar"),
    whenAt: (when: string, location: string) => t("card.legacy.whenAt", { when, location }),
    labeled,
  };
  const legacy = (body: EventBody | PlanBody | NotesBody): CardBody => {
    const read = legacyCard(body, legacyLabels);
    if (!read) throw new Error(`legacyCard returned null for ${body.type}`);
    return read;
  };
  const signingStart = at(now, 4, 15);
  const signing = legacy({
    type: "event",
    title: "签租房合同",
    start: iso(signingStart),
    end: iso(at(now, 4, 16)),
    allDay: false,
    timezone: zone,
    // 第一版的 when 是服务端按对话语言写好的一句。
    when: `${new Intl.DateTimeFormat("zh-CN", { weekday: "short" }).format(signingStart)} 15:00`,
    location: "望京西园三区中介门店",
    notes: "带身份证和第一个月房租",
    added: false,
  });
  const interviewWeek = legacy({
    type: "plan",
    title: "二面前这一周",
    goal: "把作品集讲顺，每个项目三分钟",
    steps: [
      { text: "挑出三个项目", when: "周一晚上" },
      { text: "每个写一页讲稿", when: "周三前" },
      { text: "对着镜头讲一遍", when: "周四晚上" },
      { text: "找老周模拟面试", when: "周五午饭" },
    ],
  });
  const flatNotes = legacy({
    type: "notes",
    title: "看房记下的要点",
    summary: "这套性价比最高，周末前给答复",
    points: [
      { label: "租金", text: "6,800 元，押一付三" },
      { label: "通勤", text: "14 号线 25 分钟" },
      { label: "缺点", text: "厨房小，没有洗碗机" },
    ],
  });
  const tripNotes = legacy({
    type: "notes",
    title: "大阪行程里定下来的",
    points: [
      { label: "住哪儿", text: "难波站附近，离地铁 5 分钟" },
      { label: "关西机场到市区", text: "南海电铁特急，40 分钟" },
      { text: "第三天留给奈良" },
    ],
  });
  return { signing, interviewWeek, flatNotes, tripNotes };
}
