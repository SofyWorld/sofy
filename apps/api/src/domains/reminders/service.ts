import type { ServerMessage } from "@sofy/protocol";
import type { ReminderPayload } from "../kernel/types.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { noteLine } from "../tools/kit.ts";
import type { AgentContext } from "../kernel/context.ts";
import type { RepeatingReminder } from "../skills/service.ts";

/** 排着的一个提醒，时间是他的本地时间（给模型看的）。 */
export interface UpcomingReminder {
  id: string;
  at: string;
  text: string;
  eventId?: string;
}

type RemindersContext = Pick<AgentContext, "scheduler" | "timezone" | "feed" | "text" | "conversation" | "broadcast">;

/**
 * 提醒：他让 Sofy 到点提醒的事。提醒本身是一个定时任务（Agents SDK 的 schedule，
 * 回调 remind，设和取消在 tools/reminders.ts 里经工具做）。这里管到点说一句、主控台「接下来」那一页的列表、给模型看的列表。
 * 「接下来」里也有到点原样说的技能，从技能那边要（repeating）。
 */
export class RemindersService {
  readonly #context: RemindersContext;
  readonly #repeating: () => Promise<RepeatingReminder[]>;

  constructor(context: RemindersContext, repeating: () => Promise<RepeatingReminder[]>) {
    this.#context = context;
    this.#repeating = repeating;
  }

  /** 定时任务到点：一行小字，再让 Sofy 主动说一句，能马上做的给个按钮。 */
  remind(payload: ReminderPayload): void {
    this.#context.feed.note("bell", this.#context.text.msg("note.reminderDue", { text: noteLine(payload.text) }));
    this.#context.conversation.initiate({ kind: "reminder", push: true, reason: `他让你提醒的事到点了："${payload.text}"。你主动说一句，像朋友顺口提一下，说具体的事；能马上做的用 offer_choices 给个按钮。` });
  }

  /** 「接下来」那一页：提醒和到点原样说的技能，绝对时间，客户端自己按今天、明天分组。 */
  async message(): Promise<Extract<ServerMessage, { type: "upcoming" }>> {
    const reminders = (await this.#due())
      .sort((a, b) => a.time - b.time)
      .map((task) => ({ id: task.id, at: new Date(task.time * 1000).toISOString(), text: (task.payload as ReminderPayload).text }));
    const repeating = await this.#repeating();
    return { type: "upcoming", reminders: [...reminders, ...repeating].sort((a, b) => a.at.localeCompare(b.at)) };
  }

  /**
   * 这一轮做了事（设了、取消了提醒，撤了卡，改了在追的事、技能）：把「接下来」当场推给所有设备，不等他下次打开主控台
   */
  async refresh(): Promise<void> {
    this.#context.broadcast(await this.message());
  }

  /** 给模型看的：排着的提醒，他的本地时间。 */
  async upcoming(): Promise<UpcomingReminder[]> {
    const timezone = this.#context.timezone();
    return (await this.#due())
      .sort((a, b) => a.time - b.time)
      .map((task) => {
        const payload = task.payload as ReminderPayload;
        return { id: task.id, at: formatLocalISO(new Date(task.time * 1000), timezone), text: payload.text, ...(payload.eventId ? { eventId: payload.eventId } : {}) };
      });
  }

  async #due() {
    return (await this.#context.scheduler.list()).filter((task) => task.callback === "remind");
  }
}
