import type { FeedItem } from "@sofy/protocol";
import type { FeedCache } from "./cache.ts";
import type { Clock } from "./clock.ts";
import type { Entry } from "./feed.ts";

/**
 * 首页对话里来自服务端的条目原样留一份：存本机、算最早一条的序号、重连时报的最后一条序号都用它。
 * 界面上摆的 entries 由 HomeStore 管（里面还有他刚说、服务端没回显的那句）；这里只记服务端给过的。
 */
export class WireLog {
  static readonly cacheDelayMs = 1_000;

  readonly #items = new Map<string, FeedItem>();
  readonly #clock: Clock;
  readonly #cache: FeedCache | undefined;
  #lastSeq = 0;
  #cacheTimer: unknown = null;

  constructor(clock: Clock, cache: FeedCache | undefined) {
    this.#clock = clock;
    this.#cache = cache;
  }

  /** 重连时报给服务端的最后一条序号。 */
  get lastSeq(): number {
    return this.#lastSeq;
  }

  get(id: string): FeedItem | undefined {
    return this.#items.get(id);
  }

  has(id: string): boolean {
    return this.#items.has(id);
  }

  /** 最早一条的序号，往上翻时要它前面的。一条都没有返回 undefined。 */
  oldestSeq(): number | undefined {
    let oldest = Number.POSITIVE_INFINITY;
    for (const item of this.#items.values()) oldest = Math.min(oldest, item.seq);
    return Number.isFinite(oldest) ? oldest : undefined;
  }

  /** 见过这个序号了（压着没摆出来的也算）。 */
  saw(seq: number): void {
    this.#lastSeq = Math.max(this.#lastSeq, seq);
  }

  /** 记下一条（新来的或者原地更新的），过一会儿存本机。 */
  put(item: FeedItem): void {
    this.#items.set(item.id, item);
    this.saw(item.seq);
    this.save();
  }

  delete(id: string): void {
    this.#items.delete(id);
  }

  /** 每一条都过一遍 transform（比如把收起的卡改成过期），存本机。 */
  map(transform: (item: FeedItem) => FeedItem): void {
    for (const [id, item] of this.#items) this.#items.set(id, transform(item));
    this.save();
  }

  /** 打开页面先把本机存的那一页拿出来。序号不跟着动：hello 照样报 0，服务端给最新的一页来换。 */
  restore(): FeedItem[] {
    const cached = this.#cache?.load() ?? [];
    for (const item of cached) this.#items.set(item.id, item);
    return cached;
  }

  /** 服务端给的是最近一页（刚打开，或者落下太多）：整页换上，返回新的 entries。他刚说的、服务端还没回显的那句留在最后。 */
  replaceAll(items: readonly FeedItem[], entries: readonly Entry[]): Entry[] {
    const known = new Set(this.#items.keys());
    for (const item of this.#items.values()) if (item.body.type === "user" && item.body.clientId) known.add(item.body.clientId);
    const unconfirmed = entries.filter((entry) => entry.body.type === "user" && !known.has(entry.id));
    const previous = new Map(entries.map((entry) => [entry.id, entry]));
    this.#items.clear();
    const rebuilt: Entry[] = [];
    for (const item of items) {
      this.#items.set(item.id, item);
      this.saw(item.seq);
      const clientId = item.body.type === "user" ? item.body.clientId : undefined;
      const mine = clientId ? previous.get(clientId) : undefined;
      rebuilt.push(mine ? { ...item, id: mine.id, ...(mine.localPhotos ? { localPhotos: mine.localPhotos } : {}) } : item);
    }
    this.save();
    const ids = new Set(rebuilt.map((entry) => entry.id));
    return [...rebuilt, ...unconfirmed.filter((entry) => !ids.has(entry.id))];
  }

  /** 更早的一页：返回 entries 里还没有的那几条，记下来。 */
  addOlder(items: readonly FeedItem[], entries: readonly Entry[]): FeedItem[] {
    const present = new Set(entries.map((entry) => entry.id));
    const older = items.filter((item) => !present.has(item.id) && !this.#items.has(item.id));
    for (const item of older) this.#items.set(item.id, item);
    return older;
  }

  /** 对话变了，过一会儿存一次（流式出字时会连着变很多次，不每次都写）。now 是现在就存。 */
  save(now = false): void {
    const cache = this.#cache;
    if (!cache) return;
    this.#clearTimer();
    if (now) {
      cache.save(this.#items.values());
      return;
    }
    this.#cacheTimer = this.#clock.setTimeout(() => {
      this.#cacheTimer = null;
      cache.save(this.#items.values());
    }, WireLog.cacheDelayMs);
  }

  /** 不用了：最后一页现在存下，停掉定时器。 */
  dispose(): void {
    this.save(true);
  }

  #clearTimer(): void {
    if (this.#cacheTimer === null) return;
    this.#clock.clearTimeout(this.#cacheTimer);
    this.#cacheTimer = null;
  }
}
