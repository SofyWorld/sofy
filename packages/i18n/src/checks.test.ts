import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDraft, hasErrors, tidy, type Draft } from "./checks.ts";
import { loadGlossary } from "./glossary.ts";
import type { TargetLang } from "./languages.ts";
import { neutralize } from "./placeholders.ts";

const terms = loadGlossary();

function errors(lang: TargetLang, source: string, draft: Draft, extra: { maxLength?: number } = {}) {
  const neutral = neutralize(source, "apple");
  return checkDraft({ lang, source: neutral, draft, terms, ...extra })
    .filter((issue) => issue.level === "error")
    .map((issue) => issue.message);
}

test("好的译文没有错误", () => {
  assert.deepEqual(errors("en", "跟 Sofy 说", { text: "Tell Sofy" }), []);
  assert.deepEqual(errors("ja", "跟 Sofy 说", { text: "Sofyに話す" }), []);
  assert.deepEqual(errors("ko", "跟 Sofy 说", { text: "Sofy에게 말하기" }), []);
  assert.deepEqual(errors("zh-Hant", "跟 Sofy 说", { text: "跟 Sofy 說" }), []);
});

test("占位符少了、多了都拦", () => {
  assert.match(errors("en", "还有 %lld 天", { text: "Days left" }).join(), /少了占位符 \{1\}/);
  assert.match(errors("en", "还有 %lld 天", { text: "{1} days {2}" }).join(), /多了原文没有的占位符 \{2\}/);
});

test("单复数：one 那句可以不写数量，other 必须写", () => {
  const neutral = neutralize("还有 %lld 天", "apple");
  const ok = checkDraft({ lang: "en", source: neutral, draft: { one: "One day left", other: "{1} days left" }, terms, pluralToken: "{1}" });
  assert.equal(hasErrors(ok), false);
  const bad = checkDraft({ lang: "en", source: neutral, draft: { one: "{1} day left", other: "Days left" }, terms, pluralToken: "{1}" });
  assert.equal(hasErrors(bad), true);
});

test("翻成了别的文字、没翻、混了中文标点都拦", () => {
  assert.match(errors("en", "收起", { text: "收起" }).join(), /中日韩文字/);
  assert.match(errors("ko", "收起", { text: "折りたたむ" }).join(), /不像韩文/);
  assert.match(errors("ja", "收起", { text: "접기" }).join(), /不像日文/);
  assert.match(errors("es", "好的，明天见", { text: "Vale，hasta mañana" }).join(), /全角标点/);
  assert.match(errors("ja", "好的，明天见", { text: "わかった，また明日" }).join(), /中文的逗号/);
});

test("日文和原文共用一两个汉字（单位、量词）不算没翻，整句照抄还是拦", () => {
  assert.deepEqual(errors("ja", "分", { text: "分" }), []);
  assert.match(errors("ja", "明天下午见面", { text: "明天下午见面" }).join(), /没翻/);
});

test("术语表里 check 为 true 的词必须用给定译法", () => {
  assert.match(errors("en", "不够用可以买加量包", { text: "Need more? Buy a top-up" }).join(), /usage pack/);
  assert.deepEqual(errors("en", "不够用可以买加量包", { text: "Need more? Buy a usage pack" }), []);
  assert.match(errors("ja", "Sofy 主动做的不扣用量", { text: "ソフィーが自分からやった分はカウントしません" }).join(), /Sofy/);
});

test("不许用的词和多出来的表情都拦", () => {
  assert.match(errors("en", "订阅以后接着用", { text: "Unlock everything with a subscription" }).join(), /不许用的词/);
  assert.match(errors("en", "订阅以后接着用", { text: "Subscribe to keep going 🚀" }).join(), /表情/);
});

test("超过 maxLength 是错误，比原文长很多只是提醒", () => {
  assert.match(errors("en", "长期", { text: "Long-Term Goals" }, { maxLength: 8 }).join(), /超过 8 个字符/);
  const neutral = neutralize("好", "apple");
  const issues = checkDraft({ lang: "en", source: neutral, draft: { text: "Sounds good, I will take care of that for you right away" }, terms });
  assert.equal(hasErrors(issues), false);
  assert.ok(issues.some((issue) => issue.level === "warn"));
});

test("排版整理：直引号换弯引号、... 换成 …、首尾空白跟原文", () => {
  assert.equal(tidy(`Don't say "maybe"...`, "en", "别说也许"), "Don’t say “maybe”…");
  assert.equal(tidy("  Hola ", "es", "你好"), "Hola");
  assert.equal(tidy("Hola", "es", " 你好\n"), " Hola\n");
  assert.equal(tidy("そうだね...", "ja", "是啊"), "そうだね…");
  assert.equal(tidy(", ", "en", "，"), ", ", "分隔符后面的空格是标点的一部分");
  assert.equal(tidy("Hola, ", "es", "你好，"), "Hola, ");
  assert.equal(tidy("Done. ", "en", "好了。"), "Done.");
});
