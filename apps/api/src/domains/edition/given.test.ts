import assert from "node:assert/strict";
import { test } from "node:test";
import { cardUrls, GIVEN_KEEP_DAYS, GIVEN_MIGRATIONS, GivenStore, givenOf, givenValue } from "./given.ts";
import { migratedSql } from "@sofy/sql/testing";

const now = new Date("2026-11-05T00:00:00Z");

test("给过他的账：网址按同一个写法记（结尾的 /、#… 不算），名字不分大小写和空格，留 30 天", () => {
  const given = new GivenStore(migratedSql(GIVEN_MIGRATIONS));
  given.record([{ kind: "url", value: "https://a.com/red/#top", key: "n-bad-1" }, { kind: "entity", value: "Red Club" }, { kind: "key", value: "n-bad-1" }], now);
  assert.deepEqual([...given.given("url", ["https://a.com/red", "https://a.com/other"], now)], ["https://a.com/red"]);
  assert.equal(given.given("entity", ["redclub"], now).size, 1);
  const later = new Date(now.getTime() + (GIVEN_KEEP_DAYS + 1) * 86_400_000);
  assert.equal(given.given("url", ["https://a.com/red"], later).size, 0);
  assert.equal(givenValue("url", "https://a.com/x/"), "https://a.com/x");
});

test("一张卡要记的：key、原文网址（page、video）、讲到的真东西的名字；说明图不算", () => {
  const entries = givenOf({ key: "n-bad-1", face: { finds: [{ find: "page", q: "https://a.com/red" }, { find: "org", q: "Red Club", name: "RED" }, { find: "image", q: "trophy" }] } }, ["https://a.com/source"]);
  assert.deepEqual(entries.map((entry) => `${entry.kind}:${entry.value}`), ["key:n-bad-1", "url:https://a.com/red", "entity:RED", "url:https://a.com/source"]);
});

test("主控台上的卡讲过的原文网址按记账写法取出来；卡面上认不出的 finds 不要", () => {
  const face = { finds: [{ find: "page", q: "https://a.com/red/" }, { find: "video", q: "https://v.com/1#t=3" }, { find: "org", q: "RED" }, { find: "page" }, "x", null] };
  assert.deepEqual(cardUrls({ face }), ["https://a.com/red", "https://v.com/1"]);
  assert.deepEqual(cardUrls({}), []);
  assert.deepEqual(givenOf({ key: "k", face: "不是卡面" }).map((entry) => entry.kind), ["key"]);
});

test("最近给过的东西按新旧列出来，只看给定的天数", () => {
  const given = new GivenStore(migratedSql(GIVEN_MIGRATIONS));
  given.record([{ kind: "entity", value: "T1" }], new Date(now.getTime() - 10 * 86_400_000));
  given.record([{ kind: "entity", value: "Red Club" }, { kind: "url", value: "https://a.com/red" }], now);
  assert.deepEqual(given.recent("entity", 7, now), ["redclub"]);
  assert.deepEqual(given.recent("entity", 14, now), ["redclub", "t1"]);
});
