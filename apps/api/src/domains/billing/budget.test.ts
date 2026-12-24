import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeContext } from "../kernel/testing.ts";
import { BudgetService, exemptByConfig, type BudgetNeighbours } from "./budget.ts";
import type { WalletStatus } from "./wallet-book.ts";

const NOW = new Date("2026-10-26T06:00:00Z");

function wallet(overrides: Partial<WalletStatus> = {}): WalletStatus {
  return { tier: "subscriber", canChat: true, canAct: true, sofyLeft: 5, sofyTodayLeft: 5, periodUsed: 0, ...overrides } as WalletStatus;
}

function budget(neighbours: Partial<BudgetNeighbours> = {}, env: Partial<Env> = {}) {
  const { context, record } = fakeContext({ now: NOW });
  const flags = new Set<string>(["proactive", "edition", "cards", "free_tier"]);
  const charged: ["user" | "sofy", number][] = [];
  const service = new BudgetService({ ...context, env: env as Env }, {
    caps: async () => ({ capped: false, freeCapped: false }),
    walletStatus: async () => wallet(),
    setExempt: async () => wallet({ tier: "exempt" }),
    charge: async (book, cny) => (charged.push([book, cny]), wallet({ sofyLeft: 4 })),
    flagOn: (name) => flags.has(name),
    spentToday: () => 0,
    recentCosts: () => [],
    eveningEditionAhead: () => false,
    ...neighbours,
  });
  return { service, flags, charged, record };
}

test("预算：每人每天的软上限按美元算，线上可以用 DAILY_SOFT_CAP_USD 改", () => {
  let spent = 0.5;
  const { service } = budget({ spentToday: () => spent });
  assert.equal(service.overSoftCap, false);
  spent = 1;
  assert.equal(service.overSoftCap, true);
  const raised = budget({ spentToday: () => 1.5 }, { DAILY_SOFT_CAP_USD: "2" } as Partial<Env>).service;
  assert.equal(raised.overSoftCap, false);
});

test("预算：全站踩了刹车，谁都算到顶；取钱包出错不丢掉手上的", async () => {
  let capped = true;
  let fail = false;
  const { service } = budget({ caps: async () => ({ capped, freeCapped: capped }), walletStatus: async () => (fail ? Promise.reject(new Error("down")) : wallet()) });
  await service.refresh();
  assert.equal(service.globalCapped, true);
  assert.equal(service.overSoftCap, true);
  capped = false;
  fail = true;
  await service.refresh();
  assert.equal(service.globalCapped, false);
  assert.equal(service.wallet?.tier, "subscriber");
  assert.equal(service.unpaid, false);
});

test("预算：开了收费、他自己那本用完了才算用完；没取到钱包算没付钱", async () => {
  const flagged = budget({ walletStatus: async () => wallet({ canChat: false }) });
  assert.equal(flagged.service.unpaid, true);
  await flagged.service.refresh();
  assert.equal(flagged.service.usedUp, false);
  flagged.flags.add("billing");
  assert.equal(flagged.service.usedUp, true);
  assert.equal(flagged.service.overSoftCap, true);
  assert.deepEqual(flagged.service.billing(), { enforced: true, tier: "subscriber" });
});

test("预算：记账时他发起的扣他那本，其余扣 Sofy 那本，扣完换上新的钱包", async () => {
  const { service, charged, record } = budget();
  service.charge([
    { category: "live", cny: 0.2 },
    { category: "live", cny: 0.1 },
    { category: "proactive", cny: 0.05 },
  ] as never);
  await Promise.all(record.background);
  assert.deepEqual(charged.map(([book, cny]) => [book, Number(cny.toFixed(2))]), [["user", 0.3], ["sofy", 0.05]]);
  assert.equal(service.wallet?.sofyLeft, 4);
});

test("预算：熔断关着就不做；收费没开时不按钱包拦", async () => {
  const { service, flags } = budget({ walletStatus: async () => wallet({ sofyLeft: 0 }) });
  flags.delete("edition");
  assert.equal(await service.mayAct("edition", NOW), false);
  assert.equal(await service.mayAct("plan", NOW), true);
  assert.equal(service.sofyLeft, undefined);
  flags.add("billing");
  assert.equal(service.sofyLeft, 0);
  assert.equal(await service.mayAct("plan", NOW), false);
});

test("预算：碰到硬上限谁都不调模型，收费没开也拦；今天的、这个月的分得清", async () => {
  const { service } = budget({ walletStatus: async () => wallet({ held: "day", guardLeft: 0 }) });
  await service.refresh();
  assert.equal(service.held, "day");
  assert.equal(service.usedUp, true, "收费没开也算用完");
  assert.equal(service.blocked("live"), "held:day");
  assert.equal(service.blocked("search"), "held:day");
  assert.equal(await service.mayAct("plan", NOW), false);
});

test("预算：免费用户踩了刹车或者拉了总闸，只停没付钱的；全站踩了刹车，付过钱的只留他自己发起的", async () => {
  const free = budget({ caps: async () => ({ capped: false, freeCapped: true }), walletStatus: async () => wallet({ tier: "trial" }) });
  await free.service.refresh();
  assert.equal(free.service.freeStopped, true);
  assert.equal(free.service.blocked("live"), "free_stopped");
  const paid = budget({ caps: async () => ({ capped: false, freeCapped: true }), walletStatus: async () => wallet({ tier: "plus" }) });
  await paid.service.refresh();
  assert.equal(paid.service.freeStopped, false, "付过钱的不受免费用户的刹车影响");
  assert.equal(paid.service.blocked("live"), undefined);
  const switched = budget({ walletStatus: async () => wallet({ tier: "empty" }) });
  await switched.service.refresh();
  assert.equal(switched.service.freeStopped, false);
  switched.flags.delete("free_tier");
  assert.equal(switched.service.freeStopped, true, "拉了免费用户的总闸");
  const global = budget({ caps: async () => ({ capped: true, freeCapped: true }), walletStatus: async () => wallet({ tier: "plus" }) });
  await global.service.refresh();
  assert.equal(global.service.blocked("live"), undefined, "付过钱的还能聊");
  assert.equal(global.service.blocked("proactive"), "global_capped");
  assert.equal(global.service.blocked("search"), "global_capped");
  assert.equal(await global.service.mayAct("edition", NOW), false);
});

test("预算：正式版用户不看 billing 开关一律收费；收费没开时 Sofy 主动的照硬上限拦", async () => {
  const billed = budget({ walletStatus: async () => wallet({ billed: true, canChat: false }) });
  await billed.service.refresh();
  assert.equal(billed.service.billingEnforced, true);
  assert.equal(billed.service.usedUp, true);
  const testflight = budget({ walletStatus: async () => wallet({ sofyLeft: 0, guardLeft: 0.2 }) });
  await testflight.service.refresh();
  assert.equal(testflight.service.sofyLeft, 0.2);
  const owner = budget({ walletStatus: async () => wallet({ tier: "exempt", sofyLeft: 0.3, sofyTodayLeft: 0.12, guardLeft: 9 }) });
  await owner.service.refresh();
  assert.equal(owner.service.sofyLeft, 0.12, "免检号后台照付费用户的每日封顶");
});

test("预算：配置里写着免检的号，钱包不是免检就设上", async () => {
  assert.equal(exemptByConfig({ EXEMPT_ACCOUNTS: " A-1 ,b-2" }, "a-1"), true);
  assert.equal(exemptByConfig({}, "a-1"), false);
  let set = 0;
  const { context } = fakeContext({ now: NOW });
  const service = new BudgetService({ ...context, env: { EXEMPT_ACCOUNTS: context.userId } as Env }, {
    caps: async () => ({ capped: false, freeCapped: false }),
    walletStatus: async () => wallet({ tier: "empty" }),
    setExempt: async () => (set++, wallet({ tier: "exempt" })),
    charge: async () => wallet(),
    flagOn: () => true,
    spentToday: () => 0,
    recentCosts: () => [],
    eveningEditionAhead: () => false,
  });
  await service.refresh();
  assert.equal(service.wallet?.tier, "exempt");
  assert.equal(set, 1);
});
