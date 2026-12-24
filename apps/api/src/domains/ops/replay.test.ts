import assert from "node:assert/strict";
import { test } from "node:test";
import type { CallRecord, ChatMessage, ToolDefinition, Usage } from "../../platform/llm.ts";
import { contentHash, REPLAY_MIGRATIONS, ReplayStore, replayEnabled, storedMessage } from "./replay.ts";
import { migratedSql } from "@sofy/sql/testing";

const store = () => new ReplayStore(migratedSql(REPLAY_MIGRATIONS));

const usage: Usage = { model: "deepseek:deepseek-flash", prompt: 12_000, cached: 11_000, completion: 80, reasoning: 0, ms: 1500, firstMs: 900, textMs: 900 };
const TOOL: ToolDefinition = { type: "function", function: { name: "set_reminder", description: "到点提醒他。", parameters: { type: "object" } } };

function call(messages: ChatMessage[], text = "好。", extra: Partial<CallRecord> = {}): CallRecord {
  return { messages, tools: [TOOL], params: { model: "deepseek-flash", thinking: { type: "disabled" } }, output: { text, reasoning: "", toolCalls: [] }, usage, startedAt: "2026-11-05T01:00:00.000Z", ...extra };
}

test("回放名单：env 里逗号或空白隔开的账号 id，别的号、没配都不记", () => {
  const env = { REPLAY_ACCOUNTS: "11111111-1111-4111-8111-111111111111, 22222222-2222-4222-8222-222222222222" };
  assert.equal(replayEnabled(env, "11111111-1111-4111-8111-111111111111"), true);
  assert.equal(replayEnabled(env, "22222222-2222-4222-8222-222222222222"), true);
  assert.equal(replayEnabled(env, "11111111-2222-3333-4444-555555555555"), false);
  assert.equal(replayEnabled({}, "11111111-1111-4111-8111-111111111111"), false);
  assert.equal(replayEnabled({ REPLAY_ACCOUNTS: "" }, ""), false);
});

test("内容哈希：一样的字一样的哈希，差一个字就不一样", () => {
  assert.equal(contentHash("你好"), contentHash("你好"));
  assert.notEqual(contentHash("你好"), contentHash("你好。"));
  assert.match(contentHash(""), /^[0-9a-f]{26}$/);
});

test("照片不留图：data: URL 换成哈希和长度，文字原样", () => {
  const url = `data:image/jpeg;base64,${"A".repeat(5000)}`;
  const stored = JSON.parse(storedMessage({ role: "user", content: [{ type: "text", text: "这是啥" }, { type: "image_url", image_url: { url } }] })) as { content: { type: string; text?: string; image_url?: { url: string } }[] };
  assert.equal(stored.content[0]?.text, "这是啥");
  assert.equal(stored.content[1]?.image_url?.url, `data:image;sha=${contentHash(url)};chars=${url.length}`);
});

test("相邻两轮一样的消息和工具说明只存一份，每次调用记顺序、长度、哈希和输出", () => {
  const replay = store();
  const system: ChatMessage = { role: "system", content: "你是 Sofy。" };
  const first: ChatMessage[] = [system, { role: "user", content: "在吗" }];
  const second: ChatMessage[] = [...first, { role: "assistant", content: "在。" }, { role: "user", content: "明天九点提醒我喝水" }];
  const now = new Date("2026-11-05T01:00:01Z");
  replay.record("reply", call(first, "在。"), { turn: "t1", round: 0, trigger: "user" }, now);
  replay.record("reply", call(second, "好，九点叫你。", { output: { text: "好，九点叫你。", reasoning: "", toolCalls: [{ name: "set_reminder", arguments: '{"text":"喝水"}' }] } }), { turn: "t2", round: 0, trigger: "user" }, now);
  replay.record("plan", call([{ role: "system", content: "想一想今天" }]), undefined, now);
  // 消息 5 段（系统、在吗、在。、提醒、想一想），工具说明 1 段。
  assert.deepEqual(replay.counts(), { calls: 3, blobs: 6 });

  const page = replay.list({ days: 7, limit: 10 }, now);
  assert.equal(page.more, false);
  assert.deepEqual(page.calls.map((entry) => entry.kind), ["plan", "reply", "reply"]);
  const latestReply = page.calls[1]!;
  assert.equal(latestReply.turn, "t2");
  assert.equal(latestReply.round, 0);
  assert.equal(latestReply.trigger, "user");
  assert.deepEqual(latestReply.messages.map((entry) => entry.role), ["system", "user", "assistant", "user"]);
  assert.equal(latestReply.messages[0]!.hash, page.calls[2]!.messages[0]!.hash);
  assert.deepEqual(latestReply.tools?.names, ["set_reminder"]);
  assert.equal(latestReply.output.toolCalls[0]?.name, "set_reminder");
  assert.equal(latestReply.usage.cached, 11_000);
  // 用到的内容都带回来，能原样拼回发出去的消息。
  assert.deepEqual(latestReply.messages.map((entry) => JSON.parse(page.blobs[entry.hash]!) as ChatMessage), second);
  assert.deepEqual(JSON.parse(page.blobs[latestReply.tools!.hash]!), [TOOL]);
});

test("翻页和只看一种：before 往前翻，more 说还有没有", () => {
  const replay = store();
  const now = new Date("2026-11-05T01:00:00Z");
  for (let index = 0; index < 5; index++) replay.record(index % 2 ? "plan" : "reply", call([{ role: "user", content: `第 ${index} 句` }]), undefined, now);
  const page = replay.list({ days: 1, limit: 2 }, now);
  assert.equal(page.calls.length, 2);
  assert.equal(page.more, true);
  const next = replay.list({ days: 1, limit: 10, before: page.calls.at(-1)!.id }, now);
  assert.equal(next.calls.length, 3);
  assert.equal(next.more, false);
  assert.deepEqual(replay.list({ days: 1, limit: 10, kind: "plan" }, now).calls.map((entry) => entry.kind), ["plan", "plan"]);
});

test("只留 14 天：过期的调用删掉，没人再用的内容删掉，留下的调用用得到的内容都在", () => {
  const replay = store();
  const shared: ChatMessage = { role: "system", content: "你是 Sofy。" };
  const old = new Date("2026-10-20T00:00:00Z");
  replay.record("reply", call([shared, { role: "user", content: "很久以前的话" }]), undefined, old);
  const recent = new Date("2026-11-03T12:00:00Z");
  replay.record("reply", call([shared, { role: "user", content: "前天的话" }]), undefined, recent);
  replay.prune(new Date("2026-11-05T00:00:00Z"), true);
  assert.equal(replay.counts().calls, 1);
  const page = replay.list({ days: 14, limit: 10 }, new Date("2026-11-05T00:00:00Z"));
  for (const entry of page.calls[0]!.messages) assert.ok(page.blobs[entry.hash], "留下的调用用到的内容都在");
  // 很久以前那句没人用了，删掉；系统提示和工具说明还在用。
  assert.equal(replay.counts().blobs, 3);
});
