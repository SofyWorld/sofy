import type { FeedItem } from "@sofy/protocol";
import type { KeyValue } from "./session.ts";

/**
 * 首页最近一页对话存在本机（照 iPhone 的 FeedCache）：打开页面先摆出来，不用等网络，服务端的最新一页到了再原地换上。
 * 按账号分开存，换号不串。只是显示用的快照：卡片会原地更新、半截的回话会撤掉，所以打开时照样要服务端的最近一页，
 * 重连用的序号也不从这里来。
 */
export class FeedCache {
  /** 存最近几条，和服务端打开时给的一页一样多。 */
  static readonly limit = 40;

  private readonly storage: KeyValue;
  private readonly key: string;

  constructor(storage: KeyValue, account: string) {
    this.storage = storage;
    this.key = `sofy.feed.${account}`;
  }

  load(): FeedItem[] {
    const raw = this.storage.getItem(this.key);
    if (!raw) return [];
    try {
      const saved = JSON.parse(raw) as { items?: unknown };
      // 一条一条认：新版存下的条目老版本认不出时，跳过那一条，别让整页都没了。
      return Array.isArray(saved.items) ? saved.items.filter(isFeedItem) : [];
    } catch {
      this.storage.removeItem(this.key);
      return [];
    }
  }

  save(items: Iterable<FeedItem>): void {
    const latest = [...items].sort((a, b) => a.seq - b.seq).slice(-FeedCache.limit);
    this.storage.setItem(this.key, JSON.stringify({ items: latest }));
  }

  clear(): void {
    this.storage.removeItem(this.key);
  }
}

function isFeedItem(value: unknown): value is FeedItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Partial<FeedItem>;
  return typeof item.id === "string" && typeof item.seq === "number" && typeof item.at === "string" && typeof item.body?.type === "string";
}
