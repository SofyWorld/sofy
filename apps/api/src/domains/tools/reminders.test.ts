import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { DeviceResult, Turn } from "./kit.ts";
import type { ToolHost } from "./index.ts";

// 工具模块之间的导入不带 .ts（Wrangler 打包认），Node 里补上再找（和 index.test.ts 一样）。
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && !context.parentURL?.includes("/node_modules/")) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});

const { t } = await import("../../platform/messages.ts");
const { addEventTool } = await import("./calendar.ts");
const { setReminderTool } = await import("./reminders.ts");

const NOW = new Date("2026-10-28T08:00:00Z");

function fakeHost(device: DeviceResult, canPush: boolean) {
  const later: unknown[] = [];
  const cards: { actions?: unknown[]; key?: string }[] = [];
  const host = {
    timezone: "Asia/Shanghai",
    noteLocale: "zh-Hans",
    textLang: "zh-Hans",
    msg: (id: Parameters<typeof t>[1], values?: Parameters<typeof t>[2]) => t("zh-Hans", id, values),
    note() {},
    putCard: (card: { actions?: unknown[]; key?: string }) => {
      cards.push(card);
      return false;
    },
    // 放上去的卡就摆在主控台上（日程卡等补写时按它找回 key）。
    shelfCards: () => cards,
    scheduleAt: async () => "r1",
    cancelScheduled: async () => true,
    upcomingReminders: async () => [],
    goals: { active: () => [] },
    callDevice: async () => device,
    calendarLater: (change: unknown) => later.push(change),
    canPush: () => canPush,
  } as unknown as ToolHost;
  return { host, later, cards };
}

const turn = (): Turn => ({ acted: false, offeredChoices: false, invited: false, userSeq: 1 });

test("提醒：没有能收推送的设备时照实说要他自己打开 Sofy，不说推送照常", async () => {
  const { host } = fakeHost({ ok: false, error: "no_device" }, false);
  const result = await setReminderTool.invoke({ text: "给妈打电话", at: "2026-10-28T20:00" }, { host, turn: turn(), now: NOW });
  assert.match(result, /没有能收推送的设备/);
  assert.doesNotMatch(result, /推送照常/);
  assert.match(result, /以后也不会自动补/);
});

test("提醒：能推送的照旧说推送照常", async () => {
  const { host } = fakeHost({ ok: false, error: "on_computer" }, true);
  const result = await setReminderTool.invoke({ text: "取快递", at: "2026-10-28T20:00" }, { host, turn: turn(), now: NOW });
  assert.match(result, /推送照常/);
});

test("日程：他没有能写日历的设备就不记下等补写，卡上留「放进日历」按钮", async () => {
  const { host, later, cards } = fakeHost({ ok: false, error: "no_device" }, true);
  const result = await addEventTool.invoke({ title: "牙医", start: "2026-10-29T10:00" }, { host, turn: turn(), now: NOW });
  assert.deepEqual(later, [], "不等一台不会来的手机");
  assert.match(result, /写不进日历/);
  assert.doesNotMatch(result, /一打开就会自动补上/);
  assert.equal(cards[0]?.actions?.length, 1);
});

test("日程：有手机只是没连着的，照旧记下等手机连上补写", async () => {
  const { host, later } = fakeHost({ ok: false, error: "on_computer" }, true);
  const result = await addEventTool.invoke({ title: "牙医", start: "2026-10-29T10:00" }, { host, turn: turn(), now: NOW });
  assert.equal(later.length, 1);
  assert.match(result, /一打开就会自动补上/);
});
