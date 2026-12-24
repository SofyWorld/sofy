import { PersonError } from "./messages.ts";
import { sha256Hex } from "./secrets.ts";
import { log } from "./log.ts";

/**
 * 手机验证码短信：阿里云"号码认证服务"里的短信认证。
 * 选它是因为个人账号就能开，用阿里云赠送的签名和模板，不用自己报备签名、等模板审核；只按发送成功的条数收费。
 * 码是我们自己生成的（TemplateParam 里直接给值），阿里云只负责发，校验在 one-time-code 那套里。
 *
 * 要配的 secret：ALIYUN_ACCESS_KEY_ID、ALIYUN_ACCESS_KEY_SECRET（RAM 子账号，只给 AliyunDypnsFullAccess），
 * 以及控制台"赠送签名""赠送模板"里选的 ALIYUN_SMS_SIGN_NAME、ALIYUN_SMS_TEMPLATE_CODE（模板变量是 code 和 min）。
 *
 * 签名用 V3（ACS3-HMAC-SHA256），参数全放查询串，请求体为空。
 */

const ENDPOINT = "dypnsapi.aliyuncs.com";
const VERSION = "2017-05-25";
const EMPTY_BODY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

export class SmsUnavailableError extends PersonError {}
/** 阿里云拒了，原因直接给他看。 */
export class SmsRejectedError extends PersonError {}

export async function sendSmsCode(env: Env, phone: string, code: string, validMinutes: number): Promise<void> {
  const { ALIYUN_ACCESS_KEY_ID: keyId, ALIYUN_ACCESS_KEY_SECRET: keySecret, ALIYUN_SMS_SIGN_NAME: signName, ALIYUN_SMS_TEMPLATE_CODE: templateCode } = env;
  if (!keyId || !keySecret || !signName || !templateCode) throw new SmsUnavailableError("signIn.phoneOff");

  const query: Record<string, string> = {
    PhoneNumber: phone,
    SignName: signName,
    TemplateCode: templateCode,
    TemplateParam: JSON.stringify({ code, min: String(validMinutes) }),
    ValidTime: String(validMinutes * 60),
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((key) => `${percentEncode(key)}=${percentEncode(query[key]!)}`)
    .join("&");
  const headers: Record<string, string> = {
    host: ENDPOINT,
    "x-acs-action": "SendSmsVerifyCode",
    "x-acs-content-sha256": EMPTY_BODY_SHA256,
    "x-acs-date": new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    "x-acs-signature-nonce": crypto.randomUUID(),
    "x-acs-version": VERSION,
  };
  const signedHeaders = Object.keys(headers).sort();
  const canonicalRequest = [
    "POST",
    "/",
    canonicalQuery,
    signedHeaders.map((name) => `${name}:${headers[name]!.trim()}\n`).join(""),
    signedHeaders.join(";"),
    EMPTY_BODY_SHA256,
  ].join("\n");
  const stringToSign = `ACS3-HMAC-SHA256\n${await sha256Hex(canonicalRequest)}`;
  const signature = await hmacSha256Hex(keySecret, stringToSign);

  const response = await fetch(`https://${ENDPOINT}/?${canonicalQuery}`, {
    method: "POST",
    headers: {
      ...headers,
      Authorization: `ACS3-HMAC-SHA256 Credential=${keyId},SignedHeaders=${signedHeaders.join(";")},Signature=${signature}`,
    },
  });
  const outcome = (await response.json().catch(() => null)) as { Code?: string; Message?: string } | null;
  if (outcome?.Code === "OK") return;
  log.error("sms.rejected", { status: response.status, code: outcome?.Code, reason: outcome?.Message });
  switch (outcome?.Code) {
    case "MOBILE_NUMBER_ILLEGAL":
      throw new SmsRejectedError("signIn.phoneCantReceive");
    case "FREQUENCY_FAIL":
    case "BUSINESS_LIMIT_CONTROL":
      throw new SmsRejectedError("signIn.phoneLimited");
    default:
      throw new SmsUnavailableError("signIn.smsFailed");
  }
}

/** RFC 3986：只留字母数字和 -_.~，其余按 UTF-8 逐字节编码。 */
function percentEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256Hex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
}
