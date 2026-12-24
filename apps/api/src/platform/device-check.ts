import { importPKCS8, SignJWT } from "jose";

/**
 * 苹果 DeviceCheck（防批量注册刷试用）：每台 iPhone 在苹果那边有两个比特，跟着这台手机走，
 * 卸载重装、换账号都还在。bit0 = 这台手机领过 Sofy 的试用。新号第一次打开时 App 交来一个设备令牌，
 * 这里问苹果 bit0：没设过就设上、给试用；设过就不给（买订阅、加量包照常）。
 * 密钥：DEVICECHECK_KEY（.p8 全文，开发者网站 Keys 里勾 DeviceCheck 建的）和 DEVICECHECK_KEY_ID，都是 wrangler secret。
 */


const HOSTS = { production: "https://api.devicecheck.apple.com", development: "https://api.development.devicecheck.apple.com" } as const;

export class DeviceCheckError extends Error {}

/** 后端配了 DeviceCheck 才查；没配时新号的试用直接给（本机调试、密钥还没建的时候）。 */
export function deviceCheckConfigured(env: Pick<Env, "DEVICECHECK_KEY" | "DEVICECHECK_KEY_ID">): boolean {
  return !!env.DEVICECHECK_KEY && !!env.DEVICECHECK_KEY_ID;
}

async function token(env: Env): Promise<string> {
  const key = await importPKCS8(env.DEVICECHECK_KEY!, "ES256");
  return new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: env.DEVICECHECK_KEY_ID! }).setIssuer(env.APNS_TEAM_ID ?? "").setIssuedAt().sign(key);
}

async function call(env: Env, environment: keyof typeof HOSTS, path: "query_two_bits" | "update_two_bits", body: Record<string, unknown>): Promise<Response> {
  return fetch(`${HOSTS[environment]}/v1/${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${await token(env)}`, "content-type": "application/json" },
    body: JSON.stringify({ ...body, transaction_id: crypto.randomUUID(), timestamp: Date.now() }),
    signal: AbortSignal.timeout(10_000),
  });
}

/**
 * 这台手机能不能领试用：能的话顺手记上（以后再来就领不了了）。
 * development：调试包生成的令牌要去苹果的开发环境查，TestFlight 和正式包去正式环境。
 */
export async function claimTrialForDevice(env: Env, deviceToken: string, development: boolean): Promise<boolean> {
  const environment = development ? "development" : "production";
  const query = await call(env, environment, "query_two_bits", { device_token: deviceToken });
  if (!query.ok) throw new DeviceCheckError(`DeviceCheck 查询 ${query.status}: ${(await query.text().catch(() => "")).slice(0, 200)}`);
  // 从没设过时苹果回 200 和一句纯文本（"Failed to find bit state"），不是 JSON。
  const text = await query.text();
  let used = false;
  try {
    used = (JSON.parse(text) as { bit0?: boolean }).bit0 === true;
  } catch {
    used = false;
  }
  if (used) return false;
  const update = await call(env, environment, "update_two_bits", { device_token: deviceToken, bit0: true, bit1: false });
  if (!update.ok) throw new DeviceCheckError(`DeviceCheck 记录 ${update.status}: ${(await update.text().catch(() => "")).slice(0, 200)}`);
  return true;
}
