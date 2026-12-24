import { log } from "../platform/log.ts";
import { deviceTokenUser, HealthInputError, MAX_INGEST_BYTES, parseIngestBatch } from "../domains/health/health.ts";
import { t } from "../platform/messages.ts";
import { accounts, bearerToken, claimFailed, deviceLabel, failure, json, notFound, readFields, type RouteContext, sofyOf, withUser } from "./http.ts";

const DEVICE_TOKEN = /^\/v1\/health\/tokens\/([0-9a-f-]{36})$/;

/** 给手表的推送地址：线上一律 https，本机调试照原样。 */
function ingestUrl(url: URL): string {
  const origin = url.hostname === "127.0.0.1" || url.hostname === "localhost" ? url.origin : `https://${url.host}`;
  return `${origin}/v1/health/ingest`;
}

/** 手表、手机拿设备令牌来的：Authorization 头里是设备令牌（sfh_…），不是登录 token。 */
function deviceToken(request: Request): { token: string; userId: string } | null {
  const token = bearerToken(request);
  const userId = token ? deviceTokenUser(token) : null;
  return token && userId ? { token, userId } : null;
}

/**
 * 健康数据（见 health.ts）。手表、手机拿设备令牌推数据；手表配对的开始和轮询不登录；
 * 其余 /v1/health/ 下的地址是 App 用登录的 token 发令牌、看状态。
 */
export async function healthRoutes(context: RouteContext): Promise<Response | null> {
  const { request, url, env, lang } = context;
  const path = url.pathname;
  if (!path.startsWith("/v1/health/")) return null;
  const method = request.method;

  if (path === "/v1/health/ingest" && method === "POST") {
    const device = deviceToken(request);
    if (!device) return json({ error: "设备令牌不对" }, 401);
    const tooMuch = () => json({ error: "一次推的太多了，分几次推" }, 413);
    if (Number(request.headers.get("content-length") ?? "0") > MAX_INGEST_BYTES) return tooMuch();
    const body = await request.text();
    if (body.length > MAX_INGEST_BYTES) return tooMuch();
    let parsed: ReturnType<typeof parseIngestBatch>;
    try {
      parsed = parseIngestBatch(JSON.parse(body), new Date());
    } catch (error) {
      if (error instanceof SyntaxError) return json({ error: "请求体不是合法的 JSON" }, 400);
      if (error instanceof HealthInputError) return json({ error: error.message }, 400);
      throw error;
    }
    const accepted = await (await sofyOf(env, device.userId)).ingestHealth(device.token, parsed.batch, parsed.rejected);
    // 排查手表推到了哪个账号：只记账号 id 的前 8 位和收了几条。
    log.info("health.ingest", { user: device.userId, accepted: accepted ? accepted.accepted : null, rejectedToken: !accepted });
    return accepted ? json(accepted) : json({ error: "设备令牌不对，或者已经作废" }, 401);
  }

  // 手表要换账号重新配对：先拿自己的令牌把这条连接作废，旧账号的设备列表里就不留一块不再推数据的表。
  if (path === "/v1/health/unlink" && method === "POST") {
    const device = deviceToken(request);
    if (!device) return json({ error: "设备令牌不对" }, 401);
    const unlinked = await (await sofyOf(env, device.userId)).unlinkHealthDevice(device.token);
    return unlinked ? json({ ok: true }) : json({ error: "设备令牌不对，或者已经作废" }, 401);
  }

  // 手表配对（见 pairing.ts）。开始和轮询是手表调的，不登录；轮询用 Authorization 头带 secret，不放进地址里。
  if (path === "/v1/health/pair/start" && method === "POST") {
    const device = deviceLabel((await readFields<"device">(request)).device, t(lang, "device.watch"));
    const started = await accounts(env).startPair(device, request.headers.get("cf-connecting-ip"));
    if (!started.ok) return json({ error: "配对太频繁了，等一会儿再试" }, 429);
    return json({ code: started.code, secret: started.secret, expiresAt: started.expiresAt, pollIntervalSeconds: 5 });
  }
  if (path === "/v1/health/pair/poll" && method === "GET") {
    const secret = bearerToken(request);
    if (!secret) return json({ error: "缺少配对 secret" }, 401);
    const polled = await accounts(env).pollPair(secret);
    if (polled.status === "expired") return json(polled, 404);
    return json(polled.status === "bound" ? { ...polled, ingestUrl: ingestUrl(url) } : polled);
  }

  return withUser(context, async ({ userId }) => {
    const sofy = await sofyOf(env, userId);

    if (path === "/v1/health/status" && method === "GET") return json(await sofy.healthStatus());

    // 给一台新设备发令牌。明文只在这里给一次，连同推数据的地址，App 里复制给手表。
    if (path === "/v1/health/tokens" && method === "POST") {
      const label = deviceLabel((await readFields<"label">(request)).label, t(lang, "device.watch"));
      const created = await sofy.createHealthToken(userId, label);
      if (!created) return failure(lang, "error.tooManyDevices", 409);
      return json({ token: created.token, device: created.view, ingestUrl: ingestUrl(url) });
    }

    // 断开一台：作废那一个设备令牌（全部断开走 WebSocket 的 set_tool）。
    const deviceId = DEVICE_TOKEN.exec(path)?.[1];
    if (deviceId && method === "DELETE") {
      return (await sofy.revokeHealthToken(deviceId)) ? json({ ok: true }) : failure(lang, "error.noSuchDevice", 404);
    }

    // 他在 App 里输了手表上的码：在他账号里发一个设备令牌，挂到码上等手表来取。
    if (path === "/v1/health/pair/claim" && method === "POST") {
      const code = (await readFields<"code">(request)).code;
      if (typeof code !== "string") return json({ error: "缺少 code" }, 400);
      const directory = accounts(env);
      const claimed = await directory.claimPair(code, userId);
      if (!claimed.ok) return claimFailed(lang, claimed.reason, "error.watchCodeWrong");
      const created = await sofy.createHealthToken(userId, claimed.device);
      if (!created) {
        await directory.releasePair(claimed.id, userId);
        return failure(lang, "error.tooManyDevices", 409);
      }
      if (!(await directory.bindPair(claimed.id, userId, created.token))) {
        await sofy.revokeHealthToken(created.view.id);
        return failure(lang, "error.watchCodeExpired", 410);
      }
      return json({ device: created.view });
    }

    return notFound();
  });
}
