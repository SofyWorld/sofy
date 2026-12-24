import assert from "node:assert/strict";
import { test } from "node:test";
import { charge, GUARD_RULES, isFreeTrial, newWallet, statusOf, usageWindow, WALLET_RULES, type WalletState } from "./wallet-book.ts";

const now = new Date("2026-11-01T04:00:00Z");
const subscribedWallet = (): WalletState => ({
  ...newWallet(),
  trialLeft: 0,
  subscription: { productId: "com.example.sofy.plus.monthly", originalTransactionId: "1", status: "active", periodStart: "2026-10-30T00:00:00Z", periodEnd: "2026-11-30T00:00:00Z", autoRenew: true, environment: "Sandbox" },
});

/** 只看池子的测试：把硬上限的账清掉（硬上限另外测）。 */
const unguarded = (wallet: WalletState): WalletState => ({ ...wallet, guard: undefined });

const close = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message ?? ""} ${actual} ≠ ${expected}`);

test("新号试用 ¥1 一个池子：Sofy 主动的每天最多 ¥0.2，最后 ¥0.4 留给他聊，用完不能聊", () => {
  let wallet = newWallet();
  assert.equal(statusOf(wallet, now).tier, "trial");
  close(statusOf(wallet, now).sofyLeft, WALLET_RULES.trialSofyDailyCny);
  wallet = charge(wallet, "sofy", WALLET_RULES.trialSofyDailyCny, now);
  close(wallet.trialLeft, 0.8, "主动的也从试用里扣");
  assert.equal(statusOf(wallet, now).canAct, false, "今天主动的到顶了");
  assert.equal(statusOf(wallet, now).canChat, true);
  assert.equal(statusOf(wallet, new Date("2026-11-02T04:00:00Z")).canAct, true, "第二天又能主动");
  wallet = charge(wallet, "user", 0.3, now);
  const tomorrow = new Date("2026-11-02T04:00:00Z");
  close(statusOf(wallet, tomorrow).sofyLeft, 0.1, "还剩 ¥0.5，¥0.4 留给他，Sofy 只能用 ¥0.1");
  wallet = charge(wallet, "user", 0.1, now);
  assert.equal(statusOf(wallet, tomorrow).canAct, false, "剩下的都是他的");
  assert.equal(statusOf(wallet, tomorrow).canChat, true);
  wallet = charge(wallet, "user", 0.4, now);
  const status = statusOf(wallet, now);
  assert.equal(status.tier, "empty");
  assert.equal(status.canChat, false);
});

test("订阅一个月 ¥30 一个池子：两边都从里面扣，Sofy 主动的每天最多 ¥0.6，不碰加量包", () => {
  let wallet = { ...subscribedWallet(), packLeft: 16 };
  wallet = charge(wallet, "sofy", 0.4, now);
  close(statusOf(wallet, now).periodUsed!, 0.4 / 30);
  close(statusOf(wallet, now).sofyLeft, 0.2, "今天主动的还剩 ¥0.2");
  wallet = charge(wallet, "sofy", 0.3, now);
  assert.equal(statusOf(wallet, now).canAct, false, "超过每天 ¥0.6");
  close(statusOf(wallet, now).sofyTodayLeft, 0);
  wallet = unguarded(charge(wallet, "user", 32, now));
  assert.equal(statusOf(wallet, now).periodUsed, 1);
  close(wallet.packLeft, 16 - (32 - (30 - 0.7)), "池子用完扣加量包");
  assert.equal(statusOf(wallet, now).canChat, true);
  const before = wallet.packLeft;
  wallet = charge(wallet, "sofy", 0.1, new Date("2026-11-02T04:00:00Z"));
  assert.equal(wallet.packLeft, before, "Sofy 主动的不扣加量包");
});

test("订阅池子里给他聊天的 ¥16 和最后一成，Sofy 主动的不碰；池子没给 Sofy 的了，每天还做 ¥0.2，算我们的", () => {
  let wallet = subscribedWallet();
  // Sofy 主动的已经用了 ¥11：池子剩 ¥19，他还一句没聊，要给他留 ¥16，Sofy 还能用 ¥3。
  wallet = { ...wallet, periodStart: usageWindow(wallet.subscription!, now).start, periodUserSpent: 11, periodSofySpent: 11 };
  close(statusOf(wallet, now).sofyLeft, 0.6);
  wallet = { ...wallet, periodUserSpent: 13.8, periodSofySpent: 13.8 };
  close(statusOf(wallet, now).sofyLeft, 0.2, "只剩 ¥0.2 能给 Sofy");
  wallet = charge(wallet, "sofy", 0.5, now);
  close(wallet.periodSofySpent!, 14, "池子里只扣到 ¥14，多的算我们的");
  close(wallet.periodUserSpent, 14);
  assert.equal(statusOf(wallet, now).canAct, false, "今天已经花了 ¥0.5，超过池子见底后的 ¥0.2");
  close(statusOf(wallet, new Date("2026-11-02T04:00:00Z")).sofyLeft, WALLET_RULES.plusSofyAfterPoolCny, "第二天还做一点");
  // 他自己聊了 ¥24（超过 ¥16）：最后一成 ¥3 留给他。
  const chatty: WalletState = { ...subscribedWallet(), periodStart: usageWindow(wallet.subscription!, now).start, periodUserSpent: 24, periodSofySpent: 0 };
  close(statusOf(chatty, now).sofyLeft, 0.6, "剩 ¥6，留 ¥3，还能给 Sofy");
  close(statusOf({ ...chatty, periodUserSpent: 27.2 }, now).sofyLeft, WALLET_RULES.plusSofyAfterPoolCny, "剩 ¥2.8，都留给他");
});

test("续订换了周期，本期用量清零；订阅过期后加量包照样能用", () => {
  let wallet = charge(subscribedWallet(), "user", 30, now);
  assert.equal(statusOf(wallet, now).canChat, false);
  wallet = { ...wallet, subscription: { ...wallet.subscription!, periodStart: "2026-11-30T00:00:00Z", periodEnd: "2026-12-30T00:00:00Z" } };
  assert.equal(statusOf(wallet, new Date("2026-12-01T00:00:00Z")).periodUsed, 0);
  const lapsed: WalletState = { ...wallet, packLeft: 6, subscription: { ...wallet.subscription!, status: "expired" } };
  const status = statusOf(lapsed, new Date("2027-01-05T00:00:00Z"));
  assert.equal(status.canChat, true);
  assert.equal(status.lapsed, true, "订过又停了，App 说「Sofy Plus 到期了」而不是「试用额度用完了」");
  assert.equal(statusOf(newWallet(), now).lapsed, false);
  assert.equal(status.canAct, false, "没订阅、没试用，Sofy 不再主动");
  close(status.sofyTodayLeft, WALLET_RULES.trialSofyDailyCny, "收费没开时按每日封顶照样能主动一点");
});

test("免检号聊天不限量，Sofy 主动的照免检号的每日封顶（¥4，兜底）", () => {
  let wallet = unguarded(charge(newWallet(true), "user", 200, now));
  assert.equal(statusOf(wallet, now).canChat, true);
  close(statusOf(wallet, now).sofyLeft, WALLET_RULES.exemptSofyDailyCny);
  wallet = charge(wallet, "sofy", WALLET_RULES.exemptSofyDailyCny, now);
  assert.equal(statusOf(wallet, now).canAct, false);
  assert.equal(statusOf(wallet, new Date("2026-11-02T04:00:00Z")).canAct, true);
});

test("年付也按月给一池：从订阅那天起每月重置，重置日写在 periodEnd 里", () => {
  const sub = subscribedWallet().subscription!;
  const yearly: WalletState = { ...subscribedWallet(), subscription: { ...sub, productId: "com.example.sofy.plus.yearly", periodEnd: "2027-10-30T00:00:00Z" } };
  let wallet = charge(yearly, "user", 30, now);
  assert.equal(statusOf(wallet, now).canChat, false, "这个月的用完了");
  assert.equal(statusOf(wallet, now).periodEnd, "2026-11-30T00:00:00.000Z");
  const nextMonth = new Date("2026-12-02T00:00:00Z");
  assert.equal(statusOf(wallet, nextMonth).periodUsed, 0, "下个月重置");
  assert.equal(statusOf(wallet, nextMonth).periodEnd, "2026-12-30T00:00:00.000Z");
  wallet = charge(wallet, "user", 6, nextMonth);
  assert.equal(statusOf(wallet, nextMonth).periodUsed, 0.2);
  assert.equal(statusOf(wallet, new Date("2027-10-15T00:00:00Z")).periodEnd, "2027-10-30T00:00:00.000Z", "最后一段到计费周期结束");
});

test("按月切时没有那一天就落在月底；月付周期比日历上的一个月多几个小时，不另起一段", () => {
  const sub = subscribedWallet().subscription!;
  const january = { ...sub, productId: "com.example.sofy.plus.yearly", periodStart: "2027-01-31T08:00:00Z", periodEnd: "2028-01-31T08:00:00Z" };
  assert.equal(usageWindow(january, new Date("2027-03-01T00:00:00Z")).start, "2027-02-28T08:00:00.000Z");
  assert.equal(usageWindow(january, new Date("2027-04-01T00:00:00Z")).start, "2027-03-31T08:00:00.000Z");
  const monthly = { ...sub, periodStart: "2027-01-31T08:00:00Z", periodEnd: "2027-02-28T13:00:00Z" };
  assert.deepEqual(usageWindow(monthly, new Date("2027-02-28T10:00:00Z")), { start: "2027-01-31T08:00:00.000Z", end: "2027-02-28T13:00:00.000Z" });
  assert.deepEqual(usageWindow({ ...sub, periodStart: "坏的", periodEnd: "也坏" }, now), { start: "坏的", end: "也坏" }, "坏数据原样返回，不卡死");
});

test("配了 DeviceCheck：新号查过设备才有试用，这台手机领过的不给，老钱包照旧", () => {
  const fresh = newWallet();
  assert.equal(statusOf(fresh, now, true).canChat, false);
  assert.equal(statusOf(fresh, now, true).needsDevice, true);
  assert.equal(statusOf(fresh, now, false).canChat, true, "没配 DeviceCheck 时直接给");
  assert.equal(charge(fresh, "user", 0.2, now, true).trialLeft, WALLET_RULES.trialCny, "没查过设备，试用不扣也不用");
  assert.equal(statusOf({ ...fresh, trialDevice: "granted" }, now, true).tier, "trial");
  const denied = statusOf({ ...fresh, trialDevice: "denied" }, now, false);
  assert.equal(denied.canChat, false);
  assert.equal(denied.needsDevice, false);
  const legacy: WalletState = { ...fresh };
  delete legacy.trialDevice;
  assert.equal(statusOf(legacy, now, true).canChat, true, "上线前建的钱包当作查过");
});

test("试用改小以前开的号，剩的多于现在的试用按现在的算", () => {
  const legacy: WalletState = { ...newWallet(), trialLeft: 2 };
  close(charge(legacy, "user", 0.2, now).trialLeft, WALLET_RULES.trialCny - 0.2);
  assert.equal(statusOf(legacy, now).trialLeft, 1);
});

test("硬上限：没付钱的一天 ¥0.4、一个月 ¥1.5，他聊的和 Sofy 主动的合在一起算，收费没开也拦", () => {
  let wallet: WalletState = { ...newWallet(), trialLeft: 10 };
  wallet = charge(wallet, "sofy", 0.2, now);
  wallet = charge(wallet, "user", 0.1, now);
  let status = statusOf(wallet, now);
  assert.equal(status.held, null);
  close(status.guardLeft, 0.1);
  close(status.sofyLeft, 0, "试用池子今天主动的到顶了");
  wallet = charge(wallet, "user", 0.1, now);
  status = statusOf(wallet, now);
  assert.equal(status.held, "day");
  assert.equal(status.canChat, false, "试用还有钱，今天也先停");
  assert.equal(status.canAct, false);
  const tomorrow = new Date("2026-11-02T04:00:00Z");
  assert.equal(statusOf(wallet, tomorrow).held, null, "第二天恢复");
  // 一个月累计到上限：这个月都停，下个月恢复。
  wallet = { ...wallet, guard: { day: "2026-11-20", daySpent: 0, month: "2026-11", monthSpent: GUARD_RULES.free.monthCny } };
  assert.equal(statusOf(wallet, new Date("2026-11-21T04:00:00Z")).held, "month");
  assert.equal(statusOf(wallet, new Date("2026-12-01T04:00:00Z")).held, null, "换月清零（北京时间）");
});

test("硬上限：付过钱的一天 ¥6，一个月 ¥50 再加加量包剩的；免检号一天 ¥20", () => {
  let wallet = subscribedWallet();
  wallet = charge(wallet, "user", 5.8, now);
  assert.equal(statusOf(wallet, now).held, null);
  wallet = charge(wallet, "user", 0.4, now);
  assert.equal(statusOf(wallet, now).held, "day", "一天花到 ¥6 多半是哪里在死循环");
  const month = { day: "2026-11-01", daySpent: 0, month: "2026-11", monthSpent: 52 };
  assert.equal(statusOf({ ...subscribedWallet(), guard: month }, new Date("2026-11-02T04:00:00Z")).held, "month");
  assert.equal(statusOf({ ...subscribedWallet(), packLeft: 16, guard: month }, new Date("2026-11-02T04:00:00Z")).held, null, "买了加量包的能多用");
  let exempt = charge(newWallet(true), "user", 18, now);
  assert.equal(statusOf(exempt, now).held, null);
  exempt = charge(exempt, "user", 3, now);
  assert.equal(statusOf(exempt, now).held, "day", "免检号也有兜底");
});

test("苹果免费试用期：池子 ¥3，Sofy 主动的每天 ¥0.2，见底不另做；转正以后照 ¥30", () => {
  const sub = subscribedWallet().subscription!;
  let wallet: WalletState = { ...subscribedWallet(), subscription: { ...sub, productId: "com.example.sofy.plus.yearly", freeTrial: true } };
  let status = statusOf(wallet, now);
  assert.equal(status.tier, "plus");
  close(status.sofyLeft, WALLET_RULES.freeTrialSofyDailyCny);
  wallet = unguarded(charge(wallet, "user", 2.4, now));
  status = statusOf(wallet, now);
  close(status.periodUsed!, 0.8);
  close(status.sofyLeft, 0.2, "剩 ¥0.6，最后一成 ¥0.3 留给他");
  wallet = unguarded(charge(wallet, "user", 0.4, now));
  close(statusOf(wallet, now).sofyLeft, 0, "剩 ¥0.2 都留给他，见底也不另做");
  wallet = unguarded(charge(wallet, "user", 0.2, now));
  assert.equal(statusOf(wallet, now).canChat, false, "试用期的池子用完了");
  const paid: WalletState = { ...wallet, subscription: { ...wallet.subscription!, freeTrial: false } };
  assert.equal(statusOf(paid, now).canChat, true, "转正后同一段按 ¥30 算");
});

test("从 App Store 正式版连上过的号报 billed", () => {
  assert.equal(statusOf(newWallet(), now).billed, false);
  assert.equal(statusOf({ ...newWallet(), billed: true }, now).billed, true);
});

test("认得出苹果交易里的免费试用", () => {
  assert.equal(isFreeTrial({ offerType: 1, offerDiscountType: "FREE_TRIAL" }), true);
  assert.equal(isFreeTrial({ offerType: 1, price: 0 }), true);
  assert.equal(isFreeTrial({ offerType: 1, offerDiscountType: "PAY_UP_FRONT", price: 6000 }), false);
  assert.equal(isFreeTrial({}), false);
});

test("送的 Sofy Plus：没订阅也按订阅算，用量按北京时间的自然月重置，垫上的那一段不存", () => {
  const comped: WalletState = { ...newWallet(), comped: true };
  const status = statusOf(comped, now);
  assert.equal(status.tier, "plus");
  assert.equal(status.canChat, true);
  assert.equal(status.needsDevice, false);
  assert.equal(status.periodEnd, "2026-11-30T16:00:00.000Z", "北京时间 12 月 1 日零点重置");
  const spent = charge(comped, "user", 4, now);
  assert.equal(spent.subscription, null, "垫上的那一段不存");
  assert.equal(spent.trialLeft, comped.trialLeft, "不动试用");
  close(statusOf(spent, now).periodUsed ?? 0, 4 / WALLET_RULES.plusPeriodCny);
  close(statusOf(spent, new Date("2026-12-01T04:00:00Z")).periodUsed ?? 0, 0, "下个月清零");
  assert.equal(statusOf(charge(comped, "user", 6.2, now), now).held, "day", "硬上限照付了钱的算");
  assert.equal(statusOf({ ...spent, comped: false }, now).tier, "trial", "撤掉以后回到原来的样子");
});
