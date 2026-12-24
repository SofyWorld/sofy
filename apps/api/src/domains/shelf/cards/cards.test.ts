import assert from "node:assert/strict";
import { test } from "node:test";
import type { ShelfRecord } from "./skill.generated.js";
import { applySignal, decayed, type PageMeta } from "./taste.ts";

const page = (overrides: Partial<PageMeta> = {}): PageMeta => ({ ask: "推荐几张下雨天听的专辑", mode: "套", t: "grid", tags: ["音乐"], cat: "挑一个", ...overrides });

test("好看：库模板记成偏好，再说一次加分", () => {
  const shelf: ShelfRecord[] = [];
  applySignal(shelf, page(), "like", { type: "pref", base: "grid", tags: ["音乐"], kind: "life" });
  assert.equal(shelf.length, 1);
  assert.equal(shelf[0]!.id, "p1");
  applySignal(shelf, page(), "like", { type: "pref", base: "grid", tags: ["雨天"] });
  assert.equal(shelf.length, 1);
  assert.equal(shelf[0]!.score, 4);
  assert.deepEqual(shelf[0]!.tags, ["音乐", "雨天"]);
});

test("好看：自己排的卡抽成带空位的模板", () => {
  const shelf: ShelfRecord[] = [];
  applySignal(shelf, page({ mode: "从零", t: null }), "like", { type: "skel", skel: '<div class="t-display">{{s1}}</div>', slots: [{ id: "s1", role: "主角", ex: "赤壁" }] });
  assert.equal(shelf[0]?.type, "skel");
  assert.equal(shelf[0]?.id, "u1");
});

test("不要这样：记下少用这个模板；之后又说好看就撤掉", () => {
  const shelf: ShelfRecord[] = [];
  applySignal(shelf, page(), "dislike", undefined);
  assert.equal(shelf[0]?.type, "avoid");
  applySignal(shelf, page(), "like", { type: "pref", base: "grid" });
  assert.deepEqual(shelf.map((record) => record.type), ["pref"]);
});

test("隐式信号只给已经在架上的那条小幅加减", () => {
  const shelf: ShelfRecord[] = [{ id: "u1", type: "skel", skel: "", slots: [], score: 2, uses: 0 }];
  applySignal(shelf, page({ mode: "你的", t: "u1" }), "open", undefined);
  assert.equal(shelf[0]!.score, 2.5);
  applySignal(shelf, page({ mode: "你的", t: "u1" }), "dismiss", undefined);
  assert.equal(shelf[0]!.score, 2);
  assert.equal(applySignal(shelf, page({ t: "poster" }), "open", undefined), "只记下");
});

test("交上来的模板形状不对就不收", () => {
  const shelf: ShelfRecord[] = [];
  applySignal(shelf, page(), "like", { type: "pref", base: "不存在的模板" });
  applySignal(shelf, page({ mode: "从零", t: null }), "like", { type: "skel", skel: "<div></div>", slots: [] });
  assert.equal(shelf.length, 0);
});

test("口味分按 30 天减半", () => {
  const start = new Date("2026-10-01T00:00:00Z");
  assert.equal(decayed(2, start, start), 2);
  assert.equal(decayed(2, start, new Date("2026-10-31T00:00:00Z")), 1);
  assert.ok(Math.abs(decayed(2, start, new Date("2026-11-30T00:00:00Z")) - 0.5) < 1e-9);
});

test("卡上实际画了什么，按顺序写给下一轮看：名字、数、网址，不要模板名和样式", async () => {
  const { describeSpec } = await import("./spec.ts");
  const line = describeSpec({ t: "rank", kind: "life", slots: { title: "这周值得看的", items: [{ name: "沙丘2", score: 8.1, img: { find: "film", q: "Dune: Part Two", name: "沙丘2" } }, { name: "花束般的恋爱", score: 8.7, url: "https://movie.douban.com/subject/1/" }] } });
  assert.ok(line.includes("这周值得看的"));
  assert.ok(line.includes("1.") && line.includes("2."));
  assert.ok(line.includes("8.1") && line.includes("花束般的恋爱") && line.includes("https://movie.douban.com/subject/1/"));
  assert.ok(!line.includes("rank") && !line.includes("life") && !line.includes("film"));
  assert.ok(describeSpec({ html: "<div><b>一句诗</b><p>床前明月光</p></div>" }).includes("床前明月光"));
});

