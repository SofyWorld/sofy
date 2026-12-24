/**
 * 可选的 secret 和调试开关：没配也能跑，所以不在 .dev.vars 里，`wrangler types` 生成不到它们。
 * 在这里给全局 Env 补上，代码里就不用再把 env 强转成别的类型去读。
 */
interface Env {
  /** 对外的后端地址，账号插件的登录回调拼在它后面。不配就是 https://api.example.com；本地调试用 --var 改。 */
  PUBLIC_API_ORIGIN?: string;
  /**
   * 别的聊天软件（channels/）。哪家没配齐，工具页上那家就显示「快做好了」。设置步骤见 apps/api/channels/README.md。
   * Telegram：BotFather 给的令牌、机器人的用户名（不带 @）、setWebhook 时配的 secret_token。
   */
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_NAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  /** Discord：应用 ID、公钥（验交互的签名）、OAuth 的 client secret。 */
  DISCORD_APP_ID?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_CLIENT_SECRET?: string;
  /** Slack：client ID、client secret、Signing Secret（验事件的签名）。 */
  SLACK_CLIENT_ID?: string;
  SLACK_CLIENT_SECRET?: string;
  SLACK_SIGNING_SECRET?: string;
  /** /admin 下的排查接口要带的口令。没配就当没有这些地址。 */
  ADMIN_TOKEN?: string;
  /**
   * 签 /media/ 网页配图的钥匙（和 ADMIN_TOKEN 分开，见 cards/resolve.ts 的 useMediaKeys）：`openssl rand -hex 32` 生成，
   * `wrangler secret put MEDIA_SIGNING_KEY` 配上。没配时照旧用 ADMIN_TOKEN 签。签名贴在卡上谁都看得到，口令要是短，拿签名能离线猜口令。
   */
  MEDIA_SIGNING_KEY?: string;
  /** 换钥匙时上一把，验签时也认，已经在卡上的图不断。没配就是以前签名用的 ADMIN_TOKEN。 */
  MEDIA_SIGNING_KEY_PREVIOUS?: string;
  /** 测试号的暗号。 */
  TEST_LOGIN_CODE?: string;
  /** App Store 审核专用号（REVIEW_EMAIL）认的固定验证码。不设就没有审核号。 */
  REVIEW_LOGIN_CODE?: string;
  /** 远程推送（见 push.ts）。APNS_KEY 是 .p8 全文。 */
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  APNS_TOPIC?: string;
  /** 浏览器推送（Web Push，见 webpush.ts）：base64url 的 VAPID 公钥（65 字节）和私钥（32 字节），scripts/vapid-keys.mjs 生成。 */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** 安卓推送（FCM，见 fcm.ts）：Firebase 服务账号的 JSON 全文。 */
  FCM_SERVICE_ACCOUNT?: string;
  /** 谷歌登录：Google Cloud 里给 iOS 建的 OAuth 客户端 ID（xxx.apps.googleusercontent.com）。没配时谷歌登录提示"还没开通"。 */
  GOOGLE_CLIENT_ID?: string;
  /** 网页版、安卓、Windows 的谷歌登录：Google Cloud 里给网页建的 OAuth 客户端 ID，授权回调是 https://app.example.com/signin/return。不是机密。 */
  GOOGLE_WEB_CLIENT_ID?: string;
  /** 网页版、安卓、Windows 的苹果登录：开发者账号里给 app.example.com 建的 Services ID（比如 com.example.sofy.web），回调同上。不是机密。 */
  APPLE_SERVICES_ID?: string;
  /** 手机号登录的短信（阿里云短信认证，见 sms-aliyun.ts）。没配时手机号登录提示"还没开通"。 */
  ALIYUN_ACCESS_KEY_ID?: string;
  ALIYUN_ACCESS_KEY_SECRET?: string;
  ALIYUN_SMS_SIGN_NAME?: string;
  ALIYUN_SMS_TEMPLATE_CODE?: string;
  /** 阿里百炼的 API Key：中国大陆用户的声音走千问 TTS（见 tts.ts）。没配就都走微软。 */
  QWEN_TTS_API_KEY?: string;
  /** 百炼业务空间自己的接口地址（…/api/v1）。这把 key 只认这个地址，用公共的 dashscope.aliyuncs.com 会报 key 无效。 */
  QWEN_TTS_BASE_URL?: string;
  /** 云端的声音（/tts）开不开："on" 才开。是运行时开关 cloud_voice 的默认值（flags.ts），/admin/flags 能直接改。1.0 用手机自带的声音，隐私政策也写了声音不离开手机，线上不设；以后做成付费的增值功能再打开。 */
  CLOUD_VOICE?: string;
  /** 网页版、安卓、Windows 版能不能开新号（/auth/confirm）："on" 才开。是运行时开关 new_client_signups 的默认值。上线前线上不设，只给已经在 iPhone 上用 Sofy 的人。 */
  NEW_CLIENT_SIGNUPS?: string;
  /** 本地开发假装请求从这个国家来（比如 CN），用来试国内的声音。线上不设。 */
  TTS_COUNTRY_OVERRIDE?: string;
  /** Claude 走指定 workspace 时用。 */
  ANTHROPIC_WORKSPACE_ID?: string;
  LOCAL_LLM_BASE_URL?: string;
  /** 本地开发把"空闲多久算一段结束"调短，单位秒。线上不设。 */
  MEMORY_IDLE_SECONDS?: string;
  /** 设成 tool 就换回"先不想、要想再重问"的老办法（对比用）。 */
  /** 排卡片用的模型，不设就和 Sofy 说话用同一个。线上只用 DeepSeek。 */
  CARD_MODEL?: string;
  /** 一个人一天的软上限（美元），到了就先停表情和排卡。不设是 1。 */
  DAILY_SOFT_CAP_USD?: string;
  /** 按钱包卡用量（见 wallet.ts）："1" 才卡（是运行时开关 billing 的默认值，见 flags.ts，/admin/flags 能按号、按比例开）；不设时钱包照常记账，但不拦回话和主动，等 App 有了付费墙再开。 */
  BILLING_ENFORCED?: string;
  /** 全站每天花到这么多人民币就踩刹车（见 site-caps.ts）。不设是 30。 */
  GLOBAL_DAILY_CAP_CNY?: string;
  /** 免检的号（逗号分开的账号 id，见 budget.ts 的 exemptByConfig）：钱包自动设成免检，审核号登录时另外设。 */
  EXEMPT_ACCOUNTS?: string;
  /** 送 Sofy Plus 的号（逗号分开的账号 id，见 durable/wallet.ts 的 walletStatusFor）：不用订阅，量和硬上限照付了钱的算。 */
  COMPED_ACCOUNTS?: string;
  /** 没付钱的号一天一共花到这么多人民币就停到明天（见 site-caps.ts）。不设是 10。 */
  FREE_DAILY_CAP_CNY?: string;
  /** DeepSeek 余额低于这么多，没付钱的号先停；低于第二个，Sofy 主动的全停（见 site-caps.ts）。不设是 5、2。 */
  BALANCE_FREE_FLOOR_CNY?: string;
  BALANCE_STOP_FLOOR_CNY?: string;
  /** DeviceCheck 的密钥（.p8 全文）和 Key ID（见 device-check.ts）。没配时新号的试用不查设备，直接给。 */
  DEVICECHECK_KEY?: string;
  DEVICECHECK_KEY_ID?: string;
  /** App Store Server API 的 App 内购买密钥（.p8 全文）和它的 Key ID、Issuer ID（见 billing.ts）。 */
  APPSTORE_KEY?: string;
  APPSTORE_KEY_ID?: string;
  APPSTORE_ISSUER_ID?: string;
  /** 回放名单（见 replay.ts）：这些账号每次模型调用的输入和输出原样留 14 天，离线算提速的指标。逗号隔开的账号 ID，不设就谁都不记。 */
  REPLAY_ACCOUNTS?: string;
  /** 花费看板的提醒推给谁：不设就只在看板上显示。 */
  SPEND_ALERT_USER?: string;
  /** DeepSeek 余额低于多少人民币提醒，不设是 20。 */
  SPEND_ALERT_BALANCE_CNY?: string;
  /** 一天（北京时间）花了多少人民币提醒，不设是 30。 */
  SPEND_ALERT_DAILY_CNY?: string;
}
