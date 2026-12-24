import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CODE_LENGTH,
  CODE_TTL_MS,
  DAILY_SENDS_PER_ADDRESS,
  FIXED_SECRET_FAILURES_PER_DAY,
  FIXED_SECRET_FAILURES_PER_IP_HOUR,
  generateCode,
  hashCode,
  HOURLY_SENDS_PER_IP,
  identityFor,
  MAX_ATTEMPTS,
  normalizeChinaPhone,
  normalizeEmail,
  RESEND_INTERVAL_MS,
} from "./one-time-code.ts";

test("验证码的限额：6 位，10 分钟有效，一个码最多试 5 次，重发隔 1 分钟，一个地址一天 10 次，一个 IP 一小时 20 次", () => {
  // 这几个数一放宽，6 位码就更好猜，接口也更容易被拿来轰炸别人的手机；要改就连这里一起改。
  assert.deepEqual(
    { CODE_LENGTH, CODE_TTL_MS, MAX_ATTEMPTS, RESEND_INTERVAL_MS, DAILY_SENDS_PER_ADDRESS, HOURLY_SENDS_PER_IP },
    { CODE_LENGTH: 6, CODE_TTL_MS: 10 * 60_000, MAX_ATTEMPTS: 5, RESEND_INTERVAL_MS: 60_000, DAILY_SENDS_PER_ADDRESS: 10, HOURLY_SENDS_PER_IP: 20 },
  );
});

test("固定口令的错误次数：一个 IP 一小时 10 次，所有人一天 200 次", () => {
  // 审核号的码只有 6 位数字：一天 200 次，撞开平均要好几年；放宽前先算一下要撞多久。
  assert.deepEqual({ FIXED_SECRET_FAILURES_PER_IP_HOUR, FIXED_SECRET_FAILURES_PER_DAY }, { FIXED_SECRET_FAILURES_PER_IP_HOUR: 10, FIXED_SECRET_FAILURES_PER_DAY: 200 });
});

test("邮箱：去掉首尾空白、统一小写；格式不对或者超过 254 个字符的不要", () => {
  assert.equal(normalizeEmail("  Alex@Example.COM \n"), "alex@example.com");
  assert.equal(normalizeEmail("a.b+tag@mail.example.cn"), "a.b+tag@mail.example.cn");
  for (const raw of ["", "owner", "owner@", "@example.com", "owner@example", "owner@example.c", "le o@example.com", "owner@@example.com"]) {
    assert.equal(normalizeEmail(raw), null, raw);
  }
  const longest = `${"a".repeat(64)}@${"b".repeat(185)}.com`;
  assert.equal(longest.length, 254);
  assert.equal(normalizeEmail(longest), longest);
  assert.equal(normalizeEmail(`a${longest}`), null);
});

test("手机号：只收大陆 11 位手机号，空格、横线、+86 和 86 前缀都去掉", () => {
  for (const raw of ["13800138000", " 138 0013 8000 ", "138-0013-8000", "+8613800138000", "+86 138 0013 8000", "+86-138-0013-8000", "8613800138000"]) {
    assert.equal(normalizeChinaPhone(raw), "13800138000", raw);
  }
  for (const raw of ["", "1380013800", "138001380000", "12800138000", "23800138000", "+1 415 555 0100", "008613800138000", "１３８００１３８０００", "1380013800a"]) {
    assert.equal(normalizeChinaPhone(raw), null, raw);
  }
});

test("账号目录里的身份键：邮箱原样，手机号补上 +86（改了格式，已有的邮箱、手机号账号都会对不上）", () => {
  assert.equal(identityFor("email", "alex@example.com"), "email:alex@example.com");
  assert.equal(identityFor("phone", "13800138000"), "phone:+8613800138000");
});

test("验证码：6 位数字，开头的 0 不丢；落在整段之外的随机数重抽，不偏向小的数", (t) => {
  for (let index = 0; index < 200; index++) assert.match(generateCode(), /^\d{6}$/);

  // 2^32 里能整除 10^6 的部分到 4_294_000_000 为止，从这里往上的都要重抽。
  const draws = [42, 4_294_967_295, 4_294_000_000, 4_293_999_999];
  t.mock.method(crypto, "getRandomValues", (array: Uint32Array) => {
    array[0] = draws.shift()!;
    return array;
  });
  assert.equal(generateCode(), "000042");
  assert.equal(generateCode(), "999999");
  assert.equal(draws.length, 0);
});

test("存的是哈希：64 位十六进制，看不出码；同一个码换个身份，哈希也不同", async () => {
  const hash = await hashCode("email:alex@example.com", "012345");
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.ok(!hash.includes("012345"));
  assert.equal(await hashCode("email:alex@example.com", "012345"), hash);
  assert.notEqual(await hashCode("email:other@example.com", "012345"), hash);
  assert.notEqual(await hashCode("email:alex@example.com", "012346"), hash);
});
