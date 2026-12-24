import { type Asset, mediaSigned, pageImage, SOFY_UA } from "./resolve-core.ts";
import { Lookup } from "./lookup.ts";
import { type WikiPage, wikiAsset } from "./wiki.ts";
import { bestVariant, ratioOf } from "./quality.ts";
import { type MediaBucket, storedResponse } from "./template/store.ts";

/** 视频封面、App 截图、标志、网站图标，和 /media/ 转图（从 resolve.ts 拆出来）。 */

/**
 * 一段视频的封面：YouTube 按视频号取官方封面（国内打不开，走 /media/ 转），别的网站用那一页的配图。
 * YouTube 先要 1280 的高清封面（以前用的 480×360 那张上下带黑边，放大了糊），这段没有高清的才用 480 的。
 */
export async function videoThumb(look: Lookup): Promise<Asset | undefined> {
  const id = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(look.q)?.[1];
  if (id) {
    const poster = await youtubePoster(look, id);
    return look.found("YouTube", id, { kind: "photo", src: mediaPath(poster.url), ratio: poster.ratio, from: "YouTube" });
  }
  return pageImage(look);
}

/** YouTube 的封面：有 1280×720 的就用它，没有（老视频、小频道）用 480×360 的。 */
export async function youtubePoster(look: Lookup, id: string): Promise<{ url: string; ratio: number }> {
  const best = await bestVariant(look, "YouTube 封面", `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, { minShort: 360 });
  return best?.size ? { url: best.url, ratio: ratioOf(best.size) } : { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, ratio: 1.333 };
}

/** App 的界面截图：苹果目录里这个 App 的第一张截图（竖的手机截图）。名字对得上才用。 */
export async function appScreenshot(look: Lookup): Promise<Asset | undefined> {
  type Hit = { trackName?: string; sellerName?: string; screenshotUrls?: string[] };
  const countries = { han: ["cn", "us"], kana: ["jp", "us"], hangul: ["kr", "us"], latin: ["us", "cn"] }[look.script];
  // 手机 App 先找；电脑上用的软件（只上了 Mac App Store 的）再找一遍 Mac 的目录。
  const tries = [...countries.map((country) => ({ country, entity: "software" })), { country: countries[0]!, entity: "macSoftware" }];
  for (const { country, entity } of tries) {
    const source = `苹果目录${country}区${entity === "macSoftware" ? "Mac" : ""}`;
    const data = await look.json<{ results?: Hit[] }>(source, `https://itunes.apple.com/search?term=${encodeURIComponent(look.q)}&entity=${entity}&limit=10&country=${country}`);
    if (!data) continue;
    const hit = look.best(source, (data.results ?? []).filter((item) => item.screenshotUrls?.length).map((item) => ({ item, titles: [item.trackName], by: item.sellerName })));
    const shot = hit?.screenshotUrls?.[0];
    // 手机截图是竖的，Mac 的是横的。
    const mac = entity === "macSoftware";
    if (hit && shot) return look.found(source, hit.trackName ?? look.q, { kind: "photo", src: shot.replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, mac ? "/1280x800bb.jpg" : "/600x1300bb.jpg"), ratio: mac ? 1.6 : 0.46, from: "Apple 目录" });
  }
  return undefined;
}

/** 队伍、机构的标志：维基数据的标志图（P154），再是官网图标，再是像标志的主图。 */
export async function orgLogo(look: Lookup, source: string, page: WikiPage): Promise<Asset | undefined> {
  const logo = (await wikidataLogo(look, page.pageprops?.wikibase_item)) ?? (await pageLogo(look, source.replace("维基百科", ""), page.title));
  if (logo) return look.found(logo.from, page.title, { kind: "logo", src: mediaPath(logo.url), ratio: logo.ratio, from: logo.from });
  for (const host of await officialSites(look, page.pageprops?.wikibase_item)) {
    const icon = await siteIcon(look, host, 96);
    if (icon) return icon;
  }
  if (page.thumbnail && /logo|icon|symbol|emblem|crest|ロゴ|로고|标志|標誌|徽|图标|圖標|\.svg$/i.test(page.pageimage ?? "")) return wikiAsset(look, source, page, "logo");
  look.note(source, `${page.title}：没有登记标志，页面里也没有标志图`);
  return undefined;
}

/** 条目页面里文件名像标志的那张图（大多数公司、球队的信息框里都有 X_logo.svg），在那一种语言的维基上取 400 宽的缩略图。 */
async function pageLogo(look: Lookup, lang: string, title: string): Promise<{ url: string; ratio: number; from: string } | undefined> {
  if (!/^[a-z]{2,3}$/.test(lang)) return undefined;
  const source = `维基百科${lang}`;
  type Files = { query?: { pages?: Record<string, { images?: { title: string }[] }> } };
  const files = await look.json<Files>(source, `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&prop=images&imlimit=50&titles=${encodeURIComponent(title)}`);
  const names = Object.values(files?.query?.pages ?? {}).flatMap((entry) => entry.images ?? []).map((image) => image.title);
  const file = names.find((name) => /logo|emblem|crest|wordmark|標誌|标志|徽|ロゴ|로고/i.test(name) && /\.(svg|png)$/i.test(name) && !/commons-logo|wiki.*logo|edit-clear|question_book|flag_of/i.test(name));
  if (!file) return undefined;
  const thumb = await thumbnail(look, `https://${lang}.wikipedia.org/w/api.php`, file, source);
  return thumb && { ...thumb, from: "维基百科" };
}

/** 维基数据登记的标志图（P154）在维基共享资源上的缩略图（SVG 也给 PNG），宽 400。 */
async function wikidataLogo(look: Lookup, id: string | undefined): Promise<{ url: string; ratio: number; from: string } | undefined> {
  if (!id || !/^Q\d+$/.test(id)) return undefined;
  type Claim = { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } };
  const data = await look.json<{ claims?: { P154?: Claim[] } }>("维基数据", `https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&entity=${id}&property=P154`);
  const file = (data?.claims?.P154 ?? []).filter((claim) => claim.rank !== "deprecated").sort((a, b) => Number(b.rank === "preferred") - Number(a.rank === "preferred"))[0]?.mainsnak?.datavalue?.value;
  if (typeof file !== "string") {
    if (data) look.note("维基数据", `${id} 没登记标志`);
    return undefined;
  }
  const thumb = await thumbnail(look, "https://commons.wikimedia.org/w/api.php", `File:${file}`, "维基共享资源");
  return thumb && { ...thumb, from: "维基共享资源" };
}

/** 一个文件 400 宽的缩略图（SVG 也给 PNG）。 */
export async function thumbnail(look: Lookup, api: string, file: string, source: string): Promise<{ url: string; ratio: number } | undefined> {
  type Info = { query?: { pages?: Record<string, { imageinfo?: { thumburl?: string; thumbwidth?: number; thumbheight?: number }[] }> } };
  const info = await look.json<Info>(source, `${api}?action=query&format=json&prop=imageinfo&iiprop=url&iiurlwidth=400&titles=${encodeURIComponent(file)}`);
  const image = Object.values(info?.query?.pages ?? {})[0]?.imageinfo?.[0];
  if (!image?.thumburl || !image.thumbwidth || !image.thumbheight) return undefined;
  // 地址后面跟着的 ?utm_source=… 只是维基记来源用的，去掉，转发的路径短一些。
  return { url: image.thumburl.replace(/\?.*$/, ""), ratio: Math.round((image.thumbwidth / image.thumbheight) * 1000) / 1000 };
}

/** 维基数据里登记的官网（P856）的域名，标了首选的在前，最多两个。 */
export async function officialSites(look: Lookup, id: string | undefined): Promise<string[]> {
  if (!id || !/^Q\d+$/.test(id)) return [];
  type Claim = { rank?: string; mainsnak?: { datavalue?: { value?: unknown } } };
  const data = await look.json<{ claims?: { P856?: Claim[] } }>("维基数据", `https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&entity=${id}&property=P856`);
  const claims = (data?.claims?.P856 ?? []).filter((claim) => claim.rank !== "deprecated").sort((a, b) => Number(b.rank === "preferred") - Number(a.rank === "preferred"));
  const hosts = claims.flatMap((claim) => {
    const value = claim.mainsnak?.datavalue?.value;
    try {
      return typeof value === "string" ? [new URL(value).hostname] : [];
    } catch {
      return [];
    }
  });
  if (data && !hosts.length) look.note("维基数据", `${id} 没登记官网`);
  return [...new Set(hosts)].slice(0, 2);
}

/** 网站的图标：谷歌的网站图标服务按域名给最大的那张，找不到回 404。小于 120px 的（收藏夹里 16、32px 的那种）放大了糊，不要。 */
export async function siteIcon(look: Lookup, host: string, minWidth = 120): Promise<Asset | undefined> {
  const url = googleIconUrl(host);
  const response = await look.get("网站图标", url);
  if (!response) return undefined;
  const width = pngWidth(new Uint8Array(await response.arrayBuffer()));
  if (width < minWidth) {
    look.note("网站图标", width ? `${host} 的图标只有 ${width}px` : `${host} 的图标不是 PNG`);
    return undefined;
  }
  return look.found("网站图标", host, { kind: "icon", src: mediaPath(url), ratio: 1, from: "网站图标" });
}

export function googleIconUrl(host: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=256`;
}

/** PNG 的宽：8 字节的文件头后面是 IHDR，宽在第 16 到 19 字节。不是 PNG 就是 0。 */
export function pngWidth(bytes: Uint8Array): number {
  const png = bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  return png ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(16) : 0;
}

/** 维基、Deezer 的图和网站图标 → 自己的 /media/ 转发路径。网页配图后面再跟一个 .签名。 */
export function mediaPath(url: string): string {
  return `media/${btoa(url).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

/**
 * 只转发这几家的图，免得 /media/ 变成谁都能用的代理。维基的缩略图 2026 年起在 thumb.wikimedia.org，原图还在 upload；网站图标只转谷歌的图标服务。
 * Bangumi、Open Library、Cover Art Archive 的封面：后两家在国内慢或打不开（封面库跳到 archive.org）。
 * GitHub 账号的头像（开源项目的标志）：avatars.githubusercontent.com 在国内时好时坏。
 * B站视频的封面（视频卡）：i0–i2.hdslb.com，按 Referer 防盗链，转一道统一缓存。
 * Steam 的游戏封面、芝加哥艺术博物馆（IIIF）和大都会博物馆的馆藏图（图更清楚的公开来源）：国内时好时坏。
 */
const MEDIA_HOSTS = /^https:\/\/(?:(?:upload|thumb)\.wikimedia\.org|(?:cdn-images|e-cdns-images)\.dzcdn\.net|i\.ytimg\.com|lain\.bgm\.tv|covers\.openlibrary\.org|coverartarchive\.org|avatars\.githubusercontent\.com|i\d\.hdslb\.com|shared\.akamai\.steamstatic\.com|www\.artic\.edu\/iiif|images\.metmuseum\.org)\/|^https:\/\/www\.google\.com\/s2\/favicons\?/;

/** GET /media/<编码过的地址>：转发卡片上的维基、Deezer 图片，边缘缓存一年。 */
export async function mediaResponse(encoded: string, ctx: ExecutionContext, signature?: string, bucket?: MediaBucket): Promise<Response> {
  // 写卡时存进自己 R2 的图（template/store.ts）：media/s-<哈希>。
  if (encoded.startsWith("s-")) return storedResponse(bucket, encoded.slice(2));
  let url: string;
  try {
    url = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    return new Response("地址不对", { status: 400 });
  }
  // 认得的几家直接转；别的（网页配图）要带这边签过的名。
  const signed = Boolean(signature && /^https?:\/\//.test(url) && (await mediaSigned(url, signature)));
  if (!MEDIA_HOSTS.test(url) && !signed) return new Response("不转发这个地址", { status: 403 });
  const cacheKey = new Request(`https://media.sofy.internal/${encoded}`);
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;
  const upstream = await fetchImage(url);
  if (!upstream.ok) return new Response("没有这张图", { status: upstream.status === 404 ? 404 : 502 });
  // 有的站把图标成 application/octet-stream、text/plain：
  // 头写的不是图片时看文件开头几个字节认，认得出是图就照它的格式出，认不出才算不是图片。
  const declared = upstream.headers.get("content-type") ?? "";
  const bytes = new Uint8Array(await upstream.arrayBuffer());
  const type = /^image\//i.test(declared) ? declared : (sniffImage(bytes) ?? (signed ? undefined : "image/jpeg"));
  if (!type) return new Response("不是图片", { status: 415 });
  const response = new Response(bytes, {
    headers: { "content-type": type, "cache-control": "public, max-age=31536000, immutable" },
  });
  ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
  return response;
}

/**
 * 维基 2026 年起只给几种固定宽度的缩略图，缩略图也搬到了 thumb.wikimedia.org。之前的卡上存的是 upload 上 800px 的地址，
 * 取不到（800px 回 400，upload 上的缩略图限流）：换成 thumb 上 960px 的；原图没 960px 宽（缩略图不会比原图大）就用原图。
 * 限流（429、403）和对方出错时不换，换了也一样。
 */
async function fetchImage(url: string): Promise<Response> {
  const tries = [url];
  const thumb = /^https:\/\/(upload|thumb)\.wikimedia\.org\/(.+?)\/thumb\/(.+)\/(\d+)px-([^/?]+)(?:\?.*)?$/.exec(url);
  if (thumb && (thumb[1] === "upload" || thumb[4] !== "960")) {
    tries.splice(0, 1, `https://thumb.wikimedia.org/${thumb[2]}/thumb/${thumb[3]}/960px-${thumb[5]}`, `https://upload.wikimedia.org/${thumb[2]}/${thumb[3]}`);
  }
  let response: Response | undefined;
  for (const attempt of tries) {
    response = await fetch(attempt, { headers: { "user-agent": SOFY_UA }, signal: AbortSignal.timeout(8000) });
    if (response.ok || response.status === 429 || response.status === 403 || response.status >= 500) return response;
  }
  return response ?? new Response(null, { status: 404 });
}

/** 看文件开头认图片格式：JPEG、PNG、GIF、WebP、AVIF。认不出是 undefined。 */
export function sniffImage(bytes: Uint8Array): string | undefined {
  const at = (index: number, ...values: number[]) => values.every((value, offset) => bytes[index + offset] === value);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return "image/avif";
  return undefined;
}
