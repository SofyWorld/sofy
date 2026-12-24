/** 苹果、谷歌网页登录里不碰浏览器的部分：拼授权地址、读回来的结果、认安卓和 Windows 版打开的地址。流程见 oauth.ts。 */
export type Provider = "apple" | "google";

export interface Pending {
  provider: Provider;
  state: string;
  nonce: string;
  /** 替安卓、Windows 版登录时那台设备的码。 */
  handoff: string | null;
  /** 在小窗里登：回来的那个页面不自己登录，把结果交回开窗的页面（见 oauth.ts）。 */
  popup: boolean;
}

/** 地址是 /signin/<apple|google>（安卓、Windows 版打开的）时交回要登哪家和那台设备的码。 */
export function handoffIn(location: Pick<Location, "pathname" | "search">): { provider: Provider; handoff: string } | null {
  const match = /^\/signin\/(apple|google)\/?$/.exec(location.pathname);
  const handoff = new URLSearchParams(location.search).get("handoff");
  if (!match || !handoff) return null;
  const code = handoff.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  return code ? { provider: match[1] as Provider, handoff: code } : null;
}

export function authorizeURL(provider: Provider, clientId: string, redirectURI: string, pending: Pick<Pending, "state" | "nonce">): string {
  if (provider === "apple") {
    // 不要名字和邮箱（scope 空着），苹果才肯把结果放在 # 后面带回来，不用后端接 form_post。
    const query = new URLSearchParams({ client_id: clientId, redirect_uri: redirectURI, response_type: "code id_token", response_mode: "fragment", state: pending.state, nonce: pending.nonce });
    return `https://appleid.apple.com/auth/authorize?${query}`;
  }
  const query = new URLSearchParams({ client_id: clientId, redirect_uri: redirectURI, response_type: "id_token", scope: "openid", state: pending.state, nonce: pending.nonce, prompt: "select_account" });
  return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
}

/** 从授权页回来的结果。cancelled：他在授权页点了取消；failed：state 对不上、没带令牌、过期了。 */
export type OAuthReturn =
  | { kind: "token"; provider: Provider; idToken: string; nonce: string; handoff: string | null }
  | { kind: "cancelled"; provider: Provider; handoff: string | null }
  | { kind: "failed"; provider: Provider | null; handoff: string | null };

export function parseOAuthReturn(params: URLSearchParams, pending: Pending | null): OAuthReturn {
  if (!pending || params.get("state") !== pending.state) return { kind: "failed", provider: pending?.provider ?? null, handoff: pending?.handoff ?? null };
  const { provider, handoff } = pending;
  const error = params.get("error");
  // 谷歌说 access_denied，苹果说 user_cancelled_authorize。
  if (error === "access_denied" || error === "user_cancelled_authorize") return { kind: "cancelled", provider, handoff };
  const idToken = params.get("id_token");
  if (error || !idToken) return { kind: "failed", provider, handoff };
  return { kind: "token", provider, idToken, nonce: pending.nonce, handoff };
}

export function isPending(value: unknown): value is Pending {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    (record.provider === "apple" || record.provider === "google") &&
    typeof record.state === "string" &&
    typeof record.nonce === "string" &&
    (record.handoff === null || typeof record.handoff === "string") &&
    typeof record.popup === "boolean"
  );
}

