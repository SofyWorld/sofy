import assert from "node:assert/strict";
import { test } from "node:test";
import { nudgePrompt, parseNudgeResponse } from "./nudge.ts";

test("拍一拍：- 不出声，拍 拍回去，短短一句原样回", () => {
  assert.equal(parseNudgeResponse(" - "), undefined);
  assert.equal(parseNudgeResponse(""), undefined);
  assert.deepEqual(parseNudgeResponse("拍"), { kind: "back" });
  assert.deepEqual(parseNudgeResponse("拍回去"), { kind: "back" });
  assert.deepEqual(parseNudgeResponse("「在呢，怎么啦」"), { kind: "line", text: "在呢，怎么啦" });
  assert.equal(parseNudgeResponse("在呢\n怎么啦"), undefined);
});

test("回的那句按宽度限长：中文二十个字，英文、韩文的短句也放得下", () => {
  assert.deepEqual(parseNudgeResponse("在".repeat(20)), { kind: "line", text: "在".repeat(20) });
  assert.equal(parseNudgeResponse("在".repeat(21)), undefined);
  for (const text of ["I'm here. What's going on?", "¿Qué pasó? Aquí estoy", "왜, 무슨 일 있어?", "なに？ここにいるよ"]) {
    assert.deepEqual(parseNudgeResponse(text), { kind: "line", text }, text);
  }
  assert.equal(parseNudgeResponse("Hey, I was just thinking about you and our plans for the weekend"), undefined);
});

test("他说的不是简体中文，提示词补一句用他的语言回，记号照旧", () => {
  assert.ok(!nudgePrompt("zh-Hans").includes("要回一句话就用"));
  assert.match(nudgePrompt("en"), /要回一句话就用英语写.*照旧回 - 和 拍/);
  assert.match(nudgePrompt("zh-Hant"), /用繁体中文（台湾用词）写/);
  assert.match(nudgePrompt("other"), /用他说话用的那种语言写/);
});
