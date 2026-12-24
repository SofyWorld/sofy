import assert from "node:assert/strict";
import { test } from "node:test";
import { bucketOf, clientFlags, compareVersions, evaluate, FLAGS_MIGRATIONS, FlagBook, FlagInputError, globallyOff, noteGlobalFlags, parseFlagChange, parseFlagOverride, type FlagSnapshot } from "./flags.ts";
import { migratedSql } from "@sofy/sql/testing";

const USER = "00000002-0000-4000-8000-000000000002";
const env = {};

test("表里没有：用代码里的默认；以前写死的开关照旧看原来的环境变量", () => {
  assert.equal(evaluate("proactive", undefined, { user: USER }, env), true);
  assert.equal(evaluate("stories", undefined, { user: USER }, env), false);
  assert.equal(evaluate("billing", undefined, {}, { BILLING_ENFORCED: "1" }), true);
  assert.equal(evaluate("billing", undefined, {}, {}), false);
  assert.equal(evaluate("cloud_voice", undefined, {}, { CLOUD_VOICE: "on" }), true);
  assert.equal(evaluate("new_client_signups", undefined, {}, { NEW_CLIENT_SIGNUPS: "on" }), true);
  assert.equal(evaluate("not_in_code", undefined, {}, env), false, "代码不认得、表里也没有：关");
});

test("按号单独设的压过一切；设了最低版本，低的设备关；比例按号固定分桶；最后才是 enabled", () => {
  const snapshot: FlagSnapshot = {
    rules: [
      { name: "edition", enabled: false, updatedAt: "" },
      { name: "new_cards", percent: 30, minApp: "0.1.0 (57)", updatedAt: "" },
    ],
    overrides: { edition: true },
  };
  assert.equal(evaluate("edition", snapshot, { user: USER }, env), true, "这个号单独开了");
  assert.equal(evaluate("edition", { ...snapshot, overrides: {} }, { user: USER }, env), false);
  assert.equal(evaluate("new_cards", snapshot, { user: USER, app: "0.1.0 (56)" }, env), false, "App 版本太低");
  const inBucket = bucketOf(USER, "new_cards") < 30;
  assert.equal(evaluate("new_cards", snapshot, { user: USER, app: "0.1.0 (57)" }, env), inBucket);
  assert.equal(evaluate("new_cards", snapshot, { user: USER }, env), inBucket, "不知道版本（后台自己跑的）不看最低版本");
  assert.equal(evaluate("new_cards", snapshot, {}, env), false, "不知道是谁：比例不到 100 就不开");
});

test("分桶：同一个号每次一样，不同开关互不相干；比例调大只多开不会关掉开着的", () => {
  assert.equal(bucketOf(USER, "a"), bucketOf(USER, "a"));
  const users = Array.from({ length: 2000 }, (_, index) => `user-${index}`);
  const share = (percent: number) => users.filter((user) => bucketOf(user, "rollout") < percent);
  const ten = share(10);
  const forty = share(40);
  assert.ok(ten.every((user) => forty.includes(user)));
  assert.ok(Math.abs(ten.length / users.length - 0.1) < 0.03, `10% 实际是 ${ten.length / users.length}`);
  assert.ok(Math.abs(forty.length / users.length - 0.4) < 0.04, `40% 实际是 ${forty.length / users.length}`);
});

test("版本号按数比", () => {
  assert.equal(compareVersions("0.1.10 (3)", "0.1.9 (80)"), 1);
  assert.equal(compareVersions("0.1.0 (57)", "0.1.0 (57)"), 0);
  assert.equal(compareVersions("0.1.0", "0.1.0 (1)"), -1);
  assert.equal(compareVersions("1.0", "0.9.9"), 1);
});

test("发给 App 的：标了 client 的几个，加上表里有、代码不认得的", () => {
  const snapshot: FlagSnapshot = { rules: [{ name: "new_cards", enabled: true, updatedAt: "" }, { name: "edition", enabled: false, updatedAt: "" }], overrides: { beta_voice: true } };
  assert.deepEqual(clientFlags(snapshot, { user: USER }, { BILLING_ENFORCED: "1" }), { beta_voice: true, billing: true, cloud_voice: false, new_cards: true, stories: false });
});

test("开关表：改一项不动别的，null 清掉一项，reset 回到默认；按号单独设、删号时删掉", () => {
  const book = new FlagBook(migratedSql(FLAGS_MIGRATIONS));
  book.change({ name: "edition", enabled: false, note: "编期出了问题，先关" });
  book.change({ name: "edition", percent: 20 });
  assert.deepEqual(
    book.rules().map(({ updatedAt: _at, ...rule }) => rule),
    [{ name: "edition", enabled: false, percent: 20, note: "编期出了问题，先关" }],
  );
  book.change({ name: "edition", percent: null });
  assert.equal(book.rules()[0]!.percent, undefined);
  assert.equal(evaluate("edition", book.snapshot(USER), { user: USER }, env), false);
  book.override("edition", USER, true);
  assert.equal(evaluate("edition", book.snapshot(USER), { user: USER }, env), true);
  assert.deepEqual(book.snapshot("someone-else").overrides, {});
  book.forget(USER);
  assert.deepEqual(book.snapshot(USER).overrides, {});
  assert.equal(book.change({ name: "edition", reset: true }), null);
  assert.deepEqual(book.rules(), []);
  assert.throws(() => book.change({ name: "Bad Name" }), FlagInputError);
  assert.throws(() => book.change({ name: "edition", percent: 101 }), FlagInputError);
});

test("全站的熔断：只看表里的规则；没取到过、太久没更新就当开着，不因为取不到开关停掉模型", () => {
  const now = Date.now();
  assert.equal(globallyOff("models", env, now), false);
  noteGlobalFlags({ rules: [{ name: "models", enabled: false, updatedAt: "" }], overrides: { models: true } }, now);
  assert.equal(globallyOff("models", env, now + 1000), true, "按号的单独设置不算");
  assert.equal(globallyOff("models", env, now + 11 * 60_000), false, "十分钟没更新就不拦了");
  noteGlobalFlags({ rules: [], overrides: {} }, now);
  assert.equal(globallyOff("models", env, now), false);
});

test("/admin 交来的改动：认对的，不对的说清楚哪里不对", () => {
  assert.deepEqual(parseFlagChange({ name: "models", enabled: false }), { change: { name: "models", enabled: false } });
  assert.deepEqual(parseFlagChange({ name: "edition", percent: null, minApp: "0.1.0 (57)" }), { change: { name: "edition", percent: null, minApp: "0.1.0 (57)" } });
  assert.deepEqual(parseFlagChange({ name: "edition", reset: true, enabled: true }), { change: { name: "edition", reset: true } });
  assert.ok("error" in parseFlagChange({ name: "edition", enabled: "yes" }));
  assert.ok("error" in parseFlagChange({ name: "edition", percent: 3.5 }));
  assert.ok("error" in parseFlagChange({ name: "../x" }));
  assert.deepEqual(parseFlagOverride({ name: "edition", user: USER, enabled: null }, () => true), { name: "edition", user: USER, enabled: null });
  assert.ok("error" in parseFlagOverride({ name: "edition", user: "nobody", enabled: true }, (user) => user === USER));
});
