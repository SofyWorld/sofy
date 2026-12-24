import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import { type Edition, EditionStore, editionDue, editionId, editionSkip, recentFinds, settleEdition, EDITION_MIGRATIONS } from "./edition.ts";

const timezone = "Asia/Shanghai";

test("一期按交回的顺序对上主控台的卡，对不上的丢掉，撞了 key 改名的也认", () => {
  const cards = [
    { key: "watch-sleep", title: "手表三晚没记到睡眠" },
    { key: "s-worlds-red-match", title: "RED 对 OWL，赢了就进八强", detail: "三局两胜" },
  ];
  const edition = settleEdition({ lead: "手表这三晚都没记到睡眠，先把这个弄好。", keys: ["watch-sleep", "gone", "worlds-red-match", "watch-sleep"], picks: ["worlds-red-match"] }, cards, { now: new Date("2026-10-27T00:15:00Z"), timezone, slot: "morning" });
  assert.ok(edition);
  assert.equal(edition.id, "2026-10-27-morning");
  assert.deepEqual(edition.items.map((item) => item.key), ["watch-sleep", "s-worlds-red-match"]);
  assert.equal(edition.items[1]!.pick, true);
  assert.equal(edition.items[1]!.detail, "三局两胜");
});

test("没开头也没卡就不算一期", () => {
  assert.equal(settleEdition({ lead: "  ", keys: ["nope"], picks: [] }, [], { now: new Date(), timezone, slot: "evening" }), undefined);
});

test("理主控台那两次一定编；打开 App 时这个时段还没有一期才编", () => {
  const morning = new Date("2026-10-27T01:00:00Z"); // 北京 09:00
  assert.equal(editionDue("tidy", "evening", undefined, morning, timezone), "evening");
  assert.equal(editionDue("open", undefined, undefined, morning, timezone), "morning");
  const latest = { id: editionId("2026-10-27", "morning"), day: "2026-10-27", slot: "morning" as const, lead: "x", items: [], publishedAt: morning.toISOString() };
  assert.equal(editionDue("open", undefined, latest, morning, timezone), undefined);
  assert.equal(editionDue("open", undefined, latest, new Date("2026-10-27T12:00:00Z"), timezone), "evening");
  assert.equal(editionDue("chat", undefined, undefined, morning, timezone), undefined);
});

import { threadFeedback, threadsToRefresh, type AgendaItem, type Thread } from "../proactive/proactive.ts";

const thread = (id: string, extra: Partial<Thread> = {}): Thread => ({ id, kind: "interest", title: id, notes: [], status: "open", updatedAt: "2026-10-27T00:00:00Z", query: id, ...extra });

test("编之前先查强的、久没查的，留一个位子给最弱的兴趣", () => {
  const now = new Date("2026-10-27T00:00:00Z");
  const picked = threadsToRefresh([
    thread("a", { strength: 5, checkedAt: "2026-10-26T00:00:00Z" }),
    thread("b", { strength: 4, checkedAt: "2026-10-26T00:00:00Z" }),
    thread("c", { strength: 3, checkedAt: "2026-10-26T00:00:00Z" }),
    thread("d", { strength: 3, checkedAt: "2026-10-26T00:00:00Z" }),
    thread("weak", { strength: 1, checkedAt: "2026-10-26T00:00:00Z" }),
    thread("fresh", { strength: 5, checkedAt: "2026-10-26T23:00:00Z" }),
  ], now);
  assert.deepEqual(picked.map((entry) => entry.id), ["a", "b", "c", "weak"]);
});

test("给过的卡后来怎样了，按线头数", () => {
  const card = (key: string): AgendaItem => ({ id: key, at: "", until: "", kind: "card", why: "", status: "done", createdAt: "", thread: "lpl", card: { key, title: key } as AgendaItem["card"] });
  const text = threadFeedback(thread("lpl"), [card("k1"), card("k2"), card("k3"), card("k4")], {
    opened: new Map([["s-k1", ["2026-10-27T00:00:00Z"]]]),
    chattedAfter: new Set(["s-k1"]),
    dismissed: new Set(["k2"]),
    glanced: new Set(["k3"]),
  });
  assert.equal(text, "，给过他 4 张卡：点开 1 张（1 张点开后接着跟你聊了），小组件上看过 1 张没点，划掉 1 张，1 张没反应");
});

test("收起的一期记在服务端：再读还是收着，推送过的记号不丢", () => {
  const store = new EditionStore(migratedSql(EDITION_MIGRATIONS));
  const now = new Date("2026-10-28T01:00:00Z");
  const edition = { id: "2026-10-28-morning", day: "2026-10-28", slot: "morning" as const, lead: "今天先把雅思口语练一段。", items: [], publishedAt: now.toISOString() };
  store.publish(edition);
  store.markPushed(edition.id);
  store.hide(edition.id);
  store.hide("没有这一期");
  assert.deepEqual(store.recent(now).map((entry) => [entry.id, entry.pushed, entry.hidden]), [["2026-10-28-morning", true, true]]);
});

test("到点编不编：刚编过不重编，前两期都没看就等他打开再编", () => {
  const edition = (id: string, publishedAt: string, extra: Partial<Edition> = {}): Edition => ({ id, day: id.slice(0, 10), slot: id.endsWith("morning") ? "morning" : "evening", lead: "开头", items: [], publishedAt, ...extra });
  const now = new Date("2026-10-30T00:15:00Z"); // 北京 08:15
  const yesterday = [edition("2026-10-29-evening", "2026-10-29T13:30:00Z"), edition("2026-10-29-morning", "2026-10-29T00:15:00Z")];
  const read = (entry: Edition) => entry.seen === true;
  assert.equal(editionSkip("morning", yesterday, now, timezone, read), "unread");
  assert.equal(editionSkip("morning", [{ ...yesterday[0]!, seen: true }, yesterday[1]!], now, timezone, read), undefined, "看了一期就照编");
  assert.equal(editionSkip("morning", yesterday.slice(0, 1), now, timezone, read), undefined, "只有一期，看不出来");
  const opened = [edition("2026-10-30-morning", "2026-10-29T23:30:00Z"), ...yesterday];
  assert.equal(editionSkip("morning", opened, now, timezone, () => true), "fresh", "他 07:30 打开时编过了");
  assert.equal(editionSkip("morning", opened, new Date("2026-10-30T03:00:00Z"), timezone, () => true), undefined, "三个钟头以前编的，到点照编");
});

test("看过记一次就够", () => {
  const store = new EditionStore(migratedSql(EDITION_MIGRATIONS));
  store.publish({ id: "2026-10-30-morning", day: "2026-10-30", slot: "morning", lead: "开头", items: [], publishedAt: "2026-10-30T00:15:00Z" });
  assert.equal(store.markSeen("2026-10-30-morning"), true);
  assert.equal(store.markSeen("2026-10-30-morning"), false);
  assert.equal(store.markSeen("nope"), false);
  assert.equal(store.latest()?.seen, true);
});

test("付费墙上最近找到的：Sofy 自己挑的排前面，同一个标题只要一次，不超过要的条数", () => {
  const edition = (day: string, items: Edition["items"]): Edition => ({ id: `${day}-morning`, day, slot: "morning", lead: "", items, publishedAt: `${day}T00:00:00Z` });
  const finds = recentFinds(
    [
      edition("2026-11-02", [{ key: "a", title: "明早九点的会挪到十点" }, { key: "b", title: "你等的耳机降到 ¥899", pick: true }]),
      edition("2026-11-01", [{ key: "c", title: "明早九点的会挪到十点" }, { key: "d", title: "周六有雨，跑步改周日早上", pick: true }, { key: "e", title: "  " }]),
    ],
    3,
  );
  assert.deepEqual(finds, [
    { title: "你等的耳机降到 ¥899", day: "2026-11-02" },
    { title: "周六有雨，跑步改周日早上", day: "2026-11-01" },
    { title: "明早九点的会挪到十点", day: "2026-11-02" },
  ]);
});
