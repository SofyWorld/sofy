/**
 * 「更自然的声音」的声音包下载：iPhone 设置里点下载，一个个文件从 /voice/<包名>/<文件> 取（App 里的 LocalNeuralVoice.swift）。
 * 文件放在 R2 的 sofy-voice 桶里，由 apps/apple/scripts/voice-pack.py 打包、wrangler r2 object put 传上去。
 * 和聊天走同一个域名：能和 Sofy 聊天的地方就下得动（国内不用另找 CDN）。
 * 包名带版本、内容不会变，所以边缘缓存一年，大部分下载不碰 R2（R2 按读取次数计费）。公开的，不用登录：模型本来就是开源的。
 */

const PATH = /^\/voice\/([a-z0-9-]{1,64})\/([A-Za-z0-9._-]{1,64})$/;

/** 这个地址是不是声音包里的文件；是就给出 R2 里的 key。 */
export function voicePackKey(pathname: string): string | null {
  const match = PATH.exec(pathname);
  if (!match?.[1] || !match[2] || match[2].startsWith(".")) return null;
  return `${match[1]}/${match[2]}`;
}

export async function voicePackResponse(request: Request, env: Env, ctx: ExecutionContext, key: string): Promise<Response> {
  const cache = caches.default;
  const cacheKey = new Request(new URL(request.url).toString(), { method: "GET" });
  const cached = await cache.match(cacheKey);
  if (cached) return request.method === "HEAD" ? new Response(null, cached) : cached;

  const object = await env.VOICE.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("content-type", "application/octet-stream");
  headers.set("content-length", String(object.size));
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  const response = new Response(object.body, { headers });
  ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return request.method === "HEAD" ? new Response(null, response) : response;
}
