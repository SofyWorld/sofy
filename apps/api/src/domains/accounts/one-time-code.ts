import { sha256Hex } from "../../platform/secrets.ts";

/**
 * 邮箱、手机号登录用的一次性验证码。
 * 码由我们自己生成、只存哈希，发送交给邮件（Cloudflare Email Service）或短信（阿里云短信认证），校验也在我们这边，
 * 两种渠道走同一套频率限制和错误次数上限。存储在 Accounts 目录实例里（见 accounts.ts）。
 */

export type CodeChannel = "email" | "phone";

/** 验证码多长时间内有效。 */
export const CODE_TTL_MS = 10 * 60_000;
/** 同一个邮箱或手机号两次发送至少隔多久。 */
export const RESEND_INTERVAL_MS = 60_000;
/** 同一个邮箱或手机号一天最多发几次。 */
export const DAILY_SENDS_PER_ADDRESS = 10;
/** 同一个 IP 一小时最多发几次，挡住拿接口轰炸别人手机的。 */
export const HOURLY_SENDS_PER_IP = 20;
/** 一个码最多试几次，试满作废，要重新发。 */
export const MAX_ATTEMPTS = 5;
/**
 * 固定口令（审核号的验证码、测试号暗号）不会作废，只能限错的次数：同一个 IP 一小时最多错几次，所有人加起来一天最多错几次。
 * 审核号的码只有 6 位数字，不限的话一个个撞，几个小时就撞开了。
 */
export const FIXED_SECRET_FAILURES_PER_IP_HOUR = 10;
export const FIXED_SECRET_FAILURES_PER_DAY = 200;
export const CODE_LENGTH = 6;

/** 邮箱统一成小写；格式不对返回 null。只做粗校验，能不能收到信以真发出去为准。 */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (email.length > 254) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;
}

/** 只收中国大陆手机号（阿里云短信认证只发国内）。去掉空格、横线和 +86 前缀，返回 11 位号码；不对返回 null。 */
export function normalizeChinaPhone(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, "").replace(/^(\+?86)/, "");
  return /^1[3-9]\d{9}$/.test(digits) ? digits : null;
}

/** 账号目录里的身份键：email:a@b.com、phone:+8613800000000。 */
export function identityFor(channel: CodeChannel, address: string): string {
  return channel === "email" ? `email:${address}` : `phone:+86${address}`;
}

export function generateCode(): string {
  // 拒绝采样，避免取模带来的偏差。
  const limit = 10 ** CODE_LENGTH;
  const ceiling = Math.floor(0x1_0000_0000 / limit) * limit;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    const value = buffer[0]!;
    if (value < ceiling) return String(value % limit).padStart(CODE_LENGTH, "0");
  }
}

export async function hashCode(identity: string, code: string): Promise<string> {
  return sha256Hex(`${identity}\n${code}`);
}
