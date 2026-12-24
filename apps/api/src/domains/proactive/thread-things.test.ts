import assert from "node:assert/strict";
import { test } from "node:test";
import type { Thread } from "./proactive.ts";
import { THREAD_THING_PREFIX, threadFields, threadThings } from "./threads.ts";

const now = new Date("2026-11-08T12:00:00Z");
const thread = (id: string, kind: Thread["kind"], extra: Partial<Thread> = {}): Thread =>
  ({ id, kind, title: id, notes: [], status: "open", updatedAt: "2026-11-08T00:00:00Z", ...extra });

test("长期页摆他自己在追的线头：盯着的、习惯、固定做的、他亲口说的兴趣", () => {
  const things = threadThings([
    thread("badminton", "watch", { nextAt: "2026-11-09T03:00:00Z", detail: "支持 RED" }),
    thread("sleep-early", "habit"),
    thread("book-club", "interest", { origin: "said" }),
    thread("ai-coding-agent", "interest", { origin: "seen" }),
    thread("future-anxiety", "loop"),
    thread("worlds-knockout", "watch", { status: "closed" }),
  ], now);
  assert.deepEqual(things.map((thing) => thing.id), ["badminton", "sleep-early", "book-club"].map((id) => `${THREAD_THING_PREFIX}${id}`));
  assert.equal(things[0]?.level, undefined, "detail 是 Sofy 的笔记，不上卡");
  assert.equal(things[0]?.nextAt, "2026-11-09T03:00:00Z");
  assert.ok(things.every((thing) => thing.status === "active"));
});

test("过去的时刻不上卡", () => {
  const [thing] = threadThings([thread("x", "watch", { nextAt: "2026-11-01T00:00:00Z" })], now);
  assert.equal(thing?.nextAt, undefined);
});

test("线头写过的卡挂到那件事上，最近那张的标题是卡面上的进展", () => {
  const card = (thread: string, key: string, title: string) => ({ kind: "card" as const, status: "done" as const, thread, card: { key, title } });
  const [s16, talk] = threadThings([thread("badminton", "watch"), thread("book-club", "interest", { origin: "said" })], now, new Set(), {
    agenda: [
      { ...card("badminton", "n-badminton-f40", "RED 0-3 输给 BLU"), doneAt: "2026-11-08T01:00:00Z" },
      { ...card("book-club", "talk-1", "第一期今晚录完"), doneAt: "2026-11-07T09:00:00Z" },
    ],
    feed: [
      { key: "talk-1", title: "第一期今晚录完：4 步照走", at: "2026-11-07T09:00:00Z" },
      { key: "n-badminton-f40", title: "RED 0-3 输给 BLU，止步四强", at: "2026-11-05T01:00:00Z" },
      { key: "n-book-club-old", title: "试讲：能连着聊满15分钟才算过", at: "2026-11-07T10:00:00Z" },
      { key: "n-badminton-old", title: "BLU 第五次进四强", at: "2026-11-06T16:00:00Z" },
      { key: "weather", title: "明天降温", at: "2026-11-08T02:00:00Z" },
    ],
  });
  assert.equal(s16?.level, "RED 0-3 输给 BLU，止步四强", "原地改过的卡按线头最后一回写它的时候排");
  assert.deepEqual(s16?.cards, ["n-badminton-f40", "n-badminton-old"]);
  assert.deepEqual(talk?.cards, ["n-book-club-old", "talk-1"], "待办里没记的按 key 认，新的在前");
});

test("没有卡的事不编进展；并进别的线头的那条，卡算到那条名下", () => {
  const [show] = threadThings([thread("book-club", "interest", { origin: "said" }), thread("podcast", "habit", { sameAs: "book-club" })], now, new Set(), {
    agenda: [],
    feed: [{ key: "n-podcast-1", title: "录了第二期", at: "2026-11-08T00:00:00Z" }],
  });
  assert.equal(show?.level, "录了第二期");
  const [empty] = threadThings([thread("sleep-early", "habit")], now);
  assert.equal(empty?.level, undefined);
  assert.equal(empty?.cards, undefined);
});

test("他在长期页给线头补的格子存在线头上，长期页照着摆；约的钟点过去或格式不对不存", () => {
  const base = thread("book-club", "interest", { origin: "said" });
  const mine = threadFields(base, { rhythm: "每周一期", nextAt: "2026-11-10T20:00", deadline: "2026-12-31" }, now, "Asia/Shanghai");
  assert.ok(mine);
  assert.equal(mine.nextAt, "2026-11-10T12:00:00.000Z");
  const [thing] = threadThings([{ ...base, ...mine }], now);
  assert.equal(thing?.rhythm, "每周一期");
  assert.equal(thing?.deadline, "2026-12-31");
  assert.equal(thing?.nextAt, "2026-11-10T12:00:00.000Z");
  assert.deepEqual(thing?.userSet?.sort(), ["deadline", "nextAt", "rhythm"]);
  const cleared = threadFields({ ...base, ...mine }, { rhythm: "" }, now, "Asia/Shanghai");
  assert.equal(cleared?.mine?.rhythm, undefined);
  assert.deepEqual(cleared?.mine?.fields.sort(), ["deadline", "nextAt"]);
  assert.equal(threadFields(base, { nextAt: "2026-11-01T20:00" }, now, "Asia/Shanghai"), null, "过去的钟点");
  assert.equal(threadFields(base, { deadline: "下周" }, now, "Asia/Shanghai"), null, "格式不对");
});
