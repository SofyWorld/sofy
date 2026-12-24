import assert from "node:assert/strict";
import { test } from "node:test";
import { fakeContext } from "../kernel/testing.ts";
import { RemindersService } from "./service.ts";

test("「接下来」：提醒和到点原样说的技能按时间排在一起；给模型看的是他的本地时间", async () => {
  const fake = fakeContext();
  const reminders = new RemindersService(fake.context, async () => [{ id: "skill-a", at: "2026-10-26T02:30:00.000Z", text: "点咖啡", repeat: "工作日 9:00" }]);
  await fake.context.scheduler.at(new Date("2026-10-26T04:00:00Z"), "remind", { text: "喝水" });
  await fake.context.scheduler.at(new Date("2026-10-26T01:00:00Z"), "remind", { text: "吃药", eventId: "ev-1" });
  await fake.context.scheduler.at(new Date("2026-10-26T03:00:00Z"), "runSkill", { skillId: "a", rule: "" });
  const message = await reminders.message();
  assert.deepEqual(message.reminders.map((entry) => entry.text), ["吃药", "点咖啡", "喝水"]);
  assert.deepEqual(await reminders.upcoming(), [
    { id: "task-2", at: "2026-10-26T09:00", text: "吃药", eventId: "ev-1" },
    { id: "task-1", at: "2026-10-26T12:00", text: "喝水" },
  ]);
  await reminders.refresh();
  assert.deepEqual(fake.record.broadcasts, [message]);
});

test("到点：一行小字，再让 Sofy 主动说一句", () => {
  const fake = fakeContext();
  new RemindersService(fake.context, async () => []).remind({ text: "喝水" });
  assert.deepEqual(fake.record.notes, [{ symbol: "bell", text: `note.reminderDue {"text":"喝水"}` }]);
  assert.equal(fake.record.initiatives[0]?.kind, "reminder");
  assert.equal(fake.record.initiatives[0]?.push, true);
  assert.match(fake.record.initiatives[0]?.reason ?? "", /喝水/);
});
