import assert from "node:assert/strict";
import { test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import { USD_TO_CNY } from "@sofy/memory";
import { costOf, SEARCH_COST_USD, TraceStore, traceWithoutText, TRACE_MIGRATIONS } from "./trace.ts";

const usage = { model: "deepseek:deepseek-flash", prompt: 10_000, cached: 8_000, completion: 500, reasoning: 100, ms: 1200 };

test("按命中缓存、没命中和输出分别算钱", () => {
  // 官网高峰价（人民币每百万）：没命中 2、命中 0.04、输出 8。
  assert.equal(Number((costOf(usage) * USD_TO_CNY).toFixed(8)), Number(((2000 * 2 + 8000 * 0.04 + 500 * 8) / 1e6).toFixed(8)));
});

test("DeepSeek 空闲时段半价：北京工作日 9–12、14–18 以外，周末全天", () => {
  const peak = costOf(usage, new Date("2026-10-30T02:00:00Z")); // 周五北京 10:00
  assert.equal(costOf(usage), peak);
  assert.equal(costOf(usage, new Date("2026-10-30T00:16:00Z")), peak / 2); // 周五北京 08:16
  assert.equal(costOf(usage, new Date("2026-10-30T04:30:00Z")), peak / 2); // 午休 12:30
  assert.equal(costOf(usage, new Date("2026-10-30T07:00:00Z")), peak); // 15:00
  assert.equal(costOf(usage, new Date("2026-10-30T10:00:00Z")), peak / 2); // 18:00 起空闲
  assert.equal(costOf(usage, new Date("2026-10-31T02:00:00Z")), peak / 2); // 周六
});

test("一轮回话记下来，汇总里有首字时间和缓存命中率", () => {
  const traces = new TraceStore(migratedSql(TRACE_MIGRATIONS));
  const now = new Date("2026-10-25T10:00:00Z");
  traces.reply({ contextMs: 80, firstTextMs: 900, totalMs: 2100, rounds: [{ ...usage, tools: [] }], tools: [], scenarios: [], toolCount: 22, trigger: "user", outcome: "spoke" }, now);
  traces.call("card", { ...usage, ms: 9000 }, now);
  const summary = traces.summary(7, now);
  assert.equal(summary.reply?.count, 1);
  assert.equal(summary.reply?.firstTextP50, 900);
  assert.equal(summary.reply?.cacheHit, 0.8);
  assert.equal(summary.card?.p50Ms, 9000);
  assert.ok(traces.spentToday(now) > 0);
});

test("一件事调好几次模型：每次马上记账，trace 做完合成一条，钱是各次按自己的时段算的和", () => {
  const entries: { kind: string; cny: number; calls: number }[] = [];
  const traces = new TraceStore(migratedSql(TRACE_MIGRATIONS), { user: "u", record: (batch) => entries.push(...batch) });
  const peak = new Date("2026-10-30T02:00:10Z"); // 周五北京 10:00，高峰
  const offPeak = new Date("2026-10-30T04:30:10Z"); // 午休，半价
  traces.charge("edition", usage, peak);
  traces.charge("edition", usage, offPeak);
  assert.equal(entries.length, 2);
  assert.ok(entries.every((entry) => entry.kind === "edition" && entry.calls === 1));
  assert.equal(traces.recent(10, "edition").length, 0);
  traces.job("edition", [{ usage, at: peak }, { usage: { ...usage, reasoning: 300 }, at: offPeak }], new Date("2026-10-30T04:30:12Z"));
  const rows = traces.recent(10, "edition");
  assert.equal(rows.length, 1);
  const expected = costOf(usage, new Date(peak.getTime() - usage.ms)) + costOf(usage, new Date(offPeak.getTime() - usage.ms));
  assert.equal(Number(rows[0]!.cost.toFixed(10)), Number(expected.toFixed(10)));
  assert.deepEqual(rows[0]!.data, { model: usage.model, calls: 2, prompt: 20_000, cached: 16_000, completion: 1_000, reasoning: 400, ms: 9_003_200 });
  // 没调过模型（候选是空的、还没挑就出错）不记。
  traces.job("prewrite", []);
  assert.equal(traces.recent(10, "prewrite").length, 0);
});

test("主动开口以后他一天内说话算回应，过了一天没回不算", () => {
  const traces = new TraceStore(migratedSql(TRACE_MIGRATIONS));
  const t0 = new Date("2026-10-20T01:00:00Z");
  traces.outreach("checkin", false, t0);
  traces.replied(new Date(t0.getTime() + 30 * 60_000));
  const t1 = new Date("2026-10-21T01:00:00Z");
  traces.outreach("intent", true, t1);
  traces.replied(new Date(t1.getTime() + 30 * 3_600_000));
  const summary = traces.outreachSummary(30, new Date("2026-10-25T00:00:00Z"));
  assert.deepEqual(summary.checkin, { count: 1, replied: 1, rate: 1, medianMinutes: 30 });
  assert.equal(summary.intent?.replied, 0);
});

test("后台查资料按次记钱，算进今天的花费，按天数次数", () => {
  const traces = new TraceStore(migratedSql(TRACE_MIGRATIONS));
  const now = new Date("2026-10-26T10:00:00Z");
  traces.web({ path: "search", query: "RED 世界赛 10月27日", results: 3, ms: 300 }, "agenda", now);
  traces.web({ path: "fetch", query: "https://example.com/a", results: null, ms: 5000 }, "card", now);
  traces.web({ path: "search", query: "昨天的", results: 1, ms: 300 }, "agenda", new Date("2026-10-25T10:00:00Z"));
  assert.equal(traces.countToday("search", now), 2);
  // 后台盯事每天的次数只数它自己的：排卡、找视频查得再多也不挤掉它。
  assert.equal(traces.countSearches("agenda", now), 1);
  assert.equal(Number(traces.spentToday(now).toFixed(6)), Number((2 * SEARCH_COST_USD).toFixed(6)));
});

test("给正式版用户的仪表去掉带字的字段：主动开口的理由、后台搜的词换成几个字，数照旧", () => {
  const traces = new TraceStore(migratedSql(TRACE_MIGRATIONS));
  const now = new Date("2026-11-05T10:00:00Z");
  traces.reply({ contextMs: 80, firstTextMs: 900, totalMs: 2100, rounds: [{ ...usage, tools: ["search_web"] }], tools: [{ name: "search_web", ms: 300, ok: true }], scenarios: ["chat"], toolCount: 22, trigger: "initiative", outcome: "spoke", initiative: "他说过周五要面试，问问准备得怎样" }, now);
  traces.web({ path: "search", query: "北京 周五 面试 着装", results: 3, ms: 400 }, "agenda", now);
  traces.call("card", usage, now);
  const [card, search, reply] = traces.recent(3).map(traceWithoutText);
  assert.deepEqual(search?.data, { results: 3, path: "search", source: "agenda", queryChars: 11 });
  const replyData = reply?.data as Record<string, unknown>;
  assert.equal(replyData.initiative, undefined);
  assert.equal(replyData.initiativeChars, 16);
  assert.equal(replyData.firstTextMs, 900);
  assert.deepEqual(replyData.tools, [{ name: "search_web", ms: 300, ok: true }]);
  assert.deepEqual(card?.data, traces.recent(1)[0]?.data);
  assert.ok(!JSON.stringify([card, search, reply]).includes("面试"));
});
