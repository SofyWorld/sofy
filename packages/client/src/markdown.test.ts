import assert from "node:assert/strict";
import { test } from "node:test";
import { inlineRuns, lineGap, markerTone, plainBubble, replyBubbles, replyParts } from "./markdown.ts";

test("按行认出小标题、列表、编号和段落", () => {
  const parts = replyParts("## 先说结论\n- 第一条\n* 第二条\n1. 编号一\n2、编号二\n> 引用里的话\n接着一行\n\n---\n\n下一块");
  assert.deepEqual(parts, [
    [
      { kind: "heading", text: "先说结论" },
      { kind: "bullet", text: "第一条" },
      { kind: "bullet", text: "第二条" },
      { kind: "numbered", number: "1", text: "编号一" },
      { kind: "numbered", number: "2", text: "编号二" },
      { kind: "paragraph", text: "引用里的话\n接着一行" },
    ],
    [{ kind: "paragraph", text: "下一块" }],
  ]);
});

test("流式中途只出来记号的行先不显示，3.5 这种数不当编号", () => {
  assert.deepEqual(replyParts("#\n-\n1.\n3.5 分就够了"), [[{ kind: "paragraph", text: "3.5 分就够了" }]]);
  assert.deepEqual(replyParts("#标题没空格"), [[{ kind: "paragraph", text: "#标题没空格" }]]);
});

test("拆气泡：空行另起一条，标题和下一段一条，列表、来源跟着前一条", () => {
  const bubbles = replyBubbles([
    { type: "paragraph", text: "第一句。\n\n## 小标题\n\n标题下面那段\n- 一条\n\n再一条" },
    { type: "numbered", items: ["甲", "乙"] },
    { type: "source", symbol: "link", title: "来源" },
    { type: "mystery", text: "新版才有的块" } as never,
  ]);
  assert.deepEqual(
    bubbles.map((bubble) => bubble.map((line) => line.kind)),
    [["paragraph"], ["heading", "paragraph", "bullet"], ["paragraph", "numbered", "numbered", "source"]],
  );
  assert.equal(plainBubble(bubbles[1]!), "小标题\n标题下面那段\n- 一条");
});

test("行距照 iPhone", () => {
  const p = { kind: "paragraph", text: "" } as const;
  const h = { kind: "heading", text: "" } as const;
  const b = { kind: "bullet", text: "" } as const;
  assert.equal(lineGap(p, h), 14);
  assert.equal(lineGap(h, p), 6);
  assert.equal(lineGap(b, b), 3);
  assert.equal(lineGap(p, b), 6);
  assert.equal(lineGap(p, p), 4);
});

test("加粗自己配对：记号贴着中文标点也认", () => {
  assert.deepEqual(inlineRuns("说**“引号”**的"), [{ text: "说" }, { text: "“引号”", strong: true }, { text: "的" }]);
  assert.deepEqual(inlineRuns("**90 分钟。**一个"), [{ text: "90 分钟。", strong: true }, { text: "一个" }]);
});

test("没闭合的加粗、高亮先藏起记号", () => {
  assert.deepEqual(inlineRuns("先**加"), [{ text: "先加" }]);
  assert.deepEqual(inlineRuns("**好**再==半"), [{ text: "好", strong: true }, { text: "再半" }]);
});

test("高亮半粗、按字挑荧光笔，同一句每次同一支", () => {
  const runs = inlineRuns("最要紧的是==说满两分钟==。");
  assert.equal(runs[1]!.text, "说满两分钟");
  assert.equal(runs[1]!.strong, true);
  assert.equal(runs[1]!.mark, markerTone("说满两分钟"));
  assert.equal(markerTone("说满两分钟"), markerTone("说满两分钟"));
});

test("小标题不变样子，只去记号；斜体不认；代码和链接照留", () => {
  assert.deepEqual(inlineRuns("**重点**和==高亮==", false), [{ text: "重点和高亮" }]);
  assert.deepEqual(inlineRuns("这是*斜体*"), [{ text: "这是斜体" }]);
  assert.deepEqual(inlineRuns("跑 `pnpm check` 看看"), [{ text: "跑 " }, { text: "pnpm check", code: true }, { text: " 看看" }]);
  assert.deepEqual(inlineRuns("见[文档](https://example.com/a)"), [{ text: "见" }, { text: "文档", href: "https://example.com/a" }]);
  assert.deepEqual(inlineRuns("3*4 和 a\\*b"), [{ text: "3*4 和 a*b" }]);
});
