/**
 * 在别的聊天软件里找 Sofy。
 * 不是给模型的工具，是另一个说话的入口：他在那边说的话进同一条对话，Sofy 照常回，回话再送回那边；
 * 记忆、钱包、规矩都和 App 里一样。只接个人场景能用、Sofy 自己就能上架的（不用他去对方后台建应用）：
 * - Telegram：Sofy 的官方机器人，他私聊它。连接是 t.me/<机器人>?start=<连接码>，在 Telegram 里点「开始」。
 * - Discord：Sofy 的应用装在他自己的账号上（user install），哪里都能用 /sofy 说一句，回话只有他看得到。
 *   要收私聊里的普通消息得一直挂着 Gateway 长连接，Workers 不合适，先只做斜杠命令。
 * - Slack：Sofy 的应用装进他的工作区，他在 Sofy 的私聊里说话（只听私聊，不看频道）。
 * WhatsApp 不接：Meta 从 2026-01-15 起不许通用 AI 助手用 WhatsApp Business API。
 *
 * 连接走工具页上账号插件的同一条路（account_auth）：App 用系统登录窗口打开连接地址，连上以后跳 sofy://connected 收起。
 * 哪个外部账号对应谁记在 Accounts 里（store.ts）；回话要用的东西（Telegram 的会话、Slack 的机器人令牌）记在他自己的 SofyAgent 里。
 * 密钥没配齐的，工具页上显示「快做好了」。
 */

import { publicOrigin } from "../connectors/account-connectors.ts";
import { log } from "../../platform/log.ts";

export const CHANNEL_IDS = ["telegram", "discord", "slack"] as const;
export type ChannelId = (typeof CHANNEL_IDS)[number];

export function isChannel(id: string): id is ChannelId {
  return (CHANNEL_IDS as readonly string[]).includes(id);
}

/** 连上时记在他 SofyAgent 里的：回话往哪儿送。 */
export type ChannelBinding =
  | { channel: "telegram"; externalId: string; chatId: string }
  | { channel: "discord"; externalId: string }
  | { channel: "slack"; externalId: string; team: string; botToken: string };

/** 这一句从哪儿来、回话怎么送回去（每句话各带各的）。 */
export type ChannelReply =
  | { channel: "telegram"; chatId: string }
  | { channel: "discord"; token: string }
  | { channel: "slack"; channel_id: string };

/** 这个软件的密钥配齐了没有。 */
export function channelConfigured(env: Env, id: ChannelId): boolean {
  switch (id) {
    case "telegram":
      return Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_NAME && env.TELEGRAM_WEBHOOK_SECRET);
    case "discord":
      return Boolean(env.DISCORD_APP_ID && env.DISCORD_PUBLIC_KEY && env.DISCORD_CLIENT_SECRET);
    case "slack":
      return Boolean(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET && env.SLACK_SIGNING_SECRET);
  }
}

export function channelCallback(env: Env, id: "discord" | "slack"): string {
  return `${publicOrigin(env)}/channels/${id}/callback`;
}

/** 他点「连接」以后 App 打开的地址。 */
export function channelLinkUrl(env: Env, id: ChannelId, code: string): string {
  switch (id) {
    case "telegram":
      // 先到我们自己的一页：那一页带他去 Telegram，等他点了「开始」再跳回 App（系统登录窗口收起）。
      return `${publicOrigin(env)}/channels/telegram/link?code=${encodeURIComponent(code)}`;
    case "discord": {
      // integration_type=1：装在他自己的账号上，不用进哪个服务器。
      const params = new URLSearchParams({ client_id: env.DISCORD_APP_ID ?? "", response_type: "code", redirect_uri: channelCallback(env, "discord"), scope: "identify applications.commands", integration_type: "1", state: code, prompt: "consent" });
      return `https://discord.com/oauth2/authorize?${params}`;
    }
    case "slack": {
      // 只要能发话、能读和 Sofy 的私聊。
      const params = new URLSearchParams({ client_id: env.SLACK_CLIENT_ID ?? "", scope: "chat:write,im:history", redirect_uri: channelCallback(env, "slack"), state: code });
      return `https://slack.com/oauth/v2/authorize?${params}`;
    }
  }
}

/** 一条消息最长多少字，超了切成几条（Telegram 4096、Discord 2000、Slack 建议 4000）。 */
const LIMITS: Record<ChannelId, number> = { telegram: 4000, discord: 1900, slack: 3900 };

/** 按段落、句子切，切不开再硬切。 */
export function splitMessage(text: string, limit: number): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    const window = rest.slice(0, limit);
    let cut = window.lastIndexOf("\n\n");
    if (cut < limit / 2) cut = window.lastIndexOf("\n");
    if (cut < limit / 2) cut = Math.max(...["。", "！", "？", ". ", "! ", "? "].map((mark) => window.lastIndexOf(mark)));
    if (cut < limit / 2) cut = limit - 1;
    parts.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** Sofy 说的话里的 **强调**：Telegram、Discord、Slack 的写法各不相同，干脆去掉记号，只留字。 */
export function plainText(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, "$1");
}

/** 把一句话送回那边。失败只记日志：他在 App 里照样看得到。 */
export async function deliver(env: Env, reply: ChannelReply, binding: ChannelBinding | null, text: string): Promise<void> {
  const parts = splitMessage(plainText(text), LIMITS[reply.channel]);
  if (!parts.length) return;
  try {
    if (reply.channel === "telegram") {
      for (const part of parts) await telegramCall(env, "sendMessage", { chat_id: reply.chatId, text: part });
    } else if (reply.channel === "discord") {
      const base = `https://discord.com/api/v10/webhooks/${env.DISCORD_APP_ID}/${reply.token}`;
      await discordFetch(`${base}/messages/@original`, "PATCH", { content: parts[0] });
      // 一次交互的后续消息和第一条一样只有他看得到（flags 64）。
      for (const part of parts.slice(1)) await discordFetch(base, "POST", { content: part, flags: 64 });
    } else {
      if (binding?.channel !== "slack") return;
      for (const part of parts) await slackCall(binding.botToken, "chat.postMessage", { channel: reply.channel_id, text: part });
    }
  } catch (error) {
    log.error("channels.deliver_failed", { channel: reply.channel }, error);
  }
}

/** Discord 那句「正在想」不要了（几句连着发、只回最后一句时，前面的撤掉）。 */
export async function dropPending(env: Env, reply: ChannelReply): Promise<void> {
  if (reply.channel !== "discord") return;
  await discordFetch(`https://discord.com/api/v10/webhooks/${env.DISCORD_APP_ID}/${reply.token}/messages/@original`, "DELETE").catch((error: unknown) => log.error("channels.discord_drop_failed", {}, error));
}

/** 他刚说完，那边先显示「正在输入」。 */
export async function typing(env: Env, reply: ChannelReply): Promise<void> {
  if (reply.channel !== "telegram") return;
  await telegramCall(env, "sendChatAction", { chat_id: reply.chatId, action: "typing" }).catch(() => undefined);
}

export async function telegramCall(env: Env, method: string, body: Record<string, unknown>): Promise<unknown> {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const result = (await response.json().catch(() => null)) as { ok?: boolean; result?: unknown; description?: string } | null;
  if (!result?.ok) throw new Error(`telegram ${method}: ${response.status} ${result?.description ?? ""}`);
  return result.result;
}

async function discordFetch(url: string, method: string, body?: Record<string, unknown>): Promise<void> {
  const response = await fetch(url, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new Error(`discord ${method}: ${response.status} ${(await response.text()).slice(0, 200)}`);
}

export async function slackCall(token: string, method: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(`https://slack.com/api/${method}`, { method: "POST", headers: { "content-type": "application/json; charset=utf-8", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const result = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!result?.ok) throw new Error(`slack ${method}: ${response.status} ${String(result?.error ?? "")}`);
  return result;
}
