import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedItem } from "@sofy/protocol";
import { findCutReply, RECOVER_WITHIN_MS } from "./recovery.ts";

const NOW = Date.parse("2026-11-05T12:00:00Z");
let seq = 0;
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const user = (msAgo = 5_000): FeedItem => ({ id: `u${++seq}`, seq, at: at(msAgo), body: { type: "user", text: "明天几点出发" } as FeedItem["body"] });
const sofy = (text: string, msAgo = 4_000): FeedItem => ({ id: `s${++seq}`, seq, at: at(msAgo), body: { type: "sofy", blocks: [{ type: "paragraph", text }] } });

test("回他的那句断在半路：撤掉空气泡，补答他那句", () => {
  const said = user();
  const cut = sofy("");
  assert.deepEqual(findCutReply([sofy("早"), said, cut], NOW), { orphans: [cut.id], answerSeq: said.seq });
});

test("没有空气泡：什么都不做", () => {
  assert.deepEqual(findCutReply([user(), sofy("八点")], NOW), { orphans: [] });
});

test("Sofy 自己开口断了：只撤掉，不补", () => {
  const cut = sofy("");
  assert.deepEqual(findCutReply([user(), sofy("八点"), cut], NOW), { orphans: [cut.id] });
});

test("断了很久了：只撤掉，不补", () => {
  const said = user(RECOVER_WITHIN_MS + 60_000);
  const cut = sofy("", RECOVER_WITHIN_MS);
  assert.deepEqual(findCutReply([said, cut], NOW), { orphans: [cut.id] });
});

test("他在空气泡后面又说了一句（排着的那句也断了）：补答最后那句", () => {
  const cut = sofy("");
  const later = user(1_000);
  assert.deepEqual(findCutReply([user(), cut, later], NOW), { orphans: [cut.id], answerSeq: later.seq });
});
