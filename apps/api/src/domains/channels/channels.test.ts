import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryStorage } from "../../platform/testing.ts";
import { channelLinkUrl, plainText, splitMessage } from "./index.ts";
import { parseDiscordInteraction, parseSlackEvent, parseTelegramUpdate, verifyDiscord, verifySlack } from "./inbound.ts";
import { CHANNEL_CODE_TTL_MS, CHANNEL_CODES_PER_HOUR, ChannelLinkStore, CHANNEL_LINK_MIGRATIONS } from "./store.ts";

const memorySql = (): SqlStorage => memoryStorage(CHANNEL_LINK_MIGRATIONS);

const now = Date.parse("2026-11-04T08:00:00Z");

test("连接码认领一次就作废，过期的不认，连接页看得到连上了没有", () => {
  const store = new ChannelLinkStore(memorySql());
  const code = store.issue("telegram", "user-a", now)!;
  assert.match(code, /^[A-Za-z0-9]{20,64}$/);
  assert.equal(store.state(code, now), "pending");
  // 别家的码不认。
  assert.equal(store.claim("discord", code, "999", now), null);
  assert.equal(store.claim("telegram", code, "123", now + 1000), "user-a");
  assert.equal(store.state(code, now + 1000), "bound");
  assert.equal(store.claim("telegram", code, "456", now + 2000), null);
  assert.equal(store.user("telegram", "123"), "user-a");

  const late = store.issue("telegram", "user-b", now)!;
  assert.equal(store.claim("telegram", late, "789", now + CHANNEL_CODE_TTL_MS + 1), null);
  assert.equal(store.state(late, now + CHANNEL_CODE_TTL_MS + 1), "expired");
});

test("每个软件一个人只连一个账号，一个账号也只连一个人；断开、删号都忘掉", () => {
  const store = new ChannelLinkStore(memorySql());
  store.claim("telegram", store.issue("telegram", "user-a", now)!, "111", now);
  // 换了一个 Telegram 账号重新连：旧的不再认。
  store.claim("telegram", store.issue("telegram", "user-a", now)!, "222", now);
  assert.equal(store.user("telegram", "111"), null);
  assert.equal(store.user("telegram", "222"), "user-a");
  // 同一个 Telegram 账号被另一个 Sofy 用户连走。
  store.claim("telegram", store.issue("telegram", "user-b", now)!, "222", now);
  assert.equal(store.user("telegram", "222"), "user-b");

  store.claim("discord", store.issue("discord", "user-b", now)!, "d1", now);
  store.unlink("telegram", "user-b");
  assert.equal(store.user("telegram", "222"), null);
  assert.equal(store.user("discord", "d1"), "user-b");
  store.forgetUser("user-b");
  assert.equal(store.user("discord", "d1"), null);
});

test("连接码开得太勤就不给了", () => {
  const store = new ChannelLinkStore(memorySql());
  for (let index = 0; index < CHANNEL_CODES_PER_HOUR; index++) assert.ok(store.issue("slack", "user-a", now + index));
  assert.equal(store.issue("slack", "user-a", now + 100), null);
  assert.ok(store.issue("slack", "user-a", now + 3_600_001));
});

test("Telegram：只认私聊；/start 后面是连接码；不是文字的另说", () => {
  const base = { chat: { id: 42, type: "private" }, from: { id: 7, language_code: "ja" } };
  assert.deepEqual(parseTelegramUpdate({ message: { ...base, text: "/start abcDEF123456" } }), { kind: "start", externalId: "7", chatId: "42", code: "abcDEF123456", lang: "ja" });
  assert.deepEqual(parseTelegramUpdate({ message: { ...base, text: "  明天几点起  " } }), { kind: "say", externalId: "7", chatId: "42", text: "明天几点起", lang: "ja" });
  assert.equal(parseTelegramUpdate({ message: { ...base, photo: [{}] } }).kind, "unsupported");
  assert.equal(parseTelegramUpdate({ message: { ...base, text: "/start" } }).kind, "unsupported");
  assert.equal(parseTelegramUpdate({ message: { ...base, chat: { id: -5, type: "group" }, text: "hi" } }).kind, "ignore");
  assert.equal(parseTelegramUpdate({ edited_message: {} }).kind, "ignore");
});

test("Discord：/sofy 带的那句话，服务器里和私聊里都认得出是谁", () => {
  assert.deepEqual(parseDiscordInteraction({ type: 1 }), { kind: "ping" });
  const say = { type: 2, token: "tok", locale: "en-US", data: { name: "sofy", options: [{ name: "message", value: " hi " }] } };
  assert.deepEqual(parseDiscordInteraction({ ...say, user: { id: "u1" } }), { kind: "say", externalId: "u1", text: "hi", token: "tok", lang: "en-US" });
  assert.equal(parseDiscordInteraction({ ...say, member: { user: { id: "u2" } } }).kind, "say");
  assert.equal(parseDiscordInteraction({ ...say, data: { name: "other" }, user: { id: "u1" } }).kind, "ignore");
});

test("Slack：地址验证；只认私聊里人说的话", () => {
  assert.deepEqual(parseSlackEvent({ type: "url_verification", challenge: "c" }), { kind: "challenge", challenge: "c" });
  const event = { type: "event_callback", team_id: "T1", event: { type: "message", channel_type: "im", user: "U1", text: "在吗", channel: "D1" } };
  assert.deepEqual(parseSlackEvent(event), { kind: "say", externalId: "T1:U1", text: "在吗", channelId: "D1" });
  assert.equal(parseSlackEvent({ ...event, event: { ...event.event, bot_id: "B1" } }).kind, "ignore");
  assert.equal(parseSlackEvent({ ...event, event: { ...event.event, channel_type: "channel" } }).kind, "ignore");
  assert.equal(parseSlackEvent({ ...event, event: { ...event.event, subtype: "message_changed" } }).kind, "ignore");
});

test("Discord 的 Ed25519 签名：对的过，改一个字就不过", async () => {
  const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer);
  const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const body = '{"type":1}';
  const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(`1700000000${body}`)));
  assert.equal(await verifyDiscord(hex(raw), hex(signature), "1700000000", body), true);
  assert.equal(await verifyDiscord(hex(raw), hex(signature), "1700000000", '{"type":2}'), false);
  assert.equal(await verifyDiscord(hex(raw), null, "1700000000", body), false);
});

test("Slack 的签名：对的过，过了五分钟的不认", async () => {
  const secret = "8f742231b10e8888abcd99yyyzzz85a5";
  const body = "token=x&team_id=T1";
  const timestamp = "1700000000";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`v0:${timestamp}:${body}`)));
  const signature = `v0=${[...mac].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  assert.equal(await verifySlack(secret, timestamp, body, signature, 1700000000_000 + 60_000), true);
  assert.equal(await verifySlack(secret, timestamp, `${body}&x`, signature, 1700000000_000), false);
  assert.equal(await verifySlack(secret, timestamp, body, signature, 1700000000_000 + 301_000), false);
});

test("长回话按段落切开，强调记号去掉", () => {
  const long = `${"一".repeat(30)}。\n\n${"二".repeat(30)}。`;
  assert.deepEqual(splitMessage(long, 40), [`${"一".repeat(30)}。`, `${"二".repeat(30)}。`]);
  assert.ok(splitMessage("x".repeat(95), 40).every((part) => part.length <= 40));
  assert.equal(plainText("记得**喝水**"), "记得喝水");
});

test("连接地址：Telegram 先到自己的连接页，Discord 装在他账号上，Slack 只要私聊的权限", () => {
  const env = { PUBLIC_API_ORIGIN: "https://api.example.com", DISCORD_APP_ID: "123", SLACK_CLIENT_ID: "s.1" } as Env;
  assert.equal(channelLinkUrl(env, "telegram", "abc"), "https://api.example.com/channels/telegram/link?code=abc");
  const discord = new URL(channelLinkUrl(env, "discord", "abc"));
  assert.equal(discord.searchParams.get("integration_type"), "1");
  assert.equal(discord.searchParams.get("state"), "abc");
  assert.equal(discord.searchParams.get("redirect_uri"), "https://api.example.com/channels/discord/callback");
  const slack = new URL(channelLinkUrl(env, "slack", "abc"));
  assert.equal(slack.searchParams.get("scope"), "chat:write,im:history");
});
