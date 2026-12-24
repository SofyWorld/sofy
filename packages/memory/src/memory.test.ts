import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyChanges,
  buildTurnContext,
  extractSegment,
  formatLocal,
  isCardPreference,
  localToDate,
  Memory,
  MemoryInputError,
  parseChanges,
  recordReplyContext,
  replyContext,
  retrieveItems,
  runMemoryTool,
  runNightly,
  segmentCloseAt,
  validateChanges,
  type TranscriptLine,
} from "./index.ts";
import { buildMatchQuery, mentions, segmentForIndex } from "./text.ts";
import { createMemorySql, HashEmbedder, ScriptedModel } from "./testing.ts";

const TZ = "Asia/Shanghai";
/** 20:00 北京时间，周三。 */
const NOW = new Date("2026-10-21T12:00:00Z");

function at(minutes: number): Date {
  return new Date(NOW.getTime() + minutes * 60_000);
}

function iso(minutes: number): string {
  return at(minutes).toISOString();
}

function memory(): Memory {
  return new Memory(createMemorySql());
}

function user(seq: number, text: string, minutes = seq): TranscriptLine {
  return { seq, at: iso(minutes), role: "user", text };
}

function sofy(seq: number, text: string, minutes = seq): TranscriptLine {
  return { seq, at: iso(minutes), role: "sofy", text };
}

// MARK: 文本和时间

test("中文按字切分后能按相邻两字检索，英文按词", () => {
  assert.equal(segmentForIndex("下周三面试 Interview"), "下 周 三 面 试 interview");
  const query = buildMatchQuery("我下周有个面试");
  assert.ok(query?.includes('"面 试"'));
  assert.ok(!query?.includes('"我 下"') || query.includes('"下 周"'));
  assert.equal(buildMatchQuery("的了吗"), null);
  assert.ok(buildMatchQuery("the interview at Stripe")?.includes('"stripe"'));
});

test("称呼匹配：英文按词边界，中文直接包含", () => {
  assert.ok(mentions("Al is coming", "Al"));
  assert.ok(!mentions("also fine", "Al"));
  assert.ok(mentions("我妈妈下周来", "妈妈"));
});

test("本地时间换算按时区，非法日期返回 null", () => {
  assert.equal(localToDate("2026-10-29T14:00", TZ)?.toISOString(), "2026-10-29T06:00:00.000Z");
  assert.equal(localToDate("2026-10-29", "America/Los_Angeles")?.toISOString(), "2026-10-29T07:00:00.000Z");
  assert.equal(localToDate("2026-02-30", TZ), null);
  assert.equal(localToDate("下周三", TZ), null);
  assert.equal(formatLocal(NOW, TZ), "2026-10-21T20:00");
});

test("一段对话在空闲 30 分钟或跨过凌晨 4 点时收尾，取先到的", () => {
  assert.equal(segmentCloseAt(NOW, TZ).toISOString(), iso(30));
  const lateNight = new Date("2026-10-21T19:50:00Z"); // 北京时间 03:50
  assert.equal(segmentCloseAt(lateNight, TZ).toISOString(), "2026-10-21T20:00:00.000Z");
});

// MARK: 存储

test("表结构可以重复建，旧版记忆只迁移一次", () => {
  const sql = createMemorySql();
  sql`CREATE TABLE memory (id INTEGER PRIMARY KEY AUTOINCREMENT, fact TEXT NOT NULL, at TEXT NOT NULL)`;
  sql`INSERT INTO memory (fact, at) VALUES ('他住在杭州', '2026-10-01T00:00:00.000Z')`;
  const first = new Memory(sql);
  assert.equal(first.migrateLegacy(NOW), 1);
  const second = new Memory(sql);
  assert.equal(second.migrateLegacy(NOW), 0);
  const [item] = second.items.list();
  assert.equal(item?.text, "他住在杭州");
  assert.equal(item?.observedAt, "2026-10-01T00:00:00.000Z");
});

test("取代保留历史，以前的事还查得到", () => {
  const mem = memory();
  const run = mem.runs.begin("turn", NOW);
  const old = mem.items.add(run, { kind: "fact", text: "在字节做产品", topic: "work.employer", confidence: "stated", origin: "user", sources: [1] }, NOW);
  const next = mem.items.supersede(run, old.id, { text: "在 Stripe 做产品经理", sources: [5] }, NOW);
  assert.equal(mem.items.get(old.id)?.status, "superseded");
  assert.equal(mem.items.get(old.id)?.supersededBy, next.id);
  assert.equal(next.topic, "work.employer");
  assert.deepEqual(mem.items.history(next.id).map((item) => item.text), ["在字节做产品"]);
  assert.deepEqual(mem.items.search("字节", 5).map((hit) => hit.id), []);
  assert.deepEqual(mem.items.search("字节", 5, ["superseded"]).map((hit) => hit.id), [old.id]);
});

test("遗忘是真删：条目、索引、历史记录、原话副本都没了，并如实报告聊天记录里原话还在", () => {
  const mem = memory();
  mem.segments.indexUtterance(3, iso(3), "我妈妈下周二住院");
  const run = mem.runs.begin("turn", NOW);
  const item = mem.items.add(run, { kind: "event", text: "妈妈下周二住院", confidence: "stated", origin: "user", sources: [3] }, NOW);
  const report = mem.forgetItem(item.id, NOW);
  assert.equal(report.items, 1);
  assert.deepEqual(report.originalsRemaining, [3]);
  assert.equal(mem.items.get(item.id), null);
  assert.deepEqual(mem.items.search("住院", 5, ["active", "superseded", "candidate", "expired"]), []);
  const logged = mem.runs.ops(run).find((op) => op.targetId === item.id);
  assert.equal(logged?.before, null);
  assert.equal(logged?.after, null);
  assert.deepEqual(mem.segments.utterances(3, 3), []);
  assert.deepEqual(mem.segments.searchUtterances("住院", {}, 5), []);
});

test("人的归类：第一次写上就留着，后来补上的也算，不写不会清掉", () => {
  const mem = memory();
  const run = mem.runs.begin("segment", NOW);
  const kid = mem.people.upsert(run, { name: "小雨", relation: "女儿" }, NOW);
  assert.equal(kid.circle, null);
  assert.equal(mem.people.upsert(run, { name: "小雨", circle: "家人" }, NOW).circle, "家人");
  assert.equal(mem.people.upsert(run, { name: "小雨", relation: "女儿" }, NOW).circle, "家人");
  assert.equal(mem.people.get(kid.id)?.circle, "家人");
});

test("忘掉一个人：人、关于他的条目、提到他的段落和意图一起处理", () => {
  const mem = memory();
  const run = mem.runs.begin("segment", NOW);
  const sarah = mem.people.upsert(run, { name: "Sarah", relation: "面试官" }, NOW);
  mem.segments.indexUtterance(2, iso(2), "Sarah 是 A 公司的面试官");
  mem.segments.indexUtterance(3, iso(3), "A 公司二面，面试官 Sarah");
  mem.items.add(run, { kind: "fact", text: "Sarah 是 A 公司的面试官", subjectId: sarah.id, confidence: "stated", origin: "user", sources: [2] }, NOW);
  mem.segments.create(run, { seqFrom: 1, seqTo: 4, startedAt: iso(1), endedAt: iso(4), title: "聊面试", summary: "他说二面面试官是 Sarah" });
  mem.intents.create(run, { kind: "watch", action: "mention", text: "问问 Sarah 那边有没有回音", keywords: ["Sarah"] }, NOW);
  const followUp = mem.intents.create(run, { kind: "follow_up", action: "check_in", text: "问问二面（面试官 Sarah）怎么样", fireAt: iso(600) }, NOW);

  // 名字被埋在别的条目正文里的情况：条目保留，名字抹掉。
  const interview = mem.items.add(run, { kind: "event", text: "A 公司二面，面试官 Sarah", confidence: "stated", origin: "user", sources: [3] }, NOW);

  const report = mem.forgetPerson(sarah.id, NOW);
  assert.equal(report.items, 1);
  assert.equal(report.redacted, 2);
  assert.equal(mem.intents.get(followUp.id)?.text, "问问二面（面试官 （已忘掉的人））怎么样");
  assert.equal(mem.items.get(interview.id)?.text, "A 公司二面，面试官 （已忘掉的人）");
  assert.deepEqual(mem.items.search("Sarah", 5, ["active", "superseded"]), []);
  assert.equal(report.intents, 1);
  assert.equal(report.segmentsRedacted.length, 1);
  assert.equal(mem.segments.search("面试", {}, 5)[0]?.summary, "他说二面面试官是 （已忘掉的人）");
  assert.equal(mem.people.list().length, 0);
  assert.equal(mem.segments.search("Sarah", {}, 5).length, 0);
  // 原话副本：只讲她的那句删掉，顺带提到她的那句抹掉名字。
  assert.deepEqual(report.originalsRemaining, [2]);
  assert.deepEqual(mem.segments.utterances(2, 3).map((utterance) => utterance.text), ["A 公司二面，面试官 （已忘掉的人）"]);
  assert.deepEqual(mem.segments.searchUtterances("Sarah", {}, 5), []);
});

test("忘掉一个中文名字的人，原话副本里的名字也抹掉", () => {
  const mem = memory();
  const run = mem.runs.begin("segment", NOW);
  const wang = mem.people.upsert(run, { name: "小王", relation: "同事" }, NOW);
  mem.segments.indexUtterance(4, iso(4), "周末和小王去爬山");
  mem.forgetPerson(wang.id, NOW);
  assert.deepEqual(mem.segments.utterances(4, 4).map((utterance) => utterance.text), ["周末和（已忘掉的人）去爬山"]);
  assert.deepEqual(mem.segments.searchUtterances("小王", {}, 5), []);
});

test("忘掉一段对话，这段的原话副本一起清掉", () => {
  const mem = memory();
  const run = mem.runs.begin("segment", NOW);
  for (const seq of [1, 3]) mem.segments.indexUtterance(seq, iso(seq), `第 ${seq} 句：想辞职`);
  mem.segments.indexUtterance(9, iso(9), "别的事");
  const segment = mem.segments.create(run, { seqFrom: 1, seqTo: 4, startedAt: iso(1), endedAt: iso(4), title: "聊辞职", summary: "他说想辞职" });
  const report = mem.forgetSegment(segment.id, NOW);
  assert.deepEqual(report.originalsRemaining, [1, 3]);
  assert.deepEqual(mem.segments.utterances(1, 4), []);
  assert.equal(mem.segments.utterances(9, 9).length, 1);
});

test("撤回一次写入：新增的删掉，被取代的恢复", () => {
  const mem = memory();
  const first = mem.runs.begin("turn", NOW);
  const old = mem.items.add(first, { kind: "fact", text: "住在杭州", topic: "home.city", confidence: "stated", origin: "user", sources: [1] }, NOW);
  const nightly = mem.runs.begin("nightly", NOW);
  const next = mem.items.supersede(nightly, old.id, { text: "搬到了上海", sources: [9] }, NOW);
  const report = mem.revert(nightly, NOW);
  assert.ok(report.reverted >= 2);
  assert.equal(mem.items.get(next.id), null);
  assert.equal(mem.items.get(old.id)?.status, "active");
  assert.equal(mem.items.get(old.id)?.supersededBy, null);
});

// MARK: 校验

test("校验：出处必须是他说的话；敏感信息不能推断；不记对别人的评价", () => {
  const mem = memory();
  const changes = parseChanges({
    ops: [
      { op: "add", kind: "fact", text: "他在 Stripe 工作", confidence: "stated", sources: [10] },
      { op: "add", kind: "fact", text: "Sofy 说的话", confidence: "stated", sources: [11] },
      { op: "add", kind: "fact", text: "他可能有焦虑症", confidence: "inferred", sensitive: true, sources: [10] },
      { op: "add", kind: "fact", text: "Sarah 性格很强势", about: "Sarah", confidence: "inferred", sources: [10] },
      { op: "add", kind: "fact", text: "Sarah 不吃辣", about: "Sarah", confidence: "stated", sources: [10] },
      { op: "merge", targets: [1, 2], text: "x" },
      { op: "nonsense" },
    ],
    intents: [],
  });
  assert.equal(changes.rejected.length, 1);
  const validated = validateChanges(mem, changes, { mode: "segment", evidence: new Set([10]), now: NOW, timezone: TZ });
  assert.deepEqual(
    validated.ops.map((op) => (op.op === "add" ? op.text : op.op)),
    ["他在 Stripe 工作", "Sarah 不吃辣"],
  );
  assert.equal(validated.rejected.length, 4);
});

test("校验：一次删改太多就整批退回成只追加", () => {
  const mem = memory();
  const run = mem.runs.begin("turn", NOW);
  const ids = Array.from({ length: 10 }, (_, index) =>
    mem.items.add(run, { kind: "fact", text: `事实 ${index}`, confidence: "stated", origin: "user", sources: [1] }, NOW).id,
  );
  const changes = parseChanges({
    ops: [
      ...ids.slice(0, 5).map((target) => ({ op: "expire", target })),
      { op: "add", kind: "fact", text: "新的事", confidence: "stated", sources: [20] },
    ],
    intents: [],
  });
  const validated = validateChanges(mem, changes, { mode: "nightly", evidence: new Set([20]), now: NOW, timezone: TZ });
  assert.ok(validated.fellBackToAppendOnly);
  assert.deepEqual(validated.ops.map((op) => op.op), ["add"]);
});

// MARK: 提取和整理

const INTERVIEW_TRANSCRIPT: TranscriptLine[] = [
  user(1, "我下周三下午两点 A 公司二面，面试官叫 Sarah"),
  sofy(2, "好，二面一般问什么方向？"),
  user(3, "产品 sense 吧。对了，回答我的时候先给结论"),
  { seq: 4, at: iso(4), role: "user", text: "先演练一下", fromChoice: true },
];

function interviewExtraction() {
  return {
    segment: { title: "聊 A 公司二面", summary: "他下周三下午两点 A 公司二面，面试官 Sarah，考产品 sense。他要回答先给结论。" },
    ops: [
      { op: "add", ref: "s1", kind: "situation", text: "在找工作，A 公司进了二面", topic: "life.job_search", importance: 8, confidence: "stated", sources: [1] },
      { op: "add", kind: "event", text: "A 公司二面，考产品 sense", situation: "s1", when: "2026-10-28T14:00", importance: 8, confidence: "stated", sources: [1, 3] },
      { op: "add", kind: "fact", text: "Sarah 是 A 公司二面的面试官", about: "Sarah", relation: "面试官", confidence: "stated", sources: [1] },
      { op: "add", kind: "preference", text: "回答先给结论", topic: "style.answer", importance: 7, confidence: "stated", sources: [3] },
      { op: "add", kind: "fact", text: "他面试前容易紧张", confidence: "inferred", sources: [4] },
    ],
    intents: [
      { kind: "follow_up", action: "check_in", text: "问问 A 公司二面怎么样", at: "2026-10-28T20:00", situation: "s1" },
      { kind: "prepare", action: "invite_world", text: "邀请他去演练二面", at: "2026-10-26T19:00", situation: "s1" },
    ],
  };
}

test("一段对话收尾：段落、近况、事件、人、偏好、意图都落地，推断的先当候选", async () => {
  const mem = memory();
  const model = new ScriptedModel([interviewExtraction()]);
  const outcome = await extractSegment(mem, model, { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true });
  assert.ok(outcome?.segment);
  assert.equal(outcome.segment.title, "聊 A 公司二面");
  assert.deepEqual(outcome.rejected, []);

  const situation = mem.items.list({ kinds: ["situation"] })[0];
  assert.ok(situation);
  const [event] = mem.items.bySituation(situation.id);
  assert.equal(event?.validFrom, "2026-10-28T06:00:00.000Z");
  assert.equal(mem.people.find("sarah")?.relation, "面试官");
  assert.equal(mem.items.list({ statuses: ["candidate"] })[0]?.text, "他面试前容易紧张");
  assert.equal(mem.intents.open().length, 2);
  assert.ok(model.prompts[0]?.user.includes("#4 [他点了选项"));
  assert.ok(model.prompts[0]?.user.includes("[你 "));

  // 他说过的话都有副本，可以按时间翻。
  assert.equal(mem.segments.utterances(1, 4).length, 3);
});

test("增量提取过的话，收尾时只作上下文，不能再当证据", async () => {
  const mem = memory();
  await extractSegment(mem, new ScriptedModel([{ ops: [], intents: [] }]), {
    transcript: INTERVIEW_TRANSCRIPT.slice(0, 2),
    now: at(10),
    timezone: TZ,
    final: false,
  });
  const model = new ScriptedModel([
    {
      segment: { title: "t", summary: "s" },
      ops: [
        { op: "add", kind: "fact", text: "重复记的", confidence: "stated", sources: [1] },
        { op: "add", kind: "preference", text: "回答先给结论", confidence: "stated", sources: [3] },
      ],
      intents: [],
    },
  ]);
  const outcome = await extractSegment(mem, model, { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true });
  assert.equal(outcome?.rejected.length, 1);
  assert.deepEqual(mem.items.list().map((item) => item.text), ["回答先给结论"]);
  assert.ok(model.prompts[0]?.user.includes("#1 [他 10-21 20:01]（已处理过）"));
});

test("这段别记：不调模型，只留占位", async () => {
  const mem = memory();
  const model = new ScriptedModel([]);
  const outcome = await extractSegment(mem, model, { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true, noMemory: true });
  assert.equal(model.prompts.length, 0);
  assert.equal(outcome?.segment?.noMemory, true);
  assert.equal(mem.items.count(), 0);
  assert.equal(mem.segments.search("面试", {}, 5).length, 0);
});

test("模型调用失败时抛错，段落不落地，下次重试", async () => {
  const mem = memory();
  await assert.rejects(extractSegment(mem, new ScriptedModel([]), { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true }));
  assert.equal(mem.segments.lastSeqTo(), 0);
  assert.equal(mem.runs.recent(1)[0]?.status, "failed");
});

test("夜间整理：转正、合并、写一句给他看的话；推断的偏好不能转正", async () => {
  const mem = memory();
  await extractSegment(mem, new ScriptedModel([interviewExtraction()]), { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true });
  const candidate = mem.items.list({ statuses: ["candidate"] })[0];
  assert.ok(candidate);
  const run = mem.runs.begin("turn", at(41));
  const inferredPreference = mem.items.add(run, { kind: "preference", text: "喜欢简短", confidence: "inferred", origin: "user", status: "candidate", sources: [3] }, at(41));

  const model = new ScriptedModel([
    {
      ops: [
        { op: "promote", target: candidate.id },
        { op: "promote", target: inferredPreference.id },
      ],
      intents: [],
      note: "昨晚整理了记忆：确认了你面试前会紧张。",
    },
  ]);
  const outcome = await runNightly(mem, model, { now: new Date("2026-10-21T20:05:00Z"), timezone: TZ });
  assert.ok(outcome);
  assert.equal(outcome.note, "昨晚整理了记忆：确认了你面试前会紧张。");
  assert.equal(mem.items.get(candidate.id)?.status, "active");
  assert.equal(mem.items.get(inferredPreference.id)?.status, "candidate");
  assert.equal(outcome.rejected.length, 1);

  // 没有新段落就跳过，不调模型。
  const idle = new ScriptedModel([]);
  assert.equal(await runNightly(mem, idle, { now: new Date("2026-10-22T20:05:00Z"), timezone: TZ }), null);
  assert.equal(idle.prompts.length, 0);
});

test("候选放两周没被印证就过期", async () => {
  const mem = memory();
  const run = mem.runs.begin("segment", NOW);
  const item = mem.items.add(run, { kind: "fact", text: "可能喜欢跑步", confidence: "inferred", origin: "user", status: "candidate", sources: [1] }, NOW);
  await runNightly(mem, new ScriptedModel([]), { now: new Date(NOW.getTime() + 15 * 86_400_000), timezone: TZ });
  assert.equal(mem.items.get(item.id)?.status, "expired");
});

// MARK: 读取

test("每轮上下文：提到人名就带出相关记忆，画像按会话冻结", async () => {
  const mem = memory();
  await extractSegment(mem, new ScriptedModel([interviewExtraction()]), { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true });

  const first = await buildTurnContext(mem, { userText: "Sarah 会不会问我很难的问题", now: at(60), timezone: TZ, newSession: true });
  assert.ok(first.portrait.includes("回答先给结论"));
  assert.ok(first.portrait.includes("在找工作"));
  assert.ok(first.portrait.includes("Sarah（面试官）"));
  assert.ok(first.recentSegments.includes("聊 A 公司二面"));
  assert.ok(first.used.itemIds.length > 0);

  // 会话中途记的新东西不进快照，保住缓存。
  await runMemoryTool(mem, "remember", JSON.stringify({ kind: "fact", text: "他养了一只猫叫团子" }), { now: at(61), timezone: TZ, userSeq: 7 });
  const second = await buildTurnContext(mem, { userText: "团子今天又闹了", now: at(62), timezone: TZ });
  assert.equal(second.snapshotId, first.snapshotId);
  assert.ok(!second.portrait.includes("团子"));
  assert.ok(second.dynamic.includes("团子"));

  recordReplyContext(mem, 8, second.used);
  assert.deepEqual(replyContext(mem, 8), second.used);
});

test("画像一天冻结一次：一段对话收尾不换，第二天第一轮换，他亲手删了马上换（前缀缓存整天接得上）", async () => {
  const mem = memory();
  const dayStart = new Date("2026-10-20T20:00:00Z"); // 北京 10-21 04:00
  const first = await buildTurnContext(mem, { userText: "在吗", now: at(0), timezone: TZ, dayStart });
  assert.ok(first.portrait.includes("还不太了解他"));
  // 这一段收尾，记下了新东西：今天这份画像不变，新记的走动态段。
  await extractSegment(mem, new ScriptedModel([interviewExtraction()]), { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true });
  const later = await buildTurnContext(mem, { userText: "Sarah 会问什么", now: at(90), timezone: TZ, dayStart });
  assert.equal(later.snapshotId, first.snapshotId);
  assert.ok(!later.portrait.includes("Sarah"));
  assert.ok(later.dynamic.includes("Sarah"));
  // 第二天第一轮：换一份，昨天记下的进画像。
  const tomorrow = await buildTurnContext(mem, { userText: "早", now: new Date(at(0).getTime() + 86_400_000), timezone: TZ, dayStart: new Date(dayStart.getTime() + 86_400_000) });
  assert.notEqual(tomorrow.snapshotId, first.snapshotId);
  assert.ok(tomorrow.portrait.includes("Sarah"));
  // 他亲手删了一条：不等第二天，下一轮就换掉。
  const sarah = mem.items.list({ statuses: ["active"] }).find((item) => item.text.includes("Sarah"))!;
  mem.forgetItem(sarah.id, new Date(at(0).getTime() + 86_400_000 + 60_000));
  const afterForget = await buildTurnContext(mem, { userText: "嗯", now: new Date(at(0).getTime() + 86_400_000 + 120_000), timezone: TZ, dayStart: new Date(dayStart.getTime() + 86_400_000) });
  assert.notEqual(afterForget.snapshotId, tomorrow.snapshotId);
  assert.ok(!afterForget.portrait.includes("Sarah 是 A 公司二面的面试官"));
});

test("前几段的摘要只要原文开头之前开始的段：今天新收尾的段在原文里，不进摘要，开头一天不变", async () => {
  const mem = memory();
  await extractSegment(mem, new ScriptedModel([interviewExtraction()]), { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true });
  const later: TranscriptLine[] = [user(10, "今天去跑步了", 300), sofy(11, "跑了多远？", 301)];
  await extractSegment(mem, new ScriptedModel([{ segment: { title: "聊跑步", summary: "他今天去跑步。" }, ops: [] }]), { transcript: later, now: at(340), timezone: TZ, final: true });
  const all = await buildTurnContext(mem, { userText: "嗯", now: at(400), timezone: TZ });
  assert.ok(all.recentSegments.includes("聊跑步"));
  // 原文从 seq 10 开始：只要它之前开始的段。
  const cut = await buildTurnContext(mem, { userText: "嗯", now: at(400), timezone: TZ, segmentsBefore: 10 });
  assert.ok(cut.recentSegments.includes("聊 A 公司二面"));
  assert.ok(!cut.recentSegments.includes("聊跑步"));
});

test("问过去的事不按关键词自动翻旧对话，要翻由模型调 recall", async () => {
  const mem = memory();
  await extractSegment(mem, new ScriptedModel([interviewExtraction()]), { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true });
  const context = await buildTurnContext(mem, { userText: "我之前说的产品 sense 是啥来着", now: at(100), timezone: TZ, newSession: true });
  assert.ok(!context.dynamic.includes("他好像在问以前的事"));
  assert.deepEqual(context.used.segmentIds, []);
  const found = await runMemoryTool(mem, "recall", JSON.stringify({ query: "产品 sense" }), { now: at(100), timezone: TZ, userSeq: 20 });
  assert.ok(found.content.includes("产品 sense"));
});

test("向量检索能找到换了说法的同一件事", async () => {
  const mem = memory();
  const embedder = new HashEmbedder(256, [["跳槽", "换工作"]]);
  const run = mem.runs.begin("turn", NOW);
  mem.items.add(run, { kind: "situation", text: "在考虑换工作", confidence: "stated", origin: "user", sources: [1] }, NOW);
  mem.items.add(run, { kind: "fact", text: "养了一只猫", confidence: "stated", origin: "user", sources: [2] }, NOW);
  await mem.refreshVectors(embedder);
  const [queryVector] = await embedder.embed(["跳槽"]);
  const hits = retrieveItems(mem, "跳槽", { now: NOW, queryVector: queryVector ?? null, embedderModel: embedder.model });
  assert.equal(hits[0]?.item.text, "在考虑换工作");
  assert.ok(hits[0]?.lanes.includes("vector"));
});

test("世界里带回来的记忆不会被自动注入", () => {
  const mem = memory();
  const run = mem.runs.begin("segment", NOW);
  mem.items.add(run, { kind: "fact", text: "在长安的故事里总是先查证线索", confidence: "inferred", origin: "world", sources: [1] }, NOW);
  assert.deepEqual(retrieveItems(mem, "长安 线索", { now: NOW }), []);
});

// MARK: 意图

test("意图：到点才提，提过进入冷却，到次数就结束；每轮最多三件", async () => {
  const mem = memory();
  const run = mem.runs.begin("segment", NOW);
  const followUp = mem.intents.create(run, { kind: "follow_up", action: "check_in", text: "问问二面怎么样", fireAt: iso(60) }, NOW);
  const watch = mem.intents.create(run, { kind: "watch", action: "mention", text: "问问室友的事解决没", keywords: ["室友"] }, NOW);

  assert.deepEqual(mem.intents.match("今天好累", at(10)), []);
  assert.equal(mem.intents.nextFireAt(), iso(60));
  assert.deepEqual(mem.intents.match("今天好累", at(61)).map((match) => match.intent.id), [followUp.id]);
  mem.intents.markHandled(run, followUp.id, at(61));
  assert.equal(mem.intents.get(followUp.id)?.status, "done");

  assert.deepEqual(mem.intents.match("我室友又把厨房弄乱了", at(62)).map((match) => match.reason), ["keyword"]);
  mem.intents.markHandled(run, watch.id, at(62));
  assert.equal(mem.intents.get(watch.id)?.status, "fired");
  assert.deepEqual(mem.intents.match("室友今天搬走了", at(63)), []);
  assert.equal(mem.intents.match("室友今天搬走了", at(62 + 24 * 60 + 1)).length, 1);

  // 到点后两天还没提，作废。
  const stale = mem.intents.create(run, { kind: "follow_up", action: "check_in", text: "问问体检结果", fireAt: iso(70) }, NOW);
  mem.intents.tick(at(71));
  assert.equal(mem.intents.get(stale.id)?.status, "armed");
  mem.intents.tick(at(70 + 48 * 60 + 1));
  assert.equal(mem.intents.get(stale.id)?.status, "expired");

  for (let index = 0; index < 5; index++) mem.intents.create(run, { kind: "watch", action: "mention", text: `第 ${index} 件`, keywords: ["咖啡"] }, NOW);
  assert.equal(mem.intents.match("喝了杯咖啡", at(64)).length, 3);
});

test("每天最多主动联系一次，按他的本地日期算", () => {
  const mem = memory();
  assert.ok(mem.intents.canReachOut(NOW, TZ));
  mem.intents.recordOutreach(NOW, TZ);
  assert.ok(!mem.intents.canReachOut(at(60), TZ));
  assert.ok(mem.intents.canReachOut(new Date("2026-10-21T16:30:00Z"), TZ)); // 北京时间第二天 00:30
});

test("近况结束时，挂在它下面的意图一起取消", async () => {
  const mem = memory();
  await extractSegment(mem, new ScriptedModel([interviewExtraction()]), { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true });
  const situation = mem.items.list({ kinds: ["situation"] })[0];
  assert.ok(situation);
  await extractSegment(
    mem,
    new ScriptedModel([
      {
        segment: { title: "拿到 offer", summary: "A 公司发了 offer" },
        ops: [
          { op: "close", target: situation.id, sources: [10] },
          { op: "add", kind: "fact", text: "拿到了 A 公司的 offer", confidence: "stated", sources: [10] },
        ],
        intents: [],
      },
    ]),
    { transcript: [user(10, "A 公司给我发 offer 了！", 200)], now: at(240), timezone: TZ, final: true },
  );
  assert.deepEqual(mem.intents.open(), []);
  assert.ok(mem.items.get(situation.id)?.validTo);
});

test("近况结束时，挂在它下面还没办的承诺和还没到的安排一起结束，发生过的事留着", async () => {
  const mem = memory();
  mem.segments.indexUtterance(1, iso(1), "下周有个面试");
  const run = mem.runs.begin("turn", at(1));
  const situation = mem.items.add(run, { kind: "situation", text: "下周有个面试", confidence: "stated", origin: "user", sources: [1] }, at(1));
  const happened = mem.items.add(run, { kind: "event", text: "过了一遍自我介绍", validFrom: iso(2), situationId: situation.id, confidence: "stated", origin: "user", sources: [1] }, at(2));
  const planned = mem.items.add(run, { kind: "event", text: "周四模拟面试", validFrom: iso(500), situationId: situation.id, confidence: "stated", origin: "user", sources: [1] }, at(2));
  const promise = mem.items.add(run, { kind: "commitment", text: "明晚听他练自我介绍", situationId: situation.id, confidence: "stated", origin: "user", sources: [1] }, at(2));
  await extractSegment(
    mem,
    new ScriptedModel([{ segment: { title: "不面了", summary: "面试不去了" }, ops: [{ op: "close", target: situation.id, sources: [10] }], intents: [] }]),
    { transcript: [user(10, "不面试啦", 100)], now: at(100), timezone: TZ, final: true },
  );
  assert.ok(mem.items.get(planned.id)?.validTo);
  assert.ok(mem.items.get(promise.id)?.validTo);
  assert.equal(mem.items.get(happened.id)?.validTo, null);
});

// MARK: 工具

test("工具：remember 带出处，forget 照实说原话还在，参数不对抛 MemoryInputError", async () => {
  const mem = memory();
  mem.segments.indexUtterance(5, iso(5), "记住，我对花生过敏");
  const remembered = await runMemoryTool(mem, "remember", JSON.stringify({ kind: "fact", text: "对花生过敏" }), { now: at(5), timezone: TZ, userSeq: 5 });
  assert.equal(remembered.note?.text, "对花生过敏");
  const item = mem.items.list()[0];
  assert.ok(item);
  assert.deepEqual(mem.items.sources(item.id), [5]);

  const forgotten = await runMemoryTool(mem, "forget", JSON.stringify({ id: item.id }), { now: at(6), timezone: TZ, userSeq: 6 });
  assert.ok(forgotten.content.includes("原话还在聊天记录里"));

  await assert.rejects(runMemoryTool(mem, "remember", JSON.stringify({ kind: "playbook", text: "x" }), { now: at(7), timezone: TZ, userSeq: 7 }), MemoryInputError);
  await assert.rejects(runMemoryTool(mem, "forget", "{}", { now: at(7), timezone: TZ, userSeq: 7 }), MemoryInputError);
});

test("工具：recall 按日期范围翻旧对话", async () => {
  const mem = memory();
  await extractSegment(mem, new ScriptedModel([interviewExtraction()]), { transcript: INTERVIEW_TRANSCRIPT, now: at(40), timezone: TZ, final: true });
  const hit = await runMemoryTool(mem, "recall", JSON.stringify({ query: "二面", from: "2026-10-21", to: "2026-10-21" }), { now: at(100), timezone: TZ, userSeq: 20 });
  assert.ok(hit.content.includes("2026-10-21"));
  const miss = await runMemoryTool(mem, "recall", JSON.stringify({ query: "二面", from: "2026-09-01", to: "2026-09-30" }), { now: at(100), timezone: TZ, userSeq: 20 });
  assert.ok(miss.content.startsWith("没找到"));
});

// MARK: 偏好（记忆页）

test("卡片偏好按 topic 认出来；同主题再说一次取代旧的", async () => {
  const mem = new Memory(createMemorySql());
  await runMemoryTool(mem, "remember", JSON.stringify({ kind: "preference", text: "卡片标题用宋体", topic: "card.title_font" }), { now: at(1), timezone: TZ, userSeq: 1 });
  await runMemoryTool(mem, "remember", JSON.stringify({ kind: "preference", text: "卡片标题用系统字体", topic: "card.title_font" }), { now: at(2), timezone: TZ, userSeq: 2 });
  await runMemoryTool(mem, "remember", JSON.stringify({ kind: "preference", text: "回答先给结论" }), { now: at(3), timezone: TZ, userSeq: 3 });
  const active = mem.items.list({ kinds: ["preference"] }).filter((item) => item.status === "active");
  assert.deepEqual(active.map((item) => [item.text, isCardPreference(item)]), [["卡片标题用系统字体", true], ["回答先给结论", false]]);
});

test("猜的偏好他确认了才算数；改说法算他说的；全部重来只忘偏好", async () => {
  const mem = new Memory(createMemorySql());
  const runId = mem.runs.begin("segment", at(0));
  const guess = mem.items.add(runId, { kind: "preference", text: "清单卡五条以内", confidence: "inferred", origin: "user", status: "candidate", sources: [] }, at(0));
  mem.items.add(runId, { kind: "fact", text: "在杭州上班", confidence: "stated", origin: "user", sources: [] }, at(0));
  assert.equal(mem.confirmPreference(guess.id, at(1)).status, "active");
  assert.equal(mem.rewritePreference(guess.id, "清单卡三条以内", at(2)).confidence, "stated");
  assert.throws(() => mem.confirmPreference(999, at(3)), MemoryInputError);
  mem.forgetPreferences(at(4));
  assert.deepEqual(mem.items.list().map((item) => item.text), ["在杭州上班"]);
});

test("暂停学习时提取不再写猜的偏好，他明说的照记", async () => {
  const mem = new Memory(createMemorySql());
  mem.setLearningPaused(true);
  const validated = validateChanges(
    mem,
    parseChanges({ ops: [
      { op: "add", kind: "preference", text: "喜欢短回答", confidence: "inferred", sources: [1] },
      { op: "add", kind: "preference", text: "早上九点前别来找", confidence: "stated", sources: [1] },
    ] }),
    { mode: "segment", evidence: new Set([1]), now: NOW, timezone: TZ },
  );
  applyChanges(mem, validated, { runId: mem.runs.begin("segment", NOW), now: NOW, timezone: TZ, origin: "user", inferredAs: "candidate" });
  assert.deepEqual(mem.items.list({ kinds: ["preference"], statuses: ["active", "candidate"] }).map((item) => item.text), ["早上九点前别来找"]);
});

test("新记的东西用他说话的语言写：认不出来时用界面语言", async () => {
  const { languageLine } = await import("./text.ts");
  assert.equal(languageLine("今天被部长说了一句「もうちょっと頑張って」，有点难受"), "他说话用中文：新记和改写的条目都用中文写。");
  assert.match(languageLine("来週の面接、自己紹介どう話せばいいかな。営業から企画への転職"), /都用日语写/);
  assert.match(languageLine("我們晚點再說"), /都用繁体中文（台湾用词）写/);
  assert.match(languageLine("ok\nlol", "en"), /都用英语写/);
  assert.match(languageLine("Je suis fatigué"), /都用他说话用的那种语言写/);
});

test("person 里夹着的事补成一条挂在这个人名下的 add，不再丢掉", () => {
  const parsed = parseChanges({
    ops: [
      { op: "person", name: "小雨", relation: "女朋友", text: "在上海做设计师", confidence: "stated", sources: [1] },
      { op: "person", name: "阿杰", relation: "大学室友" },
    ],
    intents: [],
  });
  assert.deepEqual(parsed.ops, [
    { op: "person", name: "小雨", relation: "女朋友" },
    { op: "add", kind: "fact", text: "在上海做设计师", about: "小雨", relation: "女朋友", confidence: "stated", sources: [1] },
    { op: "person", name: "阿杰", relation: "大学室友" },
  ]);
});
