import assert from "node:assert/strict";
import { test } from "node:test";
import { neutralize, pluralToken, restore, samePlaceholders, tokensIn } from "./placeholders.ts";

test("苹果的占位符换成按序号的记号，种类分数字和文字", () => {
  const neutral = neutralize("还剩约 %@的用量，%lld 天后补满", "apple");
  assert.equal(neutral.text, "还剩约 {1}的用量，{2} 天后补满");
  assert.deepEqual(
    neutral.placeholders.map((placeholder) => [placeholder.token, placeholder.kind, placeholder.spec]),
    [
      ["{1}", "text", "@"],
      ["{2}", "number", "lld"],
    ],
  );
  // 苹果的字表顶层只能按唯一的参数分单复数：两个参数就不分。
  assert.equal(pluralToken(neutral), null);
  assert.equal(pluralToken(neutralize("还有 %lld 天", "apple")), "{1}");
});

test("百分比和小数不分单复数", () => {
  assert.equal(pluralToken(neutralize("把握 %lld%%", "apple")), null);
  assert.equal(pluralToken(neutralize("%.1f 公里", "apple")), null);
  assert.equal(pluralToken(neutralize("用了 {count}%", "icu")), null);
});

test("语序没变就写回不带序号的写法，变了就写成 %2$@", () => {
  const neutral = neutralize("%@ 给 %@ 发了消息", "apple");
  assert.equal(restore("{1} sent {2} a message", neutral, "apple"), "%@ sent %@ a message");
  assert.equal(restore("{2}に{1}がメッセージを送った", neutral, "apple"), "%2$@に%1$@がメッセージを送った");
});

test("原文就带序号的照样带序号", () => {
  const neutral = neutralize("%2$@ 和 %1$@", "apple");
  assert.equal(neutral.text, "{2} 和 {1}");
  assert.equal(restore("{2} and {1}", neutral, "apple"), "%2$@ and %1$@");
});

test("%% 是百分号：给模型看单个 %，写回去再变回 %%", () => {
  const neutral = neutralize("试用额度还剩 %lld%%", "apple");
  assert.equal(neutral.text, "试用额度还剩 {1}%");
  assert.equal(restore("{1}% of your trial credit left", neutral, "apple"), "%lld%% of your trial credit left");
});

test("小数、宽度这些写法原样保留", () => {
  const neutral = neutralize("%.1f 公里", "apple");
  assert.equal(neutral.placeholders[0]?.kind, "number");
  assert.equal(restore("{1} km", neutral, "apple"), "%.1f km");
});

test("ICU 的占位符保持原名，count 算数字", () => {
  const neutral = neutralize("接着用了，下一次是{when}。还有 {count} 次", "icu");
  assert.equal(neutral.text, "接着用了，下一次是{when}。还有 {count} 次");
  assert.deepEqual(
    neutral.placeholders.map((placeholder) => [placeholder.token, placeholder.kind]),
    [
      ["{count}", "number"],
      ["{when}", "text"],
    ],
  );
  // 消息里别的占位符可以有，单复数嵌在整句里。
  assert.equal(pluralToken(neutral), "{count}");
  assert.equal(restore("Next one {when}.", neutral, "icu"), "Next one {when}.");
});

test("源文本里写 plural 会被拦下，单复数由流程补", () => {
  assert.throws(() => neutralize("{count, plural, other {# 天}}", "icu"));
});

test("占位符对不对得上：少了、多了、重复都算错", () => {
  const neutral = neutralize("%@ 和 %@", "apple");
  assert.equal(samePlaceholders(neutral, "{1} and {2}").ok, true);
  assert.deepEqual(samePlaceholders(neutral, "{1} and").missing, ["{2}"]);
  assert.deepEqual(samePlaceholders(neutral, "{1} and {2} and {3}").extra, ["{3}"]);
  assert.deepEqual(samePlaceholders(neutral, "{1} and {1} and {2}").extra, ["{1}"]);
  assert.deepEqual(tokensIn("a {1} b {when}"), ["{1}", "{when}"]);
});
