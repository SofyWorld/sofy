import type { ConnectorView, SkillStarterView, SkillView, SkillsMessage, ToolkitMessage } from "@sofy/protocol";
import { connectorViews } from "../../../api/src/domains/tools/connectors.ts";
import type { HubMock } from "./types.ts";

/**
 * 工具的模拟数据：林一教过 Sofy 的六个做法（周报、练口语、盯金价、提醒小雨练琴、记年糕吃了多少，还有一个先不用的改简历），
 * 其中三个到点自己跑、两个有账本；插件目录和后端 tools/connectors.ts 一样（字照 apps/api/messages），手表连着，定位他关了。
 * 起 mock 时 MOCK_TOOLS=empty 是新用户：一个技能都没有（工具空态），手表没连，下面摆三个起头。
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const variant = process.env.MOCK_TOOLS ?? "full";
const fresh = variant === "empty";

/** 某天几点（本地时间），offset 是离今天几天。 */
function at(now: number, offset: number, hour: number, minute = 0): string {
  const date = new Date(now + offset * DAY);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

/** 插件目录直接用后端的（tools/connectors.ts，字照 apps/api/messages）：手表连着，定位他关了。 */
function catalog(): ConnectorView[] {
  return connectorViews({ health: true, location: false }, "zh-Hans");
}

function skillsOf(now: number): SkillView[] {
  if (fresh) return [];
  return [
    {
      id: "sk-weekly",
      name: "周报",
      when: "我说写周报的时候",
      steps: "按三段写：这周做成了什么、卡在哪、下周做什么。\n先写结论，每段不超过三条，不写客套话。数字照我给的写，不估。",
      enabled: true,
    },
    {
      id: "sk-gold",
      name: "盯金价",
      when: "我问起金价的时候",
      steps: "1. 查上海金交所 Au99.99 最新的价格和涨跌，只用带日期和出处的数。\n2. 记一笔。\n3. 跌破 560 元/克才告诉我，说清楚多少、比上次怎么样。不给买卖建议。",
      enabled: true,
      schedule: "每个工作日 15:30",
      nextAt: at(now, 1, 15, 30),
      lastRun: { at: at(now, -1, 15, 30), outcome: "quiet", summary: "收盘 571.4 元/克，比前一天涨 0.6%，没到 560 的线，没打扰你。" },
      notes: [
        { id: 31, at: at(now, -1, 15, 31), text: "Au99.99 收盘 571.4 元/克，+0.6%" },
        { id: 30, at: at(now, -2, 15, 31), text: "Au99.99 收盘 568.0 元/克，-1.2%" },
        { id: 29, at: at(now, -3, 15, 30), text: "Au99.99 收盘 574.9 元/克，+0.3%" },
        { id: 28, at: at(now, -8, 15, 30), text: "Au99.99 收盘 573.2 元/克，持平" },
      ],
    },
    {
      id: "sk-piano",
      name: "提醒小雨练琴",
      when: "到点提醒小雨练琴",
      steps: "到点提醒我叫小雨练琴。我说今天不用就跳过这一次，说不要了就先不用。",
      enabled: true,
      schedule: "每周二、四 19:30",
      say: "该叫小雨练琴了，先让她弹一首喜欢的曲子热身",
      nextAt: at(now, 2, 19, 30),
      lastRun: { at: at(now, -2, 19, 30), outcome: "said", summary: "提醒你叫小雨练琴，你回了「已经在弹了」。" },
    },
    {
      id: "sk-cat",
      name: "年糕的饭量",
      when: "我说起年糕吃了多少的时候",
      steps: "1. 我说起年糕吃了多少，记一笔：干粮几克、罐头几罐。\n2. 连着两天干粮少于 40 克就提醒我留意。\n3. 每周日晚上翻一遍这周的账本，有变化说一两句。",
      enabled: true,
      schedule: "每周日 21:00",
      nextAt: at(now, 4, 21, 0),
      lastRun: { at: at(now, -3, 21, 0), outcome: "failed", summary: "这周的账本没读出来，下周日再试。" },
      notes: [
        { id: 12, at: at(now, 0, 8, 20), text: "早上干粮 25 克，剩了一点" },
        { id: 11, at: at(now, -1, 20, 5), text: "晚上罐头一罐，吃完了" },
        { id: 10, at: at(now, -1, 8, 10), text: "早上干粮 30 克" },
        { id: 9, at: at(now, -12, 8, 0), text: "换了新的鸡肉味干粮，先掺一半" },
      ],
    },
    {
      id: "sk-speaking",
      name: "练口语",
      when: "我说想练英语口语的时候",
      steps: "用英语陪我聊十分钟，话题按雅思口语 Part 2 的卡片来。每轮只纠正一个最要紧的错，最后给一个 6.5 分的说法。",
      enabled: true,
    },
    {
      id: "sk-resume",
      name: "改简历",
      when: "帮我改简历的时候",
      steps: "先问岗位描述，再逐条对着改。每一条写成「做了什么、用了什么、结果是多少」。",
      enabled: false,
    },
  ];
}

function startersOf(): SkillStarterView[] {
  const all: SkillStarterView[] = [
    { id: "reminder", title: "到点提醒一件事", detail: "每天、工作日、每周几都行", prompt: "每个工作日早上 9 点提醒我", object: "clock" },
    { id: "watch", title: "盯着一个会变的数", detail: "基金、金价、机票，过了线才叫你", prompt: "帮我盯着", object: "coins" },
    { id: "log", title: "替你记一件事", detail: "猫吃了多少、面种喂了几次，每周回看", prompt: "帮我记着", object: "checklist" },
    { id: "digest", title: "每天一份简报", detail: "某个圈子的新消息，或者今天穿什么", prompt: "每天早上给我", object: "globe" },
    { id: "checkin", title: "每天问你做没做", detail: "背单词、运动、早睡，断了会说", prompt: "每天晚上问我一句，", object: "cards" },
  ];
  // 用过的那一类不再给：林一已经有到点提醒、盯数、记账的技能了。
  return fresh ? all.slice(0, 3) : all.slice(3);
}

let connectors: ConnectorView[] | null = null;
let skills: SkillView[] | null = null;
let nextSkill = 1;

function toolkit(): ToolkitMessage {
  connectors ??= catalog();
  return { type: "toolkit", connectors };
}

function skillsMessage(now: number): SkillsMessage {
  skills ??= skillsOf(now);
  // 和后端一样：他自己写了技能以后，起头只剩没用过的那几类。
  return { type: "skills", items: skills, starters: startersOf() };
}

/** 模拟的授权页点了「允许」：这个账号插件算连上了。 */
export function accountConnected(id: string): void {
  connectors = toolkit().connectors.map((connector) => (connector.id === id ? { ...connector, status: "on" } : connector));
}

/** 工具的模拟数据。 */
export const toolsMock: HubMock = {
  handle(message, now) {
    switch (message.type) {
      case "list_tools":
        return [toolkit()];
      case "set_tool":
        // 要登录账号的（Notion）：和线上一样先回授权页，登完才算连上（模拟后端的授权页见 mock-server 的 /mock/account-login）。
        if (message.enabled && toolkit().connectors.some((connector) => connector.id === message.id && connector.via === "account")) {
          return [{ type: "account_auth", connector: message.id, url: `http://127.0.0.1:${process.env.MOCK_PORT ?? 8796}/mock/account-login?connector=${encodeURIComponent(message.id)}` }];
        }
        connectors = toolkit().connectors.map((connector) => (connector.id === message.id && connector.status !== "soon" ? { ...connector, status: message.enabled ? "on" : "off" } : connector));
        return [toolkit()];
      case "list_skills":
        return [skillsMessage(now)];
      case "set_skill": {
        const list = skillsMessage(now).items;
        if (message.id) {
          skills = list.map((skill) =>
            skill.id === message.id
              ? {
                  ...skill,
                  ...(message.name !== undefined ? { name: message.name } : {}),
                  ...(message.when !== undefined ? { when: message.when } : {}),
                  ...(message.steps !== undefined ? { steps: message.steps } : {}),
                  ...(message.enabled !== undefined ? { enabled: message.enabled } : {}),
                }
              : skill,
          );
        } else {
          // 新建的排最前面，和后端一样。
          skills = [{ id: `sk-new-${nextSkill++}`, name: message.name ?? "", when: message.when ?? "", steps: message.steps ?? "", enabled: message.enabled ?? true }, ...list];
        }
        return [skillsMessage(now)];
      }
      case "remove_skill":
        skills = skillsMessage(now).items.filter((skill) => skill.id !== message.id);
        return [skillsMessage(now)];
      case "remove_skill_note":
        skills = skillsMessage(now).items.map((skill) => (skill.id === message.skillId && skill.notes ? { ...skill, notes: skill.notes.filter((note) => note.id !== message.noteId) } : skill));
        return [skillsMessage(now)];
      default:
        return undefined;
    }
  },
};
