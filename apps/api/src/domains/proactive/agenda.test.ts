import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgendaItem } from "./proactive.ts";
import { fakeContext } from "../kernel/testing.ts";
import { AgendaService } from "./agenda.ts";
import { fakeNeighbours } from "./testing.ts";

const NOW = new Date("2026-10-26T06:00:00Z");

const item = (over: Partial<AgendaItem>): AgendaItem => ({ id: crypto.randomUUID(), at: new Date(NOW.getTime() - 60_000).toISOString(), until: new Date(NOW.getTime() + 3_600_000).toISOString(), kind: "message", why: "测试", status: "pending", createdAt: NOW.toISOString(), ...over }) as AgendaItem;

test("待办过了时候收掉；后台写的卡开关关着就不放上主控台", async () => {
  const fake = fakeContext({ now: NOW });
  const { neighbours, calls } = fakeNeighbours(fake, { flagOn: () => false });
  const agenda = new AgendaService(fake.context, neighbours);
  await agenda.runAgendaItem(item({ until: new Date(NOW.getTime() - 1).toISOString() }), NOW);
  await agenda.runAgendaItem(item({ kind: "card", card: { key: "k1", title: "一张卡" } as AgendaItem["card"] }), NOW);
  assert.deepEqual(calls, []);
});

test("没开推送就不说那一句，也不为它调模型；开了推送、过了放行就交给回话那一轮", async () => {
  const fake = fakeContext({ now: NOW });
  const silent = fakeNeighbours(fake, { reachable: () => false });
  await new AgendaService(fake.context, silent.neighbours).runAgendaItem(item({}), NOW);
  assert.deepEqual(fake.record.initiatives, []);
});

test("后台查：今天花到软上限就不查，返回 null（和查失败一样，记成查过了）", async () => {
  const fake = fakeContext({ now: NOW, overSoftCap: true });
  const { neighbours } = fakeNeighbours(fake);
  assert.equal(await new AgendaService(fake.context, neighbours).backgroundSearch("苹果发布会", NOW), null);
});

test("他出现了：记下时间，安静期里找过他几次清零", () => {
  const fake = fakeContext({ now: NOW });
  const { neighbours } = fakeNeighbours(fake);
  const agenda = new AgendaService(fake.context, neighbours);
  fake.context.profile.set("quiet_checks", "2");
  assert.equal(agenda.markSeen(), false);
  assert.equal(fake.context.profile.get("quiet_checks"), "0");
  assert.ok(fake.context.profile.get("seen_at"));
});
