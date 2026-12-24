import type { CardBody } from "@sofy/protocol";
import { action, at, upcoming, ymd } from "./fixtures-kit.ts";

/** 事卡：钟点、几号、取件码、钟和日历贴纸，五种任务色，物件和水印。 */
export function eventCards(now: Date) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const iso = (date: Date) => date.toISOString();
  const tonight = upcoming(now, 21, 30);
  const reading: CardBody = {
    type: "card",
    title: "睡前读《被讨厌的勇气》",
    detail: "读 20 页，到第三夜",
    blocks: [{ type: "facts", rows: [{ label: "连续", value: "6 天" }] }],
    actions: [action("done", "读完了", "reply", true), action("later", "晚点再说", "reply")],
    remind: { at: iso(tonight), text: "该读书了" },
    at: iso(tonight),
  };

  const dentistAt = upcoming(now, 14);
  const dentist: CardBody = {
    type: "card",
    title: "牙医复查",
    detail: "仁爱医院 3 楼",
    blocks: [
      { type: "text", text: "带上上次拍的片子，挂号单在微信里。到了先去 3 楼东边的分诊台报到。" },
      { type: "list", items: [{ text: "医保卡" }, { text: "上次的片子" }] },
    ],
    actions: [action("ok", "知道了", "reply", true)],
    remind: { at: iso(dentistAt), text: "该去牙医了" },
    at: iso(dentistAt),
  };

  const interviewStart = at(now, 1, 10);
  const interview: CardBody = {
    type: "card",
    title: "产品经理二面",
    detail: "面试官是业务负责人，主要聊作品集",
    actions: [action("cal", "加进日历", "calendar", true)],
    at: iso(interviewStart),
    event: {
      title: "产品经理二面",
      start: iso(interviewStart),
      end: iso(at(now, 1, 11)),
      allDay: false,
      timezone: zone,
      location: "望京 SOHO T2，15 层前台",
      notes: "带两份纸质简历，提前 10 分钟到",
      added: false,
    },
  };

  const birthdayDay = at(now, 3, 0);
  const birthday: CardBody = {
    type: "card",
    title: "妈妈生日",
    detail: "蛋糕订好了，晚上回家吃饭",
    actions: [action("cal", "加进日历", "calendar", true), action("gift", "帮我挑礼物", "reply")],
    at: iso(birthdayDay),
    event: { title: "妈妈生日", start: iso(birthdayDay), end: iso(at(now, 4, 0)), allDay: true, timezone: zone, added: true },
  };

  const run: CardBody = {
    type: "card",
    title: "早上跑 5 公里",
    detail: "朝阳公园东门",
    remind: { at: iso(at(now, 1, 7)), text: "去跑步" },
    at: iso(at(now, 1, 7)),
  };

  const bedtime = upcoming(now, 23);
  const sleep: CardBody = {
    type: "card",
    title: "11 点前睡觉",
    detail: "手机放客厅充电",
    sticker: { kind: "clock", time: "23:00" },
    blocks: [{ type: "facts", rows: [{ label: "已坚持", value: "12 天" }] }],
    actions: [action("done", "打卡", "reply", true, "睡了，打卡")],
    at: iso(bedtime),
  };

  const pickupBy = upcoming(now, 21);
  const parcel: CardBody = {
    type: "card",
    title: "东门丰巢有你的快递",
    detail: "晚上 9 点前取，超时要收费",
    sticker: { kind: "ticket", code: "4208" },
    actions: [action("got", "取到了", "reply", true), action("copy", "复制取件码", "copy", false, "4208")],
    at: iso(pickupBy),
  };

  const flightStart = at(now, 2, 10, 5);
  const flight: CardBody = {
    type: "card",
    title: "去大阪的航班",
    detail: "浦东 T1 出发，关西机场落地",
    blocks: [
      {
        type: "rows",
        rows: [
          { time: "07:30", title: "出门", detail: "打车约 50 分钟" },
          { time: "08:20", title: "到 T1 值机", detail: "托运一件" },
          { time: "09:35", title: "登机" },
        ],
      },
    ],
    actions: [action("copy", "复制航班号", "copy", false, "MU729")],
    at: iso(flightStart),
    event: { title: "去大阪的航班", start: iso(flightStart), end: iso(at(now, 2, 13, 5)), allDay: false, timezone: zone, added: false },
  };

  const dueAt = upcoming(now, 18);
  const creditCard: CardBody = {
    type: "card",
    title: "信用卡还款",
    detail: "这期 3,286 元，自动还款没开",
    sticker: { kind: "clock", time: "18:00" },
    actions: [action("paid", "还好了", "reply", true), action("later", "明天再说", "reply")],
    at: iso(dueAt),
  };

  const meetingDay = at(now, 2, 0);
  const meeting: CardBody = {
    type: "card",
    title: "周会轮到你讲",
    detail: "10 点开始，讲 Q3 复盘",
    sticker: { kind: "calendar", date: ymd(meetingDay) },
    at: iso(meetingDay),
  };
  return { reading, dentist, interview, birthday, run, sleep, parcel, flight, creditCard, meetingDay, meeting };
}

/** 书单、在追的事、上周小结。 */
export function bookCards() {
  const books: CardBody = {
    type: "card",
    title: "今晚先翻这两本",
    detail: "都是一晚上能读进去的，挑一本",
    blocks: [
      {
        type: "books",
        items: [
          {
            title: "被讨厌的勇气",
            author: "[日] 岸见一郎",
            cover: "covers/s33828853.jpg",
            rating: 8.5,
            ratingCount: 148445,
            pages: 194,
            minutes: 290,
            year: "2015",
            note: "你说最近老在意别人怎么看你，这本就是讲这个的，对话体，读着不累。",
          },
          {
            title: "也许你该找个人聊聊",
            author: "[美] 洛莉·戈特利布",
            cover: "covers/s33944153.jpg",
            rating: 9.0,
            ratingCount: 65028,
            pages: 460,
            minutes: 690,
            year: "2021",
            note: "心理咨询师自己去做咨询的故事。",
          },
        ],
      },
    ],
  };

  const shelf: CardBody = {
    type: "card",
    title: "通勤路上听的四本",
    detail: "每本都有好的有声版",
    blocks: [
      {
        type: "books",
        items: [
          { title: "置身事内", author: "兰小欢", rating: 9.1, ratingCount: 213000, pages: 340, minutes: 520 },
          { title: "长安的荔枝", author: "马伯庸", rating: 8.5, ratingCount: 302000, pages: 216, minutes: 240, note: "一个小官运荔枝的故事，节奏快。" },
          { title: "额尔古纳河右岸", author: "迟子建", rating: 9.0, ratingCount: 160000, pages: 260, minutes: 400 },
          { title: "我的二本学生", author: "黄灯", rating: 8.4, ratingCount: 41000, pages: 288, minutes: 380 },
        ],
      },
    ],
  };

  const goal: CardBody = {
    type: "card",
    key: "goal-demo",
    title: "12 月雅思口语 6.5",
    detail: "每周 3 次，每次 20 分钟",
    blocks: [
      {
        type: "goal",
        daysLeft: 44,
        deadline: "12月6日 周六",
        elapsed: 0.38,
        next: { when: "明晚 8:00", what: "Part 2 描述一个你常去的地方" },
        level: "口语 5.5，Part 2 说不满两分钟",
        sticking: "一紧张就想不起词",
      },
    ],
    actions: [action("start", "现在就开始", "reply", true, "现在就开始")],
  };

  const thesis: CardBody = {
    type: "card",
    key: "goal-thesis",
    title: "论文初稿今天交",
    detail: "交给导师邮箱，晚上 12 点前",
    blocks: [{ type: "goal", daysLeft: 0, deadline: "今天", elapsed: 0.97, next: { when: "下一步", what: "把参考文献格式统一成 GB/T 7714" }, level: "正文写完了，摘要还没改" }],
  };

  const driving: CardBody = {
    type: "card",
    key: "goal-driving",
    title: "科目二约考",
    detail: "上次约满了，这周再抢",
    blocks: [{ type: "goal", daysLeft: -3, deadline: "10月25日 周六", sticking: "倒车入库总压左边线" }],
  };

  const exam: CardBody = {
    type: "card",
    key: "goal-exam",
    title: "期中数学考 90 分",
    detail: "下周四考，还差两章没复习",
    blocks: [
      {
        type: "goal",
        daysLeft: 8,
        deadline: "11月5日 周四",
        elapsed: 0.7,
        next: { when: "今晚 7:30", what: "第五章的例题做一遍" },
        level: "上次小测 82",
        who: "豆豆",
      },
    ],
    actions: [action("plan", "排个复习表", "reply", true)],
  };

  const piano: CardBody = {
    type: "card",
    key: "goal-piano",
    title: "陪豆豆每天练琴",
    detail: "每天 30 分钟，周末多练一首",
    blocks: [{ type: "goal", next: { when: "周四 19:00", what: "车尔尼 599 第 20 条" }, level: "左手跟得上了，换把位还会停", who: "豆豆" }],
  };

  const weekly: CardBody = {
    type: "card",
    key: "week-ielts",
    title: "上周口语练了 3 次",
    detail: "比前一周多一次，Part 2 能说满一分半了",
    blocks: [
      {
        type: "steps",
        items: [
          { text: "周一", detail: "Part 1 家乡，20 分钟", done: true },
          { text: "周三", detail: "Part 2 常去的地方，25 分钟", done: true },
          { text: "周六", detail: "Part 3 城市化，19 分钟", done: true },
        ],
      },
    ],
  };
  return { books, shelf, goal, thesis, driving, exam, piano, weekly };
}
