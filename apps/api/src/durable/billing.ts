import { decodeJwt, importPKCS8, SignJWT } from "jose";
import { type MessageId, PersonError } from "../platform/messages.ts";
import { isFreeTrial, SUBSCRIPTION_PRODUCTS, type Subscription, type SubscriptionStatus } from "../domains/billing/wallet-book.ts";
import { walletOf } from "./wallet.ts";
import { log } from "../platform/log.ts";

/**
 * 苹果内购的校验：订阅 Sofy Plus 和加量包。
 * 不信 App 交来的东西，也不信打到 /billing/apple-notifications 的东西：只从里面取交易号，再用 App 内购买密钥
 * 去问 App Store Server API，以苹果当场回的为准（HTTPS 连的是苹果，所以回来的内容可信，不用自己验证书链）。
 * 交易里的 appAccountToken 就是 Sofy 的用户 id（App 购买时带上），据此认人；对不上的不认。
 * 审核员在沙盒里买，用的却是正式后端，所以正式环境查不到就去沙盒查（环境写在钱包的订阅里）。
 * 密钥：APPSTORE_KEY（.p8 全文）、APPSTORE_KEY_ID、APPSTORE_ISSUER_ID，都是 wrangler secret。
 */

const BUNDLE_ID = "com.example.sofy";
const HOSTS = { Production: "https://api.storekit.itunes.apple.com", Sandbox: "https://api.storekit-sandbox.itunes.apple.com" } as const;
type Environment = keyof typeof HOSTS;

/** 核对不成：原因要给他看（见 PersonError），status 是回给 App 的状态码。 */
export class BillingError extends PersonError {
  readonly status: number;

  constructor(id: MessageId, status = 400) {
    super(id);
    this.status = status;
  }
}

/** 苹果交易里我们用得到的几项（JWSTransactionDecodedPayload）。 */
interface Transaction {
  transactionId: string;
  originalTransactionId: string;
  productId: string;
  appAccountToken?: string;
  bundleId: string;
  purchaseDate: number;
  expiresDate?: number;
  revocationDate?: number;
  environment: Environment;
  /** 1 是首次订阅优惠（我们只挂了年付的 7 天免费试用）；offerDiscountType 是 FREE_TRIAL 时这一段没扣钱。 */
  offerType?: number;
  offerDiscountType?: string;
  price?: number;
}


interface RenewalInfo {
  autoRenewStatus?: 0 | 1;
}

/** 订阅状态接口里的数字（App Store Server API 的 status）。 */
const STATUS: Record<number, SubscriptionStatus> = { 1: "active", 2: "expired", 3: "billing_retry", 4: "grace", 5: "revoked" };

let cachedToken: { token: string; expires: number } | null = null;

async function apiToken(env: Env): Promise<string> {
  if (!env.APPSTORE_KEY || !env.APPSTORE_KEY_ID || !env.APPSTORE_ISSUER_ID) throw new BillingError("billing.off", 503);
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.token;
  const key = await importPKCS8(env.APPSTORE_KEY, "ES256");
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ bid: BUNDLE_ID })
    .setProtectedHeader({ alg: "ES256", kid: env.APPSTORE_KEY_ID, typ: "JWT" })
    .setIssuer(env.APPSTORE_ISSUER_ID)
    .setIssuedAt(now)
    .setExpirationTime(now + 30 * 60)
    .setAudience("appstoreconnect-v1")
    .sign(key);
  cachedToken = { token, expires: (now + 30 * 60) * 1000 };
  return token;
}

/** 调 App Store Server API：先正式环境，查不到（404）再沙盒。返回结果和是在哪个环境查到的。 */
async function appStore<T>(env: Env, path: string, prefer?: Environment): Promise<{ body: T; environment: Environment }> {
  const order: Environment[] = prefer === "Sandbox" ? ["Sandbox", "Production"] : ["Production", "Sandbox"];
  const token = await apiToken(env);
  for (const environment of order) {
    const response = await fetch(`${HOSTS[environment]}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    if (response.ok) return { body: (await response.json()) as T, environment };
    if (response.status !== 404) {
      log.error("billing.appstore_rejected", { status: response.status, reason: (await response.text().catch(() => "")).slice(0, 200) });
      throw new BillingError("billing.appleUnreachable", 502);
    }
  }
  throw new BillingError("billing.transactionNotFound", 404);
}

/** 只解出内容，不验签：用来拿交易号，之后一律回苹果核对。 */
function peek<T>(jws: string): T {
  try {
    return decodeJwt(jws) as T;
  } catch {
    throw new BillingError("billing.unreadable");
  }
}

async function transaction(env: Env, transactionId: string, prefer?: Environment): Promise<Transaction> {
  const { body } = await appStore<{ signedTransactionInfo: string }>(env, `/inApps/v1/transactions/${encodeURIComponent(transactionId)}`, prefer);
  const info = peek<Transaction>(body.signedTransactionInfo);
  if (info.bundleId !== BUNDLE_ID) throw new BillingError("billing.notSofy");
  return info;
}

/** 这个订阅现在的样子（按原始交易号查）。 */
async function subscriptionOf(env: Env, transactionId: string, prefer?: Environment): Promise<{ subscription: Subscription; owner: string | undefined }> {
  const { body, environment } = await appStore<{ data: { lastTransactions: { originalTransactionId: string; status: number; signedTransactionInfo: string; signedRenewalInfo: string }[] }[] }>(
    env,
    `/inApps/v1/subscriptions/${encodeURIComponent(transactionId)}`,
    prefer,
  );
  const last = body.data.flatMap((group) => group.lastTransactions)[0];
  if (!last) throw new BillingError("billing.subscriptionNotFound", 404);
  const info = peek<Transaction>(last.signedTransactionInfo);
  const renewal = peek<RenewalInfo>(last.signedRenewalInfo);
  if (!(SUBSCRIPTION_PRODUCTS as readonly string[]).includes(info.productId)) throw new BillingError("billing.unknownSubscription");
  return {
    owner: info.appAccountToken?.toLowerCase(),
    subscription: {
      productId: info.productId,
      originalTransactionId: last.originalTransactionId,
      status: STATUS[last.status] ?? "expired",
      periodStart: new Date(info.purchaseDate).toISOString(),
      periodEnd: new Date(info.expiresDate ?? info.purchaseDate).toISOString(),
      autoRenew: renewal.autoRenewStatus === 1,
      environment,
      ...(isFreeTrial(info) ? { freeTrial: true } : {}),
    },
  };
}

/**
 * App 买完交来的交易（Transaction.jwsRepresentation）：回苹果核对后记进钱包。
 * 订阅更新钱包里的订阅；加量包按交易号入账（同一笔只入一次）。返回钱包现在的样子。
 */
export async function verifyPurchase(env: Env, userId: string, jws: string) {
  const claimed = peek<Transaction>(jws);
  if (!claimed.transactionId) throw new BillingError("billing.unreadable");
  const prefer = claimed.environment;
  const wallet = walletOf(env, userId);
  if ((SUBSCRIPTION_PRODUCTS as readonly string[]).includes(claimed.productId)) {
    const { subscription, owner } = await subscriptionOf(env, claimed.originalTransactionId ?? claimed.transactionId, prefer);
    if (owner !== userId) throw new BillingError("billing.subscriptionOtherAccount", 403);
    await wallet.setSubscription(subscription);
  } else {
    const info = await transaction(env, claimed.transactionId, prefer);
    if (info.appAccountToken?.toLowerCase() !== userId) throw new BillingError("billing.purchaseOtherAccount", 403);
    if (info.revocationDate) throw new BillingError("billing.refunded");
    if (!(await wallet.grantPack(info.transactionId, info.productId))) throw new BillingError("billing.unknownProduct");
  }
  return wallet.status();
}

/**
 * 苹果的服务器通知（V2）。只从里面取交易号，再回苹果核对，然后改钱包。
 * 订阅类的（续订、扣款失败、宽限期、过期、退款、撤销、改自动续订）一律重查订阅状态；加量包退款扣回那一笔。
 * 处理不了的也回 200，免得苹果一直重发；出错时抛出去让苹果过一会儿重发。
 */
export async function handleNotification(env: Env, signedPayload: string): Promise<string> {
  const notice = peek<{ notificationType: string; subtype?: string; data?: { signedTransactionInfo?: string; environment?: Environment; bundleId?: string } }>(signedPayload);
  if (notice.data?.bundleId && notice.data.bundleId !== BUNDLE_ID) return "not ours";
  const signed = notice.data?.signedTransactionInfo;
  if (!signed) return `${notice.notificationType}: no transaction`;
  const claimed = peek<Transaction>(signed);
  const prefer = notice.data?.environment ?? claimed.environment;
  if ((SUBSCRIPTION_PRODUCTS as readonly string[]).includes(claimed.productId)) {
    const { subscription, owner } = await subscriptionOf(env, claimed.originalTransactionId, prefer);
    if (!owner) return `${notice.notificationType}: no owner`;
    await walletOf(env, owner).setSubscription(subscription);
    return `${notice.notificationType}: ${owner} ${subscription.status}`;
  }
  if (notice.notificationType === "REFUND" || notice.notificationType === "REVOKE") {
    const info = await transaction(env, claimed.transactionId, prefer);
    const owner = info.appAccountToken?.toLowerCase();
    if (owner && info.revocationDate) await walletOf(env, owner).revokePack(info.transactionId);
    return `${notice.notificationType}: pack ${info.transactionId}`;
  }
  return `${notice.notificationType}: ignored`;
}
