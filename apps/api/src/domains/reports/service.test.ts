import assert from "node:assert/strict";
import { test } from "node:test";
import { reportJob, reportVersion } from "./card-report.ts";
import type { Card } from "../shelf/shelf.ts";
import { fakeContext } from "../kernel/testing.ts";
import { ReportsService } from "./service.ts";

const NOW = new Date("2026-10-26T06:00:00Z");

function setup(options: { overSoftCap?: boolean; shelf?: Card[] } = {}) {
  const fake = fakeContext({ now: NOW, ...(options.overSoftCap ? { overSoftCap: true } : {}) });
  const reports = new ReportsService(fake.context, {
    shelfCards: () => options.shelf ?? [],
    threadText: () => ({ notes: "" }),
    language: () => "简体中文",
    openChance: () => () => 0.5,
    region: () => undefined,
  });
  return { reports, fake };
}

// 外面发生的事（know）：点开有报告。
const news: Card = { type: "card", key: "news-1", title: "苹果发布会定在下周二", detail: "据彭博社", shelf: "now" } as unknown as Card;
// 到点要做的事（do）：点开不写报告。
const todo: Card = { type: "card", key: "todo-1", title: "九点交周报", shelf: "now", event: { title: "交周报", start: "2026-10-27T01:00:00.000Z", end: "2026-10-27T01:30:00.000Z", allDay: false, timezone: "Asia/Shanghai", added: false } } as unknown as Card;

test("点开一张写好了的卡：直接把写好的那篇推出去，不再写", () => {
  const { reports, fake } = setup({ shelf: [news] });
  assert.equal(reportJob(news, "Asia/Shanghai"), "know");
  reports.store.put("news-1", reportVersion(news), { markdown: "已经写好的", sources: [], at: NOW.toISOString() });
  reports.read("news-1");
  assert.deepEqual(fake.record.broadcasts, [{ type: "card_report", key: "news-1", markdown: "已经写好的", sources: [], done: true }]);
  assert.equal(reports.isWriting("news-1"), false);
});

test("没有这张卡不出声；点开不写报告的卡回一个空的，让 App 退回内容块", () => {
  const { reports, fake } = setup({ shelf: [todo] });
  reports.read("nope");
  assert.deepEqual(fake.record.broadcasts, []);
  assert.equal(reportJob(todo, "Asia/Shanghai"), undefined);
  reports.read("todo-1");
  assert.equal(fake.record.broadcasts.length, 1);
  const sent = fake.record.broadcasts[0] as unknown as Record<string, unknown>;
  assert.deepEqual({ ...sent, error: "…" }, { type: "card_report", key: "todo-1", markdown: "", sources: [], done: true, error: "…" });
});

test("提前写几篇：收费没开全写；订阅、免检全写，试用一篇，别的不写", () => {
  const { reports, fake } = setup();
  assert.equal(reports.allowance(), Number.POSITIVE_INFINITY);
  const billing = (tier?: string) => {
    fake.context.budget.billing = () => ({ enforced: true, ...(tier ? { tier } : {}) });
    return reports.allowance();
  };
  assert.deepEqual([billing("plus"), billing("exempt"), billing("trial"), billing(undefined)], [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 1, 0]);
});

test("管理口验收：列今天页上有报告的卡和写没写好；写好的直接回全文，不推给 App；点开不写的回原因", async () => {
  const { reports, fake } = setup({ shelf: [news, todo] });
  assert.deepEqual(reports.adminList(), [{ key: "news-1", title: "苹果发布会定在下周二", job: "know", saved: false }]);
  reports.store.put("news-1", reportVersion(news), { markdown: "已经写好的", sources: [], at: NOW.toISOString() });
  assert.equal(reports.adminList()[0]!.saved, true);
  const got = await reports.adminReport("news-1", false);
  assert.equal(got.report?.markdown, "已经写好的");
  assert.deepEqual(fake.record.broadcasts, []);
  assert.equal((await reports.adminReport("todo-1", false)).error, "这张卡点开不写报告");
  assert.equal((await reports.adminReport("nope", false)).error, "没有这张卡");
});
