import { evaluate, noteGlobalFlags, type FlagSnapshot, type KnownFlag } from "../platform/flags.ts";
import { spendLedger } from "./spend.ts";
import { log } from "../platform/log.ts";

/**
 * worker 里的路由看开关（见 flags.ts）：按号把快照缓存 30 秒，一个 isolate 里同一个号的几次请求只问一次花费账本那个实例。
 * 取不到（实例忙、出错）就用代码里的默认，不让开关拖垮正常的请求。
 */
const CACHE_MS = 30_000;
const cache = new Map<string, { snapshot: FlagSnapshot; at: number }>();

export async function flagSnapshotFor(env: Env, user?: string): Promise<FlagSnapshot | undefined> {
  const key = user ?? "";
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.snapshot;
  try {
    const snapshot = await spendLedger(env).flagSnapshot(user);
    cache.set(key, { snapshot, at: Date.now() });
    // 一个 isolate 里缓存的号不会太多，过多就整个清掉重来。
    if (cache.size > 500) cache.clear();
    noteGlobalFlags(snapshot);
    return snapshot;
  } catch (error) {
    log.error("flags.snapshot", {}, error);
    return hit?.snapshot;
  }
}

export async function flagFor(env: Env, name: KnownFlag, user?: string, app?: string): Promise<boolean> {
  return evaluate(name, await flagSnapshotFor(env, user), { ...(user ? { user } : {}), ...(app ? { app } : {}) }, env);
}
