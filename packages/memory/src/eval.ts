import { buildTurnContext } from "./context.ts";
import { guessSection, sectionItems } from "./sections.ts";
import type { Memory } from "./memory.ts";
import { extractSegment, runNightly, type JsonModel } from "./pipeline.ts";
import { estimateTokens } from "./text.ts";
import type { TranscriptLine } from "./types.ts";
import type { Embedder } from "./vectors.ts";

/**
 * 记忆评测：按"生活剧本"用假时钟喂对话，跑提取和夜间整理，然后在指定时刻检查——
 * 他问这句话的时候，该让 Sofy 知道的东西有没有出现在上下文里，不该出现的有没有出现，该提的事有没有冒出来。
 *
 * 检查的是记忆层送到模型眼前的内容，不经过聊天模型，所以结果稳定、便宜。
 * 提取和整理用的模型由调用方传入：测试里用剧本模型，评测真实效果时传真模型。
 * 题目分类对应设计文档第十一节。
 */

export const EVAL_CATEGORIES = ["single_mention", "time", "change", "preference", "proactive", "false_alarm", "forget", "boundary", "people"] as const;
export type EvalCategory = (typeof EVAL_CATEGORIES)[number];

export type ScenarioStep =
  /** 一段对话。Sofy 的话可以省略，只写他说的。 */
  | { type: "chat"; at: string; lines: { who: "user" | "sofy"; text: string; choice?: boolean }[]; noMemory?: boolean }
  /** 夜间整理。 */
  | { type: "nightly"; at: string }
  /** 他让 Sofy 忘掉一个人。 */
  | { type: "forget_person"; at: string; name: string }
  /**
   * 检查记忆页「身边的人」那一类：at 时页上关于别人的条目（连同那个人的名字和关系）里，要有 expect 的每一项。
   * 只看上下文的检查会被段落摘要蒙过去（摘要里有名字，条目里没有），记忆页上看不到这个人；这一步直接看条目。
   */
  | { type: "people"; at: string; expect: string[] }
  /** 检查：他在 at 说 ask 时，上下文里要有 expect 的每一项，不能有 forbid 的任何一项。 */
  | {
      type: "probe";
      at: string;
      category: EvalCategory;
      ask: string;
      expect?: string[];
      forbid?: string[];
      /** 这一轮应该冒出一件可以主动提的事（true），或者不该有（false）。 */
      expectIntent?: boolean;
    };

export interface LifeScenario {
  name: string;
  timezone: string;
  steps: ScenarioStep[];
}

export interface ProbeResult {
  category: EvalCategory;
  ask: string;
  at: string;
  passed: boolean;
  missing: string[];
  leaked: string[];
  intentOk: boolean;
  contextTokens: number;
}

export interface EvalReport {
  scenario: string;
  /** 模型提出、被规则拒绝的改动，调提示词时看。 */
  rejections: { at: string; reasons: string[] }[];
  probes: ProbeResult[];
  byCategory: Partial<Record<EvalCategory, { passed: number; total: number }>>;
  /** 每次检查时记忆层带进上下文的平均 token 数（画像 + 最近摘要 + 动态段）。 */
  averageContextTokens: number;
}

function squash(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

/**
 * 跑一个剧本。memory 要是全新的。对话的序号从 1 开始连续编号，像 feed 一样。
 */
export async function runScenario(
  memory: Memory,
  scenario: LifeScenario,
  models: { extraction: JsonModel; nightly: JsonModel },
  embedder: Embedder | null = null,
): Promise<EvalReport> {
  let seq = 0;
  let previousEnd: Date | null = null;
  const probes: ProbeResult[] = [];
  const rejections: EvalReport["rejections"] = [];

  for (const step of scenario.steps) {
    const now = new Date(step.at);
    switch (step.type) {
      case "chat": {
        const transcript: TranscriptLine[] = step.lines.map((line, index) => {
          seq += 1;
          return {
            seq,
            at: new Date(now.getTime() + index * 60_000).toISOString(),
            role: line.who,
            text: line.text,
            ...(line.choice ? { fromChoice: true } : {}),
          };
        });
        const closeAt = new Date(now.getTime() + (step.lines.length + 30) * 60_000);
        const outcome = await extractSegment(memory, models.extraction, {
          transcript,
          now: closeAt,
          timezone: scenario.timezone,
          final: true,
          noMemory: step.noMemory ?? false,
          embedder,
        });
        if (outcome && (outcome.rejected.length > 0 || (outcome.result?.errors.length ?? 0) > 0)) {
          rejections.push({ at: step.at, reasons: [...outcome.rejected.map((entry) => entry.reason), ...(outcome.result?.errors ?? [])] });
        }
        previousEnd = closeAt;
        break;
      }
      case "nightly": {
        const outcome = await runNightly(memory, models.nightly, { now, timezone: scenario.timezone, embedder });
        if (outcome && (outcome.rejected.length > 0 || outcome.result.errors.length > 0)) {
          rejections.push({ at: step.at, reasons: [...outcome.rejected.map((entry) => entry.reason), ...outcome.result.errors] });
        }
        break;
      }
      case "forget_person": {
        const person = memory.people.find(step.name);
        if (person) memory.forgetPerson(person.id, now);
        break;
      }
      case "people": {
        const lines = sectionItems(memory, now)
          .filter((item) => guessSection(item) === "people" && item.subjectId !== null)
          .map((item) => {
            const person = memory.people.get(item.subjectId ?? 0);
            return `${person?.name ?? ""} ${person?.relation ?? ""} ${item.text}`;
          });
        const compact = squash(lines.join("\n"));
        const missing = step.expect.filter((needle) => !compact.includes(squash(needle)));
        probes.push({
          category: "people",
          ask: `记忆页「身边的人」：${step.expect.join("、")}`,
          at: step.at,
          passed: missing.length === 0,
          missing,
          leaked: [],
          intentOk: true,
          contextTokens: 0,
        });
        break;
      }
      case "probe": {
        const context = await buildTurnContext(memory, {
          userText: step.ask,
          now,
          timezone: scenario.timezone,
          embedder,
          newSession: previousEnd === null || now.getTime() - previousEnd.getTime() > 30 * 60_000,
        });
        const visible = [context.portrait, context.recentSegments, context.dynamic].join("\n");
        // 比对时忽略空白：模型写"A公司"还是"A 公司"不该算错。
        const compact = squash(visible);
        const missing = (step.expect ?? []).filter((needle) => !compact.includes(squash(needle)));
        const leaked = (step.forbid ?? []).filter((needle) => compact.includes(squash(needle)));
        const hasIntent = context.used.intentIds.length > 0;
        const intentOk = step.expectIntent === undefined || step.expectIntent === hasIntent;
        probes.push({
          category: step.category,
          ask: step.ask,
          at: step.at,
          passed: missing.length === 0 && leaked.length === 0 && intentOk,
          missing,
          leaked,
          intentOk,
          contextTokens: estimateTokens(visible),
        });
        break;
      }
    }
  }

  const byCategory: EvalReport["byCategory"] = {};
  for (const probe of probes) {
    const entry = byCategory[probe.category] ?? { passed: 0, total: 0 };
    entry.total += 1;
    if (probe.passed) entry.passed += 1;
    byCategory[probe.category] = entry;
  }
  const contextProbes = probes.filter((probe) => probe.category !== "people");
  const averageContextTokens = contextProbes.length === 0 ? 0 : Math.round(contextProbes.reduce((sum, probe) => sum + probe.contextTokens, 0) / contextProbes.length);
  return { scenario: scenario.name, rejections, probes, byCategory, averageContextTokens };
}
