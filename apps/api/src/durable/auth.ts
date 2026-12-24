import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import type { Lang } from "@sofy/i18n/lang";
import { eraseUserData } from "./erase.ts";
import { joinSentences, labeled, PersonError, t } from "../platform/messages.ts";
import { CODE_TTL_MS, identityFor, normalizeChinaPhone, normalizeEmail, type CodeChannel } from "../domains/accounts/one-time-code.ts";
import { walletOf } from "./wallet.ts";
import { sendSmsCode, SmsRejectedError, SmsUnavailableError } from "../platform/sms-aliyun.ts";
import { bumpEpoch, currentEpoch } from "./token-epoch.ts";
import { log } from "../platform/log.ts";

/**
 * 账号：首次打开 app 时领一个匿名的用户 id 和 token，存在手机钥匙串里。
 * 之后可以用苹果、谷歌账号、邮箱或手机号登录：这台设备的匿名账号直接接到苹果账号上，用户 id 不变，数据跟着走；
 * 这个身份以前接过别的用户 id（比如在另一台手机上），就换成那个，回到原来的对话。
 * 还有一个测试号：带着暗号登录，开发者和他用同一个号复现问题。
 */
const ISSUER = "sofy-api";
const AUDIENCE = "sofy-app";
/**
 * 匿名账号丢了 token 就找不回数据，所以给得长。是滑动的：App 每次打开时 token 发出满 RENEW_AFTER_DAYS 天，
 * 就拿它换一张新的（/auth/renew），常用的人永远不会掉线；一年没打开过才失效。
 */
const TOKEN_LIFETIME = "365d";
/** 发出满几天的 token 换新的。App 那边按同一个数判断要不要换（SofyAccount.renewAfterDays）。 */
export const RENEW_AFTER_DAYS = 7;

export class AuthConfigError extends Error {}

function secretKey(env: Env): Uint8Array {
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) {
    throw new AuthConfigError("AUTH_SECRET 没有配置，或者短于 32 个字符");
  }
  return new TextEncoder().encode(env.AUTH_SECRET);
}

export async function issueAnonymousToken(env: Env): Promise<{ userId: string; token: string }> {
  const userId = crypto.randomUUID();
  // 新号：版本号一定是 0，不用去问。
  return { userId, token: await issueToken(env, userId, "anonymous", 0) };
}

type TokenKind = "anonymous" | "apple" | "google" | "email" | "phone" | "test";

/** epoch 是发出时他的 token 版本号（见 token-epoch.ts），0 不写进 token（和以前发的一样）。 */
async function issueToken(env: Env, userId: string, kind: TokenKind, epoch: number): Promise<string> {
  return new SignJWT({ kind, ...(epoch > 0 ? { ep: epoch } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(TOKEN_LIFETIME)
    .sign(secretKey(env));
}

const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_KEYS = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));
/** 苹果登录的 identity token 发给谁：App 的 bundle id。网页版、安卓、Windows 走网页登录，发给的是 APPLE_SERVICES_ID。 */
const APPLE_AUDIENCE = "com.example.sofy";

/** 登录不成：原因要给他看（见 PersonError）。 */
export class SignInError extends PersonError {}

function directory(env: Env) {
  return env.Accounts.get(env.Accounts.idFromName("directory"));
}

/**
 * 苹果账号登录。identityToken 是 App 从苹果拿到的；currentToken 是这台设备现在的 token（可以没有）。
 * 苹果账号第一次来：接到这台设备现在的用户上（数据不丢）。来过：回到它原来的用户。
 * nonce 是网页登录时客户端随机生成、带去苹果的那串（见 webAudience）。
 */
export function signInWithApple(env: Env, identityToken: string, currentToken: string | null): Promise<SignedIn>;
export function signInWithApple(env: Env, identityToken: string, currentToken: string | null, ifNew: IfNew, nonce?: string | null): Promise<SignInResult>;
export async function signInWithApple(env: Env, identityToken: string, currentToken: string | null, ifNew: IfNew = "create", nonce: string | null = null): Promise<SignInResult> {
  const appleId = await verifiedSubject(identityToken, APPLE_KEYS, APPLE_ISSUER, APPLE_AUDIENCE, env.APPLE_SERVICES_ID, nonce, "apple");
  return signInAs(env, `apple:${appleId}`, "apple", currentToken, ifNew);
}

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const GOOGLE_KEYS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

/**
 * 谷歌账号登录。idToken 是 App 用 PKCE 走完谷歌的授权后拿到的，认发给我们 iOS 客户端（GOOGLE_CLIENT_ID）的令牌；
 * 网页版、安卓、Windows 在浏览器里登，令牌发给网页客户端（GOOGLE_WEB_CLIENT_ID）。客户端 ID 不是机密；两个都没配就当谷歌登录没开。
 */
export function signInWithGoogle(env: Env, idToken: string, currentToken: string | null): Promise<SignedIn>;
export function signInWithGoogle(env: Env, idToken: string, currentToken: string | null, ifNew: IfNew, nonce?: string | null): Promise<SignInResult>;
export async function signInWithGoogle(env: Env, idToken: string, currentToken: string | null, ifNew: IfNew = "create", nonce: string | null = null): Promise<SignInResult> {
  if (!env.GOOGLE_CLIENT_ID && !env.GOOGLE_WEB_CLIENT_ID) throw new SignInError("signIn.googleOff");
  const googleId = await verifiedSubject(idToken, GOOGLE_KEYS, GOOGLE_ISSUERS, env.GOOGLE_CLIENT_ID, env.GOOGLE_WEB_CLIENT_ID, nonce, "google");
  return signInAs(env, `google:${googleId}`, "google", currentToken, ifNew);
}

/**
 * 核对苹果、谷歌发的 id token，交回账号 id（sub）。appAudience 是 App 自己的客户端，webAudience 是网页登录用的客户端。
 * 网页登录的令牌在地址栏里转一手，必须带着客户端发起登录时生成的 nonce，对不上就不认：别处拿到的令牌塞不进来。App 的令牌照旧不要求 nonce。
 */
async function verifiedSubject(
  token: string,
  keys: ReturnType<typeof createRemoteJWKSet>,
  issuer: string | string[],
  appAudience: string | undefined,
  webAudience: string | undefined,
  nonce: string | null,
  provider: "apple" | "google",
): Promise<string> {
  const audiences = [appAudience, webAudience].filter((audience): audience is string => Boolean(audience));
  try {
    const { payload } = await jwtVerify(token, keys, { issuer, audience: audiences });
    const fromWeb = webAudience !== undefined && (payload.aud === webAudience || (Array.isArray(payload.aud) && payload.aud.includes(webAudience)));
    if (fromWeb && (!nonce || payload.nonce !== nonce)) throw new SignInError(provider === "apple" ? "signIn.appleFailed" : "signIn.googleFailed");
    if (typeof payload.sub !== "string") throw new SignInError(provider === "apple" ? "signIn.appleIncomplete" : "signIn.googleIncomplete");
    return payload.sub;
  } catch (error) {
    if (error instanceof SignInError) throw error;
    throw new SignInError(provider === "apple" ? "signIn.appleFailed" : "signIn.googleFailed");
  }
}

/**
 * 把这个身份接到一个用户上：来过就回到原来的用户，没来过就接到这台设备现在的用户（数据不丢），都没有就开新号。
 * 测试号、审核号是好几个人共用的，在上面登录自己的账号也开新号：接上去的话，他以后用这个账号登录都会进共用号。
 * ifNew 是 "ask" 而且要开新号时先不开，回一个 NewIdentity（见下面）。
 */
function signInAs(env: Env, identity: string, kind: TokenKind, currentToken: string | null): Promise<SignedIn>;
function signInAs(env: Env, identity: string, kind: TokenKind, currentToken: string | null, ifNew: IfNew): Promise<SignInResult>;
async function signInAs(env: Env, identity: string, kind: TokenKind, currentToken: string | null, ifNew: IfNew = "create"): Promise<SignInResult> {
  // 这台设备现在的 token 已经作废（退出过所有设备、删过号）：不拿它去接号。
  const current = currentToken ? ((await liveClaims(env, currentToken))?.claims ?? null) : null;
  const accounts = directory(env);
  const returning = (await accounts.lookup(identity)) !== null;
  const attachTo = current && !(await isSharedAccount(env, current)) ? current.userId : null;
  if (!returning && !attachTo && ifNew === "ask") return { new: true, pending: await issuePending(env, identity, kind) };
  const userId = await accounts.claim(identity, attachTo ?? crypto.randomUUID());
  return { userId, token: await issueToken(env, userId, kind, await currentEpoch(env, userId)), switched: current !== null && current.userId !== userId, returning };
}

/**
 * 没见过的身份先问一句：网页版、安卓、电脑版不开匿名号，他在这些设备上第一次登录时，
 * 用的多半是手机上没绑过的登录方式（手机上的号是匿名的，或者绑的是别的）。悄悄开一个空号，他会以为 Sofy 把他忘了。
 * 这些客户端登录时带 ifNew: "ask"：身份来过、或者这台设备已经登着一个号（接上去，数据不丢），照常登录；
 * 都不是就先不开号，回 { new: true, pending }。客户端问他：用手机扫码登录（接上手机上那个号），还是用这个账号重新开始。
 * 选重新开始就拿 pending 调 /auth/confirm 开号。pending 十分钟内有效，只能开这一个号，当不了登录 token。
 * iPhone 不带 ifNew，照旧直接开号。
 */
export type IfNew = "create" | "ask";

interface NewIdentity {
  new: true;
  pending: string;
}

type SignInResult = SignedIn | NewIdentity;

const PENDING_AUDIENCE = "sofy-new-account";
const PENDING_LIFETIME = "10m";

async function issuePending(env: Env, identity: string, kind: TokenKind): Promise<string> {
  return new SignJWT({ kind })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(identity)
    .setIssuer(ISSUER)
    .setAudience(PENDING_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(PENDING_LIFETIME)
    .sign(secretKey(env));
}

/** pending 只为这几种登录方式发。 */
const PENDING_KINDS: readonly TokenKind[] = ["apple", "google", "email", "phone"];

/** 他确认用这个身份重新开始：开号（这十分钟里这个身份已经在别处开了号，就登进那个号）。pending 不对、过期抛 SignInError。 */
export async function confirmNewAccount(env: Env, pending: string): Promise<SignedIn> {
  const claims = await pendingClaims(env, pending);
  if (!claims) throw new SignInError("signIn.pendingExpired");
  const accounts = directory(env);
  const returning = (await accounts.lookup(claims.identity)) !== null;
  const userId = await accounts.claim(claims.identity, crypto.randomUUID());
  return { userId, token: await issueToken(env, userId, claims.kind, await currentEpoch(env, userId)), switched: false, returning };
}

async function pendingClaims(env: Env, pending: string): Promise<{ identity: string; kind: TokenKind } | null> {
  try {
    const { payload } = await jwtVerify(pending, secretKey(env), { issuer: ISSUER, audience: PENDING_AUDIENCE });
    const kind = PENDING_KINDS.find((known) => known === payload.kind);
    return typeof payload.sub === "string" && kind ? { identity: payload.sub, kind } : null;
  } catch (error) {
    if (error instanceof AuthConfigError) throw error;
    return null;
  }
}

/** 测试号、审核号这种好几个人共用的号。 */
async function isSharedAccount(env: Env, account: TokenClaims): Promise<boolean> {
  return account.kind === "test" || account.userId === (await directory(env).lookup(identityFor("email", REVIEW_EMAIL)));
}

/**
 * 登录的结果。switched：换到了这个身份以前接过的另一个用户，App 要重新同步对话。
 * returning：这个身份以前登录过（App 据此跳过新用户引导）。
 */
interface SignedIn {
  userId: string;
  token: string;
  switched: boolean;
  returning: boolean;
}

function normalizeAddress(channel: CodeChannel, raw: string): string {
  const address = channel === "email" ? normalizeEmail(raw) : normalizeChinaPhone(raw);
  if (!address) throw new SignInError(channel === "email" ? "signIn.badEmail" : "signIn.badPhone");
  return address;
}

/**
 * App Store 审核专用号：审核员用这个邮箱登录，验证码是固定的（wrangler secret REVIEW_LOGIN_CODE，写在提审备注里），
 * 不发邮件。这是个普通账号，只是登录不用收信，输错的次数有上限（见 Accounts.checkFixedSecret）。没设 REVIEW_LOGIN_CODE 就当普通邮箱处理。
 */
export const REVIEW_EMAIL = "review@example.com";

function isReviewAddress(env: Env, channel: CodeChannel, address: string): boolean {
  return channel === "email" && address === REVIEW_EMAIL && !!env.REVIEW_LOGIN_CODE;
}

/** 给邮箱或手机号发登录验证码，邮件用他界面的语言（lang）。发不出去抛 SignInError。 */
export async function sendSignInCode(env: Env, channel: CodeChannel, rawAddress: string, ip: string | null, lang: Lang = "zh-Hans"): Promise<void> {
  const address = normalizeAddress(channel, rawAddress);
  if (isReviewAddress(env, channel, address)) return;
  const identity = identityFor(channel, address);
  const accounts = directory(env);
  const issued = await accounts.issueCode(identity, ip);
  if (!issued.ok) {
    throw issued.reason === "too_soon" ? new SignInError("signIn.resendIn", { count: issued.retryAfterSeconds }) : new SignInError("signIn.tooManyCodes");
  }
  const minutes = CODE_TTL_MS / 60_000;
  try {
    if (channel === "email") {
      await env.EMAIL.send({
        to: address,
        from: { email: "hello@example.com", name: "Sofy" },
        subject: t(lang, "email.codeSubject", { code: issued.code }),
        text: `${labeled(lang, t(lang, "email.codeLead"), issued.code)}\n${t(lang, "email.codeValid", { minutes })}\n\n${t(lang, "email.codeIgnore")}\n\nSofy`,
        html: codeEmailHtml(issued.code, minutes, lang),
      });
    } else {
      await sendSmsCode(env, address, issued.code, minutes);
    }
  } catch (error) {
    await accounts.withdrawCode(identity);
    if (error instanceof SmsRejectedError || error instanceof SmsUnavailableError) throw new SignInError(error.id, error.values);
    log.error("auth.code_not_sent", { channel }, error);
    throw new SignInError(channel === "email" ? "signIn.emailFailed" : "signIn.smsFailed");
  }
}

/** 用验证码登录。码不对抛 SignInError。ip 用来限审核号固定验证码的错误次数，拿不到就只算全局的。 */
export function signInWithCode(env: Env, channel: CodeChannel, rawAddress: string, code: string, currentToken: string | null, ip?: string | null): Promise<SignedIn>;
export function signInWithCode(env: Env, channel: CodeChannel, rawAddress: string, code: string, currentToken: string | null, ip: string | null, ifNew: IfNew): Promise<SignInResult>;
export async function signInWithCode(
  env: Env,
  channel: CodeChannel,
  rawAddress: string,
  code: string,
  currentToken: string | null,
  ip: string | null = null,
  ifNew: IfNew = "create",
): Promise<SignInResult> {
  const address = normalizeAddress(channel, rawAddress);
  const identity = identityFor(channel, address);
  if (isReviewAddress(env, channel, address)) {
    const check = await directory(env).checkFixedSecret("review", code.trim(), env.REVIEW_LOGIN_CODE?.trim(), ip);
    if (check === "too_many") throw new SignInError("signIn.tooManyTries");
    if (check === "wrong") throw new SignInError("signIn.wrongCode");
    // 审核号不问，直接进；不限量：审核员要能把每个功能都试一遍。
    const signedIn = await signInAs(env, identity, channel, currentToken);
    await walletOf(env, signedIn.userId).setExempt(true);
    return signedIn;
  }
  const check = await directory(env).checkCode(identity, code.trim());
  if (check === "wrong") throw new SignInError("signIn.wrongCode");
  if (check === "expired") throw new SignInError("signIn.codeExpired");
  return signInAs(env, identity, channel, currentToken, ifNew);
}

/** 删号（App Store 要求能在 App 里删账号）：解绑所有身份，再清空这个用户在后端的全部数据（见 erase.ts）。 */
export async function deleteAccount(env: Env, userId: string): Promise<void> {
  await directory(env).release(userId);
  await eraseUserData(env, userId);
  // 删掉的号以前发出的 token 一律作废：清空后的新实例上版本号加一，别的设备上留着的旧 token 再连回 401，回登录页。
  await bumpEpoch(env, userId);
  // 钱包清空数据时不动（试用、加量包、订阅跟着账号走），删号才清；没用完的加量包作废。
  await walletOf(env, userId).erase();
}

/** 验证码邮件里中日韩文字用的苹果字体，免得日文、繁体显示成简体的字形。 */
const CJK_FONT: Record<Lang, string> = { "zh-Hans": "'PingFang SC',", "zh-Hant": "'PingFang TC',", ja: "'Hiragino Sans',", ko: "'Apple SD Gothic Neo',", en: "", es: "" };

function codeEmailHtml(code: string, minutes: number, lang: Lang): string {
  return `<!doctype html><html lang="${lang}"><body style="margin:0;padding:0;background:#FBFBFA;">
<div style="max-width:440px;margin:0 auto;padding:48px 28px;font-family:-apple-system,BlinkMacSystemFont,${CJK_FONT[lang]}'Helvetica Neue',sans-serif;color:#141413;">
<p style="margin:0 0 28px;font-family:'New York','Songti SC',Georgia,serif;font-size:22px;">Sofy</p>
<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${labeled(lang, t(lang, "email.codeLead"), "").trimEnd()}</p>
<p style="margin:0 0 24px;font-size:34px;letter-spacing:8px;font-weight:600;">${code}</p>
<p style="margin:0;font-size:13px;line-height:1.7;color:#73726D;">${joinSentences(lang, [t(lang, "email.codeValid", { minutes }), t(lang, "email.codeIgnore")])}</p>
</div></body></html>`;
}

/** 测试号：暗号对了就登进同一个测试用户（第一次用时建一个），不对返回 null，错得太多抛 SignInError。暗号是 wrangler secret TEST_LOGIN_CODE。 */
export async function signInTestAccount(env: Env, code: string, ip: string | null = null): Promise<{ userId: string; token: string } | null> {
  const check = await directory(env).checkFixedSecret("test", code.trim(), env.TEST_LOGIN_CODE?.trim(), ip);
  if (check === "too_many") throw new SignInError("signIn.tooManyTries");
  if (check === "wrong") return null;
  const userId = await testAccountId(env);
  await walletOf(env, userId).setExempt(true);
  return { userId, token: await issueToken(env, userId, "test", await currentEpoch(env, userId)) };
}

/** 开发者那边用测试号：直接拿测试用户的 token（经 /admin 带 ADMIN_TOKEN 调用）。和暗号登录一样不限用量。 */
export async function testAccountToken(env: Env): Promise<{ userId: string; token: string }> {
  const userId = await testAccountId(env);
  await walletOf(env, userId).setExempt(true);
  return { userId, token: await issueToken(env, userId, "test", await currentEpoch(env, userId)) };
}

/**
 * 测试号、审核号的 id（还没建过的不算）。这两个号好几个人共用，管理口照样能看它们的内容（routes/admin.ts），
 * 不管是从哪个包连上来的。
 */
export async function sharedAccountIds(env: Env): Promise<string[]> {
  const accounts = directory(env);
  const ids = await Promise.all([accounts.lookup("test:main"), accounts.lookup(identityFor("email", REVIEW_EMAIL))]);
  return ids.filter((id): id is string => typeof id === "string" && id.length > 0);
}

/** 测试用户的 id，第一次用时建一个。 */
export async function testAccountId(env: Env): Promise<string> {
  return directory(env).claim("test:main", crypto.randomUUID());
}

/** 校验通过（签名、期限都对，版本号也没被作废）返回用户 id，否则返回 null。 */
export async function verifyToken(env: Env, token: string): Promise<string | null> {
  return (await liveClaims(env, token))?.claims.userId ?? null;
}

/**
 * 签名、期限都对，而且版本号不比他现在的小（没被「退出所有设备」、删号作废）的 token。交回它的内容和他现在的版本号。
 * 版本号要问他自己的 SofyAgent 一次（见 token-epoch.ts）。
 */
async function liveClaims(env: Env, token: string): Promise<{ claims: TokenClaims; epoch: number } | null> {
  const claims = await tokenClaims(env, token);
  if (!claims) return null;
  const epoch = await currentEpoch(env, claims.userId);
  return claims.epoch >= epoch ? { claims, epoch } : null;
}

/**
 * 换一张新 token：同一个号、同样的来历，从现在起再管一年。旧的照样能用到它自己过期，
 * 别的设备上的不受影响。token 不对、已经作废返回 null（App 照常用旧的，等它真的 401 了再让他重新登录）。
 */
export async function renewToken(env: Env, token: string): Promise<{ userId: string; token: string } | null> {
  const live = await liveClaims(env, token);
  if (!live) return null;
  return { userId: live.claims.userId, token: await issueToken(env, live.claims.userId, kindOf(live.claims), live.epoch) };
}

/**
 * 扫码登录（见 pairing.ts）：已经登录的手机替一台新电脑要一个 token，登进同一个号，来历照抄手机的
 * （测试号扫出来的还是测试号）。手机的 token 不对、已经作废返回 null。
 */
export async function tokenForPairedDevice(env: Env, claimerToken: string): Promise<{ userId: string; token: string } | null> {
  const live = await liveClaims(env, claimerToken);
  if (!live) return null;
  return { userId: live.claims.userId, token: await issueToken(env, live.claims.userId, kindOf(live.claims), live.epoch) };
}

/**
 * 退出所有设备：他的 token 版本号加一，之前发出的 token、入场券全部作废，连着的设备几秒后断开、重连时回 401。
 * 交回这台设备接着用的新 token（App 要退出这台也一起退，就扔掉它）。token 不对、已经作废返回 null。
 */
export async function signOutEverywhere(env: Env, token: string): Promise<{ userId: string; token: string } | null> {
  const live = await liveClaims(env, token);
  if (!live) return null;
  const epoch = await bumpEpoch(env, live.claims.userId);
  return { userId: live.claims.userId, token: await issueToken(env, live.claims.userId, kindOf(live.claims), epoch) };
}

function kindOf(claims: TokenClaims): TokenKind {
  return TOKEN_KINDS.find((known) => known === claims.kind) ?? "anonymous";
}

const TOKEN_KINDS: readonly TokenKind[] = ["anonymous", "apple", "google", "email", "phone", "test"];

/**
 * 连 WebSocket 的入场券：浏览器、网页做的 App 发起 WebSocket 时加不了 Authorization 头，
 * 先拿 token 换一张，连的时候放在地址里（?ticket=）。一分钟内有效，只能用来连，换不了别的。
 */
const TICKET_AUDIENCE = "sofy-connect";
const TICKET_LIFETIME_SECONDS = 60;

export async function issueTicket(env: Env, userId: string): Promise<{ ticket: string; expiresIn: number }> {
  // 入场券也带着版本号：「退出所有设备」以后，作废前换的入场券也连不上。
  const epoch = await currentEpoch(env, userId);
  const ticket = await new SignJWT(epoch > 0 ? { ep: epoch } : {})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setAudience(TICKET_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${TICKET_LIFETIME_SECONDS}s`)
    .sign(secretKey(env));
  return { ticket, expiresIn: TICKET_LIFETIME_SECONDS };
}

/** 入场券对了（没过期、版本号没被作废）返回用户 id。登录 token 当入场券不认，入场券当登录 token 也不认（aud 不同）。 */
export async function verifyTicket(env: Env, ticket: string): Promise<string | null> {
  let userId: string;
  let epoch: number;
  try {
    const { payload } = await jwtVerify(ticket, secretKey(env), { issuer: ISSUER, audience: TICKET_AUDIENCE });
    if (typeof payload.sub !== "string") return null;
    userId = payload.sub;
    epoch = epochOf(payload.ep);
  } catch (error) {
    if (error instanceof AuthConfigError) throw error;
    return null;
  }
  return epoch >= (await currentEpoch(env, userId)) ? userId : null;
}

interface TokenClaims {
  userId: string;
  kind: unknown;
  /** 发出时他的 token 版本号（见 token-epoch.ts）；以前发的没有，算 0。 */
  epoch: number;
}

function epochOf(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

async function tokenClaims(env: Env, token: string): Promise<TokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(env), { issuer: ISSUER, audience: AUDIENCE });
    return typeof payload.sub === "string" ? { userId: payload.sub, kind: payload.kind, epoch: epochOf(payload.ep) } : null;
  } catch (error) {
    if (error instanceof AuthConfigError) throw error;
    return null;
  }
}
