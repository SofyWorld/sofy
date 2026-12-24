import assert from "node:assert/strict";
import { test } from "node:test";
import { deviceKind } from "./device.ts";

test("认出常见的电脑浏览器：套了 Chromium 的几家不认成 Chrome", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
  assert.deepEqual(deviceKind(`${mac} Chrome/140.0.0.0 Safari/537.36`), { system: "Mac", browser: "Chrome" });
  assert.deepEqual(deviceKind(`${mac} Version/26.1 Safari/605.1.15`), { system: "Mac", browser: "Safari" });
  const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
  assert.deepEqual(deviceKind(`${windows} Edg/140.0.0.0`), { system: "Windows", browser: "Edge" });
  assert.deepEqual(deviceKind(`${windows} OPR/120.0.0.0`), { system: "Windows", browser: "Opera" });
  assert.deepEqual(deviceKind("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0"), { system: "Linux", browser: "Firefox" });
  assert.deepEqual(deviceKind("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"), { system: "Chromebook", browser: "Chrome" });
});

test("iPad 的 Safari 装成 Mac：靠触点数认出来", () => {
  const agent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15";
  assert.equal(deviceKind(agent, 5).system, "iPad");
  assert.equal(deviceKind(agent, 0).system, "Mac");
});

test("手机上的浏览器，和认不出来的", () => {
  assert.deepEqual(
    deviceKind("Mozilla/5.0 (Linux; Android 15; V2309A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"),
    { system: "Android", browser: "Chrome" },
  );
  assert.deepEqual(
    deviceKind("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1"),
    { system: "iPhone", browser: "Chrome" },
  );
  assert.deepEqual(deviceKind("curl/8.0"), { system: null, browser: null });
});
