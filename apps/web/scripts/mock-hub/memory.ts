import type { InterestView, LearnedMessage, LearnedView, MemoriesMessage, MemorySectionView, MemoryView, PersonView, ServerMessage } from "@sofy/protocol";
import { LONG_PEOPLE } from "./long.ts";
import { nowMock } from "./now.ts";
import type { HubMock } from "./types.ts";

/**
 * 记忆的模拟数据：Sofy 对林一的了解。他 34 岁，在一家做企业软件的公司带产品组，明早字节二面，这周六考雅思、搬家；
 * 女儿小雨上三年级，妈妈血压偏高（和长期那页的人是同一份）。五类都有，「生活和健康」那段话还没写好（看卡上列最新三条的样子）。
 * 偏好有他说的、Sofy 猜的（等他点对不对）、两条卡片口味。改、删、暂停学习、全部重来都照线上回一份完整的。
 * 起 mock 时 MOCK_MEMORY=empty 是新用户（记忆空态），MOCK_MEMORY=fresh 是刚聊过几句：几条记忆、那段话都还没写、没有偏好。
 */

const DAY = 86_400_000;
const variant = process.env.MOCK_MEMORY ?? "full";

/** 林一身边的人：和长期那页用同一份（长期按人分组要认人，人物页列的是这里关于他们的几条）。 */
const PEOPLE: PersonView[] = LONG_PEOPLE;

function seedMemories(now: number): MemoryView[] {
  // 几天前的这个钟点说的（0 是今天早些时候）。
  const said = (days: number, hours = 2) => new Date(now - days * DAY - hours * 3_600_000).toISOString();
  if (variant === "empty") return [];
  if (variant === "fresh") {
    return [
      { id: 101, kind: "situation", text: "明天上午字节二面，面的是商业化产品", observedAt: said(0), section: "work" },
      { id: 102, kind: "situation", text: "这周六考雅思，口语想拿到 6.5", observedAt: said(0, 1), section: "work" },
      { id: 103, kind: "fact", text: "不吃香菜，喝美式不加糖", observedAt: said(0, 1), section: "interests" },
    ];
  }
  return [
    { id: 1, kind: "fact", text: "34 岁，做了八年产品经理", observedAt: said(40), section: "about" },
    { id: 2, kind: "fact", text: "早上脑子最清楚，难的事都排在上午", observedAt: said(18), section: "about" },
    { id: 3, kind: "fact", text: "不喜欢被催，但喜欢有人帮着记事", observedAt: said(9), section: "about" },
    { id: 4, kind: "fact", text: "老家在成都，口味偏辣", observedAt: said(25), section: "about" },

    { id: 11, kind: "fact", text: "在一家做企业软件的公司带 6 个人的产品组", observedAt: said(30), section: "work" },
    { id: 12, kind: "situation", text: "在看新机会，明天上午字节二面，面的是商业化产品", observedAt: said(0), section: "work" },
    { id: 13, kind: "situation", text: "这周六考雅思，口语目标 6.5，最弱的是 Part 2", observedAt: said(1), section: "work" },
    { id: 14, kind: "commitment", text: "每天晚上九点练一套口语 Part 2", observedAt: said(6), section: "work" },
    { id: 15, kind: "fact", text: "在读《置身事内》，读到第四章", observedAt: said(4), section: "work" },
    { id: 16, kind: "fact", text: "同事阿杰在帮忙内推字节", observedAt: said(11), section: "work" },

    { id: 21, kind: "situation", text: "周六搬家到望京，通勤能少半小时", observedAt: said(0, 5), section: "life" },
    { id: 22, kind: "situation", text: "在调作息，想每天 12 点前睡", observedAt: said(2), section: "life" },
    { id: 23, kind: "fact", text: "每周跑三次步，想把 5 公里跑进 28 分钟", observedAt: said(8), section: "life" },
    { id: 24, kind: "fact", text: "右膝以前伤过，跑完一定要拉伸十分钟，不然第二天上下楼会疼", observedAt: said(21), section: "life" },
    { id: 25, kind: "event", text: "上个月体检血脂有点高，医生让少吃夜宵", observedAt: said(27), section: "life" },

    { id: 31, kind: "fact", text: "不吃香菜，喝美式不加糖", observedAt: said(14), section: "interests" },
    { id: 32, kind: "fact", text: "通勤路上听历史播客，最爱《忽左忽右》", observedAt: said(5), section: "interests" },
    { id: 33, kind: "fact", text: "周末爱带小雨去博物馆", observedAt: said(10), section: "interests" },
    { id: 34, kind: "fact", text: "最想念老家的冒菜，北京吃到的都不够辣", observedAt: said(33), section: "interests" },

    { id: 9101, kind: "fact", text: "小雨上三年级，数学是她最头疼的一门", observedAt: said(12), section: "people", personId: 1 },
    { id: 9102, kind: "preference", text: "小雨练琴喜欢先弹一首喜欢的曲子热身", observedAt: said(1), section: "people", personId: 1 },
    { id: 9103, kind: "situation", text: "小雨这学期每周四晚上有钢琴课", observedAt: said(0, 3), section: "people", personId: 1 },
    { id: 9201, kind: "fact", text: "妈妈血压偏高，医生让她每天饭后走半小时", observedAt: said(20), section: "people", personId: 2 },
  ];
}

/** Sofy 在后台写好的那几段话（对他说）；「生活和健康」还没写好。 */
const SUMMARIES: MemorySectionView[] =
  variant === "full"
    ? [
        { id: "about", summary: "你做了八年产品，早上脑子最清楚，难的事都放在上午。不喜欢被催，但喜欢有人替你记着事。成都人，离不开辣。" },
        { id: "work", summary: "你在一家企业软件公司带一个 6 人的产品组，最近在看新机会，明天上午是字节的二面。同时在备考雅思，周六就考，口语想拿 6.5，每晚练一套 Part 2。" },
        { id: "life" },
        { id: "interests", summary: "你不吃香菜，美式不加糖，最想念老家的冒菜。通勤路上听历史播客，周末爱带小雨去博物馆。" },
        { id: "people", summary: "小雨上三年级，数学最让她头疼，周四晚上有钢琴课。妈妈血压偏高，医生让她每天饭后走半小时。" },
      ]
    : [];

function seedLearned(now: number): LearnedView[] {
  if (variant !== "full") return [];
  const at = (days: number) => new Date(now - days * DAY).toISOString();
  return [
    { id: "p31", source: "guessed", scope: "chat", text: "晚上十点以后别提工作上的事" },
    { id: "p12", source: "said", scope: "chat", text: "回答先给结论，别铺垫", at: at(3) },
    { id: "p18", source: "said", scope: "card", text: "清单卡写短一点，一屏看完", at: at(6) },
    { id: "p7", source: "said", scope: "chat", text: "叫我林一就行，别叫林先生", at: at(12) },
    { id: "p40", source: "guessed", scope: "card", text: "跑步的卡带上配速和心率" },
    { id: "t3", source: "taste", scope: "card", text: "照「这周跑步」那张的样子排", detail: "你说好看的卡，抽成了 4 个空位的模板", strength: 0.66, at: at(2) },
    { id: "t5", source: "taste", scope: "card", text: "日程卡少放图，多写时间和地点", detail: "你划走了三张图多的日程卡", strength: 0.32, at: at(9) },
  ];
}

/** Sofy 记下的兴趣（近期那一期没带兴趣时，由这里补一份，记忆页的「你感兴趣的」看得到）。 */
const INTERESTS: InterestView[] = [
  { id: "i-ielts", title: "雅思口语新题", why: "这周六就考了，你每天都在练 Part 2", origin: "said" },
  { id: "i-shoes", title: "跑鞋降价", why: "你说想换一双缓震好点的", origin: "said" },
  { id: "i-rent", title: "望京的房租", why: "周六搬过去，你问过两次附近的价格", origin: "seen" },
  { id: "i-museum", title: "北京的亲子展", origin: "seen" },
];

let memories: MemoryView[] | null = null;
let learned: LearnedView[] | null = null;
let paused = false;

function memoriesMessage(now: number): MemoriesMessage {
  memories ??= seedMemories(now);
  return { type: "memories", items: memories, sections: SUMMARIES.filter((section) => memories!.some((item) => item.section === section.id)), people: variant === "empty" ? [] : PEOPLE };
}

function learnedMessage(now: number): LearnedMessage {
  learned ??= seedLearned(now);
  return { type: "learned", items: learned, paused };
}

export const memoryMock: HubMock = {
  // 「你感兴趣的」跟着近期那一期（editions）来；近期的模拟数据没发一期时才补一份，不盖掉它的。
  onHello(now) {
    const nowSends = nowMock.onHello?.(now) ?? [];
    if (variant !== "full" || nowSends.some((message) => message.type === "editions")) return [];
    return [{ type: "editions", editions: [], watching: [], interests: INTERESTS }];
  },
  handle(message, now): ServerMessage[] | undefined {
    switch (message.type) {
      case "list_memories":
        return [memoriesMessage(now)];
      case "list_learned":
        return [learnedMessage(now)];
      case "edit_memory": {
        memoriesMessage(now);
        // 和线上一样：改过的算他亲口说的（时间换成现在）；那一类的概述在后台重写，这里不动。
        memories = memories!.flatMap((item) =>
          item.id !== message.id ? [item] : message.action === "remove" ? [] : [{ ...item, text: message.text ?? item.text, observedAt: new Date(now).toISOString() }],
        );
        return [memoriesMessage(now)];
      }
      case "edit_learned": {
        learnedMessage(now);
        learned = learned!.flatMap((item): LearnedView[] => {
          if (item.id !== message.id) return [item];
          if (message.action === "remove") return [];
          if (message.action === "confirm") return [{ ...item, source: "said", at: new Date(now).toISOString() }];
          return [{ ...item, text: message.text ?? item.text, source: item.source === "taste" ? "taste" : "said", at: new Date(now).toISOString() }];
        });
        return [learnedMessage(now)];
      }
      case "set_learning":
        learnedMessage(now);
        if (message.paused !== undefined) paused = message.paused;
        if (message.reset) learned = [];
        return [learnedMessage(now)];
      case "drop_interest":
        // 兴趣跟着近期那一期走：下一期就不带它了，这里不回东西（页面已经先拿掉了）。
        return [];
      default:
        return undefined;
    }
  },
};
