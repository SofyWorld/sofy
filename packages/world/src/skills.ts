import { SKILL_DOCS } from "./skills.generated.ts";
import type { EpisodePhase } from "./types.ts";

/**
 * 运行时 Skill：按这一回合的情境挑几个相关的知识模块拼进主持人的提示词。
 * 全部塞进去太长（十七个约两万字），所以每回合只挑相关的几个。
 */

export interface SkillDoc {
  name: string;
  category: string;
  description: string;
  body: string;
}

export interface SkillContext {
  phase: EpisodePhase;
  /** 玩家这一回合说的话。 */
  playerAction: string;
  /** 刚换了场景。 */
  sceneChanged: boolean;
  /** 离建议收尾的回合数还有多少，接近 0 时加上收束节奏的 Skill。 */
  turnsLeft: number;
}

/** 每回合都带的：视角和人称、场景、对话、节奏。 */
const ALWAYS = ["perspective-maintaining", "scene-describing", "dialogue-writing", "pacing-control"];

/** 按玩家说的话挑。 */
const KEYWORD_RULES: { skill: string; pattern: RegExp }[] = [
  { skill: "combat-handling", pattern: /打|杀|砍|刺|剑|刀|拳|动手|攻击|偷袭|躲|逃|fight|attack/i },
  { skill: "trade-handling", pattern: /买|卖|价|钱|贯|银|付|交易|讨价|雇|租|buy|sell|pay/i },
  { skill: "item-interacting", pattern: /看看|检查|打开|翻|拿|捡|收下|用|递给|信|包|箱|锁|item|open/i },
  { skill: "skill-checking", pattern: /试试|想办法|偷偷|说服|骗|撬|爬|潜|闯|赌|try|sneak|persuade/i },
  { skill: "npc-creating", pattern: /谁|找人|打听|问问|认识|who/i },
  { skill: "location-generating", pattern: /去|走|到|进|离开|出城|回|go to|leave/i },
  { skill: "faction-managing", pattern: /帮|派|府|会|门|官|势力|faction|guild/i },
];

export function selectSkills(context: SkillContext): SkillDoc[] {
  const names = new Set(ALWAYS);
  if (context.phase === "setup") {
    names.add("character-creating");
  } else {
    for (const rule of KEYWORD_RULES) {
      if (rule.pattern.test(context.playerAction)) names.add(rule.skill);
    }
    if (context.sceneChanged) names.add("location-generating");
    // 收尾阶段要把伏笔收回来、把张力推到顶。
    if (context.turnsLeft <= 3) {
      names.add("tension-building");
      names.add("foreshadowing");
    } else {
      names.add("foreshadowing");
    }
    names.add("time-advancing");
  }
  return SKILL_DOCS.filter((skill) => names.has(skill.name));
}

export function renderSkills(skills: SkillDoc[]): string {
  return skills.map((skill) => skill.body).join("\n\n---\n\n");
}
