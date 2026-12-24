import assert from "node:assert/strict";
import { test } from "node:test";
import { APPSTORE_USER_MIGRATIONS, AppStoreUsers } from "./appstore-users.ts";
import { migratedSql } from "@sofy/sql/testing";
import { WISH_MIGRATIONS, WishBook } from "../ops/wishes.ts";

const RELEASED = "00000003-0000-4000-8000-000000000003";
const TESTER = "22222222-2222-4222-8222-222222222222";

test("正式版用户的名单：记过的不重记（第一次的时间留着），删号时去掉", () => {
  const users = new AppStoreUsers(migratedSql(APPSTORE_USER_MIGRATIONS));
  users.mark(RELEASED, "2026-11-05T08:00:00.000Z");
  users.mark(RELEASED, "2026-11-06T08:00:00.000Z");
  assert.deepEqual([...users.among([RELEASED, TESTER, RELEASED])], [RELEASED]);
  assert.deepEqual([...users.among([])], []);
  users.forget(RELEASED);
  assert.deepEqual([...users.among([RELEASED])], []);
});

test("「想要」：正式版用户的原话不列，只算进次数和人数", () => {
  const sql = migratedSql(WISH_MIGRATIONS, APPSTORE_USER_MIGRATIONS);
  const wishes = new WishBook(sql);
  const users = new AppStoreUsers(sql);
  users.mark(RELEASED, "2026-11-05T08:00:00.000Z");
  wishes.record({ user: RELEASED, at: "2026-11-05T09:00:00.000Z", want: "闲鱼上有低于 800 的富士 X100 就告诉我", missing: "读闲鱼" });
  wishes.record({ user: TESTER, at: "2026-11-05T09:30:00.000Z", want: "闲鱼上有二手 Switch 就喊我", missing: "读闲鱼" });
  const report = wishes.report(30, new Date("2026-11-05T10:00:00Z"), (asked) => users.among(asked));
  assert.deepEqual(report.byMissing, [{ missing: "读闲鱼", count: 2, users: 2, latest: "2026-11-05T09:30:00.000Z", wants: ["闲鱼上有二手 Switch 就喊我"], hidden: 1 }]);
  assert.deepEqual(report.recent.map((wish) => [wish.user, wish.want]), [[TESTER, "闲鱼上有二手 Switch 就喊我"], [RELEASED, undefined]]);
  assert.ok(!JSON.stringify(report).includes("富士"));
  // 不给 hideWordsOf（老的调用）照旧全列。
  assert.equal(wishes.report(30, new Date("2026-11-05T10:00:00Z")).byMissing[0]?.wants.length, 2);
});
