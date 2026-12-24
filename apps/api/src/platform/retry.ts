import { log } from "./log.ts";

/**
 * 刚发完版的第一次调用：Durable Object 正换代码、被重置，调用会抛一个 retryable 的错（Cloudflare 给的标记），以前直接成了 1101，
 * 再调一次就好。只重试一次，换一个新的 stub；负载过高（overloaded）的不重试。
 * 只给重做一遍也没坏处的调用用。
 */
export async function retryReset<T>(call: () => Promise<T>, path: string): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const flags = error as { retryable?: unknown; overloaded?: unknown };
    if (flags?.retryable !== true || flags.overloaded === true) throw error;
    log.warn("admin.do_retry", { path }, error);
    return await call();
  }
}
