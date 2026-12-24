/**
 * 连哪台后端。构建时用 VITE_API_BASE 指定，不指定就连本机的后端；没有后端时连 scripts/mock-server.ts（VITE_API_BASE=http://127.0.0.1:8796）。
 * 以后私有模式里他的 Sofy 可以在自己的服务器上，换这里就行。
 */
export const API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined) || "http://127.0.0.1:8795";

/** 后端给的相对地址（/covers/…、/media/…）补成完整的；已经是完整地址、data:、blob: 的原样返回。 */
export function apiURL(path: string): string {
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  return `${API_BASE.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

/**
 * 扫码登录的二维码里写的地址：手机相机扫到后，装了 Sofy 的 iPhone 直接在 App 里打开（public/.well-known 里的 applinks），
 * 没装的打开网页版的说明页。不管网页版现在从哪个地址打开（本地开发、预览），码里都是正式的这一个。
 */
export const PAIR_LINK = "https://app.example.com/pair/";

/** 隐私政策、使用条款（和 iPhone 的 LegalLinks 同一组网页）。 */
export const LEGAL = { privacy: "https://example.com/privacy", terms: "https://example.com/terms" } as const;

/** 这一版网页的构建号（yyyyMMddHHmm，和 iPhone 的构建号一个写法），连上时报给后端，排查用。本地开发是 dev。 */
export const APP_BUILD: string = (import.meta.env.VITE_BUILD as string | undefined) || "dev";

/**
 * 网页版、安卓、Windows 的苹果、谷歌登录用的客户端：苹果是开发者账号里给 app.example.com 建的 Services ID，
 * 谷歌是 Google Cloud 里给网页建的 OAuth 客户端 ID，两个都不是机密，后端 APPLE_SERVICES_ID、GOOGLE_WEB_CLIENT_ID 配的是同一个。
 * 没建好的是 null，登录页上就不摆那个按钮（「没配好的登录方式不显示」）。本地试可以用 VITE_APPLE_SERVICES_ID、VITE_GOOGLE_WEB_CLIENT_ID 盖掉。
 */
export const OAUTH_CLIENTS: { apple: string | null; google: string | null } = {
  apple: (import.meta.env.VITE_APPLE_SERVICES_ID as string | undefined) || null,
  google: (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined) || null,
};

/** 网页版的正式地址：安卓、Windows 版的苹果、谷歌登录在系统浏览器里打开这里走完（见 onboarding/oauth.ts）。 */
export const WEB_ORIGIN = "https://app.example.com";
