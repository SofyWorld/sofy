import assert from "node:assert/strict";
import { test } from "node:test";
import { asksBack, mayBeCloser, parseCloser, sameLine } from "./closer.ts";

const plain = { attachments: false, card: false, voice: false };

test("短的收尾句先问一下要不要回，问句、带东西的照常回", () => {
  for (const text of ["好", "收到", "ok", "哈哈哈", "谢谢！", "嗯嗯", "晚安", "好的我明天试试"]) assert.ok(mayBeCloser(text, plain), text);
  for (const text of ["好吗", "然后呢", "几点？", "什么意思", "今天面试好紧张啊我手都在抖怎么办"]) assert.ok(!mayBeCloser(text, plain), text);
  assert.ok(!mayBeCloser("好", { ...plain, card: true }));
  assert.ok(!mayBeCloser("好", { ...plain, voice: true }));
  assert.ok(!mayBeCloser("好", { ...plain, attachments: true }));
});

test("不回就一定点个表情，要回就回", () => {
  assert.deepEqual(parseCloser("-"), { kind: "quiet", emoji: "👌" });
  assert.deepEqual(parseCloser(" 👍 "), { kind: "quiet", emoji: "👍" });
  assert.deepEqual(parseCloser("不回🌙"), { kind: "quiet", emoji: "🌙" });
  assert.deepEqual(parseCloser("不回"), { kind: "quiet", emoji: "👌" });
  assert.deepEqual(parseCloser("回"), { kind: "reply" });
  assert.deepEqual(parseCloser("我觉得要回"), { kind: "reply" });
});

test("认得出复读", () => {
  assert.ok(sameLine("明早八点叫你。", "明早八点叫你"));
  assert.ok(!sameLine("明早八点叫你", "明早九点叫你"));
  assert.ok(!sameLine("", "……"));
});

test("她上一条在问他，就不当收尾", () => {
  assert.ok(asksBack("你：要不要我周四早上提醒你？"));
  assert.ok(asksBack("周六还是周日？"));
  assert.ok(asksBack("要开始吗"));
  assert.ok(!asksBack("放进日历了，提前十五分钟提醒你。"));
});
