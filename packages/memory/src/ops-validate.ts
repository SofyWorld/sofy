import { INTENT_RULES } from "./intents.ts";
import type { Memory } from "./memory.ts";
import { charLength } from "./text.ts";
import { localToDate } from "./time.ts";
import type { MemoryItem } from "./types.ts";
import { type ModelChanges, type ModelIntent, type ModelOp, type Rejection, type ValidatedChanges, type ValidationContext } from "./ops-parse.ts";

// MARK: 校验

/**
 * 关于别人只记四类：关系、和他有关的日期、正在影响他的事、他替对方办事时的实用信息。
 * 对别人的性格评价、关系分析一律不记。提示里有同样的规则，这里是兜底。
 */
const JUDGEMENT_ABOUT_OTHERS =
  /性格|人品|脾气|情商|自私|小气|虚伪|控制欲|心机|不靠谱|讨厌|恨|不和|矛盾|关系紧张|站队|拉帮结派|personality|selfish|toxic|manipulative|narcissis|jealous|untrustworthy|can't stand|hates?\b|grudge|alliance|tension/i;

/** 只在夜间整理里能用的改动。 */
const NIGHTLY_ONLY = new Set<ModelOp["op"]>(["merge", "promote", "expire"]);

function destructiveTargets(op: ModelOp): number[] {
  switch (op.op) {
    case "supersede":
    case "expire":
      return [op.target];
    case "merge":
      return op.targets;
    default:
      return [];
  }
}

function checkLocalTime(value: string | undefined, field: string, timezone: string): string | null {
  if (value === undefined) return null;
  return localToDate(value, timezone) ? null : `${field} 的格式应为 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm`;
}

/**
 * 按规则检查模型提出的改动。不合规的条目单独拒绝；删改太多时，这一批的合并、取代、过期全部退回，只保留新增。
 */
export function validateChanges(memory: Memory, changes: ModelChanges, context: ValidationContext): ValidatedChanges {
  const rejected: Rejection[] = [];
  const accepted: ModelOp[] = [];
  const refs = new Set<string>();
  const live = (id: number, statuses: MemoryItem["status"][] = ["active"]) => {
    const item = memory.items.get(id);
    return item && statuses.includes(item.status) ? item : null;
  };
  const evidenceOk = (sources: number[]) => sources.length > 0 && sources.every((seq) => context.evidence.has(seq));
  const situationOk = (value: number | string | undefined) => {
    if (value === undefined) return true;
    if (typeof value === "string") return refs.has(value);
    return live(value)?.kind === "situation";
  };

  changes.ops.forEach((op, index) => {
    const reject = (reason: string) => rejected.push({ index, reason });
    if (NIGHTLY_ONLY.has(op.op) && context.mode !== "nightly") return reject(`${op.op} 只能在夜间整理里用`);

    switch (op.op) {
      case "add": {
        if (!evidenceOk(op.sources)) return reject("sources 必须是这段对话里他自己说的话的序号");
        if (charLength(op.text) > 200) return reject("text 超过 200 字");
        if (op.sensitive && op.confidence !== "stated") return reject("敏感信息只能记他亲口说的，不能推断");
        if (op.about !== undefined) {
          if (!["fact", "event", "situation"].includes(op.kind)) return reject("关于别人的只能是 fact、event 或 situation");
          if (JUDGEMENT_ABOUT_OTHERS.test(`${op.text} ${op.detail ?? ""}`)) return reject("不记对别人的评价或人际关系分析");
        }
        if (op.kind === "playbook" && context.mode !== "nightly") return reject("做法只在夜间整理里提炼");
        const timeError = checkLocalTime(op.when, "when", context.timezone) ?? checkLocalTime(op.until, "until", context.timezone);
        if (timeError) return reject(timeError);
        if (!situationOk(op.situation)) return reject("situation 必须是已有的近况 id，或同一批里先定义的 ref");
        if (op.ref !== undefined) {
          if (op.kind !== "situation") return reject("只有近况能定义 ref");
          refs.add(op.ref);
        }
        break;
      }
      case "supersede": {
        const target = live(op.target);
        if (!target) return reject(`没有活跃的记忆 ${op.target}`);
        if (!evidenceOk(op.sources)) return reject("sources 必须是他自己说的话的序号");
        if (target.subjectId !== null && JUDGEMENT_ABOUT_OTHERS.test(op.text)) return reject("不记对别人的评价或人际关系分析");
        const timeError = checkLocalTime(op.when, "when", context.timezone);
        if (timeError) return reject(timeError);
        break;
      }
      case "update": {
        const target = live(op.target, ["active", "candidate"]);
        if (!target) return reject(`没有记忆 ${op.target}`);
        if ((op.text !== undefined || op.detail !== undefined || op.when !== undefined) && !evidenceOk(op.sources)) return reject("改内容或时间要有出处");
        const timeError = checkLocalTime(op.when, "when", context.timezone);
        if (timeError) return reject(timeError);
        if (!situationOk(op.situation)) return reject("situation 必须是已有的近况 id，或同一批里先定义的 ref");
        break;
      }
      case "close": {
        const target = live(op.target);
        if (!target) return reject(`没有活跃的记忆 ${op.target}`);
        if (!["situation", "commitment", "event"].includes(target.kind)) return reject("只有近况、承诺、事件能结束");
        if (!evidenceOk(op.sources)) return reject("结束要有出处");
        const timeError = checkLocalTime(op.when, "when", context.timezone);
        if (timeError) return reject(timeError);
        break;
      }
      case "merge": {
        const targets = op.targets.map((id) => live(id, ["active", "candidate"]));
        if (targets.some((target) => target === null)) return reject("merge 的 targets 都要是现有的记忆");
        const kinds = new Set(targets.map((target) => target?.kind));
        const subjects = new Set(targets.map((target) => target?.subjectId ?? null));
        if (kinds.size !== 1 || subjects.size !== 1) return reject("只能合并同类、同一个人的记忆");
        break;
      }
      case "promote": {
        const target = live(op.target, ["candidate"]);
        if (!target) return reject(`没有待转正的记忆 ${op.target}`);
        if (target.kind === "preference") return reject("推断出的偏好要他本人确认，不能自动转正");
        break;
      }
      case "expire": {
        if (!live(op.target, ["active", "candidate"])) return reject(`没有记忆 ${op.target}`);
        if (memory.items.get(op.target)?.pinned) return reject("他钉住的记忆不能自动过期");
        break;
      }
      case "person":
        break;
    }
    accepted.push(op);
  });

  // 删改的总量：最多动活跃条目的 10%（至少允许 3 条），超了就整批退回成只追加。
  const active = memory.items.count(["active"]);
  const budget = Math.max(3, Math.ceil(active * 0.1));
  const destructive = new Set(accepted.flatMap(destructiveTargets));
  let fellBackToAppendOnly = false;
  let ops = accepted;
  if (destructive.size > budget) {
    fellBackToAppendOnly = true;
    ops = accepted.filter((op) => destructiveTargets(op).length === 0);
    rejected.push({ index: -1, reason: `这一批要删改 ${destructive.size} 条，超过上限 ${budget}，只保留新增` });
  }

  const intents: ModelIntent[] = [];
  changes.intents.forEach((intent, index) => {
    const reject = (reason: string) => rejected.push({ index: 1000 + index, reason });
    const timeError =
      checkLocalTime(intent.at, "at", context.timezone) ?? checkLocalTime(intent.from, "from", context.timezone) ?? checkLocalTime(intent.to, "to", context.timezone);
    if (timeError) return reject(timeError);
    if (!intent.at && (intent.keywords ?? []).length === 0) return reject("意图要么有 at，要么有 keywords");
    if (intent.at) {
      const at = localToDate(intent.at, context.timezone);
      if (at && at.getTime() <= context.now.getTime()) return reject("触发时间已经过去了");
    }
    if (charLength(intent.text) > INTENT_RULES.text) return reject(`意图的 text 超过 ${INTENT_RULES.text} 字`);
    if (!situationOk(intent.situation)) return reject("situation 必须是已有的近况 id，或同一批里先定义的 ref");
    intents.push(intent);
  });

  return { ops, intents, cancelIntents: changes.cancelIntents, rejected, fellBackToAppendOnly };
}
