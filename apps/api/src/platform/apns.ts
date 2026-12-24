import { connect } from "cloudflare:sockets";
import type { ScreenActivityState } from "@sofy/protocol";

/**
 * 直接从 Worker 发 APNs 推送。Workers 的 fetch 往外只走 HTTP/1.1，APNs 只收 HTTP/2；
 * 但 APNs 接受不经 ALPN 协商、直接开口说 HTTP/2（用 curl --no-alpn --http2-prior-knowledge 验证过），
 * 所以这里用 TCP 套接字加 TLS，自己写一个只够发一条推送的 HTTP/2：一条连接、一个流、发完就关。
 * 不依赖 Cloudflare 以外的任何服务。
 *
 * 密钥（wrangler secret，不进 git）：APNS_KEY（.p8 全文）、APNS_KEY_ID、APNS_TEAM_ID；APNS_TOPIC 是 bundle id。
 */

export interface ApnsTarget {
  token: string;
  environment: "sandbox" | "production";
}

export interface ApnsConfig {
  key: string;
  keyId: string;
  teamId: string;
  topic: string;
}

export interface ApnsResult {
  status: number;
  /** 失败时苹果给的原因，比如 BadDeviceToken、Unregistered。 */
  reason?: string;
}

const HOSTS = { production: "api.push.apple.com", sandbox: "api.sandbox.push.apple.com" } as const;

/** 提供方令牌一小时内有效，50 分钟换一次（换得太勤苹果会拒）。同一个实例里复用。 */
let cachedToken: { value: string; issuedAt: number; keyId: string } | undefined;

/** extra 放在 aps 外面，App 点开通知时读（比如 open: "metric/sleep" 直接打开那个数）。 */
export async function sendApns(config: ApnsConfig, target: ApnsTarget, alert: { title: string; body: string }, extra: Record<string, string> = {}): Promise<ApnsResult> {
  return deliver(config, target, { pushType: "alert", topic: config.topic, body: { aps: { alert, sound: "default" }, ...extra } });
}

/** 灵动岛上的一个实时活动要变成的样子（ActivityKit 的推送更新）。 */
export interface LiveActivityPush {
  event: "update" | "end";
  /** 协议里的 ScreenActivityState（schema 生成）：App 的 ContentState 就是它，字段对不上系统会丢掉这条推送。 */
  contentState: ScreenActivityState;
  /** 有就让灵动岛展开一下、锁屏亮一下。 */
  alert?: { title: string; body: string };
  /** end 时：锁屏上留到几点（秒）。灵动岛上 end 了马上就收。 */
  dismissalDate?: number;
}

/** 给一个实时活动发推送：token 是 App 里 Activity 的 pushToken，主题是 bundle id 加 .push-type.liveactivity。 */
export async function sendLiveActivity(config: ApnsConfig, target: ApnsTarget, update: LiveActivityPush): Promise<ApnsResult> {
  const aps = {
    timestamp: Math.floor(Date.now() / 1000),
    event: update.event,
    "content-state": update.contentState,
    ...(update.alert ? { alert: update.alert } : {}),
    ...(update.dismissalDate !== undefined ? { "dismissal-date": update.dismissalDate } : {}),
  };
  return deliver(config, target, { pushType: "liveactivity", topic: `${config.topic}.push-type.liveactivity`, body: { aps } });
}

async function deliver(config: ApnsConfig, target: ApnsTarget, request: { pushType: "alert" | "liveactivity"; topic: string; body: unknown }): Promise<ApnsResult> {
  const host = HOSTS[target.environment];
  const jwt = await providerToken(config);
  const payload = new TextEncoder().encode(JSON.stringify(request.body));
  const headers = hpack([
    [":method", "POST"],
    [":scheme", "https"],
    [":authority", host],
    [":path", `/3/device/${target.token}`],
    ["authorization", `bearer ${jwt}`],
    ["apns-topic", request.topic],
    ["apns-push-type", request.pushType],
    ["apns-priority", "10"],
    ["content-type", "application/json"],
    ["content-length", String(payload.length)],
  ]);

  const socket = connect({ hostname: host, port: 443 }, { secureTransport: "on", allowHalfOpen: false });
  const writer = socket.writable.getWriter();
  const reader = socket.readable.getReader();
  try {
    await writer.write(concat([
      new TextEncoder().encode("PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n"),
      frame(FRAME.settings, 0, 0, new Uint8Array()),
      frame(FRAME.headers, FLAG.endHeaders, 1, headers),
      frame(FRAME.data, FLAG.endStream, 1, payload),
    ]));
    return await readResponse(reader, writer);
  } finally {
    await socket.close().catch(() => undefined);
  }
}

// MARK: 令牌

async function providerToken(config: ApnsConfig): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.keyId === config.keyId && now - cachedToken.issuedAt < 50 * 60) return cachedToken.value;
  const der = Uint8Array.from(atob(config.key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const encode = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${encode({ alg: "ES256", kid: config.keyId })}.${encode({ iss: config.teamId, iat: now })}`;
  // WebCrypto 的 ECDSA 签名本来就是 r‖s 拼起来的 64 字节，正是 JWT 要的格式。
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  const value = `${unsigned}.${base64url(new Uint8Array(signature))}`;
  cachedToken = { value, issuedAt: now, keyId: config.keyId };
  return value;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// MARK: 最小的 HTTP/2

const FRAME = { data: 0, headers: 1, rstStream: 3, settings: 4, ping: 6, goaway: 7, windowUpdate: 8, continuation: 9 } as const;
const FLAG = { endStream: 0x1, ack: 0x1, endHeaders: 0x4 } as const;

function frame(type: number, flags: number, stream: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(9 + body.length);
  out[0] = (body.length >> 16) & 0xff;
  out[1] = (body.length >> 8) & 0xff;
  out[2] = body.length & 0xff;
  out[3] = type;
  out[4] = flags;
  new DataView(out.buffer).setUint32(5, stream & 0x7fffffff);
  out.set(body, 9);
  return out;
}

/** HPACK：每个头都写成"不进索引的字面量、名字也是字面量"，不用哈夫曼。发一条推送用不着压缩。 */
function hpack(headers: [string, string][]): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  for (const [name, value] of headers) {
    const nameBytes = encoder.encode(name);
    const valueBytes = encoder.encode(value);
    parts.push(new Uint8Array([0x00]), hpackInteger(nameBytes.length, 7), nameBytes, hpackInteger(valueBytes.length, 7), valueBytes);
  }
  return concat(parts);
}

/** HPACK 的整数编码，前缀位上的标志位（哈夫曼）是 0。 */
function hpackInteger(value: number, prefixBits: number): Uint8Array {
  const limit = (1 << prefixBits) - 1;
  if (value < limit) return new Uint8Array([value]);
  const bytes = [limit];
  let rest = value - limit;
  while (rest >= 128) {
    bytes.push((rest % 128) + 128);
    rest = Math.floor(rest / 128);
  }
  bytes.push(rest);
  return new Uint8Array(bytes);
}

/**
 * 读到流 1 结束为止。状态码：200 在 HPACK 静态表里是第 8 项，苹果回成功时就是一个字节 0x88；
 * 失败时响应体是 {"reason": "..."}，状态码从原因就看得出，这里不去完整解 HPACK。
 */
async function readResponse(reader: ReadableStreamDefaultReader<Uint8Array>, writer: WritableStreamDefaultWriter<Uint8Array>): Promise<ApnsResult> {
  let buffer: Uint8Array = new Uint8Array();
  let status = 0;
  let body = "";
  const decoder = new TextDecoder();
  for (;;) {
    while (buffer.length >= 9) {
      const length = (buffer[0]! << 16) | (buffer[1]! << 8) | buffer[2]!;
      if (buffer.length < 9 + length) break;
      const type = buffer[3]!;
      const flags = buffer[4]!;
      const stream = new DataView(buffer.buffer, buffer.byteOffset).getUint32(5) & 0x7fffffff;
      const payload = buffer.slice(9, 9 + length);
      buffer = buffer.slice(9 + length);

      if (type === FRAME.settings && !(flags & FLAG.ack)) await writer.write(frame(FRAME.settings, FLAG.ack, 0, new Uint8Array()));
      if (type === FRAME.ping && !(flags & FLAG.ack)) await writer.write(frame(FRAME.ping, FLAG.ack, 0, payload));
      if (type === FRAME.goaway) return { status: status || 500, reason: decoder.decode(payload.slice(8)) || "GoAway" };
      if (stream !== 1) continue;
      if (type === FRAME.rstStream) return { status: status || 500, reason: "StreamReset" };
      if (type === FRAME.headers) status = payload[0] === 0x88 ? 200 : status || -1;
      if (type === FRAME.data) body += decoder.decode(payload, { stream: true });
      if ((type === FRAME.headers || type === FRAME.data) && flags & FLAG.endStream) return finish(status, body);
    }
    const { value, done } = await reader.read();
    if (done) return finish(status, body);
    buffer = concat([buffer, value]);
  }
}

function finish(status: number, body: string): ApnsResult {
  if (status === 200) return { status };
  let reason: string | undefined;
  try {
    reason = (JSON.parse(body) as { reason?: string }).reason;
  } catch {
    reason = body || undefined;
  }
  return { status: status > 0 ? status : 400, ...(reason ? { reason } : {}) };
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
