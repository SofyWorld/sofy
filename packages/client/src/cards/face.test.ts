import assert from "node:assert/strict";
import { test } from "node:test";
import { beyondFace, bodyBlocks, chatFace, composedFace, faceAside, faceUnits, faceWhen, numeralRuns, readFace, type FaceLayout } from "./face.ts";
import { readCard } from "./model.ts";
import type { CardBody } from "@sofy/protocol";

const face = (fields: Partial<FaceLayout>): FaceLayout => ({ size: "wide", kind: "life", paper: "white", blocks: [{ type: "title", text: "标题" }], ...fields });

test("排版描述照 iPhone 的读法：认不出的纸当白纸，大小只有三种，坏了的积木跳过，一块都没有就当没有", () => {
  const layout = readFace({ size: "huge", kind: "move", paper: "cream", blocks: [{ type: "title", text: "RED 碰 SKY" }, { text: "没有 type" }, 3], stickers: [{ type: "clay", text: "trophy" }] });
  assert.ok(layout);
  assert.equal(layout.size, "wide");
  assert.equal(layout.paper, "white");
  assert.equal(layout.kind, "move");
  assert.deepEqual(layout.blocks.map((block) => block.type), ["title"]);
  assert.equal(readFace({ size: "wide", blocks: [] }), undefined);
});

test("卡排完以后又改过，卡面就是过期的，不画", () => {
  const layout = { size: "wide", kind: "life", paper: "white", blocks: [{ type: "title", text: "x" }] };
  assert.ok(composedFace({ layout, at: "2026-11-04T10:00:00Z" }, new Date("2026-11-04T10:00:00.500Z")), "差一秒以内算同一次");
  assert.equal(composedFace({ layout, at: "2026-11-04T10:00:00Z" }, new Date("2026-11-04T10:05:00Z")), undefined);
  const card = readCard({ type: "card", title: "x", updatedAt: "2026-11-04T09:00:00Z", compose: { layout, at: "2026-11-04T10:00:00Z" } } as unknown as CardBody);
  assert.equal(card.face?.blocks[0]?.text, "x");
});

test("对话里方块撑宽、黑卡换白纸、马克笔去掉；有小图的黑卡留着", () => {
  const chat = chatFace(face({ size: "square", paper: "ink", blocks: [{ type: "title", text: "灵光 2.0", mark: "灵光" }] }));
  assert.equal(chat.size, "wide");
  assert.equal(chat.paper, "white");
  assert.equal(chat.blocks[0]?.mark, undefined);
  assert.equal(chatFace(face({ paper: "ink", blocks: [{ type: "image", role: "thumb", image: 0 }] })).paper, "ink");
});

test("when 紧跟 eyebrow 并成一行，前面的标志并进去；主角图和小图不进正文", () => {
  const blocks = bodyBlocks(face({ blocks: [{ type: "image", role: "logo", image: 1 }, { type: "when" }, { type: "eyebrow", text: "东航 MU5101" }, { type: "image", role: "hero", image: 0 }, { type: "title", text: "去上海" }] }), "明天早上");
  assert.deepEqual(blocks, [{ type: "eyebrow", text: "明天早上 · 东航 MU5101", image: 1, role: "logo" }, { type: "title", text: "去上海" }]);
});

test("宽卡的大字后面跟短字：短字挪到大字右边，事实行放下面，长标题放回上面", () => {
  const layout = face({ blocks: [{ type: "display", text: "¥629" }, { type: "title", text: "降价了" }, { type: "title", text: "你等的那双跑鞋降价了很多" }, { type: "facts", items: [{ v: "42.5", label: "有货" }] }] });
  const aside = faceAside(layout, layout.blocks, false);
  assert.ok(aside);
  assert.equal(aside.number.text, "¥629");
  assert.deepEqual(aside.beside.map((block) => block.text), ["降价了"]);
  assert.deepEqual(aside.head.map((block) => block.text), ["你等的那双跑鞋降价了很多"]);
  assert.deepEqual(aside.below.map((block) => block.type), ["facts"]);
  assert.equal(faceAside(layout, layout.blocks, true), undefined, "有图时不拆");
  assert.equal(faceAside({ ...layout, size: "square" }, layout.blocks, false), undefined, "方块卡不拆");
});

test("一期摆法：方块卡和前面落单的方块配对，同一摞收到头一张的位置，简讯放最后", () => {
  const entries: [string, FaceLayout][] = [
    ["lead", face({ lead: true })],
    ["sq1", face({ size: "square" })],
    ["game1", face({ stack: "move" })],
    ["brief", face({ size: "brief" })],
    ["sq2", face({ size: "square" })],
    ["game2", face({ stack: "move" })],
    ["sq3", face({ size: "square" })],
  ];
  const units = faceUnits(entries, ([, layout]) => layout).map((unit) => {
    switch (unit.kind) {
      case "wide":
        return unit.entry[0];
      case "pair":
        return `${unit.left[0]}+${unit.right[0]}`;
      case "stack":
      case "briefs":
        return `${unit.kind}:${unit.entries.map(([key]) => key).join(",")}`;
    }
  });
  assert.deepEqual(units, ["lead", "sq1+sq2", "stack:game1,game2", "sq3", "briefs:brief"]);
});

test("相对时间按一天里早中晚说，一周内说星期几", () => {
  const now = new Date(2026, 10, 4, 9, 0);
  assert.deepEqual(faceWhen(new Date(2026, 10, 4, 20, 0), now), { kind: "today", part: "evening" });
  assert.deepEqual(faceWhen(new Date(2026, 10, 5, 6, 0), now), { kind: "tomorrow", part: "morning" });
  assert.deepEqual(faceWhen(new Date(2026, 10, 3, 15, 0), now), { kind: "yesterday", part: "afternoon" });
  assert.equal(faceWhen(new Date(2026, 10, 7, 9, 0), now).kind, "weekday");
  assert.equal(faceWhen(new Date(2026, 10, 20, 9, 0), now).kind, "date");
});

test("大字里的中文单位单独排小", () => {
  assert.deepEqual(numeralRuns("5小时16分"), [
    { text: "5", unit: false },
    { text: "小时", unit: true },
    { text: "16", unit: false },
    { text: "分", unit: true },
  ]);
});

test("卡面没放下的：截短了的标题和说明接在最前面，卡面上写过的不重复", () => {
  const layout = face({ blocks: [{ type: "title", text: "剑桥雅思 19 新题" }, { type: "body", text: "Part 2 换了 12 道" }] });
  const blocks = beyondFace("剑桥雅思 19 口语新题出来了", "Part 2 换了 12 道", [{ type: "text", text: "正文" }], layout);
  assert.deepEqual(blocks, [
    { type: "text", text: "剑桥雅思 19 口语新题出来了" },
    { type: "text", text: "正文" },
  ]);
});
