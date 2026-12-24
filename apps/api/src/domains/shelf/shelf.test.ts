import assert from "node:assert/strict";
import { test } from "node:test";
import { isSpanOverview, placeOnShelf, sameTopic, shelfKeepUntil, thingSignature, type Card } from "./shelf.ts";

const tz = "Asia/Shanghai";
const now = new Date("2026-10-23T04:00:00Z"); // 本地 12:00

test("同一件事的标题认得出来，不同的事不并", () => {
  assert.ok(sameTopic("小区东门丰巢", "小区东门丰巢快递"));
  assert.ok(sameTopic("周四字节二面", "周四 字节二面！"));
  assert.ok(sameTopic("搬家清单", "搬家清单（更新）"));
  assert.ok(!sameTopic("房租 5 号交", "明早冷 8 度"));
  assert.ok(!sameTopic("买牛奶", "买鸡蛋"));
});

test("有时间的卡过了那天收起", () => {
  const card: Card = { type: "card", title: "取快递", shelf: "now", at: "2026-10-23T10:00:00Z" };
  assert.equal(shelfKeepUntil(card, now, now, tz), "2026-10-23T16:00:00.000Z");
});

test("跨好几天的卡留到它说到的最后一天", () => {
  // 世界赛：at 是瑞士轮头一天，日历贴纸是决赛那天。
  const card: Card = { type: "card", title: "世界赛剩下的关键日子", shelf: "now", at: "2026-10-24T16:00:00Z", sticker: { kind: "calendar", date: "2026-11-15" } };
  assert.equal(shelfKeepUntil(card, now, now, tz), "2026-11-15T16:00:00.000Z");
  // 贴纸比 at 早的时候还是按 at。
  assert.equal(shelfKeepUntil({ ...card, sticker: { kind: "calendar", date: "2026-10-20" } }, now, now, tz), "2026-10-25T16:00:00.000Z");
});

test("没时间的卡 7 天没动静收起，理好的资料 30 天", () => {
  const card: Card = { type: "card", title: "一个号码", shelf: "now" };
  assert.equal(shelfKeepUntil(card, now, now, tz), "2026-10-30T04:00:00.000Z");
  assert.equal(shelfKeepUntil({ ...card, shelf: "tools" }, now, now, tz), "2026-11-22T04:00:00.000Z");
});

test("步骤全勾完当天收起；明说的 keepUntil 照它；在追的事不管", () => {
  const done: Card = { type: "card", title: "搬家", shelf: "now", blocks: [{ type: "steps", items: [{ text: "打包", done: true }, { text: "叫车", done: true }] }] };
  assert.equal(shelfKeepUntil(done, now, now, tz), "2026-10-23T16:00:00.000Z");
  assert.equal(shelfKeepUntil(done, now, now, tz, "2026-10-25T00:00:00.000Z"), "2026-10-25T00:00:00.000Z");
  assert.equal(shelfKeepUntil({ type: "card", key: "goal-ab12", title: "雅思", shelf: "now" }, now, now, tz), undefined);
});

test("一段日子的总览从近期挪到理好的资料，单独一件事不挪", () => {
  const today = new Date("2026-10-25T14:00:00Z");
  const worlds: Card = {
    type: "card", title: "世界赛剩下的关键日子", shelf: "now", at: "2026-10-24T16:00:00Z", sticker: { kind: "calendar", date: "2026-11-15" },
    blocks: [{ type: "rows", rows: [{ time: "10/24起", title: "瑞士轮" }, { time: "11/4–7", title: "四分之一决赛" }, { time: "11/15", title: "总决赛" }] }],
  };
  assert.ok(isSpanOverview(worlds, today, tz));
  assert.equal(placeOnShelf(worlds, today, tz).shelf, "tools");
  // 不列日子也算：要过两周以上才结束。
  assert.equal(placeOnShelf({ ...worlds, blocks: [] }, today, tz).shelf, "tools");
  // 三天的行程，没列一串日子：还是近期的事。
  const trip: Card = { type: "card", title: "去杭州", shelf: "now", at: "2026-10-27T16:00:00Z", sticker: { kind: "calendar", date: "2026-10-30" } };
  assert.equal(placeOnShelf(trip, today, tz).shelf, "now");
  // 一天的事：at 和贴纸是同一天。
  const rent: Card = { type: "card", title: "房租", shelf: "now", at: "2026-11-04T16:00:00Z", sticker: { kind: "calendar", date: "2026-11-05" } };
  assert.equal(placeOnShelf(rent, today, tz).shelf, "now");
});

test("讲同一对的卡认得出是一件事（新的出来旧的下去），只提到几家公司的不算", () => {
  const preview = { type: "card", title: "明早6点 RED半决赛打BLU", shelf: "now", face: { sides: { a: { name: "RED" }, b: { name: "BLU" } } } } as unknown as Card;
  const result = { type: "card", title: "RED 0-3 输给 BLU", shelf: "now", compose: { layout: { blocks: [{ type: "score", a: { name: "BLU" }, b: { name: "RED " } }] } } } as unknown as Card;
  assert.equal(thingSignature(preview), "blu|red");
  assert.equal(thingSignature(result), thingSignature(preview));
  assert.equal(thingSignature({ type: "card", title: "商汤新模型", shelf: "now", face: { assets: [{ kind: "logo", name: "商汤" }] } } as unknown as Card), undefined);
});
