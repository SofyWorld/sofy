import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { formatMessage } from "./format.ts";
import { applyMessage, icuText, loadMessages, messageStatus, saveMessages } from "./messages.ts";

function fixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "sofy-messages-"));
  writeFileSync(
    join(dir, "zh-Hans.json"),
    JSON.stringify({
      "paywall.title": "试用额度用完了，订阅以后接着用",
      "goal.daysLeft": { text: "还有 {count} 天", context: "目标卡上，离截止还有几天" },
    }),
  );
  return dir;
}

test("翻好的写进 <语言>.json，状态记原文的哈希；原文一改就算缺", () => {
  const dir = fixture();
  const catalog = loadMessages(dir);
  assert.equal(messageStatus(catalog, "paywall.title", "en"), "missing");
  applyMessage(catalog, "paywall.title", "en", "You're out of trial credit. Subscribe to keep going.", true);
  applyMessage(catalog, "goal.daysLeft", "en", icuText({ one: "{count} day left", other: "{count} days left" }, "{count}"), true);
  saveMessages(catalog);
  const en = JSON.parse(readFileSync(join(dir, "en.json"), "utf8")) as Record<string, string>;
  assert.deepEqual(Object.keys(en), ["paywall.title", "goal.daysLeft"]);
  assert.equal(en["goal.daysLeft"], "{count, plural, one {{count} day left} other {{count} days left}}");

  const again = loadMessages(dir);
  assert.equal(messageStatus(again, "paywall.title", "en"), "translated");
  again.source["paywall.title"] = { text: "试用额度用完了" };
  assert.equal(messageStatus(again, "paywall.title", "en"), "missing");
});

test("格式化：{name} 和单复数，# 是那个数", () => {
  assert.equal(formatMessage("Next one {when}.", { when: "tomorrow 9:00" }, "en"), "Next one tomorrow 9:00.");
  const days = "{count, plural, one {{count} day left} other {{count} days left}}";
  assert.equal(formatMessage(days, { count: 1 }, "en"), "1 day left");
  assert.equal(formatMessage(days, { count: 3 }, "en"), "3 days left");
  assert.equal(formatMessage("{count, plural, =0 {Nothing left} other {# left}}", { count: 0 }, "en"), "Nothing left");
  assert.equal(formatMessage("{count, plural, other {# left}}", { count: 1200 }, "en"), "1,200 left");
  assert.equal(formatMessage("还有 {count} 天", { count: 2 }, "zh-Hans"), "还有 2 天");
});

test("取字：没翻的先用英文，英文也没有用中文原文", async () => {
  const { messageTable } = await import("./format.ts");
  const t = messageTable(
    { "goal.daysLeft": { text: "还有 {count} 天" }, "error.photo": "这张没看明白" },
    { en: { "goal.daysLeft": "{count, plural, one {{count} day left} other {{count} days left}}" }, ja: { "goal.daysLeft": "あと{count}日" }, ko: {}, es: {}, "zh-Hant": {} },
  );
  assert.equal(t("zh-Hans", "goal.daysLeft", { count: 3 }), "还有 3 天");
  assert.equal(t("ja", "goal.daysLeft", { count: 3 }), "あと3日");
  assert.equal(t("en", "goal.daysLeft", { count: 1 }), "1 day left");
  assert.equal(t("es", "goal.daysLeft", { count: 1 }), "1 day left");
  assert.equal(t("ko", "error.photo"), "这张没看明白");
});
