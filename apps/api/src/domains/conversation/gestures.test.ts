import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeContext } from "../kernel/testing.ts";
import { GestureService, NUDGE_DEBOUNCE_MS } from "./gestures.ts";
import { TurnController } from "./turn.ts";

const NOW = new Date("2026-10-26T06:00:00Z");

function gestures() {
  const fake = fakeContext({ now: NOW, overSoftCap: true });
  let replies = 0;
  const service = new GestureService(fake.context, { turns: new TurnController(), spoken: () => "zh-Hans", replyToLatest: () => void (replies += 1) });
  return { fake, service, replies: () => replies };
}

test("手势：他在 Sofy 那条上点的表情记在那条上，同一个不重记，取消就去掉", () => {
  const { fake, service } = gestures();
  const item = fake.context.feedLog.append({ type: "sofy", blocks: [{ type: "paragraph", text: "早" }] });
  service.react(item.id, "👍");
  assert.equal(fake.record.updates.length, 1);
  const updated = fake.record.updates[0]!;
  assert.equal(updated.body.type === "sofy" && updated.body.userReaction, "👍");
  fake.context.feedLog.update(updated);
  service.react(item.id, "👍");
  assert.equal(fake.record.updates.length, 1);
  service.react(item.id, undefined);
  const cleared = fake.record.updates[1]!;
  assert.equal(cleared.body.type === "sofy" && "userReaction" in cleared.body, false);
});

test("手势：他自己说的那条不能被当成 Sofy 的点表情", () => {
  const { fake, service } = gestures();
  const item = fake.context.feedLog.append({ type: "user", text: "嗯" });
  service.react(item.id, "👍");
  assert.equal(fake.record.updates.length, 0);
});

test("手势：连着双击只算拍了一次；到了上限不接", async () => {
  const { fake, service } = gestures();
  service.nudge();
  service.nudge();
  assert.equal(fake.record.posts.filter((item) => item.body.type === "nudge").length, 1);
  fake.setNow(new Date(NOW.getTime() + NUDGE_DEBOUNCE_MS + 1));
  service.nudge();
  assert.equal(fake.record.posts.filter((item) => item.body.type === "nudge").length, 2);
  await service.answerNudge();
  assert.equal(fake.record.posts.length, 2);
});

test("手势：到了上限，收尾的短句照常排回话", async () => {
  const { fake, service, replies } = gestures();
  fake.context.feedLog.append({ type: "sofy", blocks: [{ type: "paragraph", text: "那就明天见。" }] });
  const item = fake.context.feedLog.append({ type: "user", text: "好" });
  await service.answerCloser(item);
  assert.equal(replies(), 1);
});
