import { BillingError, handleNotification, verifyPurchase } from "../durable/billing.ts";
import { DIAGNOSTICS_LIMITS, parseDiagnostics } from "../domains/ops/diagnostics.ts";
import { flagFor } from "../durable/flag-client.ts";
import { log } from "../platform/log.ts";
import { EraseTimeoutError, eraseUserData } from "../durable/erase.ts";
import { parseIntro } from "../domains/conversation/intro.ts";
import { parseReport } from "../domains/ops/reports.ts";
import { spendLedger } from "../durable/spend.ts";
import { walletOf, walletStatusFor } from "../durable/wallet.ts";
import { accounts, failure, json, readFields, readJson, type RouteContext, sofyOf, withUser } from "./http.ts";

/** 他自己的账号：清空、同意、引导页、举报、钱包和订阅。/me/ 和 /billing/ 下的地址。 */
export async function meRoutes(context: RouteContext): Promise<Response | null> {
  const { request, url, env, lang } = context;
  const path = url.pathname;
  const method = request.method;

  // 苹果的服务器通知 V2（App Store Connect 里填这个地址，正式和沙盒都填）。苹果调的，不带登录 token。
  if (path === "/billing/apple-notifications" && method === "POST") {
    const signedPayload = (await readFields<"signedPayload">(request)).signedPayload;
    if (typeof signedPayload !== "string") return failure(lang, "error.badMessage", 400);
    try {
      log.info("billing.notification", { outcome: await handleNotification(env, signedPayload) });
      return json({ ok: true });
    } catch (error) {
      if (error instanceof BillingError && error.status < 500) {
        log.warn("billing.notification_ignored", {}, error);
        return json({ ok: true });
      }
      throw error;
    }
  }

  // App 买完订阅或加量包，把交易交来核对（见 billing.ts）。
  if (path === "/billing/verify" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      const jws = (await readFields<"jws">(request)).jws;
      if (typeof jws !== "string") return failure(lang, "error.badMessage", 400);
      try {
        return json(await verifyPurchase(env, userId, jws));
      } catch (error) {
        if (error instanceof BillingError) return json({ error: error.forPerson(lang) }, error.status);
        throw error;
      }
    });
  }

  if (!path.startsWith("/me/")) return null;

  // 清空数据，账号留着（主控台设置里"清空数据"）：Sofy 记得的一切、世界、健康数据都清掉，登录方式不变。
  // 清完才返回，App 收到就回到"认识一下"重新开始。
  if (path === "/me/wipe" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      try {
        await eraseUserData(env, userId);
      } catch (error) {
        if (error instanceof EraseTimeoutError) return failure(lang, "error.wipeBusy", 503);
        throw error;
      }
      return json({ ok: true });
    });
  }

  // 把数据交给第三方 AI 之前的同意（App Store 5.1.2(i)）：App 登录后先问，同意了才进"认识一下"。换设备登录时拿这里的记录跳过。
  if (path === "/me/consent") {
    return withUser(context, async ({ userId }) => {
      if (method === "GET") return json({ version: await accounts(env).consentVersion(userId) });
      if (method !== "POST") return null;
      const given = (await readFields<"version">(request)).version;
      const version = typeof given === "string" ? given.trim() : "";
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(version)) return failure(lang, "error.badMessage", 400);
      await accounts(env).recordConsent(userId, version);
      return json({ ok: true });
    });
  }

  // 新号的试用要查设备（DeviceCheck，见 device-check.ts）：App 看到钱包里 needsDevice 就交来令牌。
  if (path === "/me/device" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      const body = await readFields<"token" | "development">(request);
      if (typeof body.token !== "string" || body.token.length > 8192) return failure(lang, "error.badMessage", 400);
      try {
        return json(await walletOf(env, userId).claimTrial(body.token, body.development === true));
      } catch (error) {
        log.error("device_check.failed", {}, error);
        return failure(lang, "error.deviceCheckFailed", 502);
      }
    });
  }

  // 钱包（见 wallet.ts）：App 设置里的「用量」、付费墙要不要弹，都看这个。
  if (path === "/me/wallet" && method === "GET") {
    // 正式版用户（钱包的 billed）一律按钱包收费，不看开关（见 budget.ts 的 billingEnforced）。
    return withUser(context, async ({ userId }) => {
      const status = await walletStatusFor(env, userId);
      return json({ ...status, enforced: status.billed || (await flagFor(env, "billing", userId)) });
    });
  }

  // 付费墙顶上「这些天 Sofy 替你做了什么」：几个数和最近替他找到的几样（见 SofyAgent.recap）。
  if (path === "/me/recap" && method === "GET") {
    return withUser(context, async ({ userId }) => json(await (await sofyOf(env, userId)).recap()));
  }

  // iPhone 用 MetricKit 收的崩溃、卡顿和每天的指标（见 diagnostics.ts），存在手机上，登录后一批批交来。记进全局的崩溃和卡顿的账。
  // 回 200 手机就删掉这一批（认不出的那几条也删，重交也认不出）；413、400 也删；401、5xx、断网留着下次再交。
  if (path === "/me/diagnostics" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      const tooLarge = () => json({ error: "一次交的太多了，分几次交" }, 413);
      if (Number(request.headers.get("content-length") ?? "0") > DIAGNOSTICS_LIMITS.bytes) return tooLarge();
      const body = await request.text();
      if (body.length > DIAGNOSTICS_LIMITS.bytes) return tooLarge();
      let parsed: ReturnType<typeof parseDiagnostics>;
      try {
        parsed = parseDiagnostics(JSON.parse(body));
      } catch (error) {
        if (error instanceof SyntaxError) return failure(lang, "error.badMessage", 400);
        throw error;
      }
      if (!parsed) return failure(lang, "error.badMessage", 400);
      const saved = await spendLedger(env).recordDiagnostics(userId, parsed);
      log.info("diagnostics.received", { user: userId, reports: parsed.reports.length, days: parsed.days.length, fresh: saved.reports + saved.days });
      return json({ ok: true, accepted: parsed.reports.length + parsed.days.length });
    });
  }

  // 举报 Sofy 的一条回复（App Store 1.2）：记进全局的举报本，看板上看。
  if (path === "/me/report" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      const report = parseReport(await readJson(request));
      if (!report) return failure(lang, "error.badMessage", 400);
      await spendLedger(env).recordReport({ ...report, user: userId, at: new Date().toISOString() });
      return json({ ok: true });
    });
  }

  // 新用户的引导页：他填的称呼、想变好的方面、希望 Sofy 怎么陪他，直接记进 Sofy 的记忆。
  if (path === "/me/intro" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      const intro = parseIntro(await readJson(request));
      if (!intro) return failure(lang, "error.badMessage", 400);
      await (await sofyOf(env, userId)).saveIntro(intro, lang);
      return json({ ok: true });
    });
  }

  return null;
}
