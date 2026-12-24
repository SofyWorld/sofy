import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryOf, chinaDay, DEFAULT_LIMITS, entryFromUsage, parseEvalSpend, SPEND_MIGRATIONS, SpendBook, type SpendEntry } from "./spend-book.ts";
import { TraceStore, TRACE_MIGRATIONS } from "../ops/trace.ts";
import { migratedSql } from "@sofy/sql/testing";

const usage = { model: "deepseek:deepseek-flash", prompt: 10_000, cached: 8_000, completion: 500, reasoning: 0, ms: 1000 };

test("回话按谁先开口分大类，其余按种类", () => {
  assert.equal(categoryOf("reply", "user"), "live");
  assert.equal(categoryOf("reply", "initiative"), "proactive");
  assert.equal(categoryOf("reply", "homecoming"), "proactive");
  assert.equal(categoryOf("plan"), "proactive");
  // 后台做的事扣 Sofy 主动的钱：编一期（挑和每张卡的写都记在 edition 上）、提前写报告。他点开时现写的报告不算他发起的用量。
  assert.equal(categoryOf("edition"), "proactive");
  assert.equal(categoryOf("prewrite"), "proactive");
  assert.notEqual(categoryOf("report"), "live");
  assert.equal(categoryOf("search"), "search");
  assert.equal(categoryOf("memory"), "memory");
  assert.equal(categoryOf("eval"), "eval");
});

test("只记 DeepSeek，Claude 不扣这个余额", () => {
  assert.equal(entryFromUsage("card", "u", { ...usage, model: "anthropic:claude-opus-5-5" }), null);
  assert.ok((entryFromUsage("card", "u", usage)?.cny ?? 0) > 0);
});

test("北京时间的一天", () => {
  assert.equal(chinaDay("2026-10-25T16:30:00Z"), "2026-10-26");
  assert.equal(chinaDay("2026-10-25T15:59:00Z"), "2026-10-25");
});

test("同一小时同一种合成一行，汇总按天、按人、按种类", () => {
  const book = new SpendBook(migratedSql(SPEND_MIGRATIONS));
  const now = new Date("2026-10-26T04:20:00Z");
  const entry = entryFromUsage("plan", "user-a", usage)!;
  book.record([entry, entry], now);
  book.record([entryFromUsage("reply", "user-b", usage, "user")!], now);
  const report = book.report(7, DEFAULT_LIMITS, now);
  const plan = report.byKind.find((row) => row.kind === "plan");
  assert.equal(plan?.calls, 2);
  assert.equal(report.days.length, 7);
  assert.equal(report.days.at(-1)?.day, "2026-10-26");
  assert.ok(Math.abs(report.today.recorded - entry.cny * 3) < 1e-9);
  assert.ok((report.today.byCategory.proactive ?? 0) > (report.today.byCategory.live ?? 0));
  assert.equal(report.byUser[0]?.user, "user-a");
  assert.equal(report.hours.length, 48);
});

test("余额掉的按天算，充值不算；没记上的、余额低、花太多各提醒一次", () => {
  const book = new SpendBook(migratedSql(SPEND_MIGRATIONS));
  const day = (hour: number) => new Date(`2026-10-26T${String(hour).padStart(2, "0")}:00:00+08:00`);
  book.recordBalance(50, true, day(1));
  book.recordBalance(40, true, day(2));
  book.recordBalance(100, true, day(3)); // 充值
  book.recordBalance(15, true, day(4));
  const recorded: SpendEntry = { kind: "reply", category: "live", user: "u", model: "deepseek:deepseek-flash", calls: 1, prompt: 0, cached: 0, completion: 0, cny: 2 };
  book.record([recorded], day(4));
  const report = book.report(1, DEFAULT_LIMITS, day(4));
  assert.equal(report.today.balanceDrop, 95);
  const fired = book.checkAlerts(DEFAULT_LIMITS, day(4));
  assert.equal(fired.length, 3);
  assert.ok(fired.some((message) => message.includes("余额只剩")));
  assert.ok(fired.some((message) => message.includes("不知道花在哪")));
  assert.equal(book.checkAlerts(DEFAULT_LIMITS, day(5)).length, 0, "同一天不再提醒");
});

test("一小时突然花很多提醒", () => {
  const book = new SpendBook(migratedSql(SPEND_MIGRATIONS));
  const now = new Date("2026-10-26T10:30:00Z");
  book.record([{ kind: "plan", category: "proactive", user: "u", model: "deepseek:deepseek-flash", calls: 300, prompt: 0, cached: 0, completion: 0, cny: 5 }], now);
  const fired = book.checkAlerts(DEFAULT_LIMITS, now);
  assert.ok(fired.some((message) => message.includes("最近一小时")));
});

test("评测报上来的总账要齐全", () => {
  assert.equal(parseEvalSpend({ label: "x", calls: 1, prompt: 1, cached: 0, completion: 1 }), null);
  const entry = parseEvalSpend({ label: "proactive eval", model: "deepseek:deepseek-flash", calls: 12, prompt: 100, cached: 50, completion: 10, cny: 0.39 });
  assert.equal(entry?.category, "eval");
  assert.equal(entry?.user, "proactive eval");
});

test("TraceStore 每次调用也记进账本，回话的每一次调用都算", () => {
  const sent: SpendEntry[] = [];
  const traces = new TraceStore(migratedSql(TRACE_MIGRATIONS), { user: "user-a", record: (entries) => sent.push(...entries) });
  traces.call("card", usage);
  traces.web({ path: "search", query: "q", results: 3, ms: 100 }, "chat");
  traces.reply({ contextMs: 1, totalMs: 2, rounds: [{ ...usage, tools: [] }, { ...usage, tools: [] }], tools: [], scenarios: [], toolCount: 0, trigger: "initiative", outcome: "spoke" });
  assert.deepEqual(sent.map((entry) => `${entry.kind}:${entry.category}:${entry.user}`), ["card:live:user-a", "search:search:user-a", "reply:proactive:user-a", "reply:proactive:user-a"]);
});

test("按账号的表有今天和近 7 天，评测单列，排卡单独一类", () => {
  const book = new SpendBook(migratedSql(SPEND_MIGRATIONS));
  const now = new Date("2026-10-26T04:00:00Z");
  const fiveDaysAgo = new Date(now.getTime() - 5 * 86_400_000);
  book.record([entryFromUsage("card", "user-a", usage)!], now);
  book.record([entryFromUsage("plan", "user-a", usage)!], fiveDaysAgo);
  book.record([parseEvalSpend({ label: "closer eval", calls: 3, prompt: 1, cached: 0, completion: 1, cny: 0.5 })!], now);
  const report = book.report(1, DEFAULT_LIMITS, now);
  assert.deepEqual(report.byUser.map((row) => row.user), ["user-a"]);
  const userA = report.byUser[0]!;
  assert.ok(userA.week > userA.today && userA.today === userA.cny);
  assert.ok((userA.byCategory.card ?? 0) > 0 && userA.byCategory.live === undefined);
  assert.equal(report.evals[0]?.label, "closer eval");
  assert.equal(report.evals[0]?.today, 0.5);
  const detail = book.userDetail("user-a", 7, now);
  assert.equal(detail.days.length, 7);
  assert.equal(detail.calls, 2);
  assert.deepEqual(detail.byKind.map((row) => row.category).sort(), ["card", "proactive"]);
});

test("最贵的几次不带对话内容", () => {
  // 定在工作日北京时间上午的高峰：回话的价按发请求的时刻算，空闲时段减半，会比一次搜索便宜，排序跟着跑的钟点变。
  const peak = new Date("2026-11-03T02:00:00Z");
  const traces = new TraceStore(migratedSql(TRACE_MIGRATIONS));
  traces.web({ path: "search", query: "他的私事", results: 3, ms: 100 }, "agenda", peak);
  traces.reply({ contextMs: 1, totalMs: 2, rounds: [{ ...usage, tools: ["web_search"] }], tools: [{ name: "web_search", ms: 1, ok: true }], scenarios: [], toolCount: 0, trigger: "initiative", outcome: "spoke", initiative: "checkin" }, peak);
  const costly = traces.costly(7, 5, peak);
  assert.equal(costly[0]?.kind, "reply");
  assert.deepEqual(costly[0]?.detail.tools, ["web_search"]);
  assert.ok(!JSON.stringify(costly).includes("他的私事"));
});

test("全站今天花了多少：按北京时间的一天，不算评测、不算昨天", () => {
  const book = new SpendBook(migratedSql(SPEND_MIGRATIONS));
  const entry = entryFromUsage("plan", "user-a", usage)!;
  book.record([entry], new Date("2026-10-27T15:30:00Z"));
  book.record([entry, { ...entry, kind: "eval", category: "eval" }], new Date("2026-10-27T16:30:00Z"));
  assert.ok(Math.abs(book.spentToday(new Date("2026-10-28T02:00:00Z")) - entry.cny) < 1e-9);
});

test("从某个整点起记上账的调用次数：评测和按次计价的搜索不算", () => {
  const book = new SpendBook(migratedSql(SPEND_MIGRATIONS));
  const at = new Date("2026-11-05T10:20:00Z");
  const entry = (over: Partial<SpendEntry>): SpendEntry => ({ kind: "reply", category: "live", user: "u", model: "deepseek:deepseek-flash", calls: 1, prompt: 10, cached: 0, completion: 5, cny: 0.01, ...over });
  book.record([entry({}), entry({ calls: 2, kind: "plan", category: "proactive" }), entry({ kind: "eval", category: "eval", calls: 9 }), entry({ kind: "search", category: "search", model: "deepseek:search" })], at);
  book.record([entry({ calls: 4 })], new Date("2026-11-05T08:10:00Z"));
  assert.equal(book.callsSince(new Date("2026-11-05T10:59:00Z")), 3);
  assert.equal(book.callsSince(new Date("2026-11-05T08:00:00Z")), 7);
});

test("免费用户一天一共花了多少、今天余额掉了多少、花得最多的号", () => {
  const book = new SpendBook(migratedSql(SPEND_MIGRATIONS));
  const now = new Date("2026-11-09T04:00:00Z");
  book.recordFree(0.2, now);
  book.recordFree(0.3, now);
  book.recordFree(0, now);
  assert.equal(Math.round(book.freeSpentToday(now) * 100) / 100, 0.5);
  assert.equal(book.freeSpentToday(new Date("2026-11-10T04:00:00Z")), 0, "换天清零");
  book.recordBalance(10, true, new Date("2026-11-08T15:00:00Z"));
  book.recordBalance(9, true, new Date("2026-11-09T01:00:00Z"));
  book.recordBalance(20, true, new Date("2026-11-09T02:00:00Z"));
  book.recordBalance(18.5, true, new Date("2026-11-09T03:00:00Z"));
  assert.equal(book.balanceDropToday(now), 2.5, "充值不算");
  assert.deepEqual(book.latestBalance(), { cny: 18.5, available: true });
  book.record([{ kind: "reply", category: "live", user: "a", model: "deepseek:deepseek-flash", calls: 1, prompt: 1, cached: 0, completion: 1, cny: 0.4 }, { kind: "object", category: "live", user: "shared", model: "deepseek:deepseek-flash", calls: 1, prompt: 1, cached: 0, completion: 1, cny: 5 }], now);
  assert.deepEqual(book.topUserToday(now), { user: "a", cny: 0.4 });
});
