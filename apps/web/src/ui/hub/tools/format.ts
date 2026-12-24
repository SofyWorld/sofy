import type { ConnectorView, SkillView } from "@sofy/protocol";
import { dayOffset, type ConnectorLink } from "@sofy/client/hub/tools";
import { locale, t } from "../../i18n.ts";

/**
 * 工具页上几处时间和一句话的写法（照 iPhone SkillRunsSection.when、HealthCopy、ConnectorLink.detail）。
 * 钟点、星期、月日都交给 Intl，跟着界面语言和浏览器的 12/24 小时制，不手写「月日」。
 */

const clockFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" });
const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: "short" });
const dayFormat = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const relativeFormat = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });

function parsed(iso: string | undefined | null): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 今天 09:00、明天 09:00、周三 20:30、11月2日 09:00：技能到点自己跑的时间、账本一笔的时间。 */
export function skillWhen(iso: string | undefined | null, now = new Date()): string {
  const date = parsed(iso);
  if (!date) return "";
  const clock = clockFormat.format(date);
  const days = dayOffset(date, now);
  if (days === 0) return t("hub.tools.when.today", { clock });
  if (days === 1) return t("hub.tools.when.tomorrow", { clock });
  if (days === -1) return t("hub.tools.when.yesterday", { clock });
  if (Math.abs(days) < 7) return t("hub.tools.when.weekday", { weekday: weekdayFormat.format(date), clock });
  return dayFormat.format(date);
}

/** 技能上一次自己跑的结果那一行小字：什么时候、跑成什么样。每种结果一整句，不拼。 */
export function lastRunEyebrow(run: NonNullable<SkillView["lastRun"]>, now = new Date()): string {
  const at = skillWhen(run.at, now);
  switch (run.outcome) {
    case "said":
      return t("hub.tools.run.said", { at });
    case "quiet":
      return t("hub.tools.run.quiet", { at });
    case "failed":
      return t("hub.tools.run.failed", { at });
    default:
      return t("hub.tools.run.skipped", { at });
  }
}

/** 后端给的时间写成「5 分钟前」：健康数据最近一次同步、一台设备上次推送。 */
export function agoText(iso: string, now = Date.now()): string {
  const date = parsed(iso);
  if (!date) return iso;
  const seconds = Math.round((date.getTime() - now) / 1000);
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["second", 60],
    ["minute", 60],
    ["hour", 24],
    ["day", 7],
    ["week", 4.35],
    ["month", 12],
  ];
  let value = seconds;
  for (const [unit, size] of steps) {
    if (Math.abs(value) < size) return relativeFormat.format(Math.round(value), unit);
    value /= size;
  }
  return relativeFormat.format(Math.round(value), "year");
}

/** 插件那一行的灰字：连上了写它能做什么，没连上写差哪一步。授权在手机上的按权限各写整句，不拼「日历」「定位」。 */
export function linkDetail(connector: ConnectorView, link: ConnectorLink): string {
  if (link === "phone") return connector.permission === "location" ? t("hub.tools.phone.location") : t("hub.tools.phone.calendar");
  if (link === "phoneOnly") return t("hub.tools.phoneOnly");
  return connector.blurb;
}

/** 详情页名字下面那一行：谁提供的，怎么连。 */
export function providerLine(connector: ConnectorView, link: ConnectorLink): string {
  const by = connector.by;
  if (link === "builtin") return t("hub.tools.by.builtin", { by });
  if (link === "connected") return t("hub.tools.by.connected", { by });
  if (link === "phone" || link === "phoneOnly") return t("hub.tools.by.phone", { by });
  switch (connector.via) {
    case "device":
      return t("hub.tools.by.device", { by });
    case "account":
      return t("hub.tools.by.account", { by });
    case "service":
      return t("hub.tools.by.service", { by });
    case "link":
      return t("hub.tools.by.link", { by });
    default:
      return t("hub.tools.by.plain", { by });
  }
}
