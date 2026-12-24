import type { Genre, PresetScenario } from "../genres/index.ts";
import type { ToolSpec } from "../host-tools.ts";
import type { SeedDraw } from "../seeds.ts";
import type { EpisodeDesign, NPCProfile, WorldScenario } from "../types.ts";

/**
 * 开一个新世界：只生成骨架。
 * 骨架由模型调用 submit_world 工具交回来，比让它直接吐 JSON 稳定。
 */

export interface GenesisRequest {
  genre: Genre;
  seeds: SeedDraw;
  /** 用户自己说的想去哪、想当谁。 */
  wish?: string;
  /** 从推荐位选的预设剧本。 */
  preset?: PresetScenario;
  /** 为现实而去时导演写的设计。 */
  design?: EpisodeDesign;
}

const npcSchema = {
  type: "object",
  properties: {
    name: { type: "string" },
    titles: { type: "array", items: { type: "string" } },
    age: { type: "integer" },
    appearance: { type: "string" },
    identity: { type: "string" },
    personalityCore: { type: "array", items: { type: "string" } },
    speechPattern: { type: "string" },
    lifeGoal: { type: "string" },
    currentGoal: { type: "string" },
    fears: { type: "array", items: { type: "string" } },
    secrets: { type: "array", items: { type: "string" } },
    relationships: {
      type: "array",
      items: { type: "object", properties: { target: { type: "string" }, type: { type: "string" }, note: { type: "string" } }, required: ["target", "type", "note"] },
    },
  },
  required: ["name", "appearance", "identity", "personalityCore", "speechPattern", "lifeGoal", "currentGoal", "fears", "secrets"],
};

export const SUBMIT_WORLD_TOOL: ToolSpec = {
  type: "function",
  function: {
    name: "submit_world",
    description: "交回这个世界的骨架。",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "世界或这个故事的名字，简短有画面" },
        logline: { type: "string", description: "一句话简介，三十字以内" },
        startLocation: { type: "string", description: "故事开始的地点名，十二个字以内，比如\"灯堤埠头\"，不要括号和描写" },
        timeLabel: { type: "string", description: "开始时的时间说法，符合这个题材的时间格式" },
        centralConflict: { type: "string", description: "核心冲突，一两句，要具体" },
        initialHook: { type: "string", description: "把玩家卷进来的那件事" },
        openingScene: { type: "string", description: "开场一幕，三四句，要有画面和一个迫在眉睫的选择" },
        mainStoryline: {
          type: "object",
          properties: {
            theme: { type: "string" },
            acts: { type: "array", items: { type: "string" }, description: "三幕，每幕一句" },
            inevitableEvents: { type: "array", items: { type: "string" }, description: "玩家不干预就一定会发生的两三件事" },
          },
          required: ["theme", "acts", "inevitableEvents"],
        },
        keyNPCs: { type: "array", items: npcSchema, description: "三个重要人物，各有所求，没有纯粹的好人坏人" },
        cultureAndValues: { type: "string", description: "这里的风气，一两句" },
      },
      required: ["title", "logline", "startLocation", "timeLabel", "centralConflict", "initialHook", "openingScene", "mainStoryline", "keyNPCs"],
    },
  },
};

export function buildGenesisSystemPrompt(genre: Genre): string {
  return [
    genre.prompts.worldBuilding,
    `# 剧本要求\n${genre.prompts.scenarioGeneration}`,
    `# 人物要求\n${genre.prompts.characterGeneration}`,
    `# 世界观\n类型：${genre.worldSetting.worldType}；时代：${genre.worldSetting.era}；力量体系：${genre.worldSetting.powerSystemName}（${genre.worldSetting.powerLevels.join(" < ")}）；主要势力：${genre.worldSetting.factions.map((faction) => `${faction.name}（${faction.description}）`).join("、")}；特色：${genre.worldSetting.uniqueElements.join("、")}；时间格式：${genre.worldSetting.timeFormat}`,
    `# 怎么生成
- 这是一个按冰山原则运行的世界：只生成开局够用的骨架，其余等玩家走近时再说。
- 一切要具体：人有名有姓、事有来由、地点有名字。不要"一个神秘组织""一位大人物"。
- 不要落进这个题材最常见的套路。下面给你的种子是随机抽的，必须用上，把它们组合成一个新鲜的局面。
- 玩家会魂穿成这个世界里的一个人，开场要让他一进来就身在局中，面对一个选择。不要在骨架里替玩家定下角色。
- 写完调用 submit_world 交回，不要输出别的文字。`,
  ].join("\n\n");
}

export function buildGenesisRequest(request: GenesisRequest): string {
  const { seeds, wish, preset, design } = request;
  const parts = [
    `# 随机种子（必须用上）
- 地点：${seeds.place}
- 冲突：${seeds.conflict}
- 反转（埋在深处，不要在开场揭开）：${seeds.twist}
- 人物的职业可以从这些里取：${seeds.occupations.join("、")}
- 某个人物的秘密：${seeds.secret}
- 时节和氛围：${seeds.atmosphere}`,
  ];
  if (preset) {
    parts.unshift(`# 预设剧本（以它为准，种子只用来补细节）\n《${preset.title}》${preset.description}\n${preset.fullContent}`);
  }
  if (wish) parts.unshift(`# 玩家想要的\n${wish}`);
  if (design) {
    parts.push(`# 这一集是为现实而去的（玩家看不到这段）
要练的：${design.practice}
换成故事里的：${design.reskin}
玩家的身份：${design.role}
压力来自：${design.pressure}
骨架要围绕这些来搭，开场就把玩家放进这个处境。`);
  }
  return parts.join("\n\n");
}

// MARK: 解析模型交回来的骨架

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "").map((entry) => entry.trim()) : [];
}

function parseNPC(value: unknown): NPCProfile | null {
  if (!isRecord(value) || !str(value.name)) return null;
  return {
    name: str(value.name),
    titles: strings(value.titles),
    ...(typeof value.age === "number" ? { age: value.age } : {}),
    appearance: str(value.appearance),
    identity: str(value.identity),
    personalityCore: strings(value.personalityCore),
    speechPattern: str(value.speechPattern),
    lifeGoal: str(value.lifeGoal),
    currentGoal: str(value.currentGoal),
    fears: strings(value.fears),
    secrets: strings(value.secrets),
    relationships: Array.isArray(value.relationships)
      ? value.relationships.filter(isRecord).map((entry) => ({ target: str(entry.target), type: str(entry.type), note: str(entry.note) })).filter((entry) => entry.target)
      : [],
  };
}

export class GenesisError extends Error {}

/** 解析 submit_world 的参数。缺关键字段时抛 GenesisError，调用方可以让模型重试。 */
export function parseWorldSkeleton(rawArguments: string): { scenario: WorldScenario; timeLabel: string } {
  let value: unknown;
  try {
    value = JSON.parse(rawArguments);
  } catch {
    throw new GenesisError("submit_world 的参数不是合法的 JSON");
  }
  if (!isRecord(value)) throw new GenesisError("submit_world 的参数必须是对象");
  const storyline = isRecord(value.mainStoryline) ? value.mainStoryline : {};
  const scenario: WorldScenario = {
    title: str(value.title),
    logline: str(value.logline),
    // 地点会显示在顶部胶囊里，括号里的描写去掉。
    startLocation: str(value.startLocation).replace(/[（(][^）)]*[）)]/g, "").trim(),
    centralConflict: str(value.centralConflict),
    initialHook: str(value.initialHook),
    openingScene: str(value.openingScene),
    mainStoryline: { theme: str(storyline.theme), acts: strings(storyline.acts), inevitableEvents: strings(storyline.inevitableEvents) },
    keyNPCs: Array.isArray(value.keyNPCs) ? value.keyNPCs.map(parseNPC).filter((npc): npc is NPCProfile => npc !== null) : [],
    ...(str(value.cultureAndValues) ? { cultureAndValues: str(value.cultureAndValues) } : {}),
  };
  const missing = (["title", "startLocation", "centralConflict", "openingScene"] as const).filter((key) => !scenario[key]);
  if (missing.length) throw new GenesisError(`缺少字段：${missing.join("、")}`);
  if (scenario.keyNPCs.length === 0) throw new GenesisError("至少要有一个重要人物");
  if (scenario.mainStoryline.acts.length === 0) throw new GenesisError("主线至少要有一幕");
  return { scenario, timeLabel: str(value.timeLabel, "开局") };
}
