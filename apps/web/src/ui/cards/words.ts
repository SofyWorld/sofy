/**
 * 卡片上的字。读卡、折叠、事卡、时间这几处（anatomy、fold、event、time）只给数和种类，
 * 这里按界面语言从字表里取成一句话（和 iPhone 上 String(localized:) 是同一批句子）。
 */
import { lang, locale, t, type MessageId } from "../i18n.ts";
import type { AnatomyLabels, Eyebrow } from "@sofy/client/cards/anatomy";
import type { Tone } from "@sofy/client/cards/event";
import type { FoldLabels, HintPart } from "@sofy/client/cards/fold";
import type { Countdown, DayWords, Updated } from "@sofy/client/cards/time";

const EYEBROWS: Record<Eyebrow, MessageId> = {
  text: "card.shape.text",
  rows: "card.shape.rows",
  list: "card.shape.list",
  steps: "card.shape.steps",
  facts: "card.shape.facts",
  figure: "card.shape.figure",
  quote: "card.shape.quote",
  books: "card.shape.books",
  countdown: "card.shape.countdown",
  plan: "card.shape.plan",
  "chart.flow": "card.chart.flow",
  "chart.bars": "card.chart.bars",
  "chart.network": "card.chart.network",
  "chart.tree": "card.chart.tree",
  "chart.quadrant": "card.chart.quadrant",
  "chart.track": "card.chart.track",
  weekly: "card.weekly",
};

/** 眉上的形状名：备忘、日程、对比、上周小结…… */
export function eyebrowText(eyebrow: Eyebrow): string {
  return t(EYEBROWS[eyebrow]);
}

/** 读卡时写进卡面的几句话：倒计时的单位、截止日、进度图上的标签。 */
export const anatomyLabels: AnatomyLabels = {
  daysUnit: t("card.daysLeft.unit"),
  until: (deadline) => t("card.daysLeft.until", { deadline }),
  today: t("card.goal.today"),
  elapsed: (percent) => t("card.track.elapsed", { percent }),
  recorded: t("card.track.start"),
};

/** 日程点开后那两条事实的标签。 */
export const foldLabels: FoldLabels = { location: t("card.event.location"), notes: t("card.event.notes") };

/** 事卡眉上的哪天。 */
export const dayWords: DayWords = {
  today: t("card.event.today"),
  tonight: t("card.event.tonight"),
  tomorrow: t("card.event.tomorrow"),
  tomorrowNight: t("card.event.tomorrowNight"),
  dayAfter: t("card.event.dayAfter"),
};

/** 全天的事在几号后面跟的那个字：中文、日文「日」，韩文「일」，英文、西语只写数字（和 iPhone 的 WidgetCopy.allDayUnit 一样按语言定，不进字表）。 */
export const dayUnit: string = lang === "ko" ? "일" : lang === "zh-Hans" || lang === "zh-Hant" || lang === "ja" ? "日" : "";

const TONES: Record<Tone, MessageId> = {
  study: "card.tone.study",
  sport: "card.tone.sport",
  rest: "card.tone.rest",
  life: "card.tone.life",
  done: "card.tone.done",
};

/** 事卡的类型名，水印用它的第一个字。 */
export function toneName(tone: Tone): string {
  return t(TONES[tone]);
}

/** 还有 3 小时 20 分 / 还有 2 天 / 刚刚开始。 */
export function countdownText(countdown: Countdown): string {
  switch (countdown.kind) {
    case "started":
      return t("card.countdown.started");
    case "minutes":
      return t("card.countdown.minutes", { count: countdown.minutes });
    case "hours":
      return countdown.minutes === 0
        ? t("card.countdown.hours", { count: countdown.hours })
        : t("card.countdown.hoursMinutes", { hours: countdown.hours, minutes: countdown.minutes });
    case "days":
      return t("card.countdown.days", { count: countdown.days });
  }
}

/** 卡片角上：刚更新 / 今天 14:32 更新 / 昨天 09:10 更新 / 10月20日更新。 */
export function updatedText(updated: Updated): string {
  switch (updated.kind) {
    case "justNow":
      return t("card.updated.justNow");
    case "today":
      return t("card.updated.today", { time: updated.time });
    case "yesterday":
      return t("card.updated.yesterday", { time: updated.time });
    case "day":
      return t("card.updated.day", { day: updated.day });
  }
}

/** 收着时那一行：「还有地点和 3 件安排」。几样东西按界面语言连起来（中文是「、」「和」）。 */
export function hintText(parts: HintPart[]): string {
  const names = parts.map((part) => {
    switch (part.kind) {
      case "location":
        return foldLabels.location;
      case "rows":
        return t("card.more.rowsPart", { count: part.count });
      case "list":
        return t("card.more.listPart", { count: part.count });
      case "steps":
        return t("card.more.stepsPart", { count: part.count });
      case "text":
        return t("card.more.text");
    }
  });
  if (names.length === 0) return t("card.more.some");
  let list = new Intl.ListFormat(locale, { type: "conjunction" }).format(names);
  // 中文的「和」直接挨着后面的数（「说明和2 条」）：数字前后空一格，和「还有 2 条」一个写法。
  if (lang === "zh-Hans" || lang === "zh-Hant") list = list.replace(/(\p{Script=Han})(\p{Nd})/gu, "$1 $2").replace(/(\p{Nd})(\p{Script=Han})/gu, "$1 $2");
  // 中文数字前后空一格（「还有 2 条」），汉字挨着汉字不空。
  return /^\p{Nd}/u.test(list) ? t("card.more.numbered", { list }) : t("card.more.named", { list });
}

const STREAK_MARKER = "￼";

/** 「连续 6 天」：整句一个译文，数字那一段换成会滚动的数，按占位符切成前后两段。 */
export function streakSentence(): { before: string; after: string } {
  const sentence = t("card.event.streak", { count: STREAK_MARKER });
  const at = sentence.indexOf(STREAK_MARKER);
  if (at < 0) return { before: sentence.trim(), after: "" };
  return { before: sentence.slice(0, at).trim(), after: sentence.slice(at + STREAK_MARKER.length).trim() };
}

/** 约 40 分钟读完 / 约 5 小时读完。 */
export function readingTime(minutes: number): string {
  if (minutes < 60) return t("card.book.minutes", { count: minutes });
  return t("card.book.hours", { count: Math.round(minutes / 60) });
}
