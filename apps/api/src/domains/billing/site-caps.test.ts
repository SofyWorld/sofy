import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SITE_CAPS, siteCapAlerts, siteCaps, siteCapsFrom, type SiteSpend } from "./site-caps.ts";

const quiet: SiteSpend = { recorded: 4, balanceDrop: 5, free: 0.8, balance: { cny: 160, available: true } };

test("全站刹车：记上的和余额实际掉的取大的", () => {
  assert.deepEqual(siteCaps(quiet, DEFAULT_SITE_CAPS), { capped: false, freeCapped: false, reasons: [] });
  const leaky = siteCaps({ ...quiet, recorded: 24, balanceDrop: 62 }, DEFAULT_SITE_CAPS);
  assert.equal(leaky.capped, true, "记漏的也算");
  assert.equal(leaky.freeCapped, true, "全站到顶，没付钱的也停");
  assert.deepEqual(leaky.reasons, ["daily"]);
});

test("免费用户一起到了顶只停没付钱的；余额见底分两条线", () => {
  const free = siteCaps({ ...quiet, free: DEFAULT_SITE_CAPS.freeDailyCny }, DEFAULT_SITE_CAPS);
  assert.equal(free.capped, false);
  assert.equal(free.freeCapped, true);
  const low = siteCaps({ ...quiet, balance: { cny: 9.2, available: true } }, DEFAULT_SITE_CAPS);
  assert.deepEqual(low, { capped: false, freeCapped: true, reasons: ["balance_free"] });
  const empty = siteCaps({ ...quiet, balance: { cny: 3, available: true } }, DEFAULT_SITE_CAPS);
  assert.deepEqual(empty, { capped: true, freeCapped: true, reasons: ["balance_stop"] });
  assert.equal(siteCaps({ ...quiet, balance: { cny: 100, available: false } }, DEFAULT_SITE_CAPS).capped, true, "欠费了也停");
  assert.equal(siteCaps({ ...quiet, balance: null }, DEFAULT_SITE_CAPS).capped, false, "没查到过余额不拦");
});

test("上限能用环境变量改，设错了用默认", () => {
  const limits = siteCapsFrom({ GLOBAL_DAILY_CAP_CNY: "50", FREE_DAILY_CAP_CNY: "坏的", BALANCE_STOP_FLOOR_CNY: "0" });
  assert.equal(limits.dailyCny, 50);
  assert.equal(limits.freeDailyCny, DEFAULT_SITE_CAPS.freeDailyCny);
  assert.equal(limits.stopBalanceFloorCny, 0, "0 是关掉这条线");
});

test("提醒：踩了哪个刹车、免费预算快用完、哪个号花得特别多", () => {
  assert.deepEqual(siteCapAlerts(quiet, DEFAULT_SITE_CAPS, { user: "11111111-aaaa", cny: 2 }), []);
  const keys = siteCapAlerts({ ...quiet, free: 8.4, balance: { cny: 8, available: true } }, DEFAULT_SITE_CAPS, { user: "11111111-aaaa", cny: 6.4 }).map((alert) => alert.key);
  assert.deepEqual(keys, ["cap:balance-free", "cap:free-near", "cap:user"]);
  const capped = siteCapAlerts({ ...quiet, recorded: 62, free: 20 }, DEFAULT_SITE_CAPS, null).map((alert) => alert.key);
  assert.deepEqual(capped, ["cap:daily", "cap:free-daily"]);
});
