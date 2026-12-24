import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import { FeedStore, FEED_MIGRATIONS } from "./feed.ts";

test("卡挪到最后：id 不变，序号变大，按序号补发能收到", () => {
  const feed = new FeedStore(migratedSql(FEED_MIGRATIONS));
  const card = feed.append({ type: "card", title: "瑞士轮第四轮", key: "ig-match" });
  const said = feed.append({ type: "user", text: "完整抽签是啥" });
  assert.equal(feed.hasUserSince(card.seq), true);
  assert.equal(feed.hasUserSince(said.seq), false);
  const moved = feed.moveToEnd({ ...card, body: { type: "card", title: "瑞士轮第四轮：完整对阵", key: "ig-match" } });
  assert.equal(moved.id, card.id);
  assert.ok(moved.seq > said.seq);
  assert.deepEqual(feed.recent(10).map((item) => item.id), [said.id, card.id]);
  assert.deepEqual(feed.since(said.seq).map((item) => item.id), [card.id]);
  assert.equal(feed.hasUserSince(moved.seq), false);
});

test("某个时刻以前他说没说过话（网页版以前的老用户算有能写日历的设备）", () => {
  const feed = new FeedStore(migratedSql(FEED_MIGRATIONS));
  feed.append({ type: "sofy", blocks: [{ type: "paragraph", text: "你好" }] });
  const later = new Date(Date.now() + 60_000).toISOString();
  assert.equal(feed.hasUserBefore(later), false, "只有 Sofy 说过");
  feed.append({ type: "user", text: "在吗" });
  assert.equal(feed.hasUserBefore(later), true);
  assert.equal(feed.hasUserBefore("2020-01-01T00:00:00.000Z"), false);
});
