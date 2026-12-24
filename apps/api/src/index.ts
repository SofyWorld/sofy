import { useMediaKeys } from "./domains/shelf/cards/resolve.ts";
import { channelRoutes } from "./routes/channels.ts";
import { AuthConfigError } from "./durable/auth.ts";
import { legalPage } from "./platform/legal.ts";
import { preflight, withCors } from "./platform/cors.ts";
import { log, useLog } from "./platform/log.ts";
import { requestLang, t } from "./platform/messages.ts";
import { adminRoutes, spendTick } from "./routes/admin.ts";
import { authRoutes } from "./routes/auth.ts";
import { healthRoutes } from "./routes/health.ts";
import { json, notFound, type RouteContext } from "./routes/http.ts";
import { mediaRoutes } from "./routes/media.ts";
import { meRoutes } from "./routes/me.ts";
import { sofyRoutes } from "./routes/sofy.ts";

export { SofyAgent } from "./durable/sofy-agent.ts";
export { WorldAgent } from "./durable/world-agent.ts";
export { Accounts } from "./durable/accounts.ts";
export { ObjectLibrary } from "./durable/clay-objects.ts";
export { SpendLedger } from "./durable/spend.ts";
export { Wallet } from "./durable/wallet.ts";

/**
 * 每个地址交给谁：按顺序问 routes/ 下的模块，是自己的就回 Response，不是就回 null 交给下一个。
 * 各模块管的地址互不重叠，顺序只决定网页（legalPage）排在最前。跨域的头在下面的 fetch 里统一补。
 */
const ROUTES: ((context: RouteContext) => Promise<Response | null>)[] = [authRoutes, meRoutes, sofyRoutes, mediaRoutes, healthRoutes, adminRoutes];

const routes = {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    useMediaKeys(env);
    useLog(env);
    const lang = requestLang(request);
    try {
      // Telegram、Discord、Slack 打进来的（channels/routes.ts）：各自验签，不走登录 token。
      if (url.pathname.startsWith("/channels/")) return (await channelRoutes(request, url, env, ctx, lang)) ?? notFound();
      // 发版后按 version 认新版本上线了没有。
      if (url.pathname === "/health") return json({ ok: true, model: env.SOFY_MODEL, ...(env.CF_VERSION_METADATA?.id ? { version: env.CF_VERSION_METADATA.id } : {}) });
      if (request.method === "GET") {
        const legal = legalPage(url, lang);
        if (legal) return legal;
      }
      const context: RouteContext = { request, url, env, ctx, lang };
      for (const route of ROUTES) {
        const response = await route(context);
        if (response) return response;
      }
      return notFound();
    } catch (error) {
      if (error instanceof AuthConfigError) {
        log.error("auth.failed", {}, error);
        return json({ error: t(lang, "error.authConfig") }, 500);
      }
      // 没接住的错以前只剩 Cloudflare 的 1101，自己的日志里查不到是哪一步：记下地址和错的类名、栈。
      const flags = error as { retryable?: unknown; overloaded?: unknown } | undefined;
      log.error("route.failed", { path: url.pathname, method: request.method, retryable: flags?.retryable === true, overloaded: flags?.overloaded === true }, error);
      throw error;
    }
  },
  async scheduled(_controller, env, ctx) {
    useLog(env);
    ctx.waitUntil(spendTick(env).catch((error: unknown) => log.error("spend.tick", {}, error)));
  },
} satisfies ExportedHandler<Env>;

export default {
  ...routes,
  async fetch(request, env, ctx): Promise<Response> {
    // 网页版、安卓、Windows 版的页面不在这个源上：先答浏览器的预检，回的响应再补上跨域的头（见 cors.ts）。
    return preflight(request) ?? withCors(request, await routes.fetch(request, env, ctx));
  },
} satisfies ExportedHandler<Env>;
