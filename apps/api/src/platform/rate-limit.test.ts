import assert from "node:assert/strict";
import { test } from "node:test";
import { SOCKET_LIMITS, SocketLimiter, TokenBucket, withinHttpLimit } from "./rate-limit.ts";

const limiter = (outcome: boolean | Error): RateLimit => ({
  async limit() {
    if (outcome instanceof Error) throw outcome;
    return { success: outcome };
  },
});

test("HTTP 限流：绑定说超了才挡，没配或出错放行", async () => {
  assert.equal(await withinHttpLimit({}, "SCAN_LIMIT", "u1"), true);
  assert.equal(await withinHttpLimit({ SCAN_LIMIT: limiter(true) }, "SCAN_LIMIT", "u1"), true);
  assert.equal(await withinHttpLimit({ SCAN_LIMIT: limiter(false) }, "SCAN_LIMIT", "u1"), false);
  assert.equal(await withinHttpLimit({ TTS_LIMIT: limiter(new Error("down")) }, "TTS_LIMIT", "u1"), true);
});

test("HTTP 限流按号算：key 是账号 id", async () => {
  const keys: string[] = [];
  const binding: RateLimit = {
    async limit({ key }) {
      keys.push(key);
      return { success: true };
    },
  };
  await withinHttpLimit({ FILE_LIMIT: binding }, "FILE_LIMIT", "account-1");
  assert.deepEqual(keys, ["account-1"]);
});

test("令牌桶：攒满了一下能拿 capacity 个，之后按速度回", () => {
  const bucket = new TokenBucket(3, 1, 0);
  assert.deepEqual([bucket.take(0), bucket.take(0), bucket.take(0), bucket.take(0)], [true, true, true, false]);
  assert.equal(bucket.take(500), false);
  assert.equal(bucket.take(1000), true);
  assert.equal(bucket.take(1000), false);
  // 歇很久也只攒到 capacity
  assert.equal([0, 0, 0, 0].map(() => bucket.take(60_000)).filter(Boolean).length, 3);
});

test("连接一下来一串消息（hello 加 list_*）不挡", () => {
  const socket = new SocketLimiter(0);
  const verdicts = Array.from({ length: 30 }, () => socket.admit("c1", "list_memories", 0, () => ["c1"]));
  assert.ok(verdicts.every((verdict) => verdict === "ok"));
});

test("一条连接刷消息，超了只挡这条连接", () => {
  const socket = new SocketLimiter(0);
  const live = () => ["c1", "c2"];
  for (let i = 0; i < SOCKET_LIMITS.connection.capacity; i += 1) assert.equal(socket.admit("c1", "page_signal", 0, live), "ok");
  assert.equal(socket.admit("c1", "page_signal", 0, live), "connection");
  assert.equal(socket.admit("c2", "page_signal", 0, live), "ok");
});

test("几条连接一起刷，号的桶挡住", () => {
  const socket = new SocketLimiter(0);
  const ids = ["a", "b", "c"];
  const verdicts = ids.flatMap((id) => Array.from({ length: SOCKET_LIMITS.connection.capacity }, () => socket.admit(id, "page_signal", 0, () => ids)));
  assert.equal(verdicts.filter((verdict) => verdict === "ok").length, SOCKET_LIMITS.account.capacity);
  assert.ok(verdicts.includes("account"));
});

test("让模型开口的消息另有更紧的桶，正常打字碰不到", () => {
  const socket = new SocketLimiter(0);
  const live = () => ["c1"];
  // 正常聊天：每 5 秒一句，说一个小时
  for (let second = 0; second < 3600; second += 5) assert.equal(socket.admit("c1", "say", second * 1000, live), "ok");
  // 脚本刷：一下 40 句
  const burst = new SocketLimiter(0);
  const verdicts = Array.from({ length: 40 }, () => burst.admit("c1", "say", 0, live));
  assert.equal(verdicts.filter((verdict) => verdict === "ok").length, SOCKET_LIMITS.model.capacity);
  assert.equal(verdicts.at(-1), "model");
  // 别的消息照样收
  assert.equal(burst.admit("c1", "presence", 0, live), "ok");
});

test("断了的连接的桶会被清掉", () => {
  const socket = new SocketLimiter(0);
  for (let i = 0; i < 40; i += 1) socket.admit(`old-${i}`, "hello", 0, () => []);
  // 清掉以后，同名的新连接拿到满的桶
  for (let i = 0; i < SOCKET_LIMITS.connection.capacity; i += 1) socket.admit("old-0", "page_signal", 1, () => ["old-0"]);
  assert.equal(socket.admit("fresh", "page_signal", 1, () => ["fresh"]), "ok");
});

test("被挡时日志十秒最多记一行", () => {
  const socket = new SocketLimiter(0);
  assert.equal(socket.reportDue(0), true);
  assert.equal(socket.reportDue(5_000), false);
  assert.equal(socket.reportDue(10_000), true);
});
