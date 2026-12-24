import { IntentStore } from "./intents.ts";
import { ItemStore } from "./items.ts";
import { PersonStore } from "./people.ts";
import { MemoryInputError, RunLog } from "./runs.ts";
import { getMeta, setMeta } from "./schema.ts";
import { detectLang, mentions } from "./text.ts";
import { SegmentStore, type Utterance } from "./segments.ts";
import type { Sql } from "./sql.ts";
import { ITEM_STATUSES, type Intent, type MemoryItem, type Person, type Segment } from "./types.ts";
import { VectorStore, type Embedder, type VectorKey } from "./vectors.ts";

export interface ForgetReport {
  items: number;
  /** 正文里提到了被遗忘的人、但主要讲的是别的事的条目和意图：名字被抹掉，内容保留。 */
  redacted: number;
  intents: number;
  /** 摘要里抹掉了名字的段落。 */
  segmentsRedacted: number[];
  /**
   * 这些原话还在聊天记录里。记忆里的副本已经一起清掉，聊天记录现在没有删的入口，Sofy 不能说成全删干净了。
   */
  originalsRemaining: number[];
}

/** 被遗忘的人在其他条目里的名字换成这个。 */
const FORGOTTEN_NAME = { zh: "（已忘掉的人）", en: "(someone forgotten)" } as const;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface RevertReport {
  reverted: number;
  /** 删除类的改动撤不回（原文已经清掉了）。 */
  skipped: number;
}

/**
 * Sofy 本体的记忆。每个用户一份，存在他自己的 Durable Object SQLite 里。
 *
 * 这里是各个存储的组合，以及需要跨存储的操作：遗忘的连带删除、撤回一次写入、旧数据迁移、补算向量。
 * 写入流程（提取、整理）在 pipeline.ts，每轮上下文在 context.ts。
 */
export class Memory {
  readonly sql: Sql;
  readonly runs: RunLog;
  readonly people: PersonStore;
  readonly items: ItemStore;
  readonly segments: SegmentStore;
  readonly intents: IntentStore;
  readonly vectors: VectorStore;

  constructor(sql: Sql) {
    this.sql = sql;
    this.runs = new RunLog(sql);
    this.people = new PersonStore(sql, this.runs);
    this.items = new ItemStore(sql, this.runs, (personId) => {
      const person = this.people.get(personId);
      return person ? [person.name, ...person.aliases, person.relation ?? ""].join(" ") : "";
    });
    this.segments = new SegmentStore(sql, this.runs);
    this.intents = new IntentStore(sql, this.runs);
    this.vectors = new VectorStore(sql);
  }

  // MARK: 画像快照

  /** 他亲手改了、删了（遗忘、改说法、撤回、改了一条偏好），下一轮马上换一份画像快照，不等第二天。 */
  markSnapshotStale(): void {
    setMeta(this.sql, "snapshot_stale", "1");
  }

  /** 读出并清掉"该换快照"的标记。 */
  consumeSnapshotStale(): boolean {
    const stale = getMeta(this.sql, "snapshot_stale") === "1";
    if (stale) setMeta(this.sql, "snapshot_stale", "0");
    return stale;
  }

  // MARK: 偏好（记忆页「你的偏好」里他自己改）

  /** 暂停学习时，提取和整理不再生成推断出的偏好；他明说的照记。 */
  get learningPaused(): boolean {
    return getMeta(this.sql, "learning_paused") === "1";
  }

  setLearningPaused(paused: boolean): void {
    setMeta(this.sql, "learning_paused", paused ? "1" : "0");
  }

  /** 他在记忆页改了一条偏好的说法：当成他亲口说的。 */
  rewritePreference(id: number, text: string, now: Date): MemoryItem {
    const item = this.#preference(id);
    const runId = this.runs.begin("user_edit", now);
    const updated = this.items.update(runId, item.id, { text, confidence: "stated", status: "active" }, now);
    this.runs.finish(runId, { status: "applied", summary: `改了偏好：${updated.text}` }, now);
    this.markSnapshotStale();
    return updated;
  }

  /** 猜的偏好他点了「对」：转正，算他说的。推断出的偏好只能这样转正（见 ops.ts 的 promote）。 */
  confirmPreference(id: number, now: Date): MemoryItem {
    const item = this.#preference(id);
    const runId = this.runs.begin("user_edit", now);
    const updated = this.items.update(runId, item.id, { status: "active", confidence: "stated" }, now);
    this.runs.finish(runId, { status: "applied", summary: `确认了偏好：${updated.text}` }, now);
    this.markSnapshotStale();
    return updated;
  }

  /** 全部重来：忘掉所有偏好（他说的和猜的），关于他的事实、近况不动。 */
  forgetPreferences(now: Date): ForgetReport {
    const items = this.items.list({ kinds: ["preference"], statuses: ["active", "candidate"] });
    const runId = this.runs.begin("forget", now);
    const report = this.#forgetItems(runId, items);
    this.runs.finish(runId, { status: "applied", summary: `忘掉了 ${report.items} 条偏好` }, now);
    this.markSnapshotStale();
    return report;
  }

  #preference(id: number): MemoryItem {
    const item = this.items.get(id);
    if (!item || item.kind !== "preference" || (item.status !== "active" && item.status !== "candidate")) throw new MemoryInputError(`没有 id 为 ${id} 的偏好`);
    return item;
  }

  // MARK: 记忆页

  /** 他在记忆页改了一条关于他的事（事实或近况）的说法：当成他亲口说的。偏好走 rewritePreference。 */
  rewriteItem(id: number, text: string, now: Date): MemoryItem {
    const item = this.items.get(id);
    if (!item || (item.kind !== "fact" && item.kind !== "situation") || item.status !== "active") throw new MemoryInputError(`没有 id 为 ${id} 的记忆`);
    const runId = this.runs.begin("user_edit", now);
    const updated = this.items.update(runId, item.id, { text, confidence: "stated" }, now);
    this.runs.finish(runId, { status: "applied", summary: `改了记忆：${updated.text}` }, now);
    this.markSnapshotStale();
    return updated;
  }

  // MARK: 遗忘

  /** 忘掉一条。只来自这条的意图一并取消。 */
  forgetItem(id: number, now: Date): ForgetReport {
    const item = this.items.get(id);
    if (!item) throw new MemoryInputError(`没有 id 为 ${id} 的记忆`);
    const runId = this.runs.begin("forget", now);
    const report = this.#forgetItems(runId, [item]);
    this.runs.finish(runId, { status: "applied", summary: `忘掉了 ${report.items} 条` }, now);
    this.markSnapshotStale();
    return report;
  }

  /**
   * 忘掉一个人：这个人和关于他的条目删掉；别的条目、意图、段落摘要里提到他的，只抹掉名字，内容保留。
   * 比如"A 公司二面，面试官 Sarah"讲的是面试，忘掉 Sarah 不该连面试一起忘掉。
   */
  forgetPerson(id: number, now: Date): ForgetReport {
    const person = this.people.get(id);
    if (!person) throw new MemoryInputError(`没有 id 为 ${id} 的人`);
    const runId = this.runs.begin("forget", now);
    const names = this.#namesOf(person);
    const report = this.#forgetItems(runId, this.items.bySubject(id, [...ITEM_STATUSES]));
    const redact = (text: string) =>
      names.reduce((result, name) => result.replace(new RegExp(escapeRegExp(name), "gi"), FORGOTTEN_NAME[detectLang(text)]), text);
    const mentioned = (text: string) => names.some((name) => mentions(text, name));

    for (const item of this.#itemsMentioning(names)) {
      this.items.update(runId, item.id, { text: redact(item.text), detail: item.detail === null ? null : redact(item.detail) }, now);
      this.runs.scrub("item", item.id);
      report.redacted++;
    }
    for (const intent of this.intents.open()) {
      // 专为这个人留的意图（触发词就是他的名字）删掉；顺带提到他的，抹掉名字。
      if (intent.keywords.some((keyword) => names.includes(keyword.toLowerCase()))) {
        this.intents.remove(runId, intent.id);
        report.intents++;
      } else if (mentioned(intent.text)) {
        this.intents.rewriteText(runId, intent.id, redact(intent.text), now);
        report.redacted++;
      }
    }
    for (const segment of this.segments.mentioning([person.name, ...person.aliases])) {
      this.segments.rewrite(runId, segment.id, redact(segment.title), redact(segment.summary));
      report.segmentsRedacted.push(segment.id);
    }
    // 他说过的话的副本也一样，不然 recall 一搜名字又翻出来。
    for (const utterance of this.#utterancesMentioning(names)) this.segments.rewriteUtterance(utterance.seq, redact(utterance.text));
    this.people.remove(runId, id);
    this.runs.finish(runId, { status: "applied", summary: `忘掉了一个人和 ${report.items} 条相关记忆，另有 ${report.redacted} 条抹掉了名字` }, now);
    this.markSnapshotStale();
    return report;
  }

  /**
   * 忘掉一段对话：段落本身，以及出处全在这段里的条目。出处一部分在别处的条目保留，只去掉这段的出处。
   */
  forgetSegment(id: number, now: Date): ForgetReport {
    const segment = this.segments.get(id);
    if (!segment) throw new MemoryInputError(`没有 id 为 ${id} 的段落`);
    const runId = this.runs.begin("forget", now);
    const affected = this.items.getMany(this.items.idsWithSourcesIn(segment.seqFrom, segment.seqTo));
    const onlyHere = affected.filter((item) => this.items.sources(item.id).every((seq) => seq >= segment.seqFrom && seq <= segment.seqTo));
    const report = this.#forgetItems(runId, onlyHere);
    for (const item of affected) {
      if (onlyHere.includes(item)) continue;
      this.sql`DELETE FROM memory_source WHERE item_id = ${item.id} AND seq BETWEEN ${segment.seqFrom} AND ${segment.seqTo}`;
    }
    this.segments.remove(runId, id);
    report.originalsRemaining = this.segments.utterances(segment.seqFrom, segment.seqTo).map((utterance) => utterance.seq);
    this.segments.removeUtterances(report.originalsRemaining);
    this.runs.finish(runId, { status: "applied", summary: `忘掉了一段对话和 ${report.items} 条记忆` }, now);
    this.markSnapshotStale();
    return report;
  }

  #forgetItems(runId: number, items: MemoryItem[]): ForgetReport {
    const report: ForgetReport = { items: 0, redacted: 0, intents: 0, segmentsRedacted: [], originalsRemaining: [] };
    const originals = new Set<number>();
    const ids = new Set(items.map((item) => item.id));
    // 被取代的前任也是同一件事的历史，一起删。
    for (const item of items) for (const previous of this.items.history(item.id)) ids.add(previous.id);
    for (const id of ids) {
      for (const seq of this.items.sources(id)) originals.add(seq);
      for (const intent of this.intents.bySituation(id)) {
        this.intents.remove(runId, intent.id);
        report.intents++;
      }
      if (this.items.remove(runId, id)) report.items++;
    }
    // 记忆里留着副本的原话，也就是聊天记录里还在的那些。副本一起清掉：recall、自动回忆和夜里的整理都读它，留着会把忘掉的事翻回来。
    report.originalsRemaining = [...originals].filter((seq) => this.segments.utterances(seq, seq).length > 0).sort((a, b) => a - b);
    this.segments.removeUtterances(report.originalsRemaining);
    return report;
  }

  #namesOf(person: Person): string[] {
    return [person.name, ...person.aliases].map((name) => name.toLowerCase());
  }

  #utterancesMentioning(names: string[]): Utterance[] {
    const found = new Map<number, Utterance>();
    for (const name of names) for (const utterance of this.segments.searchUtterances(name, {}, 500)) if (mentions(utterance.text, name)) found.set(utterance.seq, utterance);
    return [...found.values()];
  }

  #itemsMentioning(names: string[]): MemoryItem[] {
    const ids = new Set<number>();
    for (const name of names) for (const { id } of this.items.search(name, 500, [...ITEM_STATUSES])) ids.add(id);
    return this.items.getMany([...ids]).filter((item) => names.some((name) => mentions(`${item.text} ${item.detail ?? ""}`, name)));
  }

  // MARK: 撤回

  /** 撤回一次写入（比如某晚的整理）。新增的删掉，改过的恢复原样；删除类的撤不回。 */
  revert(runId: number, now: Date): RevertReport {
    const run = this.runs.get(runId);
    if (!run) throw new MemoryInputError(`没有 id 为 ${runId} 的写入记录`);
    const revertRun = this.runs.begin("revert", now);
    const report: RevertReport = { reverted: 0, skipped: 0 };
    for (const op of [...this.runs.ops(runId)].reverse()) {
      if (op.op === "delete" || op.op === "restore") {
        report.skipped++;
        continue;
      }
      if (op.target === "item") {
        if (op.op === "add") {
          this.items.remove(revertRun, op.targetId);
        } else if (isItem(op.before)) {
          this.items.restore(revertRun, op.before, this.items.sources(op.targetId));
        } else {
          report.skipped++;
          continue;
        }
      } else if (op.target === "intent" && op.op === "add") {
        this.intents.remove(revertRun, op.targetId);
      } else if (op.target === "intent" && isIntent(op.before)) {
        this.sql`UPDATE memory_intent SET status = ${op.before.status}, fires = ${op.before.fires}, cooldown_until = ${op.before.cooldownUntil}
          WHERE id = ${op.targetId}`;
      } else if (op.target === "person" && op.op === "add") {
        if (this.items.bySubject(op.targetId, [...ITEM_STATUSES]).length === 0) this.people.remove(revertRun, op.targetId);
        else report.skipped++;
      } else if (op.target === "segment" && op.op === "add") {
        this.segments.remove(revertRun, op.targetId);
      } else {
        report.skipped++;
        continue;
      }
      report.reverted++;
    }
    this.runs.finish(revertRun, { status: "applied", summary: `撤回了第 ${runId} 次写入` }, now);
    this.markSnapshotStale();
    return report;
  }

  // MARK: 旧数据迁移

  /**
   * 第一版的 memory 表（每条一句话）转成 fact。只跑一次；旧表不删，接入完成前旧代码还在用。
   * 旧数据没有出处，出处留空，在记忆页面上显示为"早期记下的"。
   */
  migrateLegacy(now: Date): number {
    if (getMeta(this.sql, "legacy_migrated")) return 0;
    const exists = this.sql<{ name: string }>`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'memory'`.length > 0;
    let count = 0;
    if (exists) {
      const rows = this.sql<{ id: number; fact: string; at: string }>`SELECT id, fact, at FROM memory ORDER BY id`;
      if (rows.length > 0) {
        const runId = this.runs.begin("migration", now);
        for (const row of rows) {
          const item = this.items.add(runId, { kind: "fact", text: row.fact, confidence: "stated", origin: "user", sources: [] }, new Date(row.at));
          this.sql`UPDATE memory_item SET observed_at = ${row.at} WHERE id = ${item.id}`;
          count++;
        }
        this.runs.finish(runId, { status: "applied", summary: `从旧版迁移了 ${count} 条` }, now);
      }
    }
    setMeta(this.sql, "legacy_migrated", now.toISOString());
    return count;
  }

  // MARK: 向量

  /** 补算缺失的向量（新条目、新段落、换了嵌入模型）。返回算了多少条。 */
  async refreshVectors(embedder: Embedder, batchSize = 32): Promise<number> {
    const items = this.items.list({ statuses: ["active", "candidate"] });
    const segments = this.segments.recent(500).filter((segment) => !segment.noMemory && segment.summary.length > 0);
    const texts = new Map<VectorKey, string>();
    for (const item of items) texts.set(`item:${item.id}`, item.detail ? `${item.text} ${item.detail}` : item.text);
    for (const segment of segments) texts.set(`segment:${segment.id}`, `${segment.title} ${segment.summary}`);
    const missing = this.vectors.missing([...texts.keys()], embedder.model);
    for (let start = 0; start < missing.length; start += batchSize) {
      const batch = missing.slice(start, start + batchSize);
      const vectors = await embedder.embed(batch.map((key) => texts.get(key) ?? ""));
      batch.forEach((key, index) => {
        const vector = vectors[index];
        if (vector) this.vectors.set(key, vector, embedder.model);
      });
    }
    return missing.length;
  }

  // MARK: 给记忆页面的视图

  /** 记忆页面要的全部内容。客户端按 kind 分组展示。 */
  overview(): { items: MemoryItem[]; people: Person[]; intents: Intent[]; segments: Segment[] } {
    return {
      items: this.items.list({ statuses: ["active", "candidate"] }),
      people: this.people.list(),
      intents: this.intents.open(),
      segments: this.segments.recent(30),
    };
  }
}

function isItem(value: unknown): value is MemoryItem {
  return typeof value === "object" && value !== null && "id" in value && "kind" in value && "text" in value && "status" in value;
}

function isIntent(value: unknown): value is Intent {
  return typeof value === "object" && value !== null && "id" in value && "keywords" in value && "status" in value && "fires" in value;
}
