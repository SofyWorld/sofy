/**
 * 世界、故事、角色的数据结构。
 * 区别是世界设定按冰山原则逐步长出来，所以开局时大部分字段是空的。
 */

// MARK: 世界设定

export interface WorldPhysics {
  powerRules: string;
  powerLevels: string[];
  powerCeiling: string;
  powerFloor: string;
  specialAbilities: string[];
}

export interface HistoricalAnchor {
  yearsAgo: number;
  eventName: string;
  description: string;
  impact: string;
}

export interface Geography {
  regionName: string;
  atmosphere: string;
  controllingFaction?: string;
  specialFeatures: string[];
  travelTime: string;
}

export interface Landmark {
  name: string;
  type: string;
  visualFeatures: string;
  residentFaction?: string;
  uniqueResources: string[];
  plotHooks: string[];
}

export interface FactionProfile {
  name: string;
  codename?: string;
  corePhilosophy: string;
  publicGoal: string;
  trueGoal: string;
  leader: { name: string; personality: string; weakness: string };
  headquarters: string;
  allies: string[];
  enemies: string[];
  currentPlan: string;
  forecast: string;
  weaknesses: string[];
}

export interface NPCProfile {
  name: string;
  titles: string[];
  age?: number;
  appearance: string;
  identity: string;
  personalityCore: string[];
  speechPattern: string;
  lifeGoal: string;
  currentGoal: string;
  fears: string[];
  secrets: string[];
  dailyRoutine?: string;
  relationships: { target: string; type: string; note: string }[];
}

export interface EconomySystem {
  currencyUnit: string;
  purchasingPowerBenchmark: string;
  averageIncome: string;
  wealthSources: string[];
}

export interface MainStoryline {
  theme: string;
  acts: string[];
  inevitableEvents: string[];
}

/** 一个世界的设定。开局只有骨架（标题、简介、起点、冲突、几个 NPC、主线、开场），其余按需补。 */
export interface WorldScenario {
  title: string;
  /** 一句话简介，世界页上显示。 */
  logline: string;
  startLocation: string;
  centralConflict: string;
  initialHook: string;
  openingScene: string;
  mainStoryline: MainStoryline;
  keyNPCs: NPCProfile[];
  worldPhysics?: WorldPhysics;
  history?: HistoricalAnchor[];
  cultureAndValues?: string;
  geography?: Geography[];
  landmarks?: Landmark[];
  factions?: FactionProfile[];
  economy?: EconomySystem;
}

// MARK: 角色

export interface Relationship {
  name: string;
  relation: "friend" | "enemy" | "mentor" | "love" | "neutral" | "rival" | "family";
  value: number;
  note?: string;
}

export interface CharacterSkill {
  name: string;
  type: string;
  rank: number;
  description?: string;
}

export interface Item {
  id: string;
  name: string;
  description: string;
  /** SF Symbols 名，工具箱里显示。 */
  symbol: string;
}

/** 玩家魂穿成的那个人。 */
export interface PlayerCharacter {
  /** 属于哪个用户。多人时一个世界里有多个。 */
  ownerId: string;
  name: string;
  identity: string;
  faction?: string;
  personality: string;
  appearance: string;
  background: string;
  motivation: string;
  attributes: Record<string, number>;
  skills: CharacterSkill[];
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  level: string;
  experience: number;
  reputation: number;
  relationships: Relationship[];
  inventory: Item[];
  money: number;
  statusEffects: string[];
  titles: string[];
}

// MARK: 运行中的状态

export type DayPeriod = "dawn" | "morning" | "noon" | "afternoon" | "evening" | "night" | "midnight";

export interface GameTime {
  day: number;
  period: DayPeriod;
  /** 主持人写的时间说法，比如"天宝四载 初春 第三日 申时"。 */
  label: string;
}

export interface NoteSection {
  title: string;
  entries: string[];
}

/** 这一集为什么去、要练什么。只有为现实而去时才有，由导演写。 */
export interface EpisodeDesign {
  practice: string;
  reskin: string;
  role: string;
  pressure: string;
  keyMoments: string[];
  successSignals: string[];
}

export type EpisodePhase = "setup" | "playing" | "ended";

export interface EpisodeEnding {
  summary: string;
  highlights: string[];
  /** 主持人对玩家的观察，交给 Sofy 用于归来时那一两句话。 */
  observations: string;
}

export interface Episode {
  index: number;
  title: string;
  phase: EpisodePhase;
  purpose: "fun" | "reality";
  design?: EpisodeDesign;
  /** 玩家行动过几次。 */
  turns: number;
  /** 建议在多少回合左右收尾。 */
  targetTurns: number;
  startedAt: string;
  endedAt?: string;
  ending?: EpisodeEnding;
}

export interface WorldState {
  scene: string;
  time: GameTime;
  notes: NoteSection[];
}
