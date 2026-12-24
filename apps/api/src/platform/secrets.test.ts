import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { test } from "node:test";
import { secretMatches } from "./secrets.ts";

// Workers 的 crypto.subtle 比标准多一个 timingSafeEqual，Node 没有：拿 node:crypto 的同名函数补上，顺便记下每次比的两段各多长。
const compared: [number, number][] = [];
crypto.subtle.timingSafeEqual = (a, b) => {
  compared.push([a.byteLength, b.byteLength]);
  return timingSafeEqual(bytes(a), bytes(b));
};

function bytes(data: ArrayBuffer | ArrayBufferView): Uint8Array {
  return ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
}

const ADMIN_TOKEN = "fake-admin-token-7f3a9c";

test("没配口令（ADMIN_TOKEN、测试号暗号）或者配成空的，什么都不认", async () => {
  for (const expected of [undefined, ""]) {
    for (const given of [null, undefined, "", " ", "undefined", "null"]) assert.equal(await secretMatches(given, expected), false, `${given} / ${expected}`);
  }
});

test("只认一模一样的口令：不去空格、不管大小写、前缀和多一个字都不行", async () => {
  assert.equal(await secretMatches(ADMIN_TOKEN, ADMIN_TOKEN), true);
  assert.equal(await secretMatches("口令🔑 with spaces", "口令🔑 with spaces"), true);
  // routes/http.ts 里 isAdmin 拿 x-admin-token 头原样来比，没带这个头是 null。
  for (const given of [null, "", ` ${ADMIN_TOKEN}`, `${ADMIN_TOKEN}\n`, ADMIN_TOKEN.toUpperCase(), ADMIN_TOKEN.slice(0, -1), `${ADMIN_TOKEN}c`, `Bearer ${ADMIN_TOKEN}`]) {
    assert.equal(await secretMatches(given, ADMIN_TOKEN), false, String(given));
  }
});

test("比的是两边的 SHA-256：口令多长都是 32 字节对 32 字节，经 timingSafeEqual，耗时看不出猜对了几位", async () => {
  compared.length = 0;
  for (const given of ["f", ADMIN_TOKEN, "f".repeat(10_000)]) await secretMatches(given, ADMIN_TOKEN);
  assert.deepEqual(compared, [
    [32, 32],
    [32, 32],
    [32, 32],
  ]);
});
