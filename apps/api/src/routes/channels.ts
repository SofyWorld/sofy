import { getAgentByName } from "agents";
import { langFromLocale, type Lang } from "@sofy/i18n/lang";
import { connectedPage } from "../domains/connectors/account-connectors.ts";
import { t } from "../platform/messages.ts";
import { secretMatches } from "../platform/secrets.ts";
import { channelCallback, channelConfigured, deliver, slackCall, telegramCall, type ChannelBinding, type ChannelId, type ChannelReply } from "../domains/channels/index.ts";
import { parseDiscordInteraction, parseSlackEvent, parseTelegramUpdate, verifyDiscord, verifySlack } from "../domains/channels/inbound.ts";
import { log } from "../platform/log.ts";

/**
 * 别的聊天软件打进来的地址（见 channels/index.ts）：
 * - POST /channels/telegram/webhook   Telegram 推消息（setWebhook 时配的 secret_token 放在请求头里）
 * - GET  /channels/telegram/link      连接页：带他去 Telegram 点「开始」，连上了跳回 App
 * - GET  /channels/link/state         连接页轮询这个码连上了没有
 * - POST /channels/discord/interactions  Discord 的斜杠命令（Ed25519 签名）
 * - GET  /channels/discord/callback   Discord 授权回来
 * - GET  /channels/slack/callback     Slack 装进工作区回来
 * - POST /channels/slack/events       Slack 推私聊消息（HMAC 签名）
 * 那边要的是马上回 200，Sofy 的回话再单独送过去。
 */

function directory(env: Env) {
  return env.Accounts.get(env.Accounts.idFromName("directory"));
}

const NAMES: Record<ChannelId, string> = { telegram: "Telegram", discord: "Discord", slack: "Slack" };

/** 交给他的 Sofy。他那边断开过（目录里还有、Sofy 里没了）就当没连。 */
async function hand(env: Env, userId: string, channel: ChannelId, externalId: string, text: string, reply: ChannelReply): Promise<boolean> {
  const sofy = await getAgentByName(env.SofyAgent, userId);
  return (await sofy.channelSay(channel, externalId, text, reply)) === "ok";
}

export async function channelRoutes(request: Request, url: URL, env: Env, ctx: ExecutionContext, lang: Lang): Promise<Response | null> {
  if (!url.pathname.startsWith("/channels/")) return null;
  const path = url.pathname;

  if (path === "/channels/link/state" && request.method === "GET") {
    const code = url.searchParams.get("code") ?? "";
    return Response.json({ state: await directory(env).channelCodeState(code) }, { headers: { "cache-control": "no-store" } });
  }

  if (path === "/channels/telegram/link" && request.method === "GET") {
    if (!channelConfigured(env, "telegram")) return connectedPage("telegram", false);
    return telegramLinkPage(env.TELEGRAM_BOT_NAME!, url.searchParams.get("code") ?? "", lang);
  }

  if (path === "/channels/telegram/webhook" && request.method === "POST") {
    if (!channelConfigured(env, "telegram") || !(await secretMatches(request.headers.get("x-telegram-bot-api-secret-token"), env.TELEGRAM_WEBHOOK_SECRET))) return new Response("forbidden", { status: 403 });
    const update = parseTelegramUpdate(await request.json().catch(() => null));
    if (update.kind === "ignore" || !update.chatId) return new Response("ok");
    const chatId = update.chatId;
    const say = (text: string) => telegramCall(env, "sendMessage", { chat_id: chatId, text }).catch((error: unknown) => log.error("channels.telegram", {}, error));
    const theirLang = langFromLocale(update.lang);
    ctx.waitUntil(
      (async () => {
        if (update.kind === "start") {
          const userId = await directory(env).claimChannelCode("telegram", update.code, update.externalId);
          if (!userId) return say(t(theirLang, "channel.codeExpired"));
          const sofy = await getAgentByName(env.SofyAgent, userId);
          await sofy.channelLinked({ channel: "telegram", externalId: update.externalId, chatId });
          return say(t(theirLang, "channel.linked"));
        }
        const userId = await directory(env).channelUser("telegram", update.externalId);
        if (!userId) return say(t(theirLang, "channel.notLinked", { name: NAMES.telegram }));
        if (update.kind === "unsupported") return say(t(theirLang, "channel.textOnly"));
        if (!(await hand(env, userId, "telegram", update.externalId, update.text, { channel: "telegram", chatId }))) await say(t(theirLang, "channel.notLinked", { name: NAMES.telegram }));
      })(),
    );
    return new Response("ok");
  }

  if (path === "/channels/discord/interactions" && request.method === "POST") {
    if (!channelConfigured(env, "discord")) return new Response("not configured", { status: 404 });
    const body = await request.text();
    if (!(await verifyDiscord(env.DISCORD_PUBLIC_KEY!, request.headers.get("x-signature-ed25519"), request.headers.get("x-signature-timestamp"), body))) return new Response("bad signature", { status: 401 });
    const interaction = parseDiscordInteraction(JSON.parse(body));
    if (interaction.kind === "ping") return Response.json({ type: 1 });
    if (interaction.kind === "ignore") return Response.json({ type: 4, data: { content: "…", flags: 64 } });
    const theirLang = langFromLocale(interaction.lang);
    const userId = await directory(env).channelUser("discord", interaction.externalId);
    // 只有他看得到（flags 64）：在服务器的频道里用也一样，Sofy 是他一个人的。
    if (!userId) return Response.json({ type: 4, data: { content: t(theirLang, "channel.notLinked", { name: NAMES.discord }), flags: 64 } });
    const reply: ChannelReply = { channel: "discord", token: interaction.token };
    ctx.waitUntil(
      hand(env, userId, "discord", interaction.externalId, interaction.text, reply)
        .then((ok) => (ok ? undefined : deliver(env, reply, null, t(theirLang, "channel.notLinked", { name: NAMES.discord }))))
        .catch((error: unknown) => log.error("channels.discord", {}, error)),
    );
    // 先告诉 Discord「在想」，回话好了再改掉这一条（15 分钟内都能改）。
    return Response.json({ type: 5, data: { flags: 64 } });
  }

  if (path === "/channels/discord/callback" && request.method === "GET") {
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!channelConfigured(env, "discord") || !code || !state) return connectedPage("discord", false);
    try {
      const token = await fetch("https://discord.com/api/v10/oauth2/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: env.DISCORD_APP_ID!, client_secret: env.DISCORD_CLIENT_SECRET!, grant_type: "authorization_code", code, redirect_uri: channelCallback(env, "discord") }),
      }).then((response) => response.json() as Promise<{ access_token?: string }>);
      if (!token.access_token) return connectedPage("discord", false);
      const me = await fetch("https://discord.com/api/v10/users/@me", { headers: { authorization: `Bearer ${token.access_token}` } }).then((response) => response.json() as Promise<{ id?: string }>);
      if (!me.id) return connectedPage("discord", false);
      return linkAndReturn(env, "discord", state, me.id, { channel: "discord", externalId: me.id });
    } catch (error) {
      log.error("channels.discord_auth_failed", {}, error);
      return connectedPage("discord", false);
    }
  }

  if (path === "/channels/slack/callback" && request.method === "GET") {
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!channelConfigured(env, "slack") || !code || !state) return connectedPage("slack", false);
    try {
      const access = await fetch("https://slack.com/api/oauth.v2.access", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: env.SLACK_CLIENT_ID!, client_secret: env.SLACK_CLIENT_SECRET!, code, redirect_uri: channelCallback(env, "slack") }),
      }).then((response) => response.json() as Promise<{ ok?: boolean; access_token?: string; team?: { id?: string }; authed_user?: { id?: string } }>);
      const team = access.team?.id;
      const user = access.authed_user?.id;
      if (!access.ok || !access.access_token || !team || !user) return connectedPage("slack", false);
      const externalId = `${team}:${user}`;
      const page = await linkAndReturn(env, "slack", state, externalId, { channel: "slack", externalId, team, botToken: access.access_token });
      // 在 Slack 里先打个招呼，他一打开就知道去哪儿找 Sofy（发给用户 id 就是和机器人的私聊）。
      if (page.ok) ctx.waitUntil(slackCall(access.access_token, "chat.postMessage", { channel: user, text: t(lang, "channel.linked") }).catch((error: unknown) => log.error("channels.slack_greet_failed", {}, error)));
      return page;
    } catch (error) {
      log.error("channels.slack_auth_failed", {}, error);
      return connectedPage("slack", false);
    }
  }

  if (path === "/channels/slack/events" && request.method === "POST") {
    if (!channelConfigured(env, "slack")) return new Response("not configured", { status: 404 });
    const body = await request.text();
    if (!(await verifySlack(env.SLACK_SIGNING_SECRET!, request.headers.get("x-slack-request-timestamp"), body, request.headers.get("x-slack-signature"), Date.now()))) return new Response("bad signature", { status: 401 });
    const event = parseSlackEvent(JSON.parse(body));
    if (event.kind === "challenge") return new Response(event.challenge, { headers: { "content-type": "text/plain" } });
    // 没在三秒内回 200 时 Slack 会重发同一条：重发的不再交给 Sofy。
    if (event.kind === "ignore" || request.headers.get("x-slack-retry-num")) return new Response("ok");
    const userId = await directory(env).channelUser("slack", event.externalId);
    // 没连过的人：这个工作区的机器人令牌在连过的人那里，这里没法回，不出声。
    if (userId) ctx.waitUntil(hand(env, userId, "slack", event.externalId, event.text, { channel: "slack", channel_id: event.channelId }).catch((error: unknown) => log.error("channels.slack", {}, error)));
    return new Response("ok");
  }

  return new Response("not found", { status: 404 });
}

/** OAuth 回来：认领连接码、记进他的 Sofy，跳回 App。 */
async function linkAndReturn(env: Env, channel: ChannelId, code: string, externalId: string, binding: ChannelBinding): Promise<Response> {
  const userId = await directory(env).claimChannelCode(channel, code, externalId);
  if (!userId) return connectedPage(channel, false);
  const sofy = await getAgentByName(env.SofyAgent, userId);
  await sofy.channelLinked(binding);
  return connectedPage(channel, true);
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** Telegram 的连接页：一个按钮去 Telegram，回来时连上了就跳回 App（系统登录窗口收起），网页版就写一句连上了。 */
export function telegramLinkPage(bot: string, code: string, lang: Lang): Response {
  const start = encodeURIComponent(code);
  const app = `tg://resolve?domain=${encodeURIComponent(bot)}&start=${start}`;
  const web = `https://t.me/${encodeURIComponent(bot)}?start=${start}`;
  const strings = { done: t(lang, "channel.link.done"), expired: t(lang, "channel.link.expired") };
  const html = `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sofy Telegram</title>
<style>
:root{--ink:#151617;--soft:#6b6e72;--paper:#fff;--button:#151617;--on-button:#fff}
@media (prefers-color-scheme:dark){:root{--ink:#f2f2f3;--soft:#9a9da1;--paper:#111213;--button:#f2f2f3;--on-button:#111213}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--paper);color:var(--ink);font:17px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{max-width:340px;padding:0 24px;text-align:center}
h1{font-size:22px;font-weight:600;margin:0 0 8px}
p{color:var(--soft);margin:0 0 28px}
a.button{display:block;padding:14px 0;border-radius:999px;background:var(--button);color:var(--on-button);text-decoration:none;font-weight:600}
a.alt{display:inline-block;margin-top:18px;color:var(--soft);font-size:15px}
</style>
<main><h1 id="title">${escapeHtml(t(lang, "channel.telegram.title"))}</h1><p id="line">${escapeHtml(t(lang, "channel.telegram.steps"))}</p>
<div id="actions"><a class="button" href="${escapeHtml(app)}">${escapeHtml(t(lang, "channel.telegram.open"))}</a>
<a class="alt" href="${escapeHtml(web)}" target="_blank" rel="noopener">${escapeHtml(t(lang, "channel.telegram.web"))}</a></div></main>
<script>
const code=${JSON.stringify(code)},strings=${JSON.stringify(strings)};
function finish(ok,text){document.getElementById("actions").remove();document.getElementById("title").textContent=text;document.getElementById("line").textContent="";location.replace("sofy://connected?connector=telegram&ok="+(ok?1:0));}
async function check(){try{const r=await fetch("/channels/link/state?code="+encodeURIComponent(code),{cache:"no-store"});const {state}=await r.json();if(state==="bound")return finish(true,strings.done);if(state==="expired")return finish(false,strings.expired);}catch(e){}setTimeout(check,2000);}
check();
</script></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'" } });
}
