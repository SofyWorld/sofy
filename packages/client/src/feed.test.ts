import assert from "node:assert/strict";
import { test } from "node:test";
import type { FeedBody } from "@sofy/protocol";
import { legacyCard, rowGap, visibleRows, type Entry } from "./feed.ts";

let seq = 0;
const entry = (id: string, body: FeedBody): Entry => ({ id, seq: ++seq, at: "2026-10-28T08:00:00Z", body });
const sofy = (text: string): FeedBody => ({ type: "sofy", blocks: [{ type: "paragraph", text }] });
const note = (symbol: string, text: string): FeedBody => ({ type: "note", symbol, text });
const kinds = (rows: ReturnType<typeof visibleRows>) => rows.map((row) => (row.kind === "steps" ? `steps(${row.steps.length})` : row.kind === "cards" ? `cards(${row.entries.length})` : row.entry.id));

test("回答过的选项收起，空气泡、只在主控台的卡不显示", () => {
  const rows = visibleRows(
    [
      entry("q1", { type: "choices", choices: [{ id: "a", title: "好", emphasis: "primary" }] }),
      entry("u1", { type: "user", text: "我想想" }),
      entry("q2", { type: "choices", choices: [{ id: "b", title: "行", emphasis: "primary" }] }),
      entry("q3", { type: "choices", choices: [{ id: "c", title: "嗯", emphasis: "primary" }] }),
      entry("s0", sofy("")),
      entry("h0", { type: "host", host: "主持人", text: "" }),
      entry("c0", { type: "card", title: "后台写的", blocks: [], hubOnly: true }),
    ],
    new Set(["q3"]),
  );
  assert.deepEqual(kinds(rows), ["u1", "q2"]);
});

test("查资料的小字并成一组，挪到这一轮她那句话上面；办成的事照样一行", () => {
  const rows = visibleRows(
    [
      entry("u1", { type: "user", text: "查一下" }),
      entry("n1", note("magnifyingglass", "搜了 A")),
      entry("s1", sofy("先说一半")),
      entry("n2", note("doc.text", "读了 B")),
      entry("n3", note("bell", "设了提醒")),
      entry("n4", note("magnifyingglass", "又搜了 C")),
    ],
    new Set(),
  );
  assert.deepEqual(kinds(rows), ["u1", "steps(2)", "s1", "n3", "steps(1)"]);
  const first = rows[1]!;
  assert.equal(first.kind === "steps" && first.steps.map((step) => step.text).join("|"), "搜了 A|读了 B", "隔着她一句话的接到同一组");

  const later = visibleRows([entry("u2", { type: "user", text: "再查" }), entry("s2", sofy("我看看")), entry("n5", note("magnifyingglass", "搜了 D"))], new Set());
  assert.deepEqual(kinds(later), ["u2", "steps(1)", "s2"], "新的一组插在她那句话上面");
});

test("间距：换人说话空开，气泡带出来的卡片、选项近一些，同一个人连着说最近", () => {
  const rows = visibleRows(
    [
      entry("u1", { type: "user", text: "一" }),
      entry("u2", { type: "user", text: "二" }),
      entry("t1", { type: "timestamp", text: "下午 3:00" }),
      entry("s1", sofy("嗯")),
      entry("c1", { type: "card", title: "卡", blocks: [] }),
      entry("u3", { type: "user", text: "好" }),
    ],
    new Set(),
  );
  assert.deepEqual(
    rows.map((_, index) => rowGap(rows, index)),
    [0, 0, 0, 21, 5, 21],
  );
});

test("老对话里的日程当成卡显示：日历贴纸按日程所在的时区，全天的留到第二天", () => {
  const card = legacyCard(
    { type: "event", title: "牙医", start: "2026-10-28T17:00:00Z", end: "2026-10-28T18:00:00Z", allDay: false, timezone: "Asia/Shanghai", when: "明天上午 1 点", location: "诊所", added: false },
    { addToCalendar: "加到日历", whenAt: (when, location) => `${when}，${location}`, labeled: (label, text) => `${label}：${text}` },
  );
  assert.equal(card?.type, "card");
  assert.deepEqual(card?.sticker, { kind: "calendar", date: "2026-10-29" });
  assert.equal(card?.detail, "明天上午 1 点，诊所");
  assert.equal(card?.keepUntil, "2026-10-28T18:00:00.000Z");
  assert.equal(legacyCard(sofy("不是卡"), { addToCalendar: "", whenAt: () => "", labeled: () => "" }), null);
});

test("同一轮连着出的几张卡并成一组，单张照旧", () => {
  const card = (id: string, group?: string) => ({ id, seq: 0, at: "2026-11-04T12:00:00Z", body: { type: "card" as const, title: id, ...(group ? { group } : {}) } });
  const rows = visibleRows([card("a", "g"), card("b", "g"), card("c", "g"), card("d", "h"), card("e")] as never, new Set());
  assert.deepEqual(rows.map((row) => (row.kind === "cards" ? `cards(${row.entries.map((entry) => entry.id).join(",")})` : row.kind === "entry" ? row.entry.id : "steps")), ["cards(a,b,c)", "d", "e"]);
});
