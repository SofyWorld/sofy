import type { Lang } from "@sofy/i18n/lang";
import { EraseTimeoutError } from "../durable/erase.ts";
import {
  confirmNewAccount,
  deleteAccount,
  type IfNew,
  issueAnonymousToken,
  issueTicket,
  renewToken,
  sendSignInCode,
  signOutEverywhere,
  SignInError,
  signInTestAccount,
  signInWithApple,
  signInWithCode,
  signInWithGoogle,
  tokenForPairedDevice,
  verifyToken,
} from "../durable/auth.ts";
import { flagFor } from "../durable/flag-client.ts";
import { t } from "../platform/messages.ts";
import { accounts, bearerToken, claimFailed, deviceLabel, failure, json, readFields, type RouteContext, withUser } from "./http.ts";

/** 登录时没见过这个身份怎么办：网页版、安卓、电脑版带 "ask" 先问他，没带（iPhone）照旧直接开号。 */
function ifNewOf(body: { ifNew?: unknown }): IfNew {
  return body.ifNew === "ask" ? "ask" : "create";
}

/** 网页登录苹果、谷歌时带的 nonce（见 auth.ts 的 verifiedSubject）；App 不带。 */
function nonceOf(body: { nonce?: unknown }): string | null {
  return typeof body.nonce === "string" && body.nonce ? body.nonce.slice(0, 128) : null;
}

/** 登录不成（SignInError）回给他看的那句和 status，别的错往上抛。 */
async function signInFailures(lang: Lang, status: number, attempt: () => Promise<Response>): Promise<Response> {
  try {
    return await attempt();
  } catch (error) {
    if (error instanceof SignInError) return json({ error: error.forPerson(lang) }, status);
    throw error;
  }
}

/** 登录、删号、扫码登录电脑：/auth/ 下的地址。 */
export async function authRoutes(context: RouteContext): Promise<Response | null> {
  const { request, url, env, lang } = context;
  const path = url.pathname;
  if (!path.startsWith("/auth/")) return null;
  const post = request.method === "POST";
  const ip = request.headers.get("cf-connecting-ip");

  if (path === "/auth/anonymous" && post) {
    if (!(await accounts(env).allowAnonymous(ip))) return failure(lang, "error.tooManyAccounts", 429);
    return json(await issueAnonymousToken(env));
  }

  // 苹果账号登录：带上苹果给的 identity token 和这台设备现在的 token（Authorization 头，可以没有）。
  // 网页版、安卓、电脑版再带 ifNew: "ask"：没见过的身份先不开号，回 { new: true, pending }（见 auth.ts 的 IfNew）。
  if (path === "/auth/apple" && post) {
    const body = await readFields<"identityToken" | "ifNew" | "nonce">(request);
    const identityToken = body.identityToken;
    if (typeof identityToken !== "string") return json({ error: "缺少 identityToken" }, 400);
    return signInFailures(lang, 401, async () => json(await signInWithApple(env, identityToken, bearerToken(request), ifNewOf(body), nonceOf(body))));
  }

  // 谷歌账号登录：带上谷歌给的 id token，其余和苹果登录一样。网页登录的两种都再带上发起登录时生成的 nonce。
  if (path === "/auth/google" && post) {
    const body = await readFields<"idToken" | "ifNew" | "nonce">(request);
    const idToken = body.idToken;
    if (typeof idToken !== "string") return json({ error: "缺少 idToken" }, 400);
    return signInFailures(lang, 401, async () => json(await signInWithGoogle(env, idToken, bearerToken(request), ifNewOf(body), nonceOf(body))));
  }

  // 邮箱、手机号登录第一步：发验证码。channel 是 email 或 phone，address 是邮箱或手机号。
  if (path === "/auth/code" && post) {
    const body = await readFields<"channel" | "address">(request);
    const channel = body.channel;
    const address = body.address;
    if ((channel !== "email" && channel !== "phone") || typeof address !== "string") return json({ error: "缺少 channel 或 address" }, 400);
    return signInFailures(lang, 400, async () => {
      await sendSignInCode(env, channel, address, ip, lang);
      return json({ ok: true });
    });
  }

  // 第二步：带验证码登录。和苹果登录一样，Authorization 头带上这台设备现在的 token（可以没有），第一次来就接上这个号；ifNew 也一样。
  if (path === "/auth/verify" && post) {
    const body = await readFields<"channel" | "address" | "code" | "ifNew">(request);
    const channel = body.channel;
    const address = body.address;
    const code = body.code;
    if ((channel !== "email" && channel !== "phone") || typeof address !== "string" || typeof code !== "string") {
      return json({ error: "缺少 channel、address 或 code" }, 400);
    }
    return signInFailures(lang, 401, async () => json(await signInWithCode(env, channel, address, code, bearerToken(request), ip, ifNewOf(body))));
  }

  // 上面回了 { new: true, pending }，他选了用这个账号重新开始：开号，回登录结果。pending 过期回 401，客户端让他重新登录。
  if (path === "/auth/confirm" && post) {
    // 网页版、安卓、Windows 版上线前只给已经在用 Sofy 的人：没见过的身份不在这里开号，
    // 运行时开关 new_client_signups 开着才开（默认看 NEW_CLIENT_SIGNUPS，见 flags.ts）。
    if (!(await flagFor(env, "new_client_signups"))) return failure(lang, "error.newClientsClosed", 403);
    const pending = (await readFields<"pending">(request)).pending;
    if (typeof pending !== "string") return json({ error: "缺少 pending" }, 400);
    return signInFailures(lang, 401, async () => json(await confirmNewAccount(env, pending)));
  }

  // 删号：解绑所有登录方式，清空 Sofy 记得的一切。App 里"删除账号"调这个。
  if (path === "/auth/delete" && post) {
    return withUser(context, async ({ userId }) => {
      try {
        await deleteAccount(env, userId);
      } catch (error) {
        if (error instanceof EraseTimeoutError) return failure(lang, "error.deleteBusy", 503);
        throw error;
      }
      return json({ ok: true });
    });
  }

  // 测试号：带暗号登录，他和开发者用同一个号复现问题。
  if (path === "/auth/test" && post) {
    const code = (await readFields<"code">(request)).code;
    return signInFailures(lang, 429, async () => {
      const signedIn = typeof code === "string" ? await signInTestAccount(env, code, ip) : null;
      return signedIn ? json(signedIn) : failure(lang, "error.testCodeWrong", 401);
    });
  }

  // 发出满一周的 token 换一张新的（滑动续期，见 auth.ts 的 renewToken）。token 不对回 401，App 照常让他重新登录。
  if (path === "/auth/renew" && post) {
    const token = bearerToken(request);
    const renewed = token ? await renewToken(env, token) : null;
    return renewed ? json(renewed) : failure(lang, "error.signedOut", 401);
  }

  // 退出所有设备（见 token-epoch.ts）：之前发出的 token 全部作废，连着的设备几秒后断开。
  // 回这台设备接着用的新 token（{ userId, token }），App 要连这台一起退就扔掉它。token 不对、已经作废回 401。
  if (path === "/auth/logout-all" && post) {
    const token = bearerToken(request);
    const fresh = token ? await signOutEverywhere(env, token) : null;
    return fresh ? json(fresh) : failure(lang, "error.signedOut", 401);
  }

  // 浏览器连 WebSocket 前拿 token 换一张入场券（一分钟内有效），连的时候放在地址里。
  if (path === "/auth/ticket" && post) {
    return withUser(context, async ({ userId }) => json(await issueTicket(env, userId)));
  }

  // 扫码登录电脑（见 pairing.ts）。网页版、Windows 版开始并轮询，不登录；轮询用 Authorization 头带 secret。
  if (path === "/auth/pair/start" && post) {
    const device = deviceLabel((await readFields<"device">(request)).device, t(lang, "device.computer"));
    const started = await accounts(env).startPair(device, ip, "login");
    if (!started.ok) return failure(lang, "error.pairTooOften", 429);
    return json({ code: started.code, secret: started.secret, expiresAt: started.expiresAt, pollIntervalSeconds: 2 });
  }
  if (path === "/auth/pair/poll" && request.method === "GET") {
    const secret = bearerToken(request);
    if (!secret) return json({ error: "缺少配对 secret" }, 401);
    const polled = await accounts(env).pollPair(secret, "login");
    if (polled.status === "expired") return json(polled, 404);
    if (polled.status === "pending") return json(polled);
    const userId = await verifyToken(env, polled.token);
    return userId ? json({ status: "bound", token: polled.token, userId }) : json({ status: "expired" }, 404);
  }
  // 他在已经登录的手机上扫了电脑上的码（或者输了码）：替电脑要一个同一个号的 token，挂到码上等电脑来取。
  if (path === "/auth/pair/claim" && post) {
    return withUser(context, async ({ userId, token }) => {
      const code = (await readFields<"code">(request)).code;
      if (typeof code !== "string") return json({ error: "缺少 code" }, 400);
      const directory = accounts(env);
      const claimed = await directory.claimPair(code, userId, "login");
      if (!claimed.ok) return claimFailed(lang, claimed.reason, "error.loginCodeWrong");
      const paired = await tokenForPairedDevice(env, token);
      if (!paired || !(await directory.bindPair(claimed.id, userId, paired.token, "login"))) return failure(lang, "error.loginCodeExpired", 410);
      return json({ device: claimed.device });
    });
  }

  return null;
}
