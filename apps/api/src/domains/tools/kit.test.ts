import assert from "node:assert/strict";
import { test } from "node:test";
import { noteLine } from "./kit.ts";

test("小字里的内容并成一行，长了截掉加「…」：中文一个字算一格，字母数字算半格", () => {
  assert.equal(noteLine("喝水"), "喝水");
  assert.equal(noteLine("  前后  有空白 "), "前后 有空白");
  assert.equal(noteLine("11/5 第2周第3天，\n粗野主义落到屏幕上：大字、硬边、不对齐"), "11/5 第2周第3天， 粗野主义落到屏幕上：…");
  assert.equal(noteLine("a".repeat(50)), `${"a".repeat(39)}…`);
});
