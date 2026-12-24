import { log } from "../../platform/log.ts";

/**
 * 实例里各个领域服务之间的事。一个领域做完一件事发一条，关心的领域自己来听，
 * 不再往上调 abstract 方法、不去改别人的状态。谁发什么、带什么都写在 AgentEvents 这张表里。
 *
 * emit 按登记的先后一个个调，异步的等它做完再调下一个；第一个出错的错抛给发的人（和原来在一个方法里依次做一样）。
 * 不用等结果的用 notify：出错只打一行日志。
 */
export class EventBus<Events extends object> {
  readonly #handlers = new Map<keyof Events, ((payload: never) => void | Promise<void>)[]>();

  on<Name extends keyof Events>(name: Name, handler: (payload: Events[Name]) => void | Promise<void>): void {
    const list = this.#handlers.get(name) ?? [];
    list.push(handler as (payload: never) => void | Promise<void>);
    this.#handlers.set(name, list);
  }

  async emit<Name extends keyof Events>(name: Name, payload: Events[Name]): Promise<void> {
    for (const handler of this.#handlers.get(name) ?? []) await (handler as (payload: Events[Name]) => void | Promise<void>)(payload);
  }

  /** 发出去不等：同步的听众当场做完，异步的出错打一行日志。 */
  notify<Name extends keyof Events>(name: Name, payload: Events[Name]): void {
    this.emit(name, payload).catch((error: unknown) => log.error("event.failed", { event: String(name) }, error));
  }
}
