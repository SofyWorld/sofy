import assert from "node:assert/strict";
import { test } from "node:test";
import { Memory } from "@sofy/memory";
import { PROACTIVE_RULES } from "../proactive/proactive.ts";
import { fakeContext } from "../kernel/testing.ts";
import { PaceService } from "./service.ts";

const NOW = new Date("2026-10-26T06:00:00Z");

function setup() {
  const fake = fakeContext({ now: NOW });
  const memory = new Memory(fake.context.sql);
  const pace = new PaceService(fake.context, {
    memory: () => memory,
    recentOutreach: () => [],
    pushesToday: () => 1,
    learnedMessage: () => ({ type: "learned", items: [], paused: false }),
  });
  return { pace, fake, memory };
}

test("他说一天只推一次：记成偏好，偏好页重发，节奏按他说的；再说一次取代上一条", () => {
  const { pace, fake, memory } = setup();
  assert.equal(pace.current(NOW).pushPerDay, PROACTIVE_RULES.pushPerDay);
  assert.equal(pace.set({ pushPerDay: 1 }, null, NOW).pushPerDay, 1);
  assert.equal(fake.record.broadcasts.at(-1)?.type, "learned");
  pace.set({ pushPerDay: 2 }, null, NOW);
  assert.equal(pace.current(NOW).pushPerDay, 2);
  assert.equal(memory.items.list({ kinds: ["preference"], statuses: ["active"] }).length, 1);
});

test("今天推过几次：各处推的加上约好的练习；问过的猜的偏好一天内带给回话那一轮", () => {
  const { pace, fake } = setup();
  assert.equal(pace.pushedToday(NOW), 1);
  assert.equal(pace.askedNote(NOW), "");
  pace.noteAsked(999, NOW);
  assert.ok(fake.context.profile.get("asked_preference"));
  // 那一条不存在（或者已经定了）：不带。
  assert.equal(pace.askedNote(NOW), "");
});
