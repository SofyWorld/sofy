# 在别的聊天软件里找 Sofy

Telegram、Discord、Slack 都是 Sofy 自己的一个机器人或应用，用户不用建任何东西：在工具页点「连接」，到那边点一下就连上了。代码在 `apps/api/src/channels/`，规矩写在 `channels/index.ts` 开头。

哪家的密钥没配齐，工具页上那家就显示「快做好了」。下面每家只用做一次，密钥都用 `wrangler secret put <名字>` 配到线上（在 `apps/api` 里跑）。

## Telegram（大约 3 分钟）

1. 在 Telegram 里找 @BotFather，发 `/newbot`，名字填 `Sofy`，用户名填一个以 `bot` 结尾的（比如 `YourSofyBot`）。拿到令牌。
2. 配三个密钥：
   - `TELEGRAM_BOT_TOKEN`：上一步的令牌
   - `TELEGRAM_BOT_NAME`：机器人的用户名，不带 @
   - `TELEGRAM_WEBHOOK_SECRET`：随便一串 32 位以上的字母数字（`openssl rand -hex 24`）
3. 部署以后跑一次：`TELEGRAM_BOT_TOKEN=… TELEGRAM_WEBHOOK_SECRET=… node apps/api/scripts/channels-setup.mjs`
4. 可选：在 BotFather 里 `/setuserpic` 换头像。

## Discord（大约 5 分钟）

1. 在 https://discord.com/developers/applications 新建应用 `Sofy`。
2. Installation 页：Installation Contexts 勾上 **User Install**（可以留着 Guild Install），Install Link 选 None。
3. OAuth2 页：Redirects 加 `https://api.example.com/channels/discord/callback`；记下 Client ID 和 Client Secret。
4. Bot 页：Reset Token，拿到机器人令牌（只给下面的脚本用，不上线）。
5. 配三个密钥：
   - `DISCORD_APP_ID`：应用 ID（General Information 页）
   - `DISCORD_PUBLIC_KEY`：Public Key（同一页）
   - `DISCORD_CLIENT_SECRET`：OAuth2 的 Client Secret
6. 部署以后跑一次：`DISCORD_APP_ID=… DISCORD_BOT_TOKEN=… node apps/api/scripts/channels-setup.mjs`。它登记 `/sofy` 命令、把交互地址指到我们这里（Discord 会当场打一个 PING 来验签，后端得先部署好）。

用法：用户在任何地方输入 `/sofy 一句话`，回话只有他自己看得到。现在只做斜杠命令：直接在私聊里打字要一直挂着 Gateway 长连接，Workers 不适合，以后要做再单独起。

## Slack（大约 3 分钟）

1. 在 https://api.slack.com/apps 选 Create New App → From a manifest，贴 `apps/api/channels/slack-manifest.json`。
2. Basic Information 页记下 Client ID、Client Secret、Signing Secret，配成 `SLACK_CLIENT_ID`、`SLACK_CLIENT_SECRET`、`SLACK_SIGNING_SECRET`。
3. Event Subscriptions 页的地址会显示 Verified（后端要先部署好）。
4. 要给别的工作区用：Manage Distribution 里打开 Public Distribution。不用上 Slack Marketplace。

用法：用户在 Slack 里给 Sofy 发私信。频道里的消息 Sofy 不看。

## 不接的

- WhatsApp：Meta 从 2026-01-15 起不许通用 AI 助手用 WhatsApp Business API。
- 飞书：要企业认证的商店应用，不做办公场景。
