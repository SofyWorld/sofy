import { getAgentByName } from "agents";
import { publicOrigin } from "../domains/connectors/account-connectors.ts";
import { flagFor } from "../durable/flag-client.ts";
import { parseScreenHandoff } from "../domains/conversation/client-message.ts";
import { parseDishLookupRequest, parseScanRequest } from "../domains/conversation/scan.ts";
import { withinHttpLimit } from "../platform/rate-limit.ts";
import { speak, TtsUnavailableError } from "../platform/tts.ts";
import { failure, isWebSocketUpgrade, json, readFields, readJson, type RouteContext, socketUser, sofyOf, withUser } from "./http.ts";

const WORLD_CONNECT = /^\/worlds\/([0-9a-f-]{36})\/connect$/;
const CONNECTOR_CALLBACK = /^\/connectors\/callback\/([0-9a-f-]{8,64})$/i;

/** 直接交给他的 Sofy（或他在的世界）的：连 WebSocket、账号插件回调、拍照识别、念字。 */
export async function sofyRoutes(context: RouteContext): Promise<Response | null> {
  const { request, url, env, lang } = context;
  const path = url.pathname;
  const method = request.method;

  // App 用 Authorization 头带 token 发起 WebSocket，浏览器带入场券。实例名取 token 里的用户 id，
  // 客户端没法指定连到谁的 Sofy。
  if (path === "/connect") {
    if (!isWebSocketUpgrade(request)) return json({ error: "需要 WebSocket 连接" }, 426);
    const userId = await socketUser(context);
    if (!userId) return failure(lang, "error.signedOut", 401);
    return (await sofyOf(env, userId)).fetch(request);
  }

  // 进一个世界：另开一条 WebSocket 连到这个世界的实例，只有世界的成员能连。
  const worldId = WORLD_CONNECT.exec(path)?.[1];
  if (worldId) {
    if (!isWebSocketUpgrade(request)) return json({ error: "需要 WebSocket 连接" }, 426);
    const userId = await socketUser(context);
    if (!userId) return failure(lang, "error.signedOut", 401);
    const world = await getAgentByName(env.WorldAgent, worldId);
    if (!(await world.isMember(userId))) return json({ error: "你不在这个世界里" }, 403);
    return world.fetch(request);
  }

  // 账号插件的登录回调（account-connectors.ts）：对方登录完跳回这里，路径里是他的 id，转给他自己的 SofyAgent，
  // Agents SDK 按 state 认出是哪一个、换好令牌。SDK 按登记时的回调地址认（协议、域名、路径都要一样）：
  // 按对外地址重拼一次，本地调试时 wrangler 改写过的域名也对得上。
  const callbackUser = CONNECTOR_CALLBACK.exec(path)?.[1];
  if (callbackUser && method === "GET") {
    return (await sofyOf(env, callbackUser)).fetch(new Request(`${publicOrigin(env)}${path}${url.search}`, request));
  }

  // 拍照识别：手机本机识出的文字行，译文一行一行推回来（NDJSON），最后一条是完整结果。不进对话流。
  if (path === "/scan/stream" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      if (!(await withinHttpLimit(env, "SCAN_LIMIT", userId))) return failure(lang, "error.tooFast", 429);
      const scanRequest = parseScanRequest(await readJson(request));
      if (!scanRequest) return failure(lang, "error.badMessage", 400);
      const stream = await (await sofyOf(env, userId)).scanStream(scanRequest);
      return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
    });
  }

  // 操作按钮上的「交给 Sofy」：快捷指令在别的 App 里截了屏直接传上来，App 不用打开。Sofy 回的话推到手机上。
  if (path === "/handoff/screen" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      const image = parseScreenHandoff(await readJson(request));
      if (!image) return failure(lang, "error.badMessage", 400);
      return json(await (await sofyOf(env, userId)).handoffScreen(image));
    });
  }

  // 他点了照片上的一道菜：这时才认这道菜（价格、说明、提醒）。
  if (path === "/scan/dish" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      if (!(await withinHttpLimit(env, "SCAN_LIMIT", userId))) return failure(lang, "error.tooFast", 429);
      const lookup = parseDishLookupRequest(await readJson(request));
      if (!lookup) return failure(lang, "error.badMessage", 400);
      const info = await (await sofyOf(env, userId)).lookupDish(lookup);
      return info ? json(info) : failure(lang, "error.dishNotFound", 502);
    });
  }

  // Sofy 的声音：念一段字，返回 mp3 流。要登录。默认关着（运行时开关 cloud_voice，默认看 CLOUD_VOICE，见 flags.ts）：没开时不念、不花钱。
  if (path === "/tts" && method === "POST") {
    return withUser(context, async ({ userId }) => {
      if (!(await flagFor(env, "cloud_voice", userId))) return failure(lang, "error.voiceOff", 503);
      if (!(await withinHttpLimit(env, "TTS_LIMIT", userId))) return failure(lang, "error.tooFast", 429);
      const text = (await readFields<"text">(request)).text;
      if (typeof text !== "string" || !text.trim()) return json({ error: "缺少 text" }, 400);
      try {
        return await speak(env, text, request.cf?.country as string | undefined);
      } catch (error) {
        if (error instanceof TtsUnavailableError) return failure(lang, "error.voiceOff", 503);
        throw error;
      }
    });
  }

  return null;
}
