import { rollCheck } from "./dice.ts";
import type { Genre } from "./genres/index.ts";
import type { Random } from "./seeds.ts";
import type {
  DayPeriod,
  Episode,
  EpisodeEnding,
  Item,
  NPCProfile,
  PlayerCharacter,
  Relationship,
  WorldScenario,
  WorldState,
} from "./types.ts";

/**
 * 主持人的工具。
 * 这里换成工具调用：更稳定，也和现实那一半用同一套工具循环。
 * 这个文件只有定义、校验和对世界的修改，不碰存储和网络。
 */

/** OpenAI 格式的工具定义。 */
export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** 一局里会被工具改动的东西。 */
export interface WorldSession {
  genre: Genre;
  scenario: WorldScenario;
  state: WorldState;
  /** 建角色之前是 null。 */
  character: PlayerCharacter | null;
  episode: Episode;
  ownerId: string;
}

/** 工具调用对外产生的效果，由 WorldAgent 变成发给客户端的消息。 */
export type HostEffect =
  | { type: "scene"; place: string }
  | { type: "note"; symbol: string; text: string }
  | { type: "choices"; options: string[] }
  | { type: "activity"; kind: "status" | "event"; symbol: string; text: string }
  | { type: "character" }
  | { type: "ended"; ending: EpisodeEnding };

export interface ToolOutcome {
  /** 交还给模型的结果。 */
  result: string;
  effects: HostEffect[];
}

export class HostToolError extends Error {}

const LIMITS = { text: 300, short: 60, list: 8, choices: 3 } as const;
const PERIODS: DayPeriod[] = ["dawn", "morning", "noon", "afternoon", "evening", "night", "midnight"];
const RELATIONS: Relationship["relation"][] = ["friend", "enemy", "mentor", "love", "neutral", "rival", "family"];

const str = (description: string) => ({ type: "string", description });
const int = (description: string) => ({ type: "integer", description });
const strList = (description: string) => ({ type: "array", items: { type: "string" }, description });

function spec(name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolSpec {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } };
}

export const HOST_TOOLS: ToolSpec[] = [
  spec("create_character", "定下玩家魂穿成的这个人。开局问完问题、或者玩家说\"你定吧\"之后调用一次。调用后故事正式开始。",
    {
      name: str("角色的名字"),
      identity: str("身份，比如\"刚到长安投行卷的寒门举子\""),
      personality: str("性格，一两句"),
      appearance: str("外貌，一两句"),
      background: str("来历，两三句，要有具体的人和事"),
      motivation: str("此刻最想要的东西"),
      attributes: { type: "object", additionalProperties: { type: "integer" }, description: "属性值，键是这个题材的属性 id，不给就用默认值" },
      skills: { type: "array", items: { type: "object", properties: { name: { type: "string" }, type: { type: "string" }, rank: { type: "integer" } }, required: ["name", "type", "rank"] }, description: "一到三个技能，rank 1 到 10" },
      money: int("随身的钱"),
    },
    ["name", "identity", "personality", "appearance", "background", "motivation"]),
  spec("set_scene", "换场景：玩家到了一个新地方。对话里会出现一行居中的地点，顶部胶囊会短暂显示地点。",
    { place: str("地点名，简短，比如\"宰相府门房\""), time: str("可选，同时更新的时间说法") }, ["place"]),
  spec("advance_time", "时间明显流逝时推进世界时间。",
    { label: str("新的时间说法，比如\"天宝四载 初春 第三日 申时\""), period: { type: "string", enum: PERIODS }, days: int("过了几天，没跨天就是 0") },
    ["label", "period"]),
  spec("introduce_npc", "一个重要人物第一次出场时登记他的档案，之后保持前后一致。路人不用登记。",
    {
      name: str("名字"), identity: str("身份"), appearance: str("外貌"),
      personality: strList("性格核心，两三个词"), speechPattern: str("说话方式，口头禅"),
      currentGoal: str("他现在想要什么"), secret: str("他不想让人知道的事"),
    },
    ["name", "identity", "personality", "speechPattern", "currentGoal"]),
  spec("give_item", "玩家拿到一样东西，它会进工具箱，对话里留一行\"收下了\"。",
    { name: str("物品名"), description: str("一句话描述"), symbol: str("可选，SF Symbols 图标名，比如 envelope、key、scroll") },
    ["name", "description"]),
  spec("remove_item", "玩家失去、用掉或交出一样东西。", { name: str("物品名") }, ["name"]),
  spec("adjust_character", "改变玩家角色的状态：生命、心力、钱、声望、经验、和某人的关系、状态效果。只填有变化的项。",
    {
      hpChange: int("生命变化"), energyChange: int("能量变化"), moneyChange: int("钱的变化"),
      reputationChange: int("声望变化"), experienceChange: int("经验变化"),
      relationship: { type: "object", properties: { name: { type: "string" }, relation: { type: "string", enum: RELATIONS }, change: { type: "integer" }, note: { type: "string" } }, required: ["name", "change"] },
      addStatus: str("新增的状态，比如\"微醺\""), removeStatus: str("解除的状态"),
    },
    []),
  spec("roll_check", "结果真正不确定、失败也有后果时发起判定。骰子由系统掷，拿到结果后再叙述后果，不要自己编造掷骰结果。",
    { attribute: str("用哪项属性，填属性 id 或名字"), difficulty: int("难度 DC，5 很容易，10 普通，15 难，20 极难"), reason: str("为什么要判定，一句话") },
    ["attribute", "difficulty", "reason"]),
  spec("update_notes", "记进 GM 笔记：伏笔、主线进展、NPC 的变化、玩家做过的承诺。只有你看得到，用来保持前后一致。",
    { section: str("分节，比如\"主线进展\"\"伏笔\"\"人物\""), entry: str("要记的一条") }, ["section", "entry"]),
  spec("offer_choices", "在你这段话下面给玩家两三个可以直接点的行动建议，按此刻的情境写，不要\"攻击、防御、逃跑\"这种泛泛的选项。玩家也可以不选、自己说。",
    { options: { type: "array", items: { type: "string", description: "以玩家的口吻，十六个字以内" }, minItems: 2, maxItems: LIMITS.choices } }, ["options"]),
  spec("show_activity", "顶部胶囊展开显示一条动态，几秒后收回：你此刻在做的小动作（status），或者剧情里刚发生的事（event）。",
    { kind: { type: "string", enum: ["status", "event"] }, text: str("一句话，十五个字以内"), symbol: str("可选，SF Symbols 图标名") },
    ["kind", "text"]),
  spec("end_episode", "这一集到了结局时调用：故事有了收尾、玩家的选择有了回响。调用后这一集结束，玩家会回到现实。",
    { summary: str("这一集发生了什么，三四句，用\"你\"称呼玩家（会显示在旅程卡片上给玩家看）"), highlights: strList("玩家做得最漂亮或最关键的两三个瞬间"), observations: str("你对玩家这个人的观察：怎么做决定、在压力下怎样、有什么习惯。写给 Sofy 看，不要用\"他\"\"她\"，用\"玩家\"或省略主语") },
    ["summary", "highlights", "observations"]),
];

// MARK: 参数校验

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(args: Record<string, unknown>, key: string, max: number = LIMITS.text): string {
  const value = args[key];
  if (typeof value !== "string" || value.trim().length === 0) throw new HostToolError(`${key} 必须是非空字符串`);
  return value.trim().slice(0, max);
}

function optionalText(args: Record<string, unknown>, key: string, max: number = LIMITS.text): string | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new HostToolError(`${key} 必须是字符串`);
  return value.trim().slice(0, max) || undefined;
}

function optionalInt(args: Record<string, unknown>, key: string, min: number, max: number): number | undefined {
  const value = args[key];
  if (value === undefined || value === null) return undefined;
  const number = typeof value === "string" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isInteger(number)) throw new HostToolError(`${key} 必须是整数`);
  return Math.max(min, Math.min(max, number));
}

function textList(args: Record<string, unknown>, key: string, maxItems: number = LIMITS.list): string[] {
  const value = args[key];
  if (value === undefined) return [];
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[、,，]/) : null;
  if (!list) throw new HostToolError(`${key} 必须是字符串数组`);
  return list.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim().slice(0, LIMITS.short)).slice(0, maxItems);
}

function requireCharacter(session: WorldSession): PlayerCharacter {
  if (!session.character) throw new HostToolError("还没有定下玩家的角色，先调用 create_character");
  return session.character;
}

function findAttribute(genre: Genre, key: string): { id: string; name: string } | undefined {
  const normalized = key.trim().toLowerCase();
  return genre.characterSystem.attributes.find((attribute) =>
    attribute.id.toLowerCase() === normalized || attribute.name === key.trim());
}

// MARK: 执行

export function runHostTool(session: WorldSession, name: string, rawArguments: string, random: Random = Math.random): ToolOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArguments || "{}");
  } catch {
    throw new HostToolError("参数不是合法的 JSON");
  }
  if (!isRecord(parsed)) throw new HostToolError("参数必须是一个对象");
  const args = parsed;

  switch (name) {
    case "create_character":
      return createCharacter(session, args);

    case "set_scene": {
      const place = text(args, "place", LIMITS.short);
      session.state.scene = place;
      const time = optionalText(args, "time", LIMITS.short);
      if (time) session.state.time.label = time;
      return { result: `场景换到了${place}。`, effects: [{ type: "scene", place }] };
    }

    case "advance_time": {
      const label = text(args, "label", LIMITS.short);
      const period = args.period;
      if (typeof period !== "string" || !PERIODS.includes(period as DayPeriod)) throw new HostToolError(`period 必须是 ${PERIODS.join("、")} 之一`);
      const days = optionalInt(args, "days", 0, 365) ?? 0;
      session.state.time = { day: session.state.time.day + days, period: period as DayPeriod, label };
      return { result: `时间到了${label}。`, effects: [] };
    }

    case "introduce_npc": {
      const npc: NPCProfile = {
        name: text(args, "name", LIMITS.short),
        titles: [],
        identity: text(args, "identity"),
        appearance: optionalText(args, "appearance") ?? "",
        personalityCore: textList(args, "personality", 4),
        speechPattern: text(args, "speechPattern"),
        lifeGoal: "",
        currentGoal: text(args, "currentGoal"),
        fears: [],
        secrets: optionalText(args, "secret") ? [optionalText(args, "secret") as string] : [],
        relationships: [],
      };
      const index = session.scenario.keyNPCs.findIndex((existing) => existing.name === npc.name);
      if (index >= 0) {
        const existing = session.scenario.keyNPCs[index] as NPCProfile;
        session.scenario.keyNPCs[index] = { ...existing, ...npc, secrets: [...new Set([...existing.secrets, ...npc.secrets])] };
        return { result: `${npc.name} 的档案更新了。`, effects: [] };
      }
      session.scenario.keyNPCs.push(npc);
      return { result: `${npc.name} 登记了。`, effects: [] };
    }

    case "give_item": {
      const character = requireCharacter(session);
      const item: Item = {
        id: `item_${Date.now().toString(36)}${Math.floor(random() * 1e9).toString(36)}`,
        name: text(args, "name", LIMITS.short),
        description: text(args, "description"),
        symbol: optionalText(args, "symbol", 40) ?? "shippingbox",
      };
      character.inventory.push(item);
      return {
        result: `${item.name} 进了玩家的工具箱。`,
        effects: [{ type: "note", symbol: item.symbol, text: `收下了${item.name}` }, { type: "character" }],
      };
    }

    case "remove_item": {
      const character = requireCharacter(session);
      const itemName = text(args, "name", LIMITS.short);
      const index = character.inventory.findIndex((item) => item.name === itemName);
      if (index < 0) throw new HostToolError(`玩家身上没有${itemName}，现有：${character.inventory.map((item) => item.name).join("、") || "无"}`);
      const [removed] = character.inventory.splice(index, 1);
      return {
        result: `${itemName} 不在玩家身上了。`,
        effects: [{ type: "note", symbol: removed?.symbol ?? "shippingbox", text: `交出了${itemName}` }, { type: "character" }],
      };
    }

    case "adjust_character":
      return adjustCharacter(session, args);

    case "roll_check": {
      const character = requireCharacter(session);
      const attributeKey = text(args, "attribute", 20);
      const attribute = findAttribute(session.genre, attributeKey);
      if (!attribute) {
        const names = session.genre.characterSystem.attributes.map((entry) => `${entry.id}（${entry.name}）`).join("、");
        throw new HostToolError(`没有${attributeKey}这项属性，这个题材的属性是：${names}`);
      }
      const difficulty = optionalInt(args, "difficulty", 2, 30) ?? 10;
      const reason = text(args, "reason", LIMITS.short);
      const value = character.attributes[attribute.id] ?? 10;
      const check = rollCheck(attribute.id, value, difficulty, random);
      const sign = check.modifier >= 0 ? "+" : "";
      const verdict = check.critical === "success" ? "大成功" : check.critical === "failure" ? "大失败" : check.success ? "成功" : "失败";
      return {
        result: `判定（${reason}）：d20 掷出 ${check.roll}，${attribute.name}修正 ${sign}${check.modifier}，合计 ${check.total}，难度 ${difficulty}，${verdict}。按这个结果叙述后果。`,
        effects: [{ type: "note", symbol: "dice", text: `${attribute.name}判定 ${check.total} 对 ${difficulty}，${verdict}` }],
      };
    }

    case "update_notes": {
      const sectionTitle = text(args, "section", 20);
      const entry = text(args, "entry");
      const section = session.state.notes.find((existing) => existing.title === sectionTitle);
      if (section) {
        section.entries.push(entry);
        // 每节只留最近的，防止笔记无限长。
        if (section.entries.length > 30) section.entries.splice(0, section.entries.length - 30);
      } else {
        session.state.notes.push({ title: sectionTitle, entries: [entry] });
      }
      return { result: "记下了。", effects: [] };
    }

    case "offer_choices": {
      const options = textList(args, "options", LIMITS.choices);
      if (options.length < 2) throw new HostToolError("至少给两个选项");
      const tooLong = options.filter((option) => option.length > 20);
      if (tooLong.length) throw new HostToolError(`选项太长，每个十六个字以内，重新写：${tooLong.join("；")}`);
      return { result: "选项摆在玩家面前了。说完你这段就停，等玩家行动。", effects: [{ type: "choices", options }] };
    }

    case "show_activity": {
      const kind = args.kind === "event" ? "event" : "status";
      const activityText = text(args, "text", 24);
      const symbol = optionalText(args, "symbol", 40) ?? (kind === "event" ? "sparkles" : "ellipsis");
      return { result: "胶囊展开了。", effects: [{ type: "activity", kind, symbol, text: activityText }] };
    }

    case "end_episode": {
      if (session.episode.phase !== "playing") throw new HostToolError("这一集还没开始或者已经结束了");
      const ending: EpisodeEnding = {
        summary: text(args, "summary", 600),
        highlights: textList(args, "highlights", 4),
        observations: text(args, "observations", 600),
      };
      session.episode.phase = "ended";
      session.episode.ending = ending;
      session.episode.endedAt = new Date().toISOString();
      return { result: "这一集结束了。用一两句话给这一集收个尾，然后告诉玩家可以回到现实了。", effects: [{ type: "ended", ending }] };
    }

    default:
      throw new HostToolError(`没有叫 ${name} 的工具`);
  }
}

function createCharacter(session: WorldSession, args: Record<string, unknown>): ToolOutcome {
  if (session.episode.phase !== "setup") throw new HostToolError("角色已经定下了，要改用 adjust_character");
  const system = session.genre.characterSystem;
  const attributes: Record<string, number> = {};
  const given = isRecord(args.attributes) ? args.attributes : {};
  for (const attribute of system.attributes) {
    const raw = given[attribute.id] ?? given[attribute.name];
    const value = typeof raw === "number" && Number.isInteger(raw) ? raw : attribute.defaultValue;
    attributes[attribute.id] = Math.max(attribute.minValue, Math.min(attribute.maxValue, value));
  }
  const skills = Array.isArray(args.skills)
    ? args.skills.filter(isRecord).slice(0, 3).map((skill) => ({
        name: typeof skill.name === "string" ? skill.name.slice(0, LIMITS.short) : "未命名",
        type: typeof skill.type === "string" ? skill.type.slice(0, 20) : "",
        rank: typeof skill.rank === "number" ? Math.max(1, Math.min(10, Math.round(skill.rank))) : 1,
      }))
    : [];
  session.character = {
    ownerId: session.ownerId,
    name: text(args, "name", 20),
    identity: text(args, "identity", 80),
    personality: text(args, "personality"),
    appearance: text(args, "appearance"),
    background: text(args, "background", 600),
    motivation: text(args, "motivation"),
    attributes,
    skills,
    hp: 100,
    maxHp: 100,
    energy: 100,
    maxEnergy: 100,
    level: session.genre.worldSetting.powerLevels[0] ?? "",
    experience: 0,
    reputation: 0,
    relationships: [],
    inventory: [],
    money: optionalInt(args, "money", 0, 1_000_000) ?? 0,
    statusEffects: [],
    titles: [],
  };
  session.episode.phase = "playing";
  return {
    result: `角色定下了：${session.character.name}，${session.character.identity}。故事开始，现在用开场把玩家带进第一个场景。`,
    effects: [{ type: "character" }],
  };
}

function adjustCharacter(session: WorldSession, args: Record<string, unknown>): ToolOutcome {
  const character = requireCharacter(session);
  const effects: HostEffect[] = [{ type: "character" }];
  const changes: string[] = [];
  const system = session.genre.characterSystem;

  const hp = optionalInt(args, "hpChange", -1000, 1000);
  if (hp) {
    character.hp = Math.max(0, Math.min(character.maxHp, character.hp + hp));
    changes.push(`${system.healthName}${hp > 0 ? "+" : ""}${hp}`);
  }
  const energy = optionalInt(args, "energyChange", -1000, 1000);
  if (energy) {
    character.energy = Math.max(0, Math.min(character.maxEnergy, character.energy + energy));
    changes.push(`${system.energyName}${energy > 0 ? "+" : ""}${energy}`);
  }
  const money = optionalInt(args, "moneyChange", -1_000_000, 1_000_000);
  if (money) {
    character.money = Math.max(0, character.money + money);
    changes.push(`${session.genre.worldSetting.currencyName}${money > 0 ? "+" : ""}${money}`);
    effects.push({ type: "note", symbol: "banknote", text: `${money > 0 ? "收入" : "花出"} ${Math.abs(money)} ${session.genre.worldSetting.currencyName}` });
  }
  const reputation = optionalInt(args, "reputationChange", -100, 100);
  if (reputation) {
    character.reputation += reputation;
    changes.push(`声望${reputation > 0 ? "+" : ""}${reputation}`);
  }
  const experience = optionalInt(args, "experienceChange", 0, 10_000);
  if (experience) {
    character.experience += experience;
    changes.push(`经验+${experience}`);
  }
  if (isRecord(args.relationship)) {
    const relationshipName = text(args.relationship, "name", 20);
    const change = optionalInt(args.relationship, "change", -100, 100) ?? 0;
    const relation = RELATIONS.includes(args.relationship.relation as Relationship["relation"])
      ? (args.relationship.relation as Relationship["relation"]) : undefined;
    const note = optionalText(args.relationship, "note", LIMITS.short);
    const existing = character.relationships.find((entry) => entry.name === relationshipName);
    if (existing) {
      existing.value = Math.max(-100, Math.min(100, existing.value + change));
      if (relation) existing.relation = relation;
      if (note) existing.note = note;
    } else {
      character.relationships.push({ name: relationshipName, relation: relation ?? "neutral", value: Math.max(-100, Math.min(100, change)), ...(note ? { note } : {}) });
    }
    changes.push(`和${relationshipName}的关系${change >= 0 ? "+" : ""}${change}`);
  }
  const addStatus = optionalText(args, "addStatus", 20);
  if (addStatus && !character.statusEffects.includes(addStatus)) {
    character.statusEffects.push(addStatus);
    changes.push(`状态：${addStatus}`);
  }
  const removeStatus = optionalText(args, "removeStatus", 20);
  if (removeStatus) {
    character.statusEffects = character.statusEffects.filter((status) => status !== removeStatus);
    changes.push(`解除：${removeStatus}`);
  }
  if (changes.length === 0) throw new HostToolError("没有任何变化，至少填一项");
  return { result: `更新了：${changes.join("，")}。`, effects };
}
