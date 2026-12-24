import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../../platform/testing.ts";
import { generatePairCode, normalizePairCode, PAIR_ALPHABET, PAIR_STARTS_PER_IP_HOUR, PAIR_TTL_MS, PairingStore, PAIRING_MIGRATIONS } from "./pairing.ts";

const memorySql = (): SqlStorage => memoryStorage(PAIRING_MIGRATIONS);

const userId = "00000001-0000-4000-8000-000000000001";
const now = Date.parse("2026-10-25T05:00:00Z");

test("码只用不会看错的字，输的时候容忍空格、横线和小写", () => {
  for (let index = 0; index < 50; index++) {
    const code = generatePairCode();
    assert.equal(code.length, 6);
    assert.ok([...code].every((char) => PAIR_ALPHABET.includes(char)));
  }
  assert.equal(normalizePairCode(" abc-def "), "ABCDEF");
  assert.equal(normalizePairCode("ABCDE0"), null);
  assert.equal(normalizePairCode("ABC"), null);
});

test("输码、发令牌、手表取走，只给一次", async () => {
  const store = new PairingStore(memorySql());
  const started = await store.start("Galaxy Watch7", "1.2.3.4", now);
  assert.ok(started.ok);
  assert.deepEqual(await store.poll(started.secret, now), { status: "pending", expiresAt: new Date(now + PAIR_TTL_MS).toISOString() });

  const claimed = store.claim(started.code.toLowerCase(), userId, now);
  assert.ok(claimed.ok);
  assert.equal(claimed.device, "Galaxy Watch7");
  // 占住以后别人不能再用同一个码。
  assert.deepEqual(store.claim(started.code, "someone-else", now), { ok: false, reason: "not_found" });
  assert.ok(store.bind(claimed.id, userId, "sfh_token", now));

  assert.deepEqual(await store.poll(started.secret, now), { status: "bound", token: "sfh_token" });
  assert.deepEqual(await store.poll(started.secret, now), { status: "expired" });
  assert.deepEqual(await store.poll("wrong-secret", now), { status: "expired" });
});

test("过期的码不认；发令牌没成可以放回去再用", async () => {
  const store = new PairingStore(memorySql());
  const started = await store.start("手表", null, now);
  assert.ok(started.ok);
  const claimed = store.claim(started.code, userId, now);
  assert.ok(claimed.ok);
  store.release(claimed.id, userId);
  assert.ok(store.claim(started.code, userId, now).ok);
  assert.deepEqual(store.claim(started.code, userId, now + PAIR_TTL_MS + 1), { ok: false, reason: "not_found" });
  assert.deepEqual(await store.poll(started.secret, now + PAIR_TTL_MS + 1), { status: "expired" });
});

test("同一个 IP 开配对、同一个账号输错码都有上限", async () => {
  const store = new PairingStore(memorySql());
  for (let index = 0; index < PAIR_STARTS_PER_IP_HOUR; index++) assert.ok((await store.start("手表", "9.9.9.9", now)).ok);
  assert.deepEqual(await store.start("手表", "9.9.9.9", now), { ok: false, reason: "too_many" });
  assert.ok((await store.start("手表", "8.8.8.8", now)).ok);
  for (let index = 0; index < 10; index++) store.claim("ZZZZZZ", userId, now);
  assert.deepEqual(store.claim("ZZZZZZ", userId, now), { ok: false, reason: "too_many" });
});

test("扫码登录的码和手表的码分开存：手表的码登录不了电脑，电脑的码也配不了手表", async () => {
  const sql = memorySql();
  const health = new PairingStore(sql, "health");
  const login = new PairingStore(sql, "login");
  const watch = await health.start("手表", null, now);
  const computer = await login.start("Windows 电脑", null, now);
  assert.ok(watch.ok && computer.ok);
  assert.deepEqual(login.claim(watch.code, userId, now), { ok: false, reason: "not_found" });
  assert.deepEqual(health.claim(computer.code, userId, now), { ok: false, reason: "not_found" });
  assert.deepEqual(await login.poll(watch.secret, now), { status: "expired" });

  const claimed = login.claim(computer.code, userId, now);
  assert.ok(claimed.ok);
  assert.equal(claimed.device, "Windows 电脑");
  assert.ok(login.bind(claimed.id, userId, "login-token", now));
  assert.deepEqual(await login.poll(computer.secret, now), { status: "bound", token: "login-token" });
  // 手表那边的码还在等。
  assert.equal((await health.poll(watch.secret, now)).status, "pending");
});
