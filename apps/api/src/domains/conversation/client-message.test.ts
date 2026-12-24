import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseClientMessage, parseScreenHandoff } from "./client-message.ts";

/** 仓库里的文件（相对仓库根目录）。 */
const repoFile = (path: string) => readFileSync(fileURLToPath(new URL(`../../../../../${path}`, import.meta.url).href), "utf8");
const schema = JSON.parse(repoFile("packages/protocol/schema/protocol.schema.json")) as {
  $defs: Record<string, { oneOf?: { $ref: string }[]; properties?: { type?: { const?: string } } }>;
};
const schemaTypes = schema.$defs.ClientMessage!.oneOf!.map((ref) => schema.$defs[ref.$ref.split("/").pop()!]!.properties!.type!.const!);

/** 每种消息一条最小的、App 真会发的样子。协议里加了新消息，这里也要加一条，后端也要认得它。 */
const SAMPLES: Record<string, Record<string, unknown>> = {
  hello: { lastSeq: 0 },
  say: { text: "你好", clientId: "c1" },
  choose: { choiceId: "ch1" },
  list_worlds: {},
  open_world: { requestId: "r1", request: {} },
  accept_invite: { inviteId: "inv1", requestId: "r1" },
  returned: { worldId: "w1" },
  event_added: { itemId: "it1" },
  push_token: { token: "0123456789abcdef".repeat(4), environment: "production" },
  stop: {},
  retry: {},
  list_upcoming: {},
  list_memories: {},
  device_result: { callId: "call1", ok: true },
  list_tools: {},
  set_tool: { id: "calendar", enabled: true },
  history: { beforeSeq: 10 },
  page_signal: { itemId: "it1", signal: "like" },
  list_learned: {},
  edit_learned: { id: "l1", action: "remove" },
  edit_memory: { id: 1, action: "remove" },
  set_learning: { paused: true },
  list_skills: {},
  set_skill: { id: "s1", enabled: false },
  remove_skill: { id: "s1" },
  remove_skill_note: { skillId: "s1", noteId: 1 },
  list_tracked: {},
  list_goals: {},
  edit_goal: { id: "g1", action: "done" },
  edit_metric: { id: "c_spending", action: "remove" },
  react: { itemId: "it1" },
  dismiss_card: { key: "plan-move" },
  media_gone: { key: "plan-move", ids: ["BV1u6w9eAEGA"] },
  nudge: {},
  card_attention: { widget: false, cards: [] },
  device_context: {},
  open_card: { key: "plan-move" },
  edition_seen: { id: "2026-10-30-morning" },
  drop_interest: { id: "c3f2a1" },
  read_card: { key: "worlds-quarters" },
  presence: { state: "background" },
  push_register: { channel: "fcm", platform: "android", token: "fcm-token:APA91b" },
  notifications: { on: false },
  set_profile: { name: "Alex" },
};

test("协议里 App 能发的每一种消息，后端都认得", () => {
  assert.deepEqual(Object.keys(SAMPLES).sort(), [...schemaTypes].sort());
  for (const type of schemaTypes) {
    assert.equal(parseClientMessage(JSON.stringify({ type, ...SAMPLES[type] }))?.type, type, `后端不认 ${type}`);
  }
});

test("App 发出去的消息种类都在协议里", () => {
  // App 的 ClientMessage 由 pnpm gen 从 schema 生成（SofyWire 包）；生成的文件里别的 enum 也编码 type（样本对照用），只看 ClientMessage 那一段。
  const swift = repoFile("apps/apple/Packages/SofyWire/Sources/SofyWire/SofyProtocol.generated.swift");
  const body = /\n(?:[a-z]+ )*enum ClientMessage\b[^{]*\{([\s\S]*?)\n\}/.exec(swift)?.[1] ?? "";
  const sent = new Set([...body.matchAll(/encode\("([a-z_]+)", forKey: \.type\)/g)].map((match) => match[1]!));
  assert.ok(sent.size > 0);
  for (const type of sent) assert.ok(schemaTypes.includes(type), `App 会发 ${type}，协议里没有`);
});

test("点开卡、不感兴趣：格式不对的不要", () => {
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: "open_card", key: "parcel-fengchao" })), { type: "open_card", key: "parcel-fengchao" });
  assert.equal(parseClientMessage(JSON.stringify({ type: "open_card", key: "Plan Move" })), null);
  assert.equal(parseClientMessage(JSON.stringify({ type: "open_card" })), null);
  assert.equal(parseClientMessage(JSON.stringify({ type: "edition_seen", id: "../x" })), null);
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: "drop_interest", id: "c3f2a1" })), { type: "drop_interest", id: "c3f2a1" });
  assert.equal(parseClientMessage(JSON.stringify({ type: "drop_interest", id: "" })), null);
  assert.equal(parseClientMessage(JSON.stringify({ type: "drop_interest", id: "x".repeat(65) })), null);
});

const P256DH = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const AUTH = "BTBZMqHH6r4Tts7J_aSIgg";

test("新客户端在 hello 里报设备和在不在看：设备种类不认识就当没报，别的字段不对只丢那一项", () => {
  const hello = (extra: Record<string, unknown>) => parseClientMessage(JSON.stringify({ type: "hello", lastSeq: 3, ...extra }));
  assert.deepEqual(hello({ client: { platform: "web", app: "2026.10.28", protocol: 2, features: ["notify", "Bad Feature"], device: "  Chrome 网页版  " }, presence: "background" }), {
    type: "hello",
    lastSeq: 3,
    client: { platform: "web", app: "2026.10.28", protocol: 2, features: ["notify"], device: "Chrome 网页版" },
    presence: "background",
  });
  assert.deepEqual(hello({ client: { platform: "symbian" }, presence: "asleep" }), { type: "hello", lastSeq: 3 });
  assert.deepEqual(hello({ client: { platform: "windows", protocol: 0, app: "x".repeat(40) } }), { type: "hello", lastSeq: 3, client: { platform: "windows" } });
  // 这个包从哪来：认得的三种收下，别的当没报（当成测试包）。
  assert.deepEqual(hello({ client: { platform: "ios", app: "1.0 (60)", channel: "appstore" } }), { type: "hello", lastSeq: 3, client: { platform: "ios", app: "1.0 (60)", channel: "appstore" } });
  assert.deepEqual(hello({ client: { platform: "ios", channel: "enterprise" } }), { type: "hello", lastSeq: 3, client: { platform: "ios" } });
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: "presence", state: "foreground" })), { type: "presence", state: "foreground" });
  assert.equal(parseClientMessage(JSON.stringify({ type: "presence", state: "away" })), null);
});

test("报推送：FCM 的 token、浏览器的推送地址和钥匙都要像样；推送地址只认浏览器厂商的推送服务", () => {
  const register = (body: Record<string, unknown>) => parseClientMessage(JSON.stringify({ type: "push_register", ...body }));
  const web = { channel: "webpush", platform: "web", token: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: P256DH, auth: AUTH } };
  assert.deepEqual(register(web), { type: "push_register", ...web });
  assert.equal(register({ ...web, token: "https://evil.example/push" }), null);
  assert.equal(register({ ...web, keys: { p256dh: AUTH, auth: AUTH } }), null);
  assert.equal(register({ ...web, keys: undefined }), null);
  assert.equal(register({ ...web, platform: "symbian" }), null);
  assert.deepEqual(register({ channel: "fcm", platform: "android", token: "dGVzdA:APA91b-x_y" }), { type: "push_register", channel: "fcm", platform: "android", token: "dGVzdA:APA91b-x_y" });
  assert.equal(register({ channel: "fcm", platform: "android", token: "has space" }), null);
  assert.equal(register({ channel: "apns", platform: "ios", token: "0123" }), null);
});

test("这台设备上关掉、打开 Sofy 的通知：关掉时可以带上要忘的 token，打开时带了也不要", () => {
  const notifications = (body: Record<string, unknown>) => parseClientMessage(JSON.stringify({ type: "notifications", ...body }));
  assert.deepEqual(notifications({ on: false }), { type: "notifications", on: false });
  assert.deepEqual(notifications({ on: false, token: "fcm-token:APA91b" }), { type: "notifications", on: false, token: "fcm-token:APA91b" });
  assert.deepEqual(notifications({ on: true, token: "fcm-token:APA91b" }), { type: "notifications", on: true });
  assert.deepEqual(notifications({ on: false, token: "x".repeat(5000) }), { type: "notifications", on: false });
  assert.equal(notifications({ on: "no" }), null);
  assert.equal(notifications({}), null);
});

test("改名字、头像、给 Sofy 起的名字：名字一行、不超过 16 个字，默认头像认得出编号，照片是 base64", () => {
  const profile = (body: Record<string, unknown>) => parseClientMessage(JSON.stringify({ type: "set_profile", ...body }));
  assert.deepEqual(profile({ name: "  Alex  ", sofyName: "小苏" }), { type: "set_profile", name: "Alex", sofyName: "小苏" });
  assert.deepEqual(profile({ name: "" }), { type: "set_profile", name: "" });
  assert.deepEqual(profile({ name: "👨‍👩‍👧".repeat(16) }), { type: "set_profile", name: "👨‍👩‍👧".repeat(16) });
  assert.equal(profile({ name: "名".repeat(17) }), null);
  assert.equal(profile({ sofyName: "第一行\n第二行" }), null);
  assert.equal(profile({ name: 3 }), null);
  assert.deepEqual(profile({ avatar: { preset: "animal-5" } }), { type: "set_profile", avatar: { preset: "animal-5" } });
  assert.deepEqual(profile({ avatar: { photo: "/9j/4AAQSkZJRg==" } }), { type: "set_profile", avatar: { photo: "/9j/4AAQSkZJRg==" } });
  assert.deepEqual(profile({ avatar: {} }), { type: "set_profile", avatar: {} });
  assert.equal(profile({ avatar: { preset: "../etc" } }), null);
  assert.equal(profile({ avatar: { photo: "not base64!" } }), null);
  assert.equal(profile({ avatar: "person-1" }), null);
});

test("按操作按钮交过来的屏幕带着 via: screen，不认得的来源当在对话里发的", () => {
  const say = (body: Record<string, unknown>) => parseClientMessage(JSON.stringify({ type: "say", text: "", clientId: "c1", images: [{ data: "/9j/4AAQ", width: 10, height: 20 }], ...body }));
  assert.equal((say({ via: "screen" }) as { via?: string } | null)?.via, "screen");
  assert.equal((say({ via: "clipboard" }) as { via?: string } | null)?.via, undefined);
  assert.equal((say({}) as { via?: string } | null)?.via, undefined);
});

test("交给 Sofy 的请求：图要像样；灵动岛 token 不像就当没带", () => {
  const image = { data: "/9j/4AAQ", width: 10, height: 20 };
  const token = "ab".repeat(40);
  assert.deepEqual(parseScreenHandoff({ ...image, activity: { token, environment: "production" } }), { image, activity: { token, environment: "production" } });
  assert.deepEqual(parseScreenHandoff({ ...image, activity: { token: "not-hex", environment: "production" } }), { image });
  // 快捷指令里挑的用法：认得的才带上，不认得的当没挑。
  assert.deepEqual(parseScreenHandoff({ ...image, ask: "spend" }), { image, ask: "spend" });
  assert.deepEqual(parseScreenHandoff({ ...image, ask: "hack" }), { image });
  // 手机给这一屏起的 id：后台传和打开 App 补发是同一张时靠它只进一次对话。不像样的当没带。
  assert.deepEqual(parseScreenHandoff({ ...image, id: "1762614999000-3f9a2c1b" }), { image, id: "1762614999000-3f9a2c1b" });
  assert.deepEqual(parseScreenHandoff({ ...image, id: "../x" }), { image });
  assert.deepEqual(parseScreenHandoff({ ...image, activity: { token, environment: "staging" } }), { image });
  assert.deepEqual(parseScreenHandoff(image), { image });
  assert.equal(parseScreenHandoff({ data: "!!", width: 1, height: 1 }), null);
  assert.equal(parseScreenHandoff(null), null);
});

const parse = (message: Record<string, unknown>) => parseClientMessage(JSON.stringify(message));

test("长期页上改计划和数：空字符串是清掉，标题不能清；数的 id、名字、提醒线不像样的不要", () => {
  assert.deepEqual(parse({ type: "edit_goal", id: "g1", action: "update", title: " 录第一期 ", deadline: "" }), { type: "edit_goal", id: "g1", action: "update", title: "录第一期", deadline: "" });
  assert.equal(parse({ type: "edit_goal", id: "g1", action: "update", title: "" }), null);
  assert.equal(parse({ type: "edit_goal", id: "g1", action: "wipe" }), null);
  assert.equal(parse({ type: "edit_goal", id: "g1", action: "update", rhythm: 3 }), null);
  assert.deepEqual(parse({ type: "edit_metric", id: "sleep", action: "alert", below: 360 }), { type: "edit_metric", id: "sleep", action: "alert", below: 360 });
  assert.equal(parse({ type: "edit_metric", id: "c_spending", action: "rename" }), null, "改名要给名字");
  assert.equal(parse({ type: "edit_metric", id: "c_spending", action: "rename", name: "一个特别特别长的名字" }), null);
  assert.equal(parse({ type: "edit_metric", id: "../x", action: "remove" }), null);
  assert.equal(parse({ type: "edit_metric", id: "sleep", action: "alert", below: "low" }), null);
});
