import assert from "node:assert/strict";
import { test } from "node:test";
import { TurnController } from "./turn.ts";

test("一句回话：idle → thinking → speaking → idle；开始时清掉上一句的停止和作废", () => {
  const turns = new TurnController();
  assert.deepEqual([turns.phase, turns.replying, turns.spoke], ["idle", false, false]);
  turns.begin();
  assert.deepEqual([turns.phase, turns.replying, turns.spoke], ["thinking", true, false]);
  turns.markSpoke();
  assert.deepEqual([turns.phase, turns.spoke], ["speaking", true]);
  turns.end();
  assert.equal(turns.phase, "idle");
  // 没在回时出字不算数。
  turns.markSpoke();
  assert.equal(turns.phase, "idle");
});

test("他又说了一句：还没出字就作废这一句、排一句新的；已经在说就说完再回；排着的不再排", () => {
  const turns = new TurnController();
  turns.begin();
  assert.equal(turns.schedule(), true);
  assert.deepEqual([turns.superseded, turns.halted, turns.scheduled], [true, true, true]);
  assert.equal(turns.schedule(), false);
  turns.end();
  turns.begin();
  assert.deepEqual([turns.superseded, turns.scheduled], [false, false]);
  turns.markSpoke();
  turns.schedule();
  assert.deepEqual([turns.superseded, turns.halted, turns.scheduled], [false, false, true]);
});

test("点了停止：只停正在说的这一句，没在回就什么都不做；说完以后停止清掉", () => {
  const turns = new TurnController();
  turns.requestStop();
  assert.equal(turns.stopRequested, false);
  turns.begin();
  turns.requestStop();
  assert.deepEqual([turns.stopRequested, turns.halted], [true, true]);
  turns.end();
  assert.equal(turns.stopRequested, false);
});

test("排队：一句句回，不并发；出错不连累后面的；都回完了才说一声空了", async () => {
  const turns = new TurnController();
  const order: string[] = [];
  let idle = 0;
  const job = (name: string, fail = false) => async () => {
    order.push(`start ${name}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    order.push(`end ${name}`);
    if (fail) throw new Error("模型没回上来");
  };
  turns.enqueue(job("a", true), () => idle++);
  turns.enqueue(job("b"), () => idle++);
  assert.equal(turns.queued, 2);
  assert.equal(turns.busy, true);
  await turns.settled();
  assert.deepEqual(order, ["start a", "end a", "start b", "end b"]);
  assert.deepEqual([turns.queued, idle], [0, 1]);
});

test("谁在等这一轮的回话：按先后记着，可以去掉一部分，回完一起取走", () => {
  const turns = new TurnController();
  turns.wait({ kind: "channel", reply: { channel: "telegram", chatId: "c1" } });
  turns.wait({ kind: "screen", itemId: "it-1" });
  assert.deepEqual(turns.waiting.map((waiter) => waiter.kind), ["channel", "screen"]);
  turns.keepWaiting((waiter) => waiter.kind !== "channel");
  assert.deepEqual(turns.waiting.map((waiter) => waiter.kind), ["screen"]);
  assert.deepEqual(turns.takeWaiting(), [{ kind: "screen", itemId: "it-1" }]);
  assert.deepEqual(turns.waiting, []);
});
