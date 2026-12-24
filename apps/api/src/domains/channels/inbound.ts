/**
 * 那边推过来的东西：验签、认出是谁说了什么。只算，不碰存储，方便测。
 */

export type Inbound =
  | { kind: "say"; externalId: string; text: string; lang?: string }
  | { kind: "start"; externalId: string; code: string; lang?: string }
  | { kind: "unsupported"; externalId: string; lang?: string }
  | { kind: "ignore" };

/** Telegram 的一条更新。只认私聊（群里不说话）；/start <码> 是连接。 */
export function parseTelegramUpdate(update: unknown): Inbound & { chatId?: string } {
  const message = (update as { message?: Record<string, unknown> } | null)?.message;
  if (!message || typeof message !== "object") return { kind: "ignore" };
  const chat = message.chat as { id?: number | string; type?: string } | undefined;
  const from = message.from as { id?: number | string; is_bot?: boolean; language_code?: string } | undefined;
  if (chat?.type !== "private" || from?.id === undefined || from.is_bot) return { kind: "ignore" };
  const externalId = String(from.id);
  const chatId = String(chat.id);
  const lang = from.language_code;
  const text = typeof message.text === "string" ? message.text.trim() : "";
  if (!text) return { kind: "unsupported", externalId, chatId, ...(lang ? { lang } : {}) };
  const start = /^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{8,64}))?\s*$/.exec(text);
  if (start) return start[1] ? { kind: "start", externalId, chatId, code: start[1], ...(lang ? { lang } : {}) } : { kind: "unsupported", externalId, chatId, ...(lang ? { lang } : {}) };
  return { kind: "say", externalId, chatId, text, ...(lang ? { lang } : {}) };
}

export type DiscordInteraction =
  | { kind: "ping" }
  | { kind: "say"; externalId: string; text: string; token: string; lang?: string }
  | { kind: "ignore" };

/** Discord 的一次交互：PING，或者有人用了 /sofy <一句话>。 */
export function parseDiscordInteraction(body: unknown): DiscordInteraction {
  const interaction = body as { type?: number; token?: string; locale?: string; data?: { name?: string; options?: { name?: string; value?: unknown }[] }; member?: { user?: { id?: string } }; user?: { id?: string } } | null;
  if (interaction?.type === 1) return { kind: "ping" };
  if (interaction?.type !== 2 || interaction.data?.name !== "sofy" || !interaction.token) return { kind: "ignore" };
  const userId = interaction.member?.user?.id ?? interaction.user?.id;
  const value = interaction.data.options?.find((option) => option.name === "message")?.value;
  if (!userId || typeof value !== "string" || !value.trim()) return { kind: "ignore" };
  return { kind: "say", externalId: userId, text: value.trim(), token: interaction.token, ...(interaction.locale ? { lang: interaction.locale } : {}) };
}

export type SlackEvent =
  | { kind: "challenge"; challenge: string }
  | { kind: "say"; externalId: string; text: string; channelId: string }
  | { kind: "ignore" };

/** Slack 的 Events API：地址验证，或者他在和 Sofy 的私聊里说了一句（机器人自己的、改消息之类的不算）。 */
export function parseSlackEvent(body: unknown): SlackEvent {
  const payload = body as { type?: string; challenge?: string; team_id?: string; event?: { type?: string; channel_type?: string; user?: string; text?: string; channel?: string; bot_id?: string; subtype?: string } } | null;
  if (payload?.type === "url_verification" && typeof payload.challenge === "string") return { kind: "challenge", challenge: payload.challenge };
  const event = payload?.event;
  if (payload?.type !== "event_callback" || !event || event.type !== "message" || event.channel_type !== "im" || event.bot_id || event.subtype) return { kind: "ignore" };
  const text = event.text?.trim();
  if (!payload.team_id || !event.user || !event.channel || !text) return { kind: "ignore" };
  return { kind: "say", externalId: `${payload.team_id}:${event.user}`, text, channelId: event.channel };
}

function hexBytes(hex: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) return null;
  return Uint8Array.from(hex.match(/../g)!.map((byte) => parseInt(byte, 16)));
}

/** Discord 用 Ed25519 签名：签的是时间戳加原文。 */
export async function verifyDiscord(publicKeyHex: string, signatureHex: string | null, timestamp: string | null, body: string): Promise<boolean> {
  const key = hexBytes(publicKeyHex);
  const signature = signatureHex ? hexBytes(signatureHex) : null;
  if (!key || !signature || !timestamp) return false;
  try {
    const imported = await crypto.subtle.importKey("raw", key, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", imported, signature, new TextEncoder().encode(timestamp + body));
  } catch {
    return false;
  }
}

/** Slack 的签名：v0:<时间戳>:<原文> 的 HMAC-SHA256，时间戳超过五分钟的不认（防重放）。 */
export async function verifySlack(secret: string, timestamp: string | null, body: string, signature: string | null, now: number): Promise<boolean> {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`v0:${timestamp}:${body}`)));
  const expected = `v0=${[...mac].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let index = 0; index < expected.length; index++) diff |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  return diff === 0;
}
