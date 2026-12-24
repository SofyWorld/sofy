import { importPKCS8, SignJWT } from "jose";
import { log } from "./log.ts";

/**
 * 安卓推送：FCM HTTP v1。拿 Firebase 项目的服务账号签一个令牌，向谷歌换一小时的访问令牌（同一个实例里复用 50 分钟），再发。
 * 密钥（wrangler secret，不进 git）：FCM_SERVICE_ACCOUNT，Firebase 控制台下载的服务账号 JSON 全文。没配就不发。
 */

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri: string;
}

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
let cachedAccess: { value: string; until: number; account: string } | undefined;

function serviceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    if (typeof parsed.project_id !== "string" || typeof parsed.client_email !== "string" || typeof parsed.private_key !== "string") return null;
    return { project_id: parsed.project_id, client_email: parsed.client_email, private_key: parsed.private_key, token_uri: parsed.token_uri ?? "https://oauth2.googleapis.com/token" };
  } catch {
    return null;
  }
}

async function accessToken(account: ServiceAccount, now: number): Promise<string> {
  if (cachedAccess && cachedAccess.account === account.client_email && cachedAccess.until > now) return cachedAccess.value;
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setAudience(account.token_uri)
    .setIssuedAt(Math.floor(now / 1000))
    .setExpirationTime(Math.floor(now / 1000) + 3600)
    .sign(await importPKCS8(account.private_key, "RS256"));
  const response = await fetch(account.token_uri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  if (!response.ok) throw new Error(`token ${response.status} ${(await response.text().catch(() => "")).slice(0, 200)}`);
  const { access_token: value } = (await response.json()) as { access_token?: unknown };
  if (typeof value !== "string") throw new Error("token 回的东西不对");
  cachedAccess = { value, until: now + 50 * 60_000, account: account.client_email };
  return value;
}

/** 测试用：换一个服务账号、模拟过了一小时之前，把缓着的访问令牌扔掉。 */
export function forgetFcmAccess(): void {
  cachedAccess = undefined;
}

/** sent：谷歌收下了；gone：这个 token 没用了（App 删了、换了机），该去掉；failed：别的原因没发出去。 */
export type FcmOutcome = "sent" | "gone" | "failed";

/** extra 放进 data，App 点开通知时读（比如 open: "metric/sleep" 直接打开那个数）。 */
export async function sendFcm(env: Env, token: string, alert: { title: string; body: string }, extra: Record<string, string> = {}): Promise<FcmOutcome> {
  const account = serviceAccount(env.FCM_SERVICE_ACCOUNT);
  if (!account) return "failed";
  try {
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: "POST",
      headers: { authorization: `Bearer ${await accessToken(account, Date.now())}`, "content-type": "application/json" },
      body: JSON.stringify({
        message: {
          token,
          notification: alert,
          data: extra,
          // 安卓那边建好的通知频道；高优先级才会在省电模式下及时弹出来。
          android: { priority: "HIGH", notification: { channel_id: "sofy" } },
        },
      }),
    });
    if (response.ok) return "sent";
    const detail = (await response.text().catch(() => "")).slice(0, 500);
    log.error("push.fcm_rejected", { status: response.status, reason: detail });
    // 谷歌说这个 token 没注册了（App 删了、数据清了），或者根本不是一个 token。
    return response.status === 404 || /UNREGISTERED|registration token is not a valid/i.test(detail) ? "gone" : "failed";
  } catch (error) {
    log.error("push.fcm_failed", {}, error);
    return "failed";
  }
}
