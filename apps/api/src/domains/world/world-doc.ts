import type { FeedItem, HostView, WorldView } from "@sofy/protocol";
import { buildHostSystemPrompt, fallbackGenre, getGenre, selectSkills, type Episode, type Genre, type PlayerCharacter, type WorldScenario, type WorldSession, type WorldState } from "@sofy/world";
import type { ChatMessage } from "../../platform/llm.ts";

/**
 * 一个世界存下来的样子（WorldDoc）、交给 App 的世界页（worldView）、主持人每回合读的上下文（hostContext）
 */

export interface CreateWorldInput {
  worldId: string;
  ownerId: string;
  genreId?: string;
  presetTitle?: string;
  wish?: string;
  purpose: "fun" | "reality";
  /** 为现实而去时，Sofy 转达给导演的那部分现实。 */
  reality?: string;
  /** 这个用户见过的种子，开世界时避开。 */
  seenSeeds: string[];
}

/** 回到现实时交给 Sofy 的这一趟。 */
export interface JourneyReport {
  worldId: string;
  title: string;
  host: HostView;
  episodeIndex: number;
  ended: boolean;
  summary: string;
  highlights: string[];
  observations: string;
  minutes: number;
  /** 停在哪个场景，邀请卡上写"停在……"。 */
  scene: string;
  practice?: string;
}

export interface WorldDoc {
  id: string;
  ownerId: string;
  members: string[];
  status: "creating" | "ready" | "failed";
  error?: string;
  genreId: string;
  presetTitle?: string;
  scenario: WorldScenario;
  state: WorldState;
  /** 每个玩家一个角色，键是用户 id。 */
  characters: Record<string, PlayerCharacter>;
  episode: Episode;
  createdAt: string;
  updatedAt: string;
  /** 最近一次进这个世界的时间，算这一趟待了多久。 */
  visitStartedAt: string;
}

export const EMPTY_SCENARIO: WorldScenario = {
  title: "",
  logline: "",
  startLocation: "",
  centralConflict: "",
  initialHook: "",
  openingScene: "",
  mainStoryline: { theme: "", acts: [], inevitableEvents: [] },
  keyNPCs: [],
};

/** 用户没选题材时，按他说的话猜一个。猜不出就用自定义题材。 */
export function guessGenre(wish: string | undefined): Genre {
  if (!wish) return getGenre("changan") ?? fallbackGenre();
  const rules: [RegExp, string][] = [
    [/长安|唐|大明宫|李白|诗人/, "changan"],
    [/武侠|江湖|侠|门派|镖|剑客|少林|武当|捕快|衙门|县令|江南|客栈/, "wuxia"],
    [/都市|现代|公司|职场|侦探|赛博|黑客|警察|豪门|霸总|上海|北京|纽约/i, "modern-urban"],
    [/魔法|龙|精灵|矮人|骑士|奇幻|地下城|DND|巫师/i, "fantasy-dnd"],
  ];
  for (const [pattern, id] of rules) {
    if (pattern.test(wish)) return getGenre(id) ?? fallbackGenre();
  }
  return fallbackGenre();
}

export function hostView(genre: Genre): HostView {
  const { host } = genre;
  return { id: host.id, name: host.name, identity: host.identity, costume: host.costume, color: host.color, outfit: genre.outfit };
}

export function genreOf(doc: WorldDoc): Genre {
  return getGenre(doc.genreId) ?? fallbackGenre();
}

/** 喂给主持人的消息：系统提示（按这一回合挑的技能）、最近的对话、开场白。 */
export function hostContext(session: WorldSession, history: FeedItem[], playerAction: string, kickoff?: string): ChatMessage[] {
  const sceneChanged = history.length > 0 && history.at(-1)?.body.type === "scene";
  const skills = selectSkills({
    phase: session.episode.phase,
    playerAction,
    sceneChanged,
    turnsLeft: session.episode.targetTurns - session.episode.turns,
  });
  const messages: ChatMessage[] = [{ role: "system", content: buildHostSystemPrompt({ ...session, skills }) }];
  for (const item of history) {
    const body = item.body;
    switch (body.type) {
      case "user":
        messages.push({ role: "user", content: body.text });
        break;
      case "host":
        if (body.text) messages.push({ role: "assistant", content: body.text });
        break;
      case "scene":
        messages.push({ role: "system", content: `（换场景：${body.text}）` });
        break;
      case "note":
        messages.push({ role: "system", content: `（界面小字）${body.text}` });
        break;
      case "choices":
        messages.push({ role: "system", content: `（给玩家的选项）${body.choices.map((choice) => choice.title).join(" / ")}` });
        break;
      default:
        break;
    }
  }
  if (kickoff) messages.push({ role: "user", content: kickoff });
  return messages;
}

/** App 世界页上显示的这个世界。 */
export function worldView(doc: WorldDoc): WorldView {
  const genre = genreOf(doc);
  const character = doc.characters[doc.ownerId];
  const system = genre.characterSystem;
  return {
    id: doc.id,
    status: doc.status,
    title: doc.scenario.title,
    logline: doc.scenario.logline,
    genreId: genre.id,
    genreName: genre.name,
    host: hostView(genre),
    scene: doc.state.scene,
    time: doc.state.time.label,
    episode: {
      index: doc.episode.index,
      phase: doc.episode.phase,
      purpose: doc.episode.purpose,
      turns: doc.episode.turns,
      targetTurns: doc.episode.targetTurns,
    },
    ...(character ? {
      character: {
        name: character.name,
        identity: character.identity,
        personality: character.personality,
        appearance: character.appearance,
        background: character.background,
        motivation: character.motivation,
        attributes: system.attributes.map((attribute) => ({
          id: attribute.id, name: attribute.name, value: character.attributes[attribute.id] ?? attribute.defaultValue, max: attribute.maxValue,
        })),
        healthName: system.healthName,
        hp: character.hp,
        maxHp: character.maxHp,
        energyName: system.energyName,
        energy: character.energy,
        maxEnergy: character.maxEnergy,
        currencyName: genre.worldSetting.currencyName,
        money: character.money,
        level: character.level,
        reputation: character.reputation,
        statusEffects: character.statusEffects,
        relationships: character.relationships.map((entry) => ({ name: entry.name, value: entry.value, ...(entry.note ? { note: entry.note } : {}) })),
        inventory: character.inventory,
      },
    } : {}),
  };
}
