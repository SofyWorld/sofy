import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import { AttentionStore, describeCardAttention, describeWidget, ATTENTION_MIGRATIONS } from "./attention.ts";

const now = new Date("2026-10-26T12:00:00Z");

test("小组件上挂了很久没点、点进来聊了，写在卡后面；都看过了另说一句", () => {
  const store = new AttentionStore(migratedSql(ATTENTION_MIGRATIONS));
  store.save({
    type: "card_attention",
    widget: true,
    cards: [
      { key: "bedtime", title: "今晚收屏幕躺下", shownMinutes: 310, taps: 0, leading: true },
      { key: "replay", title: "T1 今天有两场回放", shownMinutes: 45, taps: 1, after: "chatted", leading: false },
      { key: "glance", title: "扫过一眼", shownMinutes: 5, taps: 0, leading: false },
      { key: "flipped", title: "翻过去的", shownMinutes: 2, taps: 0, flips: 1, leading: false },
    ],
  }, now);
  const report = store.latest(now);
  assert.equal(describeCardAttention(report, "bedtime"), "，小组件上挂了 5 小时 10 分（现在还在最前面），他没点");
  assert.equal(describeCardAttention(report, "replay"), "，小组件上挂了 45 分钟，他点进来接着跟你聊了");
  assert.equal(describeCardAttention(report, "glance"), "");
  assert.equal(describeCardAttention(report, "missing"), "");
  assert.equal(describeCardAttention(report, "flipped"), "，他没点，翻过去了");
  assert.ok(describeWidget(report, ["bedtime", "replay"]).endsWith("「今天」的卡他在小组件上都看过了。"));
  assert.ok(!describeWidget(report, ["bedtime", "glance"]).includes("都看过了"));
});

test("没放小组件、记录太旧，什么都不写", () => {
  const store = new AttentionStore(migratedSql(ATTENTION_MIGRATIONS));
  store.save({ type: "card_attention", widget: false, cards: [{ key: "bedtime", title: "x", shownMinutes: 300, taps: 0, leading: true }] }, now);
  assert.equal(describeWidget(store.latest(now), ["bedtime"]), "");
  assert.equal(describeCardAttention(store.latest(now), "bedtime"), "");
  store.save({ type: "card_attention", widget: true, cards: [{ key: "bedtime", title: "x", shownMinutes: 300, taps: 0, leading: true }] }, now);
  assert.equal(store.latest(new Date(now.getTime() + 3 * 86_400_000)), undefined);
});
