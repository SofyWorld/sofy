import { importJWK, SignJWT } from "jose";
import { log } from "./log.ts";

/**
 * Web Push：网页版没开着也能收到 Sofy 的推送（浏览器开着就行，电脑上的 Chrome、Edge、Firefox、Safari 都支持）。
 * 内容按 RFC 8291 加密成只有那个浏览器解得开的一段，再按 RFC 8292（VAPID）签名，直接发给浏览器厂商的推送服务，不经别的服务。
 *
 * 密钥（wrangler secret，不进 git）：VAPID_PRIVATE_KEY 是 base64url 的 32 字节私钥，VAPID_PUBLIC_KEY 是 base64url 的 65 字节公钥，
 * 用 apps/api/scripts/vapid-keys.mjs 生成。公钥是公开的，网页版订阅时要用（GET /push/vapid）。没配就不发。
 */

export interface WebPushSubscription {
  /** 浏览器给的推送地址。 */
  token: string;
  keys: { p256dh: string; auth: string };
}

/** 浏览器厂商的推送服务。只往这些地方发：推送地址是客户端报上来的，不能让人借我们的后端去请求别的网站。 */
const PUSH_HOSTS = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];

export function isPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return url.protocol === "https:" && PUSH_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

export function base64urlDecode(text: string): Uint8Array {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4)), (char) => char.charCodeAt(0));
}

export function base64urlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 订阅里的两把钥匙格式对不对：p256dh 是 65 字节的未压缩公钥，auth 是 16 字节。 */
export function validPushKeys(keys: { p256dh: string; auth: string }): boolean {
  try {
    const publicKey = base64urlDecode(keys.p256dh);
    return publicKey.length === 65 && publicKey[0] === 4 && base64urlDecode(keys.auth).length === 16;
  } catch {
    return false;
  }
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const text = (value: string) => new TextEncoder().encode(value);

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** P-256 的 JWK：私钥 d 加上从公钥拆出来的 x、y。 */
function ecJwk(privateKey: Uint8Array, publicKey: Uint8Array): JsonWebKey {
  return { kty: "EC", crv: "P-256", d: base64urlEncode(privateKey), x: base64urlEncode(publicKey.slice(1, 33)), y: base64urlEncode(publicKey.slice(33, 65)) };
}

/** 一次性的那对钥匙和盐，测试时传 RFC 8291 附录 A 里的那一组，线上每次随机。 */
export interface EncryptionInputs {
  salt: Uint8Array;
  serverPrivateKey: Uint8Array;
  serverPublicKey: Uint8Array;
}

/**
 * RFC 8291：用一次性的钥匙和浏览器的公钥算出共享密钥，派生出内容密钥和 nonce，整段内容放进一条 aes128gcm 记录（RFC 8188）。
 * 返回推送请求的正文：盐（16）、记录大小（4）、钥匙长度（1）、一次性公钥（65）、密文。
 */
export async function encryptPayload(subscription: WebPushSubscription, plaintext: Uint8Array, inputs?: EncryptionInputs): Promise<Uint8Array> {
  const userPublicKey = base64urlDecode(subscription.keys.p256dh);
  const authSecret = base64urlDecode(subscription.keys.auth);
  const salt = inputs?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  let serverPrivate: CryptoKey;
  let serverPublicKey: Uint8Array;
  if (inputs) {
    serverPrivate = await crypto.subtle.importKey("jwk", ecJwk(inputs.serverPrivateKey, inputs.serverPublicKey), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
    serverPublicKey = inputs.serverPublicKey;
  } else {
    const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    serverPrivate = pair.privateKey;
    serverPublicKey = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  }
  const userKey = await crypto.subtle.importKey("raw", userPublicKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
  // Workers 的类型把 ECDH 的 public 写成了 $public（C++ 那边的字段名），运行时认的是标准的 public。
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: userKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, serverPrivate, 256));

  const ikm = await hkdf(authSecret, shared, concat(text("WebPush: info\0"), userPublicKey, serverPublicKey), 32);
  const contentKey = await hkdf(salt, ikm, text("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, text("Content-Encoding: nonce\0"), 12);

  const key = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  // 只有一条记录：内容后面跟一个 2，表示这是最后一条（RFC 8188 的补位分隔符）。
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(plaintext, new Uint8Array([2]))));
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096);
  return concat(salt, recordSize, new Uint8Array([serverPublicKey.length]), serverPublicKey, sealed);
}

/** VAPID（RFC 8292）：用我们的私钥签一个给这个推送服务的令牌，12 小时内有效。 */
export async function vapidAuthorization(endpoint: string, publicKey: string, privateKey: string, now: Date): Promise<string> {
  const signingKey = await importJWK(ecJwk(base64urlDecode(privateKey), base64urlDecode(publicKey)), "ES256");
  const jwt = await new SignJWT({ sub: "mailto:hello@example.com" })
    .setProtectedHeader({ alg: "ES256", typ: "JWT" })
    .setAudience(new URL(endpoint).origin)
    .setExpirationTime(Math.floor(now.getTime() / 1000) + 12 * 3600)
    .sign(signingKey);
  return `vapid t=${jwt}, k=${publicKey}`;
}

/** sent：推送服务收下了；gone：这个订阅没了（他关了通知、清了网站数据），该去掉；failed：别的原因没发出去。 */
export type WebPushOutcome = "sent" | "gone" | "failed";

/** 推一条。message 原样（JSON）交给网页版的 service worker，它照着弹通知。 */
export async function sendWebPush(env: Env, subscription: WebPushSubscription, message: Record<string, string>): Promise<WebPushOutcome> {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !isPushEndpoint(subscription.token)) return "failed";
  try {
    const body = await encryptPayload(subscription, text(JSON.stringify(message)));
    const response = await fetch(subscription.token, {
      method: "POST",
      headers: {
        authorization: await vapidAuthorization(subscription.token, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, new Date()),
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        // 浏览器不在线时推送服务替我们留一天，过了就不送了。
        ttl: "86400",
        urgency: "normal",
      },
      body,
    });
    if (response.ok) return "sent";
    log.error("push.webpush_rejected", { status: response.status, reason: (await response.text().catch(() => "")).slice(0, 200) });
    return response.status === 404 || response.status === 410 ? "gone" : "failed";
  } catch (error) {
    log.error("push.webpush_failed", {}, error);
    return "failed";
  }
}
