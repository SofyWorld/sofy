import { formatLocalISO, formatWhen, zonedLocalToDate } from "../../platform/time.ts";
import { describeCalendarFailure, describeRemoval, removeFromPhoneCalendar, writeToPhoneCalendar } from "./calendar.ts";
import { defineTool, functionTool, LIMITS, noteLine, optionalText, text, ToolInputError } from "./kit.ts";

/** 提醒：到点 Sofy 在对话里主动说一句（App 没开时推到手机上）。在后端排定时任务。 */

export const setReminderTool = defineTool<{ text: string; at: string; replaces?: string }>({
  name: "set_reminder",
  runsOn: "server",
  definition: () =>
    functionTool(
      "set_reminder",
      "到点时你会在对话里主动说一句，提醒他一件事。只用在和他在追的事无关的零碎事上（给妈打电话、取快递），只响一次；每天、每周这样重复的，用 save_skill 的 schedule 和 say。约好练习、准备面试、复习这类在追的事的下一次，一律用 track_goal 的 nextAt，不用这个。时间没说具体就按常识定并说一声；改了时间或不用了，旧的用 cancel_reminder 撤掉。",
      {
        type: "object",
        properties: {
          text: { type: "string", description: `提醒时显示的一句话，像便利贴上写的，比如"给妈打电话"。不超过 ${LIMITS.reminderText} 字，十个字以内最好。` },
          at: { type: "string", description: "提醒的时刻，他所在时区的本地时间，格式 YYYY-MM-DDTHH:mm。" },
          replaces: { type: "string", description: "可选，改时间时填原来那条提醒的 id：原来那条会一起撤掉（日历里的也删）。改时间就用这个，不要先 cancel_reminder 再设。" },
        },
        required: ["text", "at"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const replaces = optionalText(args, "replaces", 64);
    return { text: text(args, "text", LIMITS.reminderText), at: text(args, "at", 32), ...(replaces ? { replaces } : {}) };
  },
  async run(input, { host, turn, now }) {
    const at = zonedLocalToDate(input.at, host.timezone);
    if (!at) throw new ToolInputError("at 的格式应为 YYYY-MM-DDTHH:mm");
    if (at.getTime() <= now.getTime()) throw new ToolInputError(`${input.at} 已经过去了，现在是 ${formatLocalISO(now, host.timezone)}`);
    if (at.getTime() - now.getTime() > LIMITS.reminderHorizonDays * 86_400_000) throw new ToolInputError(`最远只能提前 ${LIMITS.reminderHorizonDays} 天`);
    const upcoming = await host.upcomingReminders();
    const replaced = input.replaces ? upcoming.find((reminder) => reminder.id === input.replaces) : undefined;
    if (input.replaces && !replaced) throw new ToolInputError(`没有 id 为 ${input.replaces} 的提醒`);
    if (!replaced && upcoming.length >= LIMITS.activeReminders) throw new ToolInputError(`已经挂着 ${LIMITS.activeReminders} 个提醒了，先取消一些`);
    let removedNote = "";
    if (replaced) {
      await host.cancelScheduled(replaced.id);
      if (replaced.eventId) removedNote = describeRemoval(await removeFromPhoneCalendar(host, replaced.eventId), "日历里原来那条");
    }
    // 也写进他手机的日历，带一个到点就响的提醒：App 没开、推送没到，手机也会响。
    const written = await writeToPhoneCalendar(host, {
      title: input.text,
      start: at.toISOString(),
      end: new Date(at.getTime() + 15 * 60_000).toISOString(),
      allDay: false,
      timezone: host.timezone,
      added: false,
    }, { alarm: true });
    const id = await host.scheduleAt(at, "remind", { text: input.text, ...(written.ok && written.detail ? { eventId: written.detail } : {}) });
    const when = formatWhen(at, now, host.timezone, host.noteLocale);
    host.note("bell", replaced ? host.msg("note.reminderMoved", { when }) : host.msg("note.reminderSet", { when }));
    turn.acted = true;
    // 到点你在对话里说一句，推到他的设备上；一台能收推送的都没有（只在网页上用、没开通知），就只有他自己打开 Sofy 才看得到，照实说。
    const push = host.canPush() ? "到点你在对话里提醒他、推送照常。" : "到点你在对话里提醒他，但他没有能收推送的设备（没装手机上的 Sofy，网页也没开通知），要他自己打开 Sofy 才看得到；跟他说一声，开了通知才会到点弹出来。";
    const calendar = written.ok ? "也写进了他手机的日历，到点手机会响。" : `日历没写进去（${describeCalendarFailure(written.error)}），${push}`;
    return `${replaced ? "改好了" : "设好了"}，id ${id}，${formatLocalISO(at, host.timezone)} 提醒"${input.text}"。${removedNote}${calendar}界面上已经有一行小字说明，你的话里不用再写"提醒已设"。`;
  },
});

export const cancelReminderTool = defineTool<{ id: string }>({
  name: "cancel_reminder",
  runsOn: "server",
  definition: () =>
    functionTool("cancel_reminder", "取消一个还没到点的提醒。id 见系统提示里的提醒列表。", {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    }),
  parse: (args) => ({ id: text(args, "id", 64) }),
  async run(input, { host, turn }) {
    const reminder = (await host.upcomingReminders()).find((candidate) => candidate.id === input.id);
    if (!reminder || !(await host.cancelScheduled(input.id))) throw new ToolInputError(`没有 id 为 ${input.id} 的提醒`);
    host.note("bell.slash", host.msg("note.reminderCanceled", { text: noteLine(reminder.text) }));
    turn.acted = true;
    if (!reminder.eventId) return "取消了。";
    return `取消了。${describeRemoval(await removeFromPhoneCalendar(host, reminder.eventId), "他手机日历里那条")}`;
  },
});
