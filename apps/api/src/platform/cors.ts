/**
 * 跨域：网页版、安卓 App（Capacitor）、Windows 版（Tauri）里的页面都不在 api.example.com 这个源上，
 * 浏览器要先问一句（OPTIONS 预检）、回的每个响应也要带上允许的头，页面才读得到。
 * 登录靠 Authorization 头里的 token，不用 cookie，所以不带 Allow-Credentials：别的网站拿不到他的 token，跨域也读不到他的东西。
 * 只放行我们自己的几个源；本机跑的后端（wrangler dev）再放行本机的网页开发服务器。
 */
export const APP_ORIGINS: ReadonlySet<string> = new Set([
  // 网页版
  "https://app.example.com",
  // 安卓 App：Capacitor 默认用 https://localhost 装载页面
  "https://localhost",
  // Windows 版：Tauri 2 在 Windows 上默认是 http://tauri.localhost，改成 https 时是后一个
  "http://tauri.localhost",
  "https://tauri.localhost",
]);

const ALLOWED_HEADERS = "authorization, content-type, x-file-name";
const ALLOWED_METHODS = "GET, POST, PUT, DELETE, OPTIONS";
/** 下载文件时网页要从这里读文件名。 */
const EXPOSED_HEADERS = "content-disposition";

function isLocalHost(hostname: string): boolean {
  return hostname === "127.0.0.1" || hostname === "localhost";
}

/** 这个请求的 Origin 放不放行；放行就原样返回，不放行返回 null。 */
export function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  if (APP_ORIGINS.has(origin)) return origin;
  // 本机开发：后端自己跑在本机时，本机任何端口上的网页开发服务器都放行。线上的 api.example.com 不会走到这里。
  if (isLocalHost(new URL(request.url).hostname)) {
    try {
      const { protocol, hostname } = new URL(origin);
      if ((protocol === "http:" || protocol === "https:") && isLocalHost(hostname)) return origin;
    } catch {
      return null;
    }
  }
  return null;
}

/** 浏览器的预检。不是预检返回 null，交给后面照常处理。 */
export function preflight(request: Request): Response | null {
  if (request.method !== "OPTIONS" || !request.headers.has("access-control-request-method")) return null;
  const origin = allowedOrigin(request);
  if (!origin) return new Response(null, { status: 403 });
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": ALLOWED_METHODS,
      "access-control-allow-headers": ALLOWED_HEADERS,
      "access-control-max-age": "86400",
      vary: "origin",
    },
  });
}

/** 给放行的源回的响应补上跨域的头。WebSocket 的握手（101）不管跨域，原样返回。 */
export function withCors(request: Request, response: Response): Response {
  const origin = allowedOrigin(request);
  if (!origin || response.status === 101 || response.webSocket) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-expose-headers", EXPOSED_HEADERS);
  headers.append("vary", "origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
