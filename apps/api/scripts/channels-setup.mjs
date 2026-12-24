#!/usr/bin/env node
/**
 * 别的聊天软件的一次性设置（见 apps/api/channels/README.md）。在 Mac 上带着密钥跑一次，改了地址或命令再跑：
 *
 *   TELEGRAM_BOT_TOKEN=… TELEGRAM_WEBHOOK_SECRET=… \
 *   DISCORD_APP_ID=… DISCORD_BOT_TOKEN=… \
 *   node apps/api/scripts/channels-setup.mjs [https://api.example.com]
 *
 * Telegram：把消息推到 /channels/telegram/webhook（带 secret_token，只要私聊消息）。
 * Discord：登记 /sofy 命令（能装在个人账号上，私聊、服务器里都能用），交互地址指到 /channels/discord/interactions。
 * 哪家的变量没给就跳过哪家。Slack 不用跑：照 channels/slack-manifest.json 建应用就行。
 */

const origin = (process.argv[2] ?? "https://api.example.com").replace(/\/+$/, "");
const env = process.env;

async function call(label, url, init) {
  const response = await fetch(url, init);
  const text = await response.text();
  if (!response.ok) throw new Error(`${label}: ${response.status} ${text.slice(0, 300)}`);
  console.log(`✓ ${label}`);
  return text;
}

if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_WEBHOOK_SECRET) {
  const bot = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}`;
  const json = (body) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  await call("Telegram webhook", `${bot}/setWebhook`, json({ url: `${origin}/channels/telegram/webhook`, secret_token: env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ["message"], drop_pending_updates: true }));
  const descriptions = {
    "": "Sofy, the same one as in the app. Connect from the Tools page in Sofy, then just talk to me here.",
    zh: "和 App 里是同一个 Sofy。先在 Sofy 的工具页里连接 Telegram，然后在这里跟我说话就行。",
    ja: "アプリと同じSofyです。Sofyのツールページで接続してから、ここで話しかけてね。",
    ko: "앱과 같은 Sofy예요. Sofy의 도구 페이지에서 연결한 다음 여기서 말 걸어 줘요.",
    es: "La misma Sofy de la app. Conéctala desde la página Recursos de Sofy y luego háblame aquí.",
  };
  for (const [language_code, description] of Object.entries(descriptions)) {
    await call(`Telegram 介绍 ${language_code || "默认"}`, `${bot}/setMyDescription`, json({ description, ...(language_code ? { language_code } : {}) }));
  }
} else console.log("· 跳过 Telegram（没给 TELEGRAM_BOT_TOKEN / TELEGRAM_WEBHOOK_SECRET）");

if (env.DISCORD_APP_ID && env.DISCORD_BOT_TOKEN) {
  const headers = { "content-type": "application/json", authorization: `Bot ${env.DISCORD_BOT_TOKEN}` };
  const command = {
    name: "sofy",
    type: 1,
    description: "Talk to Sofy (only you see the reply)",
    description_localizations: { "zh-CN": "和 Sofy 说话（回话只有你看得到）", "zh-TW": "和 Sofy 說話（回覆只有你看得到）", ja: "Sofyと話す（返事はあなたにだけ見えます）", ko: "Sofy와 대화 (답은 나만 볼 수 있어요)", "es-ES": "Habla con Sofy (solo tú ves la respuesta)", "es-419": "Habla con Sofy (solo tú ves la respuesta)" },
    // 0 装在服务器里，1 装在个人账号上；0 服务器、1 和机器人的私聊、2 别的私聊和群聊。
    integration_types: [0, 1],
    contexts: [0, 1, 2],
    options: [
      {
        type: 3,
        name: "message",
        description: "What you want to say",
        description_localizations: { "zh-CN": "想说的话", "zh-TW": "想說的話", ja: "話したいこと", ko: "하고 싶은 말", "es-ES": "Lo que quieres decir", "es-419": "Lo que quieres decir" },
        required: true,
        max_length: 2000,
      },
    ],
  };
  await call("Discord /sofy 命令", `https://discord.com/api/v10/applications/${env.DISCORD_APP_ID}/commands`, { method: "PUT", headers, body: JSON.stringify([command]) });
  await call("Discord 交互地址", "https://discord.com/api/v10/applications/@me", { method: "PATCH", headers, body: JSON.stringify({ interactions_endpoint_url: `${origin}/channels/discord/interactions` }) });
} else console.log("· 跳过 Discord（没给 DISCORD_APP_ID / DISCORD_BOT_TOKEN）");
