import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "./testing.ts";
import { describeComputerInUse, forgetPushDevice, type LiveDevice, pickPushDevice, type PushDevice, pushTargets, PushOwnerStore, PUSH_OWNER_MIGRATIONS, pushToOne, readPushDevices, rememberPushDevice, touchPushDevice } from "./push-devices.ts";
import type { PushOutcome } from "./push.ts";

const now = new Date("2026-10-27T12:00:00Z");
const minutes = (count: number) => new Date(now.getTime() + count * 60_000);
const phone = { channel: "apns" as const, token: "a".repeat(64), environment: "production" as const, platform: "ios" as const };
const mac = { channel: "apns" as const, token: "b".repeat(64), environment: "production" as const, platform: "macos" as const };
const android = { channel: "fcm" as const, token: "fcm-token:1", platform: "android" as const };
const browser = { channel: "webpush" as const, token: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "p", auth: "a" }, platform: "web" as const };

test("老数据是单个 token，读出来是一台手机", () => {
  const devices = readPushDevices(JSON.stringify({ token: phone.token, environment: "production" }));
  assert.equal(devices.length, 1);
  assert.equal(devices[0]?.platform, "ios");
  assert.deepEqual(readPushDevices(undefined), []);
  assert.deepEqual(readPushDevices("not json"), []);
});

test("Mac 登录以后手机还在，不会被挤掉", () => {
  let devices = rememberPushDevice([], phone, now);
  devices = rememberPushDevice(devices, mac, minutes(1));
  assert.deepEqual(devices.map((device) => device.platform).sort(), ["ios", "macos"]);
  devices = rememberPushDevice(devices, phone, minutes(2));
  assert.equal(devices.length, 2);
});

test("刚在 Mac 前推 Mac，离开半小时推手机", () => {
  let devices = rememberPushDevice([], phone, now);
  devices = rememberPushDevice(devices, mac, minutes(5));
  assert.equal(pickPushDevice(devices, minutes(10))?.platform, "macos");
  assert.equal(pickPushDevice(devices, minutes(40))?.platform, "ios");
  // 后来又拿起手机说了一句：推手机。
  devices = touchPushDevice(devices, phone.token, minutes(12));
  assert.equal(pickPushDevice(devices, minutes(13))?.platform, "ios");
});

test("只有 Mac 时总是推 Mac；token 失效就去掉", () => {
  const devices = rememberPushDevice([], mac, now);
  assert.equal(pickPushDevice(devices, minutes(600))?.platform, "macos");
  assert.deepEqual(forgetPushDevice(devices, mac.token), []);
  assert.equal(pickPushDevice([], now), undefined);
});

test("最多记八台，挤掉最久没用的", () => {
  let devices = rememberPushDevice([], phone, now);
  for (let index = 1; index <= 8; index += 1) {
    devices = rememberPushDevice(devices, { ...phone, token: String(index).repeat(64) }, minutes(index));
  }
  assert.equal(devices.length, 8);
  assert.ok(!devices.some((device) => device.token === phone.token));
});

test("安卓手机和浏览器：存进去读出来还是那一路推送；读老数据时没报设备的按推送的路数认", () => {
  let devices = rememberPushDevice([], android, now);
  devices = rememberPushDevice(devices, browser, minutes(1));
  const read = readPushDevices(JSON.stringify(devices));
  assert.deepEqual(read.map((device) => [device.channel, device.platform]), [["webpush", "web"], ["fcm", "android"]]);
  assert.deepEqual(read[0]?.keys, browser.keys);
  assert.deepEqual(readPushDevices(JSON.stringify([{ channel: "fcm", token: "t" }, { channel: "webpush", token: "u" }])).map((device) => device.platform), ["android"]);
});

test("网页版、Windows 和 Mac 一样算电脑：刚在电脑前推电脑，离开半小时推手机（安卓手机也算手机）", () => {
  let devices = rememberPushDevice([], android, now);
  devices = rememberPushDevice(devices, browser, minutes(5));
  assert.equal(pickPushDevice(devices, minutes(10))?.platform, "web");
  assert.equal(pickPushDevice(devices, minutes(40))?.platform, "android");
  const tray = { platform: "windows" as const, activeAt: minutes(39).toISOString() };
  assert.equal(pickPushDevice([...devices, tray], minutes(40)), tray);
});

test("他正看着网页版：直接在网页上弹，不推手机，也不绕推送服务", () => {
  let devices = rememberPushDevice([], phone, minutes(-120));
  devices = rememberPushDevice(devices, browser, minutes(-60));
  const tab = { connection: "tab", platform: "web" as const, watching: true, pushToken: browser.token, notify: true };
  assert.deepEqual(pickPushDevice(pushTargets([tab], devices, now), now), { connection: "tab", platform: "web", activeAt: now.toISOString() });
});

test("他正拿着 iPhone，网页在电脑上的后台标签页里：推 iPhone", () => {
  let devices = rememberPushDevice([], phone, minutes(-120));
  devices = rememberPushDevice(devices, browser, minutes(-10));
  const live = [
    { connection: "iphone", platform: "ios" as const, watching: true, pushToken: phone.token, notify: false },
    { connection: "tab", platform: "web" as const, watching: false, activeAt: minutes(-10).toISOString(), pushToken: browser.token, notify: true },
  ];
  const target = pickPushDevice(pushTargets(live, devices, now), now);
  assert.ok(target && "device" in target);
  assert.equal(target.device.token, phone.token);
});

test("电脑版缩在托盘里：刚用过就在电脑上弹，离开半小时推手机；关了电脑版就只剩手机", () => {
  const devices = rememberPushDevice([], phone, minutes(-120));
  const tray = (idle: number) => ({ connection: "tray", platform: "windows" as const, watching: false, activeAt: minutes(-idle).toISOString(), notify: true });
  assert.equal(pickPushDevice(pushTargets([tray(10)], devices, now), now)?.platform, "windows");
  assert.equal(pickPushDevice(pushTargets([tray(40)], devices, now), now)?.platform, "ios");
  assert.equal(pickPushDevice(pushTargets([], devices, now), now)?.platform, "ios");
  // 不会自己弹通知的连接（老版本 App）不算一台。
  assert.deepEqual(pushTargets([{ ...tray(1), notify: false }], [], now), []);
});

/** 按 pushToOne 推一次：outcomes 是每个 token 推出去的结果（没写的算推出去了），返回推到了哪、试过哪些、最后还存着哪些。 */
async function pushOnce(saved: PushDevice[], outcomes: Record<string, PushOutcome>, live: LiveDevice<string>[] = []) {
  let devices = saved;
  const tried: string[] = [];
  let popped: string | undefined;
  const sent = await pushToOne({
    live: () => live,
    saved: () => devices,
    now: () => now,
    popUp: (connection) => {
      popped = connection;
    },
    send: async (device) => {
      tried.push(device.token);
      return outcomes[device.token] ?? "sent";
    },
    forget: (token) => {
      devices = forgetPushDevice(devices, token);
    },
  });
  return { sent, popped, tried, left: devices.map((device) => device.token) };
}

test("刚用过的电脑推不出去（推送服务一时出错）：这次改推手机，电脑留着下次再推", async () => {
  let devices = rememberPushDevice([], phone, minutes(-120));
  devices = rememberPushDevice(devices, browser, minutes(-5));
  const result = await pushOnce(devices, { [browser.token]: "failed" });
  assert.deepEqual(result, { sent: true, popped: undefined, tried: [browser.token, phone.token], left: [browser.token, phone.token] });
});

test("token 失效的去掉再换一台；每台都推不出去就算没推到，不会一直重试", async () => {
  let devices = rememberPushDevice([], phone, minutes(-120));
  devices = rememberPushDevice(devices, android, minutes(-60));
  const gone = await pushOnce(devices, { [android.token]: "gone" });
  assert.deepEqual(gone, { sent: true, popped: undefined, tried: [android.token, phone.token], left: [phone.token] });
  const none = await pushOnce(devices, { [android.token]: "failed", [phone.token]: "failed" });
  assert.deepEqual(none, { sent: false, popped: undefined, tried: [android.token, phone.token], left: [android.token, phone.token] });
  assert.deepEqual(await pushOnce([], {}), { sent: false, popped: undefined, tried: [], left: [] });
});

test("开着的电脑版能自己弹：直接弹，不绕推送服务", async () => {
  const devices = rememberPushDevice([], phone, minutes(-120));
  const tray = { connection: "tray", platform: "windows" as const, watching: false, activeAt: minutes(-3).toISOString(), notify: true };
  assert.deepEqual(await pushOnce(devices, {}, [tray]), { sent: true, popped: "tray", tried: [], left: [phone.token] });
});

test("他在电脑上说话时告诉 Sofy 别让他看手机；在手机上不加话", () => {
  assert.equal(describeComputerInUse("ios"), "");
  assert.equal(describeComputerInUse("android"), "");
  assert.match(describeComputerInUse("web"), /电脑上（网页版）.*别让他"看一下手机"/);
  assert.match(describeComputerInUse("windows"), /Windows 版/);
});

const memorySql = (): SqlStorage => memoryStorage(PUSH_OWNER_MIGRATIONS);

test("一台手机切到测试号再切回来：每次换号都告诉上一个号忘掉它，同一个号再报不打扰谁", () => {
  const owners = new PushOwnerStore(memorySql());
  const owner = "11111111-1111-4111-8111-111111111111";
  const testAccount = "22222222-2222-4222-8222-222222222222";
  assert.equal(owners.claim(phone.token, owner, now), null);
  assert.equal(owners.claim(phone.token, owner, minutes(1)), null);
  assert.equal(owners.claim(phone.token, testAccount, minutes(2)), owner);
  assert.equal(owners.claim(phone.token, owner, minutes(3)), testAccount);
  assert.equal(owners.claim(mac.token, testAccount, minutes(4)), null);
});

test("删号以后他的设备不再记着，别人用这台报上来不会去叫一个删掉的号", () => {
  const owners = new PushOwnerStore(memorySql());
  owners.claim(phone.token, "gone", now);
  owners.forgetUser("gone");
  assert.equal(owners.claim(phone.token, "next", minutes(1)), null);
});
