import { mediaResponse } from "../domains/shelf/cards/resolve.ts";
import { CARD_WIDTH, RUNTIME_CSS, RUNTIME_JS, SKILL_VERSION } from "../domains/shelf/cards/skill.generated.js";
import { MAX_FILE_BYTES } from "../domains/conversation/files.ts";
import { t } from "../platform/messages.ts";
import { withinHttpLimit } from "../platform/rate-limit.ts";
import { coverResponse } from "../domains/tools/books.ts";
import { voicePackKey, voicePackResponse } from "../platform/voice-pack.ts";
import { failure, json, type RouteContext, sofyOf, withUser } from "./http.ts";

const OBJECT = /^\/objects\/([a-z][a-z-]{1,23})$/;
const MEDIA = /^\/media\/([A-Za-z0-9_-]{8,2048})(?:\.([0-9a-f]{24}))?$/;
const COVER = /^\/covers\/([sp]\d+\.(?:jpg|webp))$/;
const IMAGE = /^\/images\/([0-9a-f-]{36})$/;
const FILE = /^\/files\/([0-9a-f-]{36})$/;

function objectLibrary(env: Env) {
  return env.ObjectLibrary.get(env.ObjectLibrary.idFromName("library"));
}

/** 取东西的地址：卡片运行时、声音包、黏土物件、转发的图，他自己的照片和文件（上传也在这里）。 */
export async function mediaRoutes(context: RouteContext): Promise<Response | null> {
  const { request, url, env, ctx, lang } = context;
  const path = url.pathname;
  const get = request.method === "GET";

  // 浏览器订阅推送时要的 VAPID 公钥（见 webpush.ts）。公钥本来就是公开的；没配就是还没开浏览器推送。
  if (path === "/push/vapid" && get) {
    if (!env.VAPID_PUBLIC_KEY) return failure(lang, "error.webPushOff", 404);
    return json({ publicKey: env.VAPID_PUBLIC_KEY });
  }

  // 卡片容器的运行时：模板库、引擎和样式（卡片 1.6）。App 按版本号缓存，模板库更新了换版本号。公开的。
  if (path === "/cards/runtime" && get) {
    return new Response(JSON.stringify({ version: SKILL_VERSION, js: RUNTIME_JS, css: RUNTIME_CSS, cardWidth: CARD_WIDTH }), {
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300", etag: `"${SKILL_VERSION}"` },
    });
  }

  // 「更自然的声音」的声音包：iPhone 设置里下载，公开的（见 voice-pack.ts）。
  const voiceKey = voicePackKey(path);
  if (voiceKey && (get || request.method === "HEAD")) return voicePackResponse(request, env, ctx, voiceKey);

  // 黏土物件：库里没有的东西，第一次用到时让模型按模板写一件，存起来所有人共用（见 clay-objects.ts）。
  // 要登录：写一件要花一次模型调用，不能让人随便刷。hint 是这件东西的中文说法，帮模型认。
  const objectName = OBJECT.exec(path)?.[1];
  if (objectName && get) {
    return withUser(context, async ({ userId }) => {
      const hint = url.searchParams.get("hint")?.slice(0, 16) || undefined;
      const spec = await objectLibrary(env).object(objectName, userId, hint);
      if (!spec) return json({ error: "这件还写不出来" }, 404);
      return json({ name: objectName, spec });
    });
  }

  // 卡片上的维基图片：国内打不开，转一道；写卡时存进 R2 的图（media/s-…）从桶里取。
  const media = MEDIA.exec(path);
  if (media?.[1] && get) return mediaResponse(media[1], ctx, media[2], env.VOICE);

  // 书的封面、片的海报：豆瓣的图要带 Referer，App 拿不到，这里转一道。公开的图，不用登录。
  const cover = COVER.exec(path)?.[1];
  if (cover && get) return coverResponse(cover, ctx);

  // 他发的照片：只能取自己账号里的。
  const imageId = IMAGE.exec(path)?.[1];
  if (imageId && get) {
    return withUser(context, async ({ userId }) => {
      const base64 = await (await sofyOf(env, userId)).image(imageId);
      if (!base64) return json({ error: "没有这张照片" }, 404);
      return new Response(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)), {
        headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=31536000, immutable" },
      });
    });
  }

  // 他传文件：请求体就是原件，文件名放在 x-file-name 头里（URL 编码）。先传，发消息时再带上返回的 id。
  if (path === "/files" && request.method === "POST") {
    return withUser(context, async ({ userId }) => {
      if (!(await withinHttpLimit(env, "FILE_LIMIT", userId))) return failure(lang, "error.tooFast", 429);
      const tooLarge = () => json({ error: t(lang, "error.fileTooLarge", { max: MAX_FILE_BYTES / 1024 / 1024 }) }, 413);
      if (Number(request.headers.get("content-length") ?? "0") > MAX_FILE_BYTES) return tooLarge();
      let name: string;
      try {
        name = decodeURIComponent(request.headers.get("x-file-name") ?? "");
      } catch (error) {
        if (error instanceof URIError) return failure(lang, "error.fileNameBad", 400);
        throw error;
      }
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength === 0) return failure(lang, "error.fileEmpty", 400);
      if (bytes.byteLength > MAX_FILE_BYTES) return tooLarge();
      return json(await (await sofyOf(env, userId)).saveFile(name, bytes));
    });
  }

  // 文件原件：只能取自己账号里的。
  const fileId = FILE.exec(path)?.[1];
  if (fileId && get) {
    return withUser(context, async ({ userId }) => {
      const file = await (await sofyOf(env, userId)).file(fileId);
      if (!file) return json({ error: "没有这个文件" }, 404);
      return new Response(file.bytes, {
        headers: {
          "content-type": file.mime,
          "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
          "x-content-type-options": "nosniff",
          "cache-control": "private, max-age=31536000, immutable",
        },
      });
    });
  }

  return null;
}
