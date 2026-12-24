import assert from "node:assert/strict";
import { test } from "node:test";
import type { Lang } from "@sofy/i18n/lang";
import type { Memory } from "@sofy/memory";
import { parseIntro, writeIntro, type Intro } from "./intro.ts";

/** 引导页的回答写进记忆后的几条字。 */
function written(intro: Intro, lang: Lang): string[] {
  const texts: string[] = [];
  const memory = {
    runs: { begin: () => 1, finish: () => undefined },
    items: { byTopic: () => [], add: (_run: number, input: { text: string }) => void texts.push(input.text), supersede: () => undefined },
  } as unknown as Memory;
  writeIntro(memory, intro, new Date("2026-10-28T08:00:00Z"), lang);
  return texts;
}

test("引导页的回答按他的语言记进记忆，中文和以前一样", () => {
  const intro: Intro = { name: "Alex", about: null, focuses: ["sleep", "body"], times: ["morning", "evening"], goal: null };
  assert.deepEqual(written(intro, "zh-Hans"), ['希望被叫作"Alex"', "想在这些方面变好：把作息调规律；多运动，把身体练好", "方便聊天、被提醒的时间：早上、下班后到睡前"]);
  assert.deepEqual(written(intro, "en"), ["Wants to be called “Alex”", "Wants to get better at: keeping regular hours, exercising more and getting fit", "Good times to chat or get reminders: morning, after work until bed"]);
  assert.equal(written(intro, "ja")[1], "よくしたいこと：生活リズムを整えること、運動して体を鍛えること");
});

test("引导页选的那件事：认得的模板、截止和分钟才收，老包不带也照旧", () => {
  assert.deepEqual(parseIntro({ name: "", goal: { template: "exam", deadline: "month", minutes: 20 } })?.goal, { template: "exam", deadline: "month", minutes: 20 });
  assert.equal(parseIntro({ name: "Alex", focuses: ["sleep"] })?.goal, null);
  assert.equal(parseIntro({ name: "", goal: { template: "toString", deadline: "month", minutes: 20 } }), null);
  assert.equal(parseIntro({ name: "", goal: { template: "exam", deadline: "year", minutes: 20 } }), null);
  assert.equal(parseIntro({ name: "", goal: { template: "exam", deadline: "none", minutes: 15 } }), null);
});

test("引导页的六类（2026-11-12）：新加的生活、健康、兴趣也收，记进记忆", () => {
  const intro = parseIntro({ name: "", focuses: ["study", "life", "work", "money", "health", "interest"] });
  assert.deepEqual(intro?.focuses, ["study", "life", "work", "money", "health", "interest"]);
  assert.equal(written(intro!, "zh-Hans")[0], "想在这些方面变好：学东西、备考；把日常生活打理顺；工作上往前走一步；把钱管明白；身体和作息；兴趣爱好");
});
