/**
 * 口令比对（ADMIN_TOKEN、测试号暗号）。两边先各算一遍 SHA-256 再定长比较，
 * 比对耗时和口令内容、长度都无关，没法靠响应时间一位一位猜出来。
 */
export async function secretMatches(given: string | null | undefined, expected: string | undefined): Promise<boolean> {
  if (!expected || !given) return false;
  const encoder = new TextEncoder();
  const [givenDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(given)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(givenDigest, expectedDigest);
}

/** 一段文字的 SHA-256，写成小写十六进制：令牌、配对口令、验证码只存这个；阿里云短信的签名也用它。 */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 32 字节随机数，写成不带补位的 base64url：设备令牌、配对口令里只有持有人知道的那一段。 */
export function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
