/**
 * 网页自己写明的东西：搜索和读网页的接口都不带图，也不带网页给搜索引擎准备的结构化信息。
 * 新闻、菜谱、活动、商品、店的网页头里几乎都有一张分享用的配图（og:image）和发布时间，
 * 菜谱、活动、商品、店还有一段 JSON-LD（schema.org）：用料、用时、开始时间、地点、价格、评分、地址。
 * 这里自己抓一次网页的前一段，读出这些。近期的消息卡有了文章自己的配图，菜谱卡有了真的用料和用时。
 */

export interface PageMeta {
  image?: { url: string; ratio: number };
  /**
   * 网站自己写明的方图标（D 线：一期的行里用方图，封面用 og 图）：apple-touch-icon，或者写明了够大的 icon。
   * 没写明尺寸的普通 favicon 多半是 16、32px，放进行里是糊的，不要（取图那边再去问谷歌的网站图标服务）。
   */
  icon?: { url: string };
  /**
   * 正文里的图（模板的图格要几张候选一起比）：分享图常是网站统一的那张横幅，正文里的才是讲这件事的图。
   * 按在网页里的先后，最多 6 张；图标、头像、二维码、广告、写明了很小的都不要。
   */
  images?: string[];
  /** 发布日期 YYYY-MM-DD。 */
  date?: string;
  /** 网页写明的字段，键是中文名目（写给模型看）。 */
  fields?: Record<string, string>;
}

/** 只读前这么多：头和 JSON-LD 一般都在前面，整页读完太慢。 */
const READ_BYTES = 400_000;
const TIMEOUT_MS = 4000;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export async function fetchPageMeta(url: string, timeout = TIMEOUT_MS): Promise<PageMeta> {
  const response = await fetch(url, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(timeout) });
  if (!response.ok || !/html/i.test(response.headers.get("content-type") ?? "html")) return {};
  const reader = response.body?.getReader();
  if (!reader) return {};
  const decoder = new TextDecoder();
  let html = "";
  while (html.length < READ_BYTES) {
    const { value, done } = await reader.read();
    if (done) break;
    html += decoder.decode(value, { stream: true });
  }
  void reader.cancel().catch(() => undefined);
  return readPageMeta(html, response.url || url);
}

/**
 * 代码站自动生成的分享卡：不是真东西的图，不要。
 * 这几个站的网页配图都是按仓库、包名生成的字卡；别处用这几个生成器（GitHub 的 opengraph、Vercel 的 og、Next.js 的 opengraph-image）
 * 出的也是字卡。没有更好的图就不配图。
 */
const AUTO_CARD_PAGES = /^(?:[\w-]+\.)*(?:github\.com|githubusercontent\.com|npmjs\.com|pypi\.org|crates\.io|pkg\.go\.dev|gitlab\.com|gitee\.com|huggingface\.co|bitbucket\.org|sourceforge\.net)$/i;
// imgix 之类的图片服务带着 txt、mark 参数，是把标题字压在底图上现做的字卡。
const AUTO_CARD_IMAGES = /opengraph\.githubassets\.com|githubassets\.com|repository-images\.githubusercontent\.com|static\.npmjs\.com|social-thumbnails|og-image\.vercel\.app|socialify\.git\.ci|\/api\/og(?:[/?]|$)|opengraph-image|[?&](?:txt|txt64|mark|mark64|blend64)=/i;

export function isAutoCard(imageUrl: string, pageUrl: string): boolean {
  let host = "";
  try {
    host = new URL(pageUrl).hostname;
  } catch {
    // 网址不对：只按图的地址看。
  }
  return AUTO_CARD_PAGES.test(host) || AUTO_CARD_IMAGES.test(imageUrl);
}

/** 从网页的 HTML 里读出配图、日期和 JSON-LD 的字段。不碰网络，测试直接调。 */
export function readPageMeta(html: string, base: string): PageMeta {
  const meta = metaTags(html);
  const ld = jsonLd(html);
  const imageUrl = absolute(meta["og:image"] ?? meta["og:image:url"] ?? meta["twitter:image"] ?? meta["twitter:image:src"] ?? ldImage(ld?.image), base);
  const width = Number(meta["og:image:width"]);
  const height = Number(meta["og:image:height"]);
  const ratio = width > 0 && height > 0 ? Math.round((width / height) * 100) / 100 : 1.91;
  const published = meta["article:published_time"] ?? meta["og:published_time"] ?? text(ld?.datePublished) ?? text(ld?.uploadDate);
  // 有的网站发布日期写的是占位的 1999-12-31、1970-01-01，不算。
  const date = published && /^(?:20\d{2})-\d{2}-\d{2}/.test(published) ? published.slice(0, 10) : undefined;
  const fields = ld ? fieldsOf(ld) : {};
  const icon = siteIconOf(html, base);
  const images = articleImages(html, base).filter((url) => url !== imageUrl);
  return {
    ...(imageUrl && !/\.svg(\?|$)|favicon|logo|sprite|placeholder|blank\.gif/i.test(imageUrl) && !isAutoCard(imageUrl, base) ? { image: { url: imageUrl, ratio } } : {}),
    ...(icon ? { icon: { url: icon } } : {}),
    ...(images.length ? { images } : {}),
    ...(date ? { date } : {}),
    ...(Object.keys(fields).length ? { fields } : {}),
  };
}

/** 正文里的图不要这些：图标、头像、二维码、广告位、表情、占位图、加载动画。 */
const NOT_CONTENT_IMAGE = /logo|icon|avatar|qrcode|qr[-_]?code|erweima|\bqr\b|sprite|emoji|placeholder|loading|blank|spacer|pixel|1x1|banner|\/ad[s_/-]|advert|badge|button|share|wechat_?code|follow/i;
/** 写明了宽或高比这个小的不要（行内的小图、表情）。 */
const MIN_DECLARED_PX = 300;

/**
 * 正文里的 <img>：src、data-src、data-original（懒加载的网站把真地址写在 data- 里，微信公众号就是 data-src）。
 * 只看 <body> 里的；SVG、GIF、data: 的不要。写明的宽或高太小的不要，没写的留着（取图时再量）。
 */
export function articleImages(html: string, base: string): string[] {
  const bodyAt = html.search(/<body\b/i);
  // 写明了 <article> 的只看正文那一段：边栏、「焦点专题」、相关阅读里的缩略图讲的是别的事（东方财富那篇配过一张加油枪）。
  // 有的网页把相关阅读也写成一串 <article>，取最长的那段。
  const article = [...html.matchAll(/<article\b[\s\S]*?<\/article>/gi)].map((match) => match[0]).sort((a, b) => b.length - a.length)[0];
  const body = article ?? (bodyAt >= 0 ? html.slice(bodyAt) : html);
  const out: string[] = [];
  for (const match of body.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    // 包在链接里、点了去别的网页的图，是别的文章的缩略图。
    const before = body.slice(Math.max(0, match.index - 300), match.index);
    const link = before.lastIndexOf("<a ");
    // 链到图片文件本身的（点了看大图，发布说明里的截图常这样写）不算。
    if (link >= 0 && before.indexOf("</a>", link) < 0 && /href\s*=\s*["'](?!#)[^"']+["']/i.test(before.slice(link)) && !/href\s*=\s*["'][^"']+\.(?:png|jpe?g|webp|gif)(?:[?#][^"']*)?["']/i.test(before.slice(link))) continue;
    const raw = attribute(tag, "data-src") ?? attribute(tag, "data-original") ?? attribute(tag, "data-actualsrc") ?? attribute(tag, "src");
    const url = raw ? absolute(decodeEntities(raw), base) : undefined;
    // GIF 收：发布说明、教程里的动图是界面演示，App 画第一帧；太小的（占位、统计像素）量尺寸时会被拦下。
    if (!url || /\.svg(?:[?#]|$)/i.test(url) || NOT_CONTENT_IMAGE.test(url) || NOT_CONTENT_IMAGE.test(attribute(tag, "class") ?? "")) continue;
    const declared = [attribute(tag, "width"), attribute(tag, "height"), attribute(tag, "data-w")].map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0);
    if (declared.some((value) => value < MIN_DECLARED_PX)) continue;
    if (!out.includes(url)) out.push(url);
    if (out.length >= 6) break;
  }
  return out;
}

/** 方图标至少这么大（像素）：行里的格子 40pt，三倍屏要 120，再小一点还看得过去。 */
const MIN_ICON_PX = 96;

/**
 * 网页头里写明的方图标：apple-touch-icon（苹果的约定，不写尺寸就是 180）优先，其次写明了尺寸、够大的 icon，同类里挑最大的。
 * SVG、ICO 不要：App 画不了 SVG，ICO 里常常只有 16px 的那张。
 */
function siteIconOf(html: string, base: string): string | undefined {
  let best: { url: string; size: number; touch: boolean } | undefined;
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = (attribute(tag, "rel") ?? "").toLowerCase().split(/\s+/);
    const touch = rel.some((one) => one.startsWith("apple-touch-icon"));
    if (!touch && !rel.includes("icon")) continue;
    const href = attribute(tag, "href");
    const url = href ? absolute(decodeEntities(href), base) : undefined;
    if (!url || /\.(?:svg|ico)(?:[?#]|$)/i.test(url) || /svg|icon/i.test(attribute(tag, "type") ?? "")) continue;
    const declared = Math.max(0, ...(attribute(tag, "sizes") ?? "").split(/\s+/).map((size) => Number(size.toLowerCase().split("x")[0])).filter((size) => Number.isFinite(size)));
    const size = declared || (touch ? 180 : 0);
    if (size < MIN_ICON_PX) continue;
    if (!best || (touch && !best.touch) || (touch === best.touch && size > best.size)) best = { url, size, touch };
  }
  return best?.url;
}

function metaTags(html: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = attribute(tag, "property") ?? attribute(tag, "name") ?? attribute(tag, "itemprop");
    const value = attribute(tag, "content");
    if (key && value && !(key.toLowerCase() in found)) found[key.toLowerCase()] = decodeEntities(value);
  }
  return found;
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)?.slice(1).find((value) => value !== undefined);
}

function decodeEntities(value: string): string {
  return value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

function absolute(url: string | undefined, base: string): string | undefined {
  if (!url) return undefined;
  try {
    const resolved = new URL(url.trim(), base);
    return resolved.protocol === "https:" || resolved.protocol === "http:" ? resolved.toString() : undefined;
  } catch {
    return undefined;
  }
}

type Thing = Record<string, unknown>;

/** 认这几种东西：网页的主角。新闻、文章只拿日期和图。 */
const TYPES = ["Recipe", "Event", "Product", "Restaurant", "FoodEstablishment", "LocalBusiness", "TouristAttraction", "Movie", "Book", "NewsArticle", "Article", "BlogPosting"];

/** 网页里第一个认得的 JSON-LD 东西（展开 @graph 和数组）。 */
function jsonLd(html: string): Thing | undefined {
  const things: Thing[] = [];
  for (const [, body] of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      collect(JSON.parse(body!.trim()), things);
    } catch {
      // 有的网站 JSON-LD 写坏了，跳过这一段。
    }
  }
  for (const type of TYPES) {
    const match = things.find((thing) => types(thing).some((one) => one === type || one.endsWith(type)));
    if (match) return match;
  }
  return undefined;
}

function collect(node: unknown, out: Thing[]) {
  if (Array.isArray(node)) node.forEach((item) => collect(item, out));
  else if (node && typeof node === "object") {
    const thing = node as Thing;
    if (thing["@type"]) out.push(thing);
    if (thing["@graph"]) collect(thing["@graph"], out);
  }
}

function types(thing: Thing): string[] {
  const type = thing["@type"];
  return (Array.isArray(type) ? type : [type]).filter((one): one is string => typeof one === "string");
}

function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() || undefined;
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const thing = value as Thing;
    return text(thing.name) ?? text(thing["@value"]);
  }
  return undefined;
}

function ldImage(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return ldImage(value[0]);
  if (value && typeof value === "object") return text((value as Thing).url) ?? text((value as Thing).contentUrl);
  return undefined;
}

/** ISO 8601 的时长（PT1H30M）写成「1 小时 30 分钟」。 */
export function duration(value: unknown): string | undefined {
  const match = typeof value === "string" ? /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i.exec(value.trim()) : null;
  if (!match) return undefined;
  const minutes = Number(match[1] ?? 0) * 1440 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  if (!minutes) return undefined;
  return minutes >= 60 ? `${Math.floor(minutes / 60)} 小时${minutes % 60 ? ` ${minutes % 60} 分钟` : ""}` : `${minutes} 分钟`;
}

function rating(thing: Thing): string | undefined {
  const aggregate = thing.aggregateRating as Thing | undefined;
  const value = text(aggregate?.ratingValue);
  if (!value) return undefined;
  const count = text(aggregate?.ratingCount) ?? text(aggregate?.reviewCount);
  const best = text(aggregate?.bestRating);
  return `${value}${best ? `/${best}` : ""}${count ? `（${count} 人）` : ""}`;
}

function price(offers: unknown): string | undefined {
  const offer = (Array.isArray(offers) ? offers[0] : offers) as Thing | undefined;
  if (!offer || typeof offer !== "object") return undefined;
  const amount = text(offer.price) ?? text(offer.lowPrice);
  if (!amount) return undefined;
  return `${amount}${text(offer.priceCurrency) ? ` ${text(offer.priceCurrency)}` : ""}`;
}

function address(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return undefined;
  const place = value as Thing;
  const inner = place.address ?? place;
  if (typeof inner === "string") return [text(place.name), inner].filter(Boolean).join("，");
  const parts = ["streetAddress", "addressLocality", "addressRegion"].map((key) => text((inner as Thing)[key])).filter(Boolean);
  return [text(place.name), parts.join(" ")].filter(Boolean).join("，") || undefined;
}

function list(value: unknown, limit: number): string | undefined {
  if (!Array.isArray(value)) return text(value);
  const items = value.map((item) => (typeof item === "string" ? text(item) : text((item as Thing)?.text) ?? text(item))).filter(Boolean);
  if (!items.length) return undefined;
  const joined = items.join("、");
  return joined.length > limit ? `${joined.slice(0, limit - 1)}…` : joined;
}

function fieldsOf(thing: Thing): Record<string, string> {
  const fields: Record<string, string> = {};
  const put = (key: string, value: string | undefined) => {
    if (value) fields[key] = value.slice(0, 240);
  };
  const kind = types(thing).join(" ");
  if (/Recipe/.test(kind)) {
    put("用时", duration(thing.totalTime) ?? duration(thing.cookTime));
    put("份量", text(Array.isArray(thing.recipeYield) ? thing.recipeYield[0] : thing.recipeYield));
    put("用料", list(thing.recipeIngredient, 200));
    const steps = Array.isArray(thing.recipeInstructions) ? thing.recipeInstructions.length : 0;
    if (steps) put("步骤", `${steps} 步`);
    put("热量", text((thing.nutrition as Thing | undefined)?.calories));
  }
  if (/Event/.test(kind)) {
    put("开始", text(thing.startDate));
    put("结束", text(thing.endDate));
    put("地点", address(thing.location));
    put("票价", price(thing.offers));
  }
  if (/Product/.test(kind)) {
    put("品牌", text(thing.brand));
    put("价格", price(thing.offers));
  }
  if (/Restaurant|FoodEstablishment|LocalBusiness|TouristAttraction/.test(kind)) {
    put("地址", address(thing));
    put("电话", text(thing.telephone));
    put("营业时间", list(thing.openingHours, 120));
    put("价位", text(thing.priceRange));
    put("菜系", list(thing.servesCuisine, 60));
  }
  if (/Movie|Book/.test(kind)) {
    put("作者", list(Array.isArray(thing.author) ? thing.author : thing.author ? [thing.author] : thing.director ? [thing.director] : undefined, 60));
  }
  put("评分", rating(thing));
  return fields;
}

/**
 * 网页配图走 /media/ 转一道（国内打不开大多数外网图）。/media/ 只转认得的几家，网页配图的网站五花八门，
 * 所以给这种地址带一个签名：只有这边挑过的图能转，/media/ 不会变成谁都能用的代理。钥匙是 MEDIA_SIGNING_KEY（见 cards/resolve.ts 的 useMediaKeys）。
 */
export async function signMedia(url: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`sofy-media-v1:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(url)));
  return [...signature.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
