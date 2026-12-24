import assert from "node:assert/strict";
import { test } from "node:test";
import type { Card } from "../shelf.ts";
import { parseFace } from "./info.ts";
import { composeCard, parseComposed } from "./compose.ts";

test("写卡时交的内容直接排成卡面：两方、取到的图按序号配上，不调模型", () => {
  const face = parseFace({
    job: "know",
    kind: "move",
    face: { sides: { a: { name: "RED", value: "1.72" }, b: { name: "SKY", value: "2.08" }, mid: "五局三胜" }, context: "八强第一场" },
    finds: [{ find: "org", q: "Red Club", name: "RED" }, { find: "org", q: "Top Esports", name: "SKY" }],
  })!;
  assert.equal(face.finds?.length, 2);
  const card = {
    type: "card",
    key: "worlds-red-tes",
    title: "RED 碰 SKY，输了就回家",
    detail: "我押 RED，多数人猜打满五局",
    at: "2026-11-03T22:00:00.000Z",
    sticker: { kind: "clock", time: "06:00" },
    face: { ...face, assets: [{ key: "org|Red Club", name: "RED", src: "media/a", found: true }, { key: "org|Top Esports", name: "SKY", src: "media/b", found: true }] },
  } as unknown as Card;
  const layout = composeCard(card, "Asia/Shanghai")!;
  const faceoff = layout.blocks.find((block) => block.type === "faceoff")!;
  assert.equal((faceoff.a as { name: string }).name, "RED");
  assert.equal((layout.assets as unknown[]).length, 2);
  assert.equal(layout.kind, "move");
});

test("老卡没有 face，按卡上已有的字段拆", () => {
  const card = { type: "card", key: "old", title: "明早降温 8 度", detail: "出门加件外套", layout: { t: "news", kind: "life", slots: {} } } as unknown as Card;
  assert.ok(composeCard(card, "Asia/Shanghai"));
});

test("排版只留认得的积木、纸和贴纸，字截短，贴纸最多三张，黏土物件只认物件表里的", () => {
  const layout = parseComposed({
    size: "huge",
    kind: "move",
    paper: "cream",
    blocks: [{ type: "when" }, { type: "faceoff", a: { name: "RED" }, b: { name: "SKY" }, mid: "06:00" }, { type: "html", text: "<b>x</b>" }, { type: "title", text: "同国内战，输了就回家。".repeat(5) }],
    stickers: [{ type: "ticket", top: "11月4日" }, { type: "confetti" }, { type: "clay", text: "spaceship" }, { type: "stamp", text: "开打" }, { type: "tape" }, { type: "clay", text: "moon" }],
  });
  assert.ok(layout);
  assert.equal(layout.size, "wide");
  assert.equal(layout.paper, "white", "米黄这类不在设计系统里的纸当白纸");
  assert.deepEqual(layout.blocks.map((block) => block.type), ["when", "faceoff", "title"]);
  assert.ok(String(layout.blocks[2]?.text).length <= 32);
  assert.deepEqual(layout.stickers?.map((sticker) => sticker.type), ["ticket", "stamp", "tape"]);
});

test("只有时间、小字和出处，没有能看的东西，就不算排好", () => {
  assert.equal(parseComposed({ size: "wide", kind: "life", paper: "white", blocks: [{ type: "when" }, { type: "eyebrow", text: "明天" }] }), undefined);
});

test("对阵两方带上标志的序号，地图、二维码、物件照样认；物件只能是物件表里的", () => {
  const layout = parseComposed({
    size: "wide",
    kind: "move",
    paper: "white",
    blocks: [{ type: "faceoff", a: { name: "RED", image: 0 }, b: { name: "SKY", image: 1 }, mid: "06:00" }, { type: "map", text: "城北郊野公园，成都" }, { type: "qr", text: "6-2-3018", face: "bar" }, { type: "object", text: "moon" }, { type: "object", text: "spaceship" }],
  })!;
  assert.deepEqual(layout.blocks.map((block) => block.type), ["faceoff", "map", "qr", "object"]);
  assert.equal((layout.blocks[0]?.a as { image?: number }).image, 0);
  assert.equal(layout.blocks[2]?.face, "bar");
});


test("讲天气的卡是一块天空，不是城市地图：地名、气温、降水，天气的符号；讲一个地方的卡照旧画地图", () => {
  // 「明天成都有大雨，上班路上带把伞」，以前画成了成都的地图。
  const rain = {
    type: "card",
    key: "rain-tomorrow",
    title: "明天成都有大雨，上班路上带把伞",
    face: { job: "do", kind: "life", place: "成都市，四川省", facts: [{ v: "约 4.1 毫米", label: "降水" }, { v: "23–31°C", label: "气温" }] },
  } as unknown as Card;
  const layout = composeCard(rain, "Asia/Shanghai")!;
  const types = layout.blocks.map((block) => block.type);
  assert.ok(!types.includes("map"), types.join(","));
  const sky = layout.blocks.find((block) => block.type === "sky")!;
  assert.equal(sky.text, "成都市");
  assert.equal(sky.role, "cloud.heavyrain.fill");
  assert.deepEqual(sky.items, [{ label: "降水约 4.1 毫米", v: "23–31°" }]);
  // 气温、降水都在天空里了，事实行不再写一遍。
  assert.ok(!layout.blocks.some((block) => block.type === "facts"));

  const place = { type: "card", key: "izakaya", title: "とよかつ，有个室", face: { job: "decide", kind: "life", place: "とよかつ 恵比寿" } } as unknown as Card;
  assert.ok(composeCard(place, "Asia/Shanghai")!.blocks.some((block) => block.type === "map"));
  // 只说「明天降温」没有气温：不硬画天空。
  const vague = { type: "card", key: "cold", title: "明天降温，多穿点", face: { job: "do", kind: "life", place: "上海" } } as unknown as Card;
  assert.ok(!composeCard(vague, "Asia/Shanghai")!.blocks.some((block) => block.type === "sky"));
});
