import assert from "node:assert/strict";
import { test } from "node:test";
import { LANGS } from "@sofy/i18n/lang";
import type { MemoryItem } from "@sofy/memory";
import { effectivePace, learnedPushCap, paceNote, parsePushText, parseQuietText, PACE_TOPICS, pushText, quietText, saidPace, withQuiet } from "./pace.ts";
import { gateMessage, inQuietHours, rhythmOf, type AgendaItem } from "../proactive/proactive.ts";
import { askedPreferenceId, askedPreferenceNote, guessedPreferenceLines } from "../memory/learned.ts";

const TZ = "Asia/Shanghai";
const bj = (local: string) => new Date(`${local}:00+08:00`);

function preference(id: number, topic: string | null, text: string, status: MemoryItem["status"] = "active"): MemoryItem {
  return { id, kind: "preference", topic, subjectId: null, situationId: null, text, detail: null, lang: "zh", validFrom: null, validTo: null, observedAt: "2026-10-26T00:00:00Z", importance: 7, confidence: status === "active" ? "stated" : "inferred", origin: "user", sensitivity: "normal", status, supersededBy: null, pinned: false, createdRun: 1, updatedAt: "2026-10-26T00:00:00Z" } as MemoryItem;
}

test("代码写的说法能原样解析回数；他在工具页改成别的说法就只是一条普通偏好", () => {
  for (const count of [0, 1, 2, 3]) assert.equal(parsePushText(pushText(count, "zh-Hans")), count);
  assert.deepEqual(parseQuietText(quietText({ from: "22:00", to: "08:30" }, "zh-Hans")), { from: "22:00", to: "08:30" });
  assert.deepEqual(parseQuietText("9:00 到 7：30 不推送"), { from: "09:00", to: "07:30" });
  assert.equal(parsePushText("一天最多主动推送 9 次"), undefined);
  assert.equal(parsePushText("少找我"), undefined);
  const said = saidPace([preference(1, PACE_TOPICS.push, "少找我"), preference(2, PACE_TOPICS.quiet, quietText({ from: "22:00", to: "08:00" }, "zh-Hans")), preference(3, PACE_TOPICS.push, pushText(0, "zh-Hans"), "candidate")]);
  assert.deepEqual(said, { quiet: { from: "22:00", to: "08:00" } });
});

test("六种语言写下的节奏都认得回来：他换了语言，以前记下的照样算", () => {
  for (const lang of LANGS) {
    for (const count of [0, 1, 2, 3]) assert.equal(parsePushText(pushText(count, lang)), count, `${lang} ${count}`);
    assert.deepEqual(parseQuietText(quietText({ from: "22:00", to: "08:30" }, lang)), { from: "22:00", to: "08:30" }, lang);
    assert.deepEqual(saidPace([preference(1, PACE_TOPICS.push, pushText(2, lang)), preference(2, PACE_TOPICS.quiet, quietText({ from: "23:00", to: "07:00" }, lang))]), { pushPerDay: 2, quiet: { from: "23:00", to: "07:00" } }, lang);
  }
});

test("回得少就少找；回得正常、样本太少都按默认；他提醒自己的事不算", () => {
  const now = bj("2026-10-26T20:00");
  const entry = (local: string, replied: boolean, kind = "agenda") => ({ at: bj(local).toISOString(), kind, repliedAt: replied ? bj(local).toISOString() : null });
  assert.equal(learnedPushCap([entry("2026-10-25T09:00", false), entry("2026-10-24T09:00", true)], now), undefined);
  const streak = learnedPushCap([entry("2026-10-25T09:00", false), entry("2026-10-24T09:00", false), entry("2026-10-23T09:00", true)], now);
  assert.equal(streak?.pushPerDay, 1);
  assert.equal(streak?.streak, true);
  const low = learnedPushCap([entry("2026-10-25T09:00", true), entry("2026-10-24T09:00", false), entry("2026-10-23T09:00", false), entry("2026-10-22T09:00", false), entry("2026-10-21T09:00", false)], now);
  assert.equal(low?.streak, false);
  assert.equal(low?.asked, 5);
  // 两条他让设的提醒没回，不算 Sofy 找他。
  assert.equal(learnedPushCap([entry("2026-10-25T09:00", false, "reminder"), entry("2026-10-24T09:00", false, "reminder")], now), undefined);
  // 刚开口不到 6 小时还没定。
  assert.equal(learnedPushCap([entry("2026-10-26T18:00", false), entry("2026-10-26T17:00", false)], now), undefined);
  // 两周以前的不算。
  assert.equal(learnedPushCap([entry("2026-10-01T09:00", false), entry("2026-10-02T09:00", false)], now), undefined);
});

test("他说的压过看出来的；默认时给计划的那半句和以前一字不差", () => {
  const learned = { pushPerDay: 1, streak: true, asked: 2, replied: 0 };
  assert.equal(effectivePace({}, undefined).pushPerDay, 2);
  assert.equal(paceNote(effectivePace({}, undefined)), "");
  assert.equal(paceNote(effectivePace({}, learned)), "（最近两次他都没回，少来一点）");
  const said = effectivePace({ pushPerDay: 3 }, learned);
  assert.equal(said.pushPerDay, 3);
  assert.equal(said.learned, undefined);
  assert.match(paceNote(effectivePace({ pushPerDay: 0 }, undefined)), /不要主动推送/);
});

test("他定的不推时段代替估出来的睡觉时间，闸门照它挪；上限 0 就不推", () => {
  const now = bj("2026-10-26T21:30");
  const rhythm = withQuiet(rhythmOf([], now, TZ), { from: "21:00", to: "09:30" });
  assert.equal(inQuietHours(bj("2026-10-26T21:30"), rhythm, TZ), true);
  assert.equal(inQuietHours(bj("2026-10-27T09:00"), rhythm, TZ), true);
  assert.equal(inQuietHours(bj("2026-10-27T10:00"), rhythm, TZ), false);
  const item: AgendaItem = { id: "a1", at: now.toISOString(), until: bj("2026-10-27T12:00").toISOString(), kind: "message", channel: "push", why: "", status: "pending" } as AgendaItem;
  const moved = gateMessage(item, { now, timezone: TZ, rhythm, sentToday: 0, pushPerDay: 2 });
  assert.equal(moved.go, false);
  assert.equal(moved.go === false && moved.later?.toISOString(), bj("2026-10-27T09:30").toISOString());
  const noon = bj("2026-10-27T11:00");
  assert.equal(gateMessage({ ...item, at: noon.toISOString() }, { now: noon, timezone: TZ, rhythm, sentToday: 0, pushPerDay: 0 }).go, false);
});

test("猜的偏好交给计划问，问的时候带编号，回话那一轮知道怎么收尾", () => {
  const lines = guessedPreferenceLines([preference(7, "reply.length", "回答短一点", "candidate"), preference(8, null, "早上别聊工作")]);
  assert.match(lines, /\[p7\]/);
  assert.doesNotMatch(lines, /早上别聊工作/);
  assert.equal(askedPreferenceId("挑他早上空的时候问一句 [p7] 是不是想回答短一点"), 7);
  assert.equal(askedPreferenceId("问问比赛"), undefined);
  assert.match(askedPreferenceNote(preference(7, "reply.length", "回答短一点", "candidate")), /topic 用 reply\.length/);
  assert.match(askedPreferenceNote(preference(9, null, "回答短一点", "candidate")), /forget 删掉 \[9\]/);
});
