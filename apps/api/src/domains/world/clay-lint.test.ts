import assert from "node:assert/strict";
import test from "node:test";
import { lintObject, OBJECT_NAME } from "./clay-lint.ts";

test("模板写的物件不挑毛病", () => {
  assert.deepEqual(lintObject("# 认得出靠：垂耳朵\n@animal color=yellow ears=floppy body=yes"), []);
});

test("飘着的零件、太细的杆、太碎都挑出来", () => {
  const issues = lintObject(
    [
      "blob 1.2 1.0 1.0 red",
      "capsule 0.1 1.2 at 0 -0.9 0 cream",
      "blob 0.3 0.3 0.3 at 3 3 0 yellow",
      ...Array.from({ length: 5 }, (_, i) => `blob 0.12 0.1 0.1 at ${i * 0.1 - 0.2} 0.5 0.45 cream`),
    ].join("\n"),
  );
  assert.ok(issues.some((issue) => issue.includes("太细")));
  assert.ok(issues.some((issue) => issue.includes("飘在空中")));
  assert.ok(issues.some((issue) => issue.includes("太碎")));
});

test("物件名只收一个英文小写单词", () => {
  assert.ok(OBJECT_NAME.test("wallet"));
  assert.ok(OBJECT_NAME.test("hot-pot"));
  assert.ok(!OBJECT_NAME.test("Wallet"));
  assert.ok(!OBJECT_NAME.test("钱包"));
});
