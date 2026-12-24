import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardEvent } from "@sofy/protocol";
import { calendarFile, calendarFileName } from "./ics.ts";

const now = new Date("2026-10-28T08:00:00Z");

test("有钟点的日程写成 UTC，带地点和备注，逗号分号要转义", () => {
  const event: CardEvent = {
    title: "雅思口语模考",
    start: "2026-10-30T11:00:00Z",
    end: "2026-10-30T12:30:00Z",
    allDay: false,
    timezone: "Asia/Shanghai",
    location: "图书馆 3 楼, 自习室",
    notes: "带上题卡;别迟到",
    added: false,
  };
  const ics = calendarFile(event, "item-1", now);
  assert.match(ics, /DTSTART:20261030T110000Z\r\n/);
  assert.match(ics, /DTEND:20261030T123000Z\r\n/);
  assert.match(ics, /LOCATION:图书馆 3 楼\\, 自习室/);
  assert.match(ics, /DESCRIPTION:带上题卡\\;别迟到/);
  assert.match(ics, /UID:item-1@example.com/);
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
});

test("全天日程按他那天的日期写，结束日往后推一天", () => {
  const event: CardEvent = {
    title: "搬家",
    // 上海那天的零点
    start: "2026-11-06T16:00:00Z",
    end: "2026-11-07T16:00:00Z",
    allDay: true,
    timezone: "Asia/Shanghai",
    added: false,
  };
  const ics = calendarFile(event, "item-2", now);
  assert.match(ics, /DTSTART;VALUE=DATE:20261107\r\n/);
  assert.match(ics, /DTEND;VALUE=DATE:20261109\r\n/);
});

test("长行按字折，不切坏汉字；文件名去掉不能用的字", () => {
  const event: CardEvent = { title: "很长".repeat(40), start: "2026-10-30T11:00:00Z", end: "2026-10-30T12:00:00Z", allDay: false, timezone: "UTC", added: false };
  const ics = calendarFile(event, "item-3", now);
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
  assert.equal(calendarFileName({ ...event, title: "周五: 交报告/改PPT" }), "周五 交报告 改PPT.ics");
});
