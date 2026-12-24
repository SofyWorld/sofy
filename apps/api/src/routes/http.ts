import { getAgentByName } from "agents";
import type { Lang } from "@sofy/i18n/lang";
import { verifyTicket, verifyToken } from "../durable/auth.ts";
import { type MessageId, t } from "../platform/messages.ts";
import type { PairClaim } from "../domains/accounts/pairing.ts";
import { secretMatches } from "../platform/secrets.ts";

/**
 * 各个路由模块共用的东西（index.ts 按地址前缀分给 routes/ 下的模块，写法和 channels/routes.ts 一样：
 * 是自己的地址就回 Response，不是就回 null 交给下一个）。
 */
export type RouteContext = {
  request: Request;
  url: URL;
  env: Env;
  ctx: ExecutionContext;
  /** 给人看的报错用他界面的语言（请求头里的 Accept-Language）；只给开发者、手表看的照旧写中文。 */
  lang: Lang;
};

/** 账号 id 的样子（UUID）。管理口的 ?user=、提醒账号都按这个认。 */
export const ACCOUNT_ID = /^[0-9a-f-]{36}$/;

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

/** 不存在的地址，和管理口没带对口令时回的一样。 */
export function notFound(): Response {
  return json({ error: "没有这个地址" }, 404);
}

export function failure(lang: Lang, message: MessageId, status: number): Response {
  return json({ error: t(lang, message) }, status);
}

export function bearerToken(request: Request): string | null {
  return request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || null;
}

/** 请求体的 JSON；不是 JSON 时是 null，交给各自的 parseXxx 去认。 */
export async function readJson(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}

/** 请求体里的几个字段，类型都没核对过，用的地方自己看。请求体不是 JSON 或是 null 时，字段都是 undefined。 */
export async function readFields<Key extends string>(request: Request): Promise<Partial<Record<Key, unknown>>> {
  return ((await readJson(request)) ?? {}) as Partial<Record<Key, unknown>>;
}

/** 地址参数里的整数；没给或不是数字时是 undefined，不把 NaN 传进 SQL。 */
export function intParam(url: URL, name: string): number | undefined {
  const value = Number.parseInt(url.searchParams.get(name) ?? "", 10);
  return Number.isFinite(value) ? value : undefined;
}

export type SignedIn = { userId: string; token: string };

/** Authorization 头里的登录 token 校验过了，才交给 handler；没登录回 401。 */
export async function withUser<Handled>({ request, env, lang }: RouteContext, handler: (user: SignedIn) => Promise<Handled>): Promise<Handled | Response> {
  const token = bearerToken(request);
  const userId = token ? await verifyToken(env, token) : null;
  if (!token || !userId) return failure(lang, "error.signedOut", 401);
  return handler({ userId, token });
}

/** 连 WebSocket 的人：App 用 Authorization 头带 token；浏览器加不了头，地址里带入场券（?ticket=，见 auth.ts）。 */
export async function socketUser({ request, url, env }: RouteContext): Promise<string | null> {
  const token = bearerToken(request);
  if (token) return verifyToken(env, token);
  const ticket = url.searchParams.get("ticket");
  return ticket ? verifyTicket(env, ticket) : null;
}

export function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get("upgrade")?.toLowerCase() === "websocket";
}

/** /admin 下的地址要带 x-admin-token。没配 ADMIN_TOKEN 时一律当没有这个地址。 */
export function isAdmin(request: Request, env: Env): Promise<boolean> {
  return secretMatches(request.headers.get("x-admin-token"), env.ADMIN_TOKEN);
}

export function accounts(env: Env) {
  return env.Accounts.get(env.Accounts.idFromName("directory"));
}

export function sofyOf(env: Env, userId: string) {
  return getAgentByName(env.SofyAgent, userId);
}

/** 配对时给设备起的名字：他填了就用（最多 40 个字），没填用 fallback。 */
export function deviceLabel(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 40) : fallback;
}

/** 输配对码没对上：试太多次回 429，码不对回 404。wrong 是码不对时那句。 */
export function claimFailed(lang: Lang, reason: Extract<PairClaim, { ok: false }>["reason"], wrong: MessageId): Response {
  return reason === "too_many" ? failure(lang, "error.codeTooManyTries", 429) : failure(lang, wrong, 404);
}
