import type { CardEvent } from "@sofy/protocol";

/**
 * 卡片上的日程做成一个 .ics 文件：网页没法直接往系统日历里写，下载下来点开，系统的日历（macOS、Windows 的 Outlook、
 * 安卓的日历）会问加不加。安卓壳以后换成原生的日历插件，直接写进去。
 * 全天的日程按他那天的日期写（不带时区），有钟点的写成 UTC，日历自己换算成他的时区。
 */
export function calendarFile(event: CardEvent, uid: string, now: Date = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Sofy//Sofy Web//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${escape(uid)}@example.com`,
    `DTSTAMP:${utcStamp(now)}`,
  ];
  if (event.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${localDate(event.start, event.timezone)}`);
    // 全天日程的结束是最后一天的零点；ics 的 DTEND 不含当天，要往后推一天。
    const end = localDate(event.end, event.timezone);
    const start = localDate(event.start, event.timezone);
    lines.push(`DTEND;VALUE=DATE:${end > start ? nextDay(end) : nextDay(start)}`);
  } else {
    lines.push(`DTSTART:${utcStamp(new Date(event.start))}`);
    lines.push(`DTEND:${utcStamp(new Date(event.end))}`);
  }
  lines.push(`SUMMARY:${escape(event.title)}`);
  if (event.location) lines.push(`LOCATION:${escape(event.location)}`);
  if (event.notes) lines.push(`DESCRIPTION:${escape(event.notes)}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** 下载时的文件名：日程的标题，去掉文件名里不能用的字。 */
export function calendarFileName(event: CardEvent): string {
  const name = event.title.replace(/[\\/:*?"<>|\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return `${name || "Sofy"}.ics`;
}

function utcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** 那一刻在他的时区里是哪一天：20261028。 */
function localDate(iso: string, timezone: string): string {
  const date = new Date(iso);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  }
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}${part("month")}${part("day")}`;
}

function nextDay(compact: string): string {
  const date = new Date(Date.UTC(Number(compact.slice(0, 4)), Number(compact.slice(4, 6)) - 1, Number(compact.slice(6, 8)) + 1));
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

function escape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** 一行超过 75 个字节要折行（续行以空格开头），按字切，不把一个汉字的 UTF-8 切成两半。 */
function fold(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const pieces: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    const limit = pieces.length === 0 ? 75 : 74;
    if (bytes + size > limit) {
      pieces.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  pieces.push(current);
  return pieces.join("\r\n ");
}
