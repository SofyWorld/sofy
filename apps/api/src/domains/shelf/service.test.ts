import assert from "node:assert/strict";
import { test } from "node:test";
import type { Card } from "./shelf.ts";
import { fakeContext } from "../kernel/testing.ts";
import { ShelfService } from "./service.ts";

const NOW = new Date("2026-10-26T06:00:00Z"); // 北京 14:00

function setup() {
  const fake = fakeContext({ now: NOW });
  return { shelf: new ShelfService(fake.context), fake };
}

const card = (over: Partial<Card>): Card => ({ type: "card", title: "周五去看牙", shelf: "now", ...over }) as Card;

test("发一张新卡：追加进对话流、推出去，起一个 key，写上更新时间和收起时间", () => {
  const { shelf, fake } = setup();
  const placed = shelf.place(card({}));
  assert.equal(placed.updated, false);
  assert.equal(fake.record.broadcasts.at(-1)?.type, "item");
  const body = placed.item.body as Card;
  assert.ok(body.key);
  assert.equal(body.updatedAt, NOW.toISOString());
  assert.ok(body.keepUntil && new Date(body.keepUntil) > NOW);
  assert.deepEqual(shelf.cards(NOW).map((entry) => entry.key), [body.key]);
});

test("同一个 key 原地更新；没给 key、说的是同一件事的也认成那张；只在主控台的不会改掉对话里的卡", () => {
  const { shelf, fake } = setup();
  const first = shelf.place(card({ key: "dentist" }));
  const again = shelf.place(card({ key: "dentist", detail: "改到十点" }));
  assert.equal(again.updated, true);
  assert.equal(again.item.id, first.item.id);
  const sameTopic = shelf.place(card({ title: "周五去看牙（改时间）" }));
  assert.equal((sameTopic.item.body as Card).key, "dentist");
  // 后台写的卡撞上对话里那张的 key：另起一个，不并进去。
  const background = shelf.place(card({ key: "dentist", hubOnly: true, title: "看牙前别吃东西" }));
  assert.equal(background.updated, false);
  assert.equal((background.item.body as Card).key, "s-dentist");
  assert.equal(fake.context.feedLog.recent(10).filter((item) => item.body.type === "card").length, 2);
});

test("日程加进了日历：卡标成已添加；没有这张卡返回 false；给模型看的是绝对的本地时间", () => {
  const { shelf } = setup();
  const placed = shelf.place(card({ key: "trip", event: { title: "看牙", start: "2026-10-30T02:00:00.000Z", end: "2026-10-30T03:00:00.000Z", allDay: false, timezone: "Asia/Shanghai", added: false } }));
  assert.equal(shelf.eventAdded(placed.item.id), true);
  assert.equal((shelf.cards(NOW)[0]?.event as { added?: boolean }).added, true);
  assert.equal(shelf.eventAdded("nope"), false);
  assert.equal(shelf.describeEvent({ type: "event", title: "看牙", start: "2026-10-30T02:00:00.000Z", end: "2026-10-30T03:00:00.000Z", allDay: false, added: false } as never), "看牙，2026-10-30T10:00，他还没加进日历");
});

test("开机时的补齐各只跑一次：标记记在 profile 里", () => {
  const { shelf, fake } = setup();
  shelf.migrate();
  const marks = ["shelf_v2", "shelf_v3", "shelf_v4", "compose_version"] as const;
  assert.ok(marks.every((key) => fake.context.profile.get(key)));
  const before = marks.map((key) => fake.context.profile.get(key));
  shelf.migrate();
  assert.deepEqual(marks.map((key) => fake.context.profile.get(key)), before);
});

test("每张卡放上都交给模板那条路（对话、计划、日程、编期都一样）；内容没变的重发留着套好的模板", () => {
  const fake = fakeContext({ now: NOW });
  const placed: Card[] = [];
  const shelf = new ShelfService(fake.context, (body) => void placed.push(body));
  const template = { form: "3.1.1", background: "photo", title: { style: "big", text: "周五去看牙" }, corner: { type: "none" }, data: { image: "media/s-a" }, fetchedAt: "", validUntil: "", rank: 0, media: [] };
  shelf.place(card({ key: "dentist", face: { job: "do", kind: "life", template } } as Partial<Card>));
  assert.equal(placed.length, 1);
  shelf.place(card({ key: "dentist", face: { job: "do", kind: "life" } } as Partial<Card>));
  assert.deepEqual((shelf.cards(NOW)[0]!.face as { template?: unknown }).template, template, "同样的标题说明，模板留着");
  shelf.place(card({ key: "dentist", title: "周六去看牙", face: { job: "do", kind: "life" } } as Partial<Card>));
  assert.equal((shelf.cards(NOW)[0]!.face as { template?: unknown }).template, undefined, "内容变了，重新套");
  assert.equal(placed.length, 3);
});

test("重写一张卡：原地换内容，摆放、收起时间不变；过期的还是过期，不回到主控台；updatedAt 换新（详情报告按它认版本）", () => {
  const { shelf, fake } = setup();
  const placed = shelf.place(card({ key: "sleep", title: "深睡 44 分钟不算少", keepUntil: new Date(NOW.getTime() - 3_600_000).toISOString(), updatedAt: "2026-10-20T00:00:00Z" }));
  const id = placed.item.id;
  assert.deepEqual(shelf.cards(NOW), []);
  assert.equal(shelf.byKey("sleep")?.title, "深睡 44 分钟不算少", "过期的也找得到");
  assert.ok(shelf.rewrite(card({ key: "sleep", title: "睡眠四个阶段怎么看", shelf: "now", hubOnly: true })));
  const after = shelf.byKey("sleep")!;
  assert.equal(after.title, "睡眠四个阶段怎么看");
  assert.equal(after.hubOnly, undefined, "对话里的卡还是对话里的");
  assert.equal(after.updatedAt, NOW.toISOString());
  assert.deepEqual(shelf.cards(NOW), [], "过期的还是过期");
  assert.equal(fake.context.feedLog.recent(10).filter((item) => item.body.type === "card").length, 1);
  assert.equal(fake.context.feedLog.recent(10).find((item) => item.body.type === "card")?.id, id);
  assert.equal(shelf.rewrite(card({ key: "nope" })), false);
});
