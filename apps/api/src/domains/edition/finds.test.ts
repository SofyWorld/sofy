import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import { FindStore, keepKnownLinks, urlsIn, FIND_MIGRATIONS } from "./finds.ts";

const memorySql = () => migratedSql(FIND_MIGRATIONS);

const now = new Date("2026-10-30T02:00:00Z");

test("查到的东西记成一条一条，同一个网址只留一条、编号不变", () => {
  const store = new FindStore(memorySql());
  const a = store.record({ name: "Sony vs AirPods", url: "https://cnet.com/a#1", source: "CNET", date: "2026-04-18", excerpt: "Winner: AirPods Max 2" }, now);
  const b = store.record({ name: "SoundGuys", url: "https://soundguys.com/b" }, now);
  assert.notEqual(a.id, b.id);
  const again = store.record({ name: "Sony vs AirPods", url: "https://cnet.com/a/", fields: { 价格: "$549" } }, now);
  assert.equal(again.id, a.id);
  const [read] = store.get([a.id, "f999", "nope"]);
  assert.equal(read?.source, "CNET");
  assert.equal(read?.fields?.["价格"], "$549");
  assert.deepEqual(store.urls().sort(), ["https://cnet.com/a", "https://soundguys.com/b"]);
});

test("过了 30 天的不留", () => {
  const store = new FindStore(memorySql());
  const old = store.record({ name: "旧的", url: "https://a.com/old" }, new Date("2026-09-01T00:00:00Z"));
  store.record({ name: "新的", url: "https://a.com/new" }, now);
  assert.deepEqual(store.get([old.id]), []);
});

test("卡上的网址只留认得的：笔记里查到过的整个网址对上才算，编出来的首页去掉", () => {
  const notes = ["查了「Anthropic 公开课」：\n  Anthropic 免费公开课上线（DoNews 专栏，2026-10-26，2 天前）：61 分钟…… 原文 https://www.donews.com/news/detail/4/5612345.html"];
  const known = notes.flatMap(urlsIn);
  const layout = { t: "news", kind: "study", slots: { source: "DoNews 专栏", url: "https://www.donews.com/news/detail/4/5612345.html" } };
  assert.deepEqual(keepKnownLinks(layout, known), layout);
  const made = keepKnownLinks({ ...layout, slots: { ...layout.slots, url: "https://www.donews.com/" } }, known);
  assert.deepEqual(made.slots, { source: "DoNews 专栏" });
});

test("排好的卡里每一层都查：列表里的网址、HTML 里的链接", () => {
  const spec = { t: "rank", items: [{ name: "A", url: "https://a.com/x#1" }, { name: "B", url: "https://made-up.com/" }], html: '<p>见 <a href="https://made-up.com/">这里</a> 和 <a href="https://a.com/x">原文</a></p>' };
  const kept = keepKnownLinks(spec, ["https://a.com/x"]);
  assert.deepEqual(kept.items, [{ name: "A", url: "https://a.com/x#1" }, { name: "B" }]);
  assert.equal(kept.html, '<p>见 这里 和 <a href="https://a.com/x">原文</a></p>');
});
