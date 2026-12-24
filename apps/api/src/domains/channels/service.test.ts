import assert from "node:assert/strict";
import { test } from "node:test";
import type { LiveActivityPush } from "../../platform/apns.ts";
import type { ScreenActivity } from "../conversation/client-message.ts";
import { TurnController } from "../conversation/turn.ts";
import { fakeContext } from "../kernel/testing.ts";
import type { ChannelReply } from "./index.ts";
import { OutboundService, SCREEN_ACTIVITY_LINGER_SECONDS, SCREEN_ACTIVITY_MAX_SECONDS, SCREEN_REPLY_LIMIT } from "./service.ts";

const ACTIVITY: ScreenActivity = { token: "a1b2c3", environment: "production" };

/** 一个出口服务，外面的三样记下来；islandUp 是 false 时灵动岛推不上去。 */
function outbound(options: { islandUp?: boolean } = {}) {
  const fake = fakeContext();
  const turns = new TurnController();
  const sent = { delivered: [] as { reply: ChannelReply; text: string }[], dropped: [] as ChannelReply[], island: [] as { target: ScreenActivity; update: LiveActivityPush }[] };
  const service = new OutboundService(fake.context, {
    turns,
    deliver: async (reply, text) => void sent.delivered.push({ reply, text }),
    dropPending: async (reply) => void sent.dropped.push(reply),
    liveActivity: async (target, update) => (sent.island.push({ target, update }), options.islandUp ?? true),
  });
  const settle = () => Promise.all(fake.record.background);
  return { service, turns, sent, fake, settle };
}

test("别的聊天软件：回话送给最后说话的那一句，前面几句 Discord 的「正在想」撤掉，回完就没人等了", async () => {
  const { service, turns, sent, settle } = outbound();
  service.awaitChannel({ channel: "discord", token: "t1" });
  service.awaitChannel({ channel: "telegram", chatId: "c1" });
  assert.equal(service.replyChannel(), "telegram");
  service.answer("  好的，记下了。 ");
  await settle();
  assert.deepEqual(sent.delivered, [{ reply: { channel: "telegram", chatId: "c1" }, text: "好的，记下了。" }]);
  assert.deepEqual(sent.dropped, [{ channel: "discord", token: "t1" }]);
  assert.deepEqual(turns.waiting, []);
  assert.equal(service.replyChannel(), null);
});

test("空话不送，等下一句真说出来的", async () => {
  const { service, sent, settle } = outbound();
  service.awaitChannel({ channel: "slack", channel_id: "D1" });
  service.answer("   ");
  await settle();
  assert.deepEqual(sent.delivered, []);
  assert.equal(service.replyChannel(), "slack");
});

test("他回到 App 里说话：聊天软件那几个不再等，灵动岛那一屏照旧等", async () => {
  const { service } = outbound();
  service.awaitChannel({ channel: "telegram", chatId: "c1" });
  await service.awaitScreen("it-1", ACTIVITY);
  service.returnedToApp();
  assert.equal(service.replyChannel(), null);
  assert.equal(service.screenTurn(), true);
});

test("交过来一屏：排好最晚收掉的时刻；只认最新的一屏和它挑的用法", async () => {
  const { service, fake } = outbound();
  await service.awaitScreen("it-1", ACTIVITY, "spend");
  await service.awaitScreen("it-2", ACTIVITY, "translate");
  assert.equal(service.screenAsk("it-1"), undefined);
  assert.equal(service.screenAsk("it-2"), "translate");
  const now = fake.context.clock.now().getTime() / 1000;
  assert.deepEqual(
    fake.tasks.map((task) => [task.callback, task.time - now]),
    [
      ["endScreenActivity", SCREEN_ACTIVITY_MAX_SECONDS],
      ["endScreenActivity", SCREEN_ACTIVITY_MAX_SECONDS],
    ],
  );
});

test("回完那一屏：灵动岛换成办完的结果（协议里的 ScreenActivityState）、展开一下，过一会儿收掉；不推通知", async () => {
  const { service, sent, fake, settle } = outbound();
  await service.awaitScreen("it-1", ACTIVITY);
  assert.equal(service.screenResult({ scene: "pickup", headline: "取餐码", value: "A12", detail: "13:20 前" }), true);
  service.answer("13:20 前到前台取，到点前提醒你。");
  await settle();
  assert.equal(sent.island.length, 1);
  assert.deepEqual(sent.island[0]!.update, {
    event: "update",
    contentState: { phase: "answered", reply: "13:20 前到前台取，到点前提醒你。", scene: "pickup", headline: "取餐码", value: "A12", detail: "13:20 前", itemId: "it-1" },
    alert: { title: "取餐码", body: "A12\n13:20 前" },
  });
  assert.equal(fake.tasks.at(-1)!.time - fake.context.clock.now().getTime() / 1000, SCREEN_ACTIVITY_LINGER_SECONDS);
  assert.deepEqual(fake.record.pushes, []);
  assert.equal(service.screenTurn(), false);
});

test("回话太长截到灵动岛放得下；没调 screen_result 时提醒里是回话本身", async () => {
  const { service, sent, settle } = outbound();
  await service.awaitScreen("it-1", ACTIVITY);
  service.answer("长".repeat(SCREEN_REPLY_LIMIT + 20));
  await settle();
  const update = sent.island[0]!.update;
  assert.equal(update.contentState.reply.length, SCREEN_REPLY_LIMIT);
  assert.ok(update.contentState.reply.endsWith("…"));
  assert.equal(update.alert?.title, "Sofy");
  assert.equal(update.alert?.body, update.contentState.reply);
});

test("没有活动（关了实时活动）或推不上去：照常推一条通知，点开进对话", async () => {
  for (const { activity, islandUp } of [{ activity: undefined, islandUp: true }, { activity: ACTIVITY, islandUp: false }]) {
    const { service, fake, settle } = outbound({ islandUp });
    await service.awaitScreen("it-1", activity);
    service.answer("这是一张退款单。");
    await settle();
    assert.deepEqual(fake.record.pushes, [{ text: "这是一张退款单。", extra: { open: "chat" } }]);
  }
});

test("不是交过来的一屏：screen_result 写不进去", () => {
  const { service } = outbound();
  assert.equal(service.screenTurn(), false);
  assert.equal(service.screenResult({ scene: "bill", headline: "记了一笔" }), false);
});

test("收掉活动：推 end，系统马上收", async () => {
  const { service, sent, fake } = outbound();
  await service.endScreenActivity(ACTIVITY);
  assert.deepEqual(sent.island, [{ target: ACTIVITY, update: { event: "end", contentState: { phase: "answered", reply: "" }, dismissalDate: Math.floor(fake.context.clock.now().getTime() / 1000) } }]);
});
