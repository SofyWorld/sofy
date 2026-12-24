import { log } from "../../platform/log.ts";
import { zonedLocalToDate } from "../../platform/time.ts";
import type { Goal } from "../goals/goals.ts";
import type { AgentContext } from "../kernel/context.ts";
import type { Card } from "../shelf/shelf.ts";
import { DEVICE_ADD_EVENT, DEVICE_REMOVE_EVENT, devicePayload } from "../tools/calendar.ts";
import type { DeviceResult } from "../tools/kit.ts";
import { CalendarQueue, stillInTime, type CalendarChange, type CalendarOwner } from "./calendar-queue.ts";

/**
 * 手机没连着时记下的日历，等能改日历的手机连上再补。
 * 「正在补」以前是 SofyAgent 上的 replayingCalendar，现在只在这里。
 */

export interface CalendarReplayNeighbours {
  /** 交给手机执行（domains/devices 的 DeviceService.call）。 */
  callDevice(tool: string, input: Record<string, unknown>): Promise<DeviceResult>;
  /** 主控台上还摆着的这张卡（domains/shelf）。 */
  shelfCard(key: string, now: Date): Card | undefined;
  /** 他在追的这件事（domains/goals）。 */
  goal(id: string): Goal | undefined;
  /** 在追的事记下写进日历的那条的标识，以后改时间时删得掉。 */
  setGoalEvent(id: string, field: Extract<CalendarOwner, { kind: "goal" }>["field"], eventId: string): void;
}

type CalendarReplayContext = Pick<AgentContext, "userId" | "sql" | "clock" | "timezone" | "feed" | "feedLog">;

export class CalendarReplayService {
  readonly #context: CalendarReplayContext;
  readonly #neighbours: CalendarReplayNeighbours;
  #queue: CalendarQueue | undefined;
  /** 正在补，同一时间只补一遍。 */
  #replaying = false;

  constructor(context: CalendarReplayContext, neighbours: CalendarReplayNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  /** 等着补的那几条（见 calendar-queue.ts）：工具在手机没连着时往里记。 */
  get queue(): CalendarQueue {
    this.#queue ??= new CalendarQueue(this.#context.sql);
    return this.#queue;
  }

  /**
   * 能改日历的手机连上了：手机没连着时记下的日历补写、补删。补之前看一眼还要不要；
   * 手机又断了就留着下次再补，一直没回音的试几次就算了。写成的挂回日程卡、在追的事，以后改时间时删得掉。
   */
  async replay(): Promise<void> {
    if (this.#replaying || !this.queue.size) return;
    this.#replaying = true;
    try {
      for (const entry of this.queue.list()) {
        const { change } = entry;
        const now = this.#context.clock.now();
        if (!stillInTime(entry, now, this.#context.timezone()) || ("write" in change && !this.ownerWants(change, now))) {
          this.queue.drop(entry.id);
          continue;
        }
        const result = "remove" in change
          ? await this.#neighbours.callDevice(DEVICE_REMOVE_EVENT, { eventId: change.remove })
          : await this.#neighbours.callDevice(DEVICE_ADD_EVENT, devicePayload(change.write, change.alarm));
        log.info("calendar.replay", { user: this.#context.userId, change: "remove" in change ? "remove" : "write", ok: result.ok, ...(result.ok ? {} : { error: result.error }) });
        if (!result.ok && (result.error === "offline" || result.error === "on_computer" || result.error === "unsupported")) return;
        if (!result.ok && result.error === "timeout") {
          this.queue.failed(entry);
          return;
        }
        this.queue.drop(entry.id);
        if (result.ok && "write" in change) this.attach(change.owner, result.detail);
      }
    } finally {
      this.#replaying = false;
    }
  }

  /** 等着补写的那条挂的那处还要不要：日程卡还在、还没写进去、时间没改；在追的事还在追、时间没改、那一处还空着。 */
  ownerWants(change: Extract<CalendarChange, { write: unknown }>, now: Date): boolean {
    const { owner, write } = change;
    if (owner.kind === "card") {
      const card = this.#neighbours.shelfCard(owner.key, now);
      return Boolean(card?.event && !card.event.added && card.event.start === write.start);
    }
    const goal = this.#neighbours.goal(owner.id);
    if (!goal || goal.status !== "active" || goal[owner.field]) return false;
    const at = owner.field === "sessionEventId" ? (goal.nextAt ? new Date(goal.nextAt) : null) : goal.deadline && goal.deadline.length > 10 ? zonedLocalToDate(goal.deadline, this.#context.timezone()) : null;
    // 日程卡并进来的那条（见 track_goal）和这件事的时间差不到一分钟也算同一刻。
    return at !== null && Math.abs(at.getTime() - Date.parse(write.start)) < 60_000;
  }

  /**
   * 补写成了：日程卡原地标成已加进日历（按钮那里变成「已加进日历」，和他自己点了加一样，见 eventAdded），
   * 不挪位置、不重算收起时间；在追的事记下那条的标识。
   */
  attach(owner: CalendarOwner, eventId: string | undefined): void {
    if (owner.kind === "card") {
      const item = this.#context.feedLog.recent(500).reverse().find((candidate) => candidate.body.type === "card" && candidate.body.key === owner.key);
      if (item?.body.type !== "card" || !item.body.event) return;
      this.#context.feed.update({ ...item, body: { ...item.body, event: { ...item.body.event, added: true, ...(eventId ? { eventId } : {}) } } });
      return;
    }
    if (eventId && this.#neighbours.goal(owner.id)) this.#neighbours.setGoalEvent(owner.id, owner.field, eventId);
  }
}
