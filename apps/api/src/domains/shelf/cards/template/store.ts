import { canSignMedia, signedMediaPath, SOFY_UA } from "../resolve-core.ts";
import { mediaPath } from "../media.ts";
import type { SlotPick } from "./slots.ts";

/**
 * 选中的图存一份在自己的 R2 里。以前 /media/ 只是边缘缓存：缓存过期或者没缓存上，App 来要图时现去原网站取，
 * 原网站拦了（403）、挂了，卡上就是一块黑（DeepSeek 那张空卡）。现在写卡时就把原图取回来存好，卡上的地址指向这一份，
 * 之后和原网站无关。存在语音包那个桶里（VOICE，不用另开桶），前缀 card-media/，键是原图地址的哈希，同一张只存一次。
 *
 * 卡上写成 media/s-<哈希>：App 照旧按后端地址补全 media/ 开头的路径，不用改；/media/ 认出 s- 开头的去 R2 取（media.ts）。
 */

export const STORED_PREFIX = "card-media/";
/** 一张图最大存多少：卡 174pt 宽，三倍屏 522px，2MB 以上的多半是原始大图，不存（照旧走转发）。存储按量算钱。 */
const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
/** 存下的图多久以后算旧：再用到这张图（同一个地址）时重新取一次。 */
export const STORED_DAYS = 30;

/** 存进 R2 要用的那一点（测试里给个假的）。 */
export type MediaBucket = Pick<R2Bucket, "head" | "put" | "get">;

export async function storedKey(upstream: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(upstream)));
  return [...digest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 存好了的图在卡上的地址。 */
export function storedPath(hash: string): string {
  return `media/s-${hash}`;
}

export interface Settled {
  src: string;
  /** 什么时候取的（存进 R2 的那一刻；没存的就是这次挑中的时候）。 */
  fetchedAt: string;
  /** 到什么时候以前不用再取。 */
  validUntil: string;
  stored: boolean;
}

/**
 * 一格挑中的图定下卡上的地址：能存就存进 R2；存不上（没有桶、原网站这会儿不给）就用原来的转发地址，
 * 豆瓣的封面（covers/）走自己的转发，不存。
 */
export async function settle(pick: SlotPick, bucket: MediaBucket | undefined, now: Date): Promise<Settled | undefined> {
  const validUntil = new Date(now.getTime() + STORED_DAYS * 86_400_000).toISOString();
  if (pick.upstream && bucket) {
    const stored = await keepInBucket(bucket, pick.upstream, now).catch(() => undefined);
    // 原网站好好回了、给的却不是图（空的、网页）：这张图本身是坏的，转发过去 App 也画不出来。
    if (stored === "broken") return undefined;
    if (stored) return { src: stored.path, fetchedAt: stored.fetchedAt, validUntil: new Date(Date.parse(stored.fetchedAt) + STORED_DAYS * 86_400_000).toISOString(), stored: true };
  }
  const fallback = pick.src.startsWith("media/") || pick.src.startsWith("covers/") ? pick.src : pick.upstream ? await forwardPath(pick.upstream) : undefined;
  return fallback ? { src: fallback, fetchedAt: now.toISOString(), validUntil, stored: false } : undefined;
}

/** 不存时的转发地址：别处的图要签名（resolve-core.ts），没配钥匙就不转。 */
async function forwardPath(url: string): Promise<string | undefined> {
  if (/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(url)) return mediaPath(url);
  return canSignMedia() ? signedMediaPath(url) : undefined;
}

/**
 * 取回原图存进桶里；已经存过、还不旧的直接用。取不到（被拦、超时）、太大是 undefined（还能转发，App 那边也许打得开）；
 * 回了 200、说是图、却是空的是 "broken"（图本身坏了，别再用）。
 */
export async function keepInBucket(bucket: MediaBucket, upstream: string, now: Date): Promise<{ path: string; fetchedAt: string } | "broken" | undefined> {
  const hash = await storedKey(upstream);
  const key = `${STORED_PREFIX}${hash}`;
  const existing = await bucket.head(key);
  const keptAt = existing?.customMetadata?.fetchedAt;
  if (existing && keptAt && now.getTime() - Date.parse(keptAt) < STORED_DAYS * 86_400_000) return { path: storedPath(hash), fetchedAt: keptAt };
  const response = await fetch(upstream, { headers: { "user-agent": SOFY_UA, accept: "image/*" }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !/^image\//i.test(type)) {
    void response.body?.cancel();
    // 回了网页（多半是给机器看的验证页）不算坏图：Worker 取不到，App 那边转发时常常取得到。
    return undefined;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.byteLength) return "broken";
  if (bytes.byteLength > MAX_BYTES) return undefined;
  const fetchedAt = now.toISOString();
  await bucket.put(key, bytes, { httpMetadata: { contentType: type, cacheControl: "public, max-age=31536000, immutable" }, customMetadata: { fetchedAt, host: new URL(upstream).hostname } });
  return { path: storedPath(hash), fetchedAt };
}

/** GET /media/s-<哈希>：存好的图从桶里取，没有回 404。 */
export async function storedResponse(bucket: MediaBucket | undefined, hash: string): Promise<Response> {
  if (!bucket || !/^[0-9a-f]{32}$/.test(hash)) return new Response("没有这张图", { status: 404 });
  const object = await bucket.get(`${STORED_PREFIX}${hash}`);
  if (!object) return new Response("没有这张图", { status: 404 });
  return new Response(object.body, { headers: { "content-type": object.httpMetadata?.contentType ?? "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
}
