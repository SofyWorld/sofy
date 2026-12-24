import type { NewItem } from "./items.ts";
import type { Memory } from "./memory.ts";
import { MemoryInputError } from "./runs.ts";
import { localToDate } from "./time.ts";
import { type ItemStatus, type Origin } from "./types.ts";
import type { ValidatedChanges } from "./ops-parse.ts";

// MARK: 应用

export interface ApplyResult {
  added: number[];
  updated: number[];
  superseded: number[];
  closed: number[];
  expired: number[];
  promoted: number[];
  people: number[];
  intents: number[];
  cancelledIntents: number[];
  errors: string[];
}

export interface ApplyContext {
  runId: number;
  now: Date;
  timezone: string;
  origin: Origin;
  /** 回话时和一段对话收尾时，推断出的条目先当候选；夜间整理可以直接写成活跃。 */
  inferredAs: "candidate" | "active";
}

function toIso(local: string | undefined, timezone: string): string | null {
  if (local === undefined) return null;
  return localToDate(local, timezone)?.toISOString() ?? null;
}

/** 把校验过的改动写进存储。单条失败只记进 errors，不影响其他条目。 */
export function applyChanges(memory: Memory, changes: ValidatedChanges, context: ApplyContext): ApplyResult {
  const result: ApplyResult = {
    added: [],
    updated: [],
    superseded: [],
    closed: [],
    expired: [],
    promoted: [],
    people: [],
    intents: [],
    cancelledIntents: [],
    errors: [],
  };
  const { runId, now, timezone } = context;
  const refs = new Map<string, number>();
  const situationId = (value: number | string | undefined): number | null | undefined => {
    if (value === undefined) return undefined;
    return typeof value === "number" ? value : (refs.get(value) ?? null);
  };

  for (const op of changes.ops) {
    try {
      switch (op.op) {
        case "person": {
          const person = memory.people.upsert(runId, { name: op.name, relation: op.relation ?? null, circle: op.circle ?? null, aliases: op.aliases ?? [] }, now);
          result.people.push(person.id);
          memory.items.reindexSubject(person.id);
          break;
        }
        case "add": {
          // 他在工具页暂停了学习：不再从他的话里猜偏好，他明说的照记。
          if (op.kind === "preference" && op.confidence === "inferred" && memory.learningPaused) break;
          let subjectId: number | null = null;
          if (op.about !== undefined) {
            const person = memory.people.find(op.about) ?? memory.people.upsert(runId, { name: op.about, relation: op.relation ?? null, circle: op.circle ?? null }, now);
            subjectId = person.id;
            if (!result.people.includes(person.id)) result.people.push(person.id);
          }
          // 同主题已有活跃条目时，新增自动变成取代，不让两条矛盾的事实并存。
          const sameTopic = op.topic ? memory.items.byTopic(op.topic).find((item) => item.status === "active" && item.subjectId === subjectId) : undefined;
          const status: ItemStatus = op.confidence === "inferred" && context.inferredAs === "candidate" ? "candidate" : "active";
          const input: NewItem = {
            kind: op.kind,
            text: op.text,
            detail: op.detail ?? null,
            topic: op.topic ?? null,
            subjectId,
            situationId: situationId(op.situation) ?? null,
            validFrom: toIso(op.when, timezone),
            validTo: toIso(op.until, timezone),
            importance: op.importance ?? 5,
            confidence: op.confidence,
            origin: context.origin,
            sensitivity: op.sensitive ? "sensitive" : "normal",
            status,
            sources: op.sources,
          };
          const item = sameTopic && status === "active" ? memory.items.supersede(runId, sameTopic.id, input, now) : memory.items.add(runId, input, now);
          if (sameTopic && status === "active") result.superseded.push(sameTopic.id);
          if (op.ref !== undefined) refs.set(op.ref, item.id);
          result.added.push(item.id);
          break;
        }
        case "supersede": {
          const item = memory.items.supersede(
            runId,
            op.target,
            { text: op.text, detail: op.detail, validFrom: toIso(op.when, timezone), importance: op.importance, origin: context.origin, sources: op.sources },
            now,
          );
          result.superseded.push(op.target);
          result.added.push(item.id);
          break;
        }
        case "update": {
          const situation = situationId(op.situation);
          memory.items.update(
            runId,
            op.target,
            {
              text: op.text,
              detail: op.detail,
              importance: op.importance,
              ...(op.when === undefined ? {} : { validFrom: toIso(op.when, timezone) }),
              ...(situation === undefined ? {} : { situationId: situation }),
            },
            now,
            op.sources,
          );
          result.updated.push(op.target);
          break;
        }
        case "close": {
          const endedAt = toIso(op.when, timezone) ?? now.toISOString();
          memory.items.update(runId, op.target, { validTo: endedAt }, now, op.sources);
          // 故事线结束了，挂在它下面的准备、跟进、留意都没意义了。
          for (const intent of memory.intents.bySituation(op.target)) memory.intents.cancel(runId, intent.id, now);
          // 挂在它下面、还没办的承诺和还没到的安排也跟着结束
          // 已经发生过的事是这条线的经过，留着不动。
          if (endedAt <= now.toISOString()) {
            for (const child of memory.items.bySituation(op.target)) {
              if (child.validTo) continue;
              const unfinished = child.kind === "commitment" || (child.kind === "event" && (!child.validFrom || child.validFrom > endedAt));
              if (unfinished) memory.items.update(runId, child.id, { validTo: endedAt }, now);
            }
          }
          result.closed.push(op.target);
          break;
        }
        case "merge": {
          const [first, ...rest] = op.targets.map((id) => memory.items.get(id));
          if (!first) break;
          const sources = [...new Set(op.targets.flatMap((id) => memory.items.sources(id)))];
          const merged = memory.items.supersede(runId, first.id, { text: op.text, detail: op.detail ?? first.detail, sources, status: "active" }, now);
          for (const item of rest) {
            if (!item) continue;
            memory.items.update(runId, item.id, { status: "superseded" }, now);
            memory.sql`UPDATE memory_item SET superseded_by = ${merged.id} WHERE id = ${item.id}`;
          }
          result.superseded.push(...op.targets);
          result.added.push(merged.id);
          break;
        }
        case "promote":
          memory.items.update(runId, op.target, { status: "active" }, now);
          result.promoted.push(op.target);
          break;
        case "expire":
          memory.items.update(runId, op.target, { status: "expired", validTo: now.toISOString() }, now);
          result.expired.push(op.target);
          break;
      }
    } catch (error) {
      if (!(error instanceof MemoryInputError)) throw error;
      result.errors.push(`${op.op}: ${error.message}`);
    }
  }

  for (const intent of changes.intents) {
    try {
      const created = memory.intents.create(
        runId,
        {
          kind: intent.kind,
          action: intent.action,
          text: intent.text,
          fireAt: toIso(intent.at, timezone),
          windowFrom: toIso(intent.from, timezone),
          windowTo: toIso(intent.to, timezone),
          keywords: intent.keywords ?? [],
          situationId: situationId(intent.situation) ?? null,
        },
        now,
      );
      result.intents.push(created.id);
    } catch (error) {
      if (!(error instanceof MemoryInputError)) throw error;
      result.errors.push(`intent: ${error.message}`);
    }
  }

  for (const id of changes.cancelIntents) {
    if (memory.intents.cancel(runId, id, now)) result.cancelledIntents.push(id);
  }
  return result;
}
