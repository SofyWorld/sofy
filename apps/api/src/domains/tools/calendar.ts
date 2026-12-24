import type { CardEvent } from "@sofy/protocol";
import { localDay } from "@sofy/memory";
import type { CalendarOwner } from "../reminders/calendar-queue.ts";
import { joinPhrases } from "../../platform/messages.ts";
import { capitalizeFirst, formatClock, formatDay, formatLocalISO, formatWhen, isSameLocalDay, zonedDateToDate, zonedLocalToDate } from "../../platform/time.ts";
import type { GoalReads } from "../goals/goals.ts";
import { defineTool, functionTool, LIMITS, optionalText, text, TOOL_FAILED, ToolInputError, type DeviceResult, type ToolHost } from "./kit.ts";

/** 加日程的工具还要看一眼在追的事：同一刻已经是在追的那件，就不再出第二张卡。 */
export interface CalendarToolHost extends ToolHost {
  readonly goals: GoalReads;
}

/**
 * 日历：把一件事写进他手机自带的日历。在手机上执行（EventKit，只写权限），手机写成了才算数，
 * 没给权限、手机不在线都如实告诉模型。
 */

/** 手机上执行这些工具时用的名字，手机在 hello 里报上自己会不会。 */
export const DEVICE_ADD_EVENT = "calendar.add_event";
export const DEVICE_REMOVE_EVENT = "calendar.remove_event";

/** 日程的参数：时间是他的本地时间，buildEvent 换算成绝对时间。add_event 和 show_card 的 event 共用。 */
export type EventInput = { title: string; start: string; end?: string; location?: string; notes?: string };

export const eventProperties = {
  title: { type: "string", description: `日历里显示的标题，用他的语言，简短，比如"字节跳动二面"。不超过 ${LIMITS.eventTitle} 字。` },
  start: { type: "string", description: "开始时间，他所在时区的本地时间。有具体时刻用 YYYY-MM-DDTHH:mm；只知道哪天、或者是全天的事用 YYYY-MM-DD。" },
  end: { type: "string", description: "可选，结束时间，格式和 start 一致。不填时，有时刻的默认一小时，全天的默认就那一天。" },
  location: { type: "string", description: `可选，地点。不超过 ${LIMITS.eventLocation} 字。` },
  notes: { type: "string", description: `可选，备注，比如要带的东西、准备好的三句话。不超过 ${LIMITS.eventNotes} 字。` },
};

export function parseEvent(args: Record<string, unknown>): EventInput {
  const end = optionalText(args, "end", 32);
  const location = optionalText(args, "location", LIMITS.eventLocation);
  const notes = optionalText(args, "notes", LIMITS.eventNotes);
  return {
    title: text(args, "title", LIMITS.eventTitle),
    start: text(args, "start", 32),
    ...(end ? { end } : {}),
    ...(location ? { location } : {}),
    ...(notes ? { notes } : {}),
  };
}

/** 把模型给的本地时间换成绝对时间，校验先后和范围；返回卡片上的日程和一句给人看的时间。 */
export function buildEvent(input: EventInput, now: Date, timezone: string, locale: string): { event: CardEvent; when: string } {
  const timed = zonedLocalToDate(input.start, timezone);
  const start = timed ?? zonedDateToDate(input.start, timezone);
  if (!start) throw new ToolInputError("start 的格式应为 YYYY-MM-DDTHH:mm，全天的用 YYYY-MM-DD");
  const allDay = !timed;

  let end: Date;
  if (input.end) {
    const parsed = allDay ? zonedDateToDate(input.end, timezone) : zonedLocalToDate(input.end, timezone);
    if (!parsed) throw new ToolInputError(allDay ? "全天的日程 end 也用 YYYY-MM-DD" : "end 的格式应为 YYYY-MM-DDTHH:mm");
    end = parsed;
  } else {
    end = allDay ? start : new Date(start.getTime() + 3_600_000);
  }
  if (allDay ? end < start : end <= start) throw new ToolInputError("end 要晚于 start");
  if (end.getTime() - start.getTime() > LIMITS.eventMaxDays * 86_400_000) throw new ToolInputError(`一个日程最长 ${LIMITS.eventMaxDays} 天`);
  // 全天的日程，今天的也算数。
  const past = allDay ? end < now && !isSameLocalDay(end, now, timezone) : start <= now;
  if (past) throw new ToolInputError(`${input.start} 已经过去了，现在是 ${formatLocalISO(now, timezone)}`);
  if (start.getTime() - now.getTime() > LIMITS.eventHorizonDays * 86_400_000) throw new ToolInputError(`最远只能排到 ${LIMITS.eventHorizonDays} 天以后`);

  const when = allDay
    ? formatDay(start, end, now, timezone, locale)
    : isSameLocalDay(start, end, timezone)
      ? `${formatWhen(start, now, timezone, locale)}–${formatClock(end, timezone, locale)}`
      : `${formatWhen(start, now, timezone, locale)} – ${formatWhen(end, now, timezone, locale)}`;
  const event: CardEvent = {
    title: input.title,
    start: start.toISOString(),
    end: end.toISOString(),
    allDay,
    timezone,
    added: false,
    ...(input.location ? { location: input.location } : {}),
    ...(input.notes ? { notes: input.notes } : {}),
  };
  return { event, when: capitalizeFirst(when, locale) };
}

/** 交给手机的日程参数：卡上的记号（写没写进去、是哪一条）不用给。alarm：到点手机自己响一下（提醒用）。 */
export function devicePayload(event: CardEvent, alarm?: boolean): Record<string, unknown> {
  const { added: _added, eventId: _eventId, ...payload } = event;
  return { ...payload, ...(alarm ? { alarm: true } : {}) };
}

/** 手机这会儿不在：只开着电脑（网页版、电脑版），或者一台设备都没连着。 */
export function phoneAway(result: DeviceResult): boolean {
  return !result.ok && (result.error === "on_computer" || result.error === "offline");
}

/**
 * 交给手机写进日历。做成时 detail 是那条日程的标识，以后删它用。
 * later：手机不在时先记下，手机上的 Sofy 连上再补写，写成了挂回这里（见 calendar-queue.ts）；这时返回 error "queued"。
 */
export async function writeToPhoneCalendar(host: ToolHost, event: CardEvent, options: { alarm?: boolean; later?: CalendarOwner } = {}): Promise<DeviceResult> {
  const result = await host.callDevice(DEVICE_ADD_EVENT, devicePayload(event, options.alarm));
  if (!options.later || !phoneAway(result)) return result;
  host.calendarLater({ write: event, ...(options.alarm ? { alarm: true } : {}), owner: options.later });
  return { ok: false, error: "queued" };
}

/** 把之前写进他手机日历的那条删掉（取消、改时间时）。手机不在就先记下，连上再删，返回 error "queued"。 */
export async function removeFromPhoneCalendar(host: ToolHost, eventId: string): Promise<DeviceResult> {
  const result = await host.callDevice(DEVICE_REMOVE_EVENT, { eventId });
  if (!phoneAway(result)) return result;
  host.calendarLater({ remove: eventId });
  return { ok: false, error: "queued" };
}

/** 删日历里那条的结果，给模型看的一句。what 是"日历里原来那条"这样的说法。 */
export function describeRemoval(result: DeviceResult, what: string): string {
  if (result.ok) return `${what}删了。`;
  if (result.error === "queued") return `${what}这会儿删不了（手机没连着），他手机上的 Sofy 一打开就会自动删掉。`;
  return `${what}没删掉（${describeCalendarFailure(result.error)}），请他自己删。`;
}

/** 没写进去的原因，给模型看的大白话。 */
export function describeCalendarFailure(error: string): string {
  switch (error) {
    case "permission_denied":
      return "他没给日历权限";
    case "unsupported":
    case "offline":
      return "他的手机现在没连着（或者 App 版本太旧），写不了";
    case "on_computer":
      return "他现在是在电脑上用你，手机日历从这边写不进去。跟他说一声，要进手机日历的话，回到手机上的 Sofy 再说一次";
    case "queued":
      return "手机现在没连着（他只开着电脑，或者都没开），这会儿写不进手机日历；他手机上的 Sofy 一打开就会自动补上";
    case "no_device":
      return "他没有装着 Sofy、能写日历的手机（只在网页版或电脑版上用你），写不进日历，以后也不会自动补";
    case "removed_by_user":
      return "他在主控台的工具页里移除了手机日历";
    case "timeout":
      return "手机那边一直没回音（可能权限弹窗他没点）";
    default:
      return `手机上写入失败（${error}）`;
  }
}

export const addEventTool = defineTool<EventInput, CalendarToolHost>({
  name: "add_event",
  runsOn: "device",
  definition: () =>
    functionTool(
      "add_event",
      "把一件有具体日期的事写进他手机自带的日历（第一次会问他要日历权限），对话里出一张日程卡。他说了一件要去做或去参加的事（面试、看病、会议、约饭、出差、截止日），或者让你记进日历时用。结果会告诉你写没写成，写成了才说放进日历了。和提醒不同：提醒是到点你在对话里说一句，日程是进他自己的日历。时间没说具体就按常识定（晚上 8 点、早上 9 点）并说一声；改了时间或不去了，旧的那条撤掉，别让两条并排。",
      { type: "object", properties: eventProperties, required: ["title", "start"], additionalProperties: false },
    ),
  parse: parseEvent,
  async run(input, { host, turn, now }) {
    if (turn.shownCard) throw new ToolInputError("这一轮已经给过一张卡了");
    const { event, when } = buildEvent(input, now, host.timezone, host.noteLocale);
    // 他在追的事里已经有这一刻了（track_goal 带具体时刻的截止，日历也是它写的）：同一件事不再出第二张卡、写第二条日历。
    const tracked = host.goals.active().find((goal) => {
      const at = goal.deadline && goal.deadline.length > 10 ? zonedLocalToDate(goal.deadline, host.timezone) : null;
      return at && !event.allDay && Math.abs(at.getTime() - new Date(event.start).getTime()) < 60_000;
    });
    if (tracked) return `这件事已经是他在追的「${tracked.title}」，时间也写进日历了，不用再出日程卡。`;
    let result = await writeToPhoneCalendar(host, event);
    const day = localDay(new Date(event.start), host.timezone);
    // 全天的日程 end 是最后一天的零点，留到那天过完。
    const keepUntil = event.allDay ? new Date(new Date(event.end).getTime() + 86_400_000).toISOString() : event.end;
    host.putCard({
      type: "card",
      key: `event-${crypto.randomUUID().slice(0, 8)}`,
      title: event.title,
      detail: joinPhrases(host.textLang, [when, event.location].filter((part): part is string => Boolean(part))),
      sticker: { kind: "calendar", date: day },
      ...(event.notes ? { blocks: [{ type: "text", text: event.notes }] } : {}),
      // 没写进去的才留一个按钮，他自己点了用系统的添加界面加。
      ...(result.ok ? {} : { actions: [{ id: "a1", title: host.msg("calendar.add"), style: "primary", do: "calendar" }] }),
      event: { ...event, added: result.ok, ...(result.ok && result.detail ? { eventId: result.detail } : {}) },
      shelf: "now",
      at: event.start,
      keepUntil,
    });
    turn.shownCard = true;
    turn.acted = true;
    // 手机不在：记下这张卡，手机上的 Sofy 一连上就补写进日历（卡可能并进了同一件事的旧卡，按日程找回它）。
    // 并进去的那张同一时间早就进了他的日历，就不用再写。
    const card = phoneAway(result) ? host.shelfCards().find((candidate) => candidate.event?.start === event.start && candidate.title === event.title) : undefined;
    if (card?.event?.added) {
      result = { ok: true };
    } else if (card?.key) {
      host.calendarLater({ write: event, owner: { kind: "card", key: card.key } });
      result = { ok: false, error: "queued" };
    }
    const label = `${event.title}，${formatLocalISO(new Date(event.start), host.timezone)}${event.allDay ? "（全天）" : ""}`;
    if (result.ok) return `已经写进他手机的日历了：${label}。日程卡也在他面前。用一句话交代，比如"周四两点的面试放进你日历了"。`;
    if (!result.ok && result.error === "queued") return `${TOOL_FAILED}${describeCalendarFailure(result.error)}。日程卡已经在他面前（${label}）。跟他说清楚：等他打开手机上的 Sofy 就放进日历，现在还没放，别说已经放好了。`;
    return `${TOOL_FAILED}${describeCalendarFailure(result.error)}，日历里没有这件事。日程卡已经在他面前（${label}），卡上有「放进日历」按钮，他点一下能自己加。照实跟他说没放进去，别说放好了。`;
  },
});
