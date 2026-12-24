import assert from "node:assert/strict";
import { test } from "node:test";
import type { ServerMessage } from "@sofy/protocol";
import { fakeContext } from "../kernel/testing.ts";
import { DEVICE_ADD_EVENT } from "../tools/calendar.ts";
import { DeviceService, type ConnectionState } from "./service.ts";

const NOW = new Date("2026-11-01T06:00:00Z");

interface FakeConnection {
  id: string;
  state: ConnectionState;
  sent: ServerMessage[];
}

function devices(options: { calendarRemoved?: boolean } = {}) {
  const fake = fakeContext({ now: NOW });
  const connections: FakeConnection[] = [];
  const connect = (id: string, state: ConnectionState = {}) => {
    const connection: FakeConnection = { id, state, sent: [] };
    connections.push(connection);
    return connection;
  };
  const service = new DeviceService<FakeConnection>(fake.context, {
    all: () => connections,
    id: (connection) => connection.id,
    state: (connection) => connection.state,
    setState: (connection, state) => void (connection.state = state),
    send: (connection, message) => void connection.sent.push(message),
  }, { calendarRemoved: () => options.calendarRemoved ?? false, claimPushToken: async () => {}, sendPush: async () => "sent" as never });
  return { fake, service, connect };
}

test("设备：他在看着哪一台、找不找得到他", () => {
  const { service, connect } = devices();
  assert.equal(service.inApp, false);
  assert.equal(service.reachable, false);
  const web = connect("web", { presence: "background", client: { platform: "web", features: ["notify"] } as never });
  assert.equal(service.inApp, false);
  assert.equal(service.reachable, true);
  service.patch(web, { quiet: true });
  assert.equal(service.reachable, false);
  service.patch(web, { presence: "foreground" as never });
  assert.equal(service.inApp, true);
});

test("设备：工具交给他正在用、又会这个工具的那台，结果回来就交回去", async () => {
  const { service, connect } = devices();
  const mac = connect("mac", { tools: [DEVICE_ADD_EVENT], activeAt: "2026-11-01T05:00:00Z" });
  const phone = connect("phone", { tools: [DEVICE_ADD_EVENT], activeAt: "2026-11-01T05:30:00Z" });
  assert.equal(service.deviceFor(DEVICE_ADD_EVENT, [mac, phone]), phone);
  service.activate(mac);
  const pending = service.call(DEVICE_ADD_EVENT, { title: "面试" });
  const sent = mac.sent[0];
  assert.equal(sent?.type, "device_call");
  service.answer((sent as unknown as { callId: string }).callId, { ok: true, detail: "event-1" });
  assert.deepEqual(await pending, { ok: true, detail: "event-1" });
});

test("设备：没连着、只有电脑、日历被他移除了，都直接说没做成", async () => {
  const removed = devices({ calendarRemoved: true });
  assert.deepEqual(await removed.service.call(DEVICE_ADD_EVENT, {}), { ok: false, error: "removed_by_user" });
  const { service, connect, fake } = devices();
  assert.deepEqual(await service.call(DEVICE_ADD_EVENT, {}), { ok: false, error: "no_device" });
  service.noteCalendarDevice(NOW);
  assert.equal(fake.context.profile.get("calendar_device"), NOW.toISOString());
  assert.deepEqual(await service.call(DEVICE_ADD_EVENT, {}), { ok: false, error: "offline" });
  connect("web", { client: { platform: "web" } as never });
  assert.deepEqual(await service.call(DEVICE_ADD_EVENT, {}), { ok: false, error: "on_computer" });
});

test("设备：在一台上关掉通知，忘掉这台的推送 token，这条连接也不再弹", () => {
  const { service, connect, fake } = devices();
  const phone = connect("phone");
  fake.context.profile.set("push", JSON.stringify([{ channel: "apns", environment: "production", token: "t1", platform: "ios", activeAt: NOW.toISOString() }]));
  service.patch(phone, { pushToken: "t1" });
  service.setNotifications(phone, false);
  assert.deepEqual(service.pushTokens(), []);
  assert.equal(fake.context.profile.get("push"), "");
  assert.equal(phone.state.quiet, true);
  assert.equal(phone.state.pushToken, undefined);
  service.setNotifications(phone, true);
  assert.equal(phone.state.quiet, false);
});
