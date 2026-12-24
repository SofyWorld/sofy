/**
 * 主控台工具页的几样算法（照 iPhone ToolsTab.swift、SkillViews.swift）：插件连没连上、插件和技能各配哪件黏土物件、
 * 技能的三格填没填好、到点的时间离今天几天。只算，不画；字和时间格式在网页那边按界面语言写。
 */
import type { ConnectorView, SkillView } from "@sofy/protocol";
import { guessObject } from "../cards/event.ts";

/**
 * 一个插件在这台设备上连没连上。后端记着他开没开；要手机授权的（日历、定位）授权在手机上，网页、安卓这一版查不到也给不了，
 * 照实说：开着的是 phone（授权在手机上管），没开的是 phoneOnly（要在手机上的 Sofy 里连）。
 */
export type ConnectorLink = "connected" | "builtin" | "off" | "phone" | "phoneOnly" | "soon";

/** builtin：Sofy 自带、一直开着（节假日、词典），不用连也断不开。 */
export function connectorLink(connector: ConnectorView): ConnectorLink {
  if (connector.status === "soon") return "soon";
  if (connector.status === "builtin") return "builtin";
  const on = connector.status === "on";
  if (connector.permission) return on ? "phone" : "phoneOnly";
  return on ? "connected" : "off";
}

/** 配一台设备、拿令牌推数据的（via link，健康数据），连接走自己的详情页。 */
export function pairsDevice(connector: ConnectorView): boolean {
  return connector.via === "link";
}

/** 插件认不出时的备用物件：不指向具体事情的几件（ToolsTab.swift 的 spareObjects）。 */
const CONNECTOR_SPARE = ["bulb", "document", "envelope", "globe"] as const;

/** 技能认不出或撞了时的备用物件（ClayObject.swift 的 ClayObject.spare）。 */
const SKILL_SPARE = ["bulb", "document", "checklist", "envelope", "coins", "globe", "pin"] as const;

/** 认识的插件用定好的那件。 */
const CONNECTOR_OBJECTS: Record<string, string> = {
  web: "globe",
  calendar: "calendar",
  "reminders-app": "checklist",
  places: "pin",
  feishu: "envelope",
  health: "heart",
};

const OBJECT_NAME = /^[a-z][a-z-]{1,23}$/;

/**
 * 插件按管什么分组（时间和安排、查资料、身体和身边、你的账号），组的先后照目录里第一次出现的顺序，
 * 组名用后端按他的语言写好的；老后端没发分组的归到 fallback 一组。
 */
export function connectorGroups(connectors: readonly ConnectorView[], fallback: string): { id: string; title: string; connectors: ConnectorView[] }[] {
  const groups: { id: string; title: string; connectors: ConnectorView[] }[] = [];
  for (const connector of connectors) {
    const id = connector.group ?? "";
    let group = groups.find((entry) => entry.id === id);
    if (!group) {
      group = { id, title: connector.groupTitle ?? fallback, connectors: [] };
      groups.push(group);
    }
    group.connectors.push(connector);
  }
  return groups;
}

/** 一串字的码点加起来：按名字从备用物件里定一件，同一个名字永远是同一件。 */
function seedOf(text: string): number {
  let sum = 0;
  for (const char of text) sum += char.codePointAt(0) ?? 0;
  return sum;
}

/**
 * 每个插件一件物件：认识的 id 用定好的那件；后端新加的按名字和一句话挑，挑不出按 id 从备用几件里定一件，
 * 同一个插件在清单、市场、详情里永远是同一件。
 */
export function connectorObject(connector: Pick<ConnectorView, "id" | "title" | "blurb" | "object">): string {
  // 后端目录指定了就用它：新插件的物件在后端定，不用等客户端发版。
  if (connector.object && OBJECT_NAME.test(connector.object)) return connector.object;
  return CONNECTOR_OBJECTS[connector.id] ?? guessObject(connector.title + connector.blurb) ?? CONNECTOR_SPARE[seedOf(connector.id) % CONNECTOR_SPARE.length]!;
}

/**
 * 给一张清单里的技能分物件：认得出的用对应那件，认不出或和前面重了的从备用几件里按名字挑一件没用过的，
 * 一张清单里不重样。备用的用完了就允许重样，也不退回没有物件。
 */
export function skillObjects(skills: readonly Pick<SkillView, "id" | "name" | "when">[]): Record<string, string> {
  const used = new Set<string>();
  const result: Record<string, string> = {};
  for (const skill of skills) {
    let pick = guessObject(skill.name + skill.when);
    if (pick && used.has(pick)) pick = null;
    if (!pick) {
      const free = SKILL_SPARE.filter((object) => !used.has(object));
      const pool = free.length > 0 ? free : SKILL_SPARE;
      pick = pool[seedOf(skill.name) % pool.length]!;
    }
    used.add(pick);
    result[skill.id] = pick;
  }
  return result;
}

/** 和后端 skills.ts 的 SKILL_LIMITS 一致：名字、什么时候用、怎么做各最多几个字。 */
export const SKILL_LIMITS = { name: 12, when: 60, steps: 800 } as const;

/** 字数：按字算（一个汉字、一个表情都是一个），和 iPhone 的 String.count 一样。 */
export function textLength(text: string): number {
  return [...text].length;
}

/** 三格都填了（去掉首尾空白），也都没超字数，才能存。 */
export function skillReady(draft: { name: string; when: string; steps: string }): boolean {
  return (["name", "when", "steps"] as const).every((field) => {
    const length = textLength(draft[field].trim());
    return length > 0 && length <= SKILL_LIMITS[field];
  });
}

/** 快写满了才在格子右下角显示字数（过了八成）。 */
export function showsCount(text: string, limit: number): boolean {
  return textLength(text) > Math.floor((limit * 4) / 5);
}

/** date 那天离 now 那天差几天（按本地日历，明天是 1，昨天是 -1）。 */
export function dayOffset(date: Date, now: Date): number {
  const start = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  return Math.round((start(date) - start(now)) / 86_400_000);
}
