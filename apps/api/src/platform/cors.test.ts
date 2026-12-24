import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedOrigin, preflight, withCors } from "./cors.ts";

const API = "https://api.example.com/me/wallet";
const LOCAL_API = "http://127.0.0.1:8795/me/wallet";
const from = (origin: string | null, url = API, init: RequestInit = {}) =>
  new Request(url, { ...init, headers: { ...(origin ? { origin } : {}), ...(init.headers as Record<string, string> | undefined) } });

test("只放行网页版、安卓 App、Windows 版的源；别的网站、没带 Origin 的不放行", () => {
  for (const origin of ["https://app.example.com", "https://localhost", "http://tauri.localhost", "https://tauri.localhost"]) {
    assert.equal(allowedOrigin(from(origin)), origin);
  }
  for (const origin of ["https://evil.example", "https://app.example.com.evil.example", "http://localhost:5173", "null"]) {
    assert.equal(allowedOrigin(from(origin)), null);
  }
  assert.equal(allowedOrigin(from(null)), null);
});

test("本机跑的后端放行本机任何端口上的网页开发服务器，线上不放行", () => {
  assert.equal(allowedOrigin(from("http://localhost:5173", LOCAL_API)), "http://localhost:5173");
  assert.equal(allowedOrigin(from("http://127.0.0.1:4173", LOCAL_API)), "http://127.0.0.1:4173");
  assert.equal(allowedOrigin(from("https://evil.example", LOCAL_API)), null);
  assert.equal(allowedOrigin(from("http://localhost:5173")), null);
});

test("预检：放行的源回 204 和允许的方法、头；不放行的回 403；不是预检交给后面", () => {
  const ok = preflight(from("https://app.example.com", API, { method: "OPTIONS", headers: { "access-control-request-method": "POST" } }));
  assert.equal(ok?.status, 204);
  assert.equal(ok?.headers.get("access-control-allow-origin"), "https://app.example.com");
  assert.match(ok?.headers.get("access-control-allow-headers") ?? "", /authorization/);
  assert.match(ok?.headers.get("access-control-allow-headers") ?? "", /x-file-name/);
  assert.equal(ok?.headers.get("access-control-allow-credentials"), null);
  const refused = preflight(from("https://evil.example", API, { method: "OPTIONS", headers: { "access-control-request-method": "POST" } }));
  assert.equal(refused?.status, 403);
  assert.equal(preflight(from("https://app.example.com", API, { method: "OPTIONS" })), null);
  assert.equal(preflight(from("https://app.example.com")), null);
});

test("放行的源：响应原样交回，补上跨域的头；不放行的源一个头也不加", async () => {
  const original = Response.json({ ok: true }, { status: 201, headers: { "content-disposition": "attachment" } });
  const allowed = withCors(from("https://localhost"), original);
  assert.equal(allowed.status, 201);
  assert.deepEqual(await allowed.json(), { ok: true });
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://localhost");
  assert.equal(allowed.headers.get("access-control-expose-headers"), "content-disposition");
  assert.match(allowed.headers.get("vary") ?? "", /origin/);

  const plain = Response.json({ ok: true });
  assert.equal(withCors(from("https://evil.example"), plain), plain);
  assert.equal(withCors(from(null), plain), plain);
});
