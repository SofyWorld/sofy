import type { FindRef } from "./skill.generated.js";
import { fetchPageMeta, isAutoCard, signMedia } from "../../../platform/page-meta.ts";
import { log } from "../../../platform/log.ts";
import { Lookup } from "./lookup.ts";
import { apple, bangumi, coverArt, deezer, doubanBook, doubanFilm, openLibrary } from "./sources.ts";
import { APP, ART, BOOK, DISH, FILM, GAME, MUSIC, ORG, PERSON, PLACE, PRODUCT, SPECIES, STYLE, appIcon, commonsImage, wikipedia } from "./wiki.ts";
import { appScreenshot, googleIconUrl, mediaPath, orgLogo, pngWidth, videoThumb } from "./media.ts";
import { bestVariant, ratioOf } from "./quality.ts";
import { articArtwork, metArtwork, openverseImage, steamGame } from "./open-sources.ts";

/**
 * 卡上讲到的真东西，取它真实的长相（卡片 1.6 的「真素材」）。模型只写 {find, q, name}，图从这里取。
 * 取不到就不给，引擎把那张图退回成名字，卡照样出。
 *
 * 每一类东西有两三个来源，前一个出错、搜不到或对不上，就试下一个（之前一类只有一个来源，一出错就没图）：
 * 书：豆瓣读书、苹果图书、Open Library（外文书）、维基；片：豆瓣电影、苹果目录、维基；音乐：苹果目录、Deezer、MusicBrainz 的封面库、维基；
 * 番剧、游戏：Bangumi 番组计划（免费公开的中文条目，主机游戏和动画比苹果目录全）；
 * App：苹果目录，取不到就在维基里找到这个 App，用它官网的图标；地方、菜、人、动植物、商品：维基，按语言依次查。
 * 作品（画、海报、设计、地图）和风格、流派：维基，用条目的主图。
 * 风格条目的主图是那一派的代表作，作品得对上是那一件，对不上就不给图。
 * 作品得是那一部：名字按 titles.ts 比，第几部对不上的不要（「沙丘2」配过 2021 年《沙丘》的海报）；
 * 维基的条目还得是要的那一类：条目怎么说自己，见下面的 Subject（Claude 这个 App 配过同名荷兰歌手的照片）。
 *
 * 苹果目录、维基对 Cloudflare 发出去的请求限频（线上苹果目录各区连着回 429）：限流了的地方先歇一阵，不接着问；
 * 取到的图在边缘缓存里留着，同一样东西下回不再问。
 *
 * 图的地址：豆瓣的封面和海报走自己的 /covers/，维基、Deezer 的图和网站图标在国内打不开，走 /media/ 转一道；苹果的图直接用。
 * 自己的路径写成相对的（covers/…、media/…），App 的卡片容器按后端地址补全。
 */

/** 引擎认的素材：key 是 "find|q"，kind 决定它怎么画（封面像书、照片调色、人像是圆的、标志放在白底的圆角方块里）。 */
export interface Asset {
  key: string;
  name: string;
  type: string;
  kind: "cover" | "art" | "icon" | "logo" | "photo" | "avatar";
  src: string;
  ratio: number;
  found: true;
  from: string;
  /** 点了去哪（播客、歌、片在苹果目录里的那一页）。 */
  link?: string;
  /** 播客的订阅源：取某一集的音频用。 */
  feed?: string;
  /**
   * 方的站点图标（只有 page、video 的有）：一期的行里、小方块里用它，封面用 src（网页的分享图，常是横的）。
   * 和 src 一样是相对路径（media/…）。
   */
  icon?: string;
}

/** 取一样东西时每个来源的结果。/admin/resolve 原样返回；取不到图的也写进日志，线上没图时看得出卡在哪一步。 */
export interface Attempt {
  key: string;
  source: string;
  result: string;
}

/** 一张卡最多取几样；一次请求最多等多久，一样东西所有来源加起来最多等多久：卡要快，宁可退回名字。 */
const MAX_FINDS = 6;
export const TIMEOUT_MS = 3500;
export const BUDGET_MS = 7000;
/**
 * 后台写的卡（编一期、计划里的卡）没人在等，多等一会儿（patient）：国内的新闻站从 Cloudflare 那边读常要三四秒，
 * 一期里东方网那篇在 3.5 秒上超时，卡上没了图。
 */
export const PATIENT_TIMEOUT_MS = 8000;
export const PATIENT_BUDGET_MS = 12_000;
/** 维基 2026 年起按客户端限频，带着联系方式的算认得出来的客户端，额度高得多。 */
export const SOFY_UA = "Sofy/1.0 (https://example.com; hello@example.com)";

/** 作品：要对上是哪一部。其余（地方、人、菜……）条目名包含着他说的名字也算。 */
export const WORKS = new Set(["book", "film", "music", "app", "art", "series", "game"]);

export interface ResolveOptions {
  /** 没人在等（后台写的卡）：一次请求、一样东西都多等一会儿，见 PATIENT_TIMEOUT_MS。 */
  patient?: boolean;
}

/** 排查时（带着 trace）不用缓存里的，每一步都真问一遍。 */
export async function resolveFinds(finds: FindRef[], trace?: Attempt[], options: ResolveOptions = {}): Promise<Asset[]> {
  const unique = [...new Map(finds.map((find) => [`${find.find}|${find.q}`, find])).values()].slice(0, MAX_FINDS);
  const settled = await Promise.allSettled(unique.map((find) => resolveOne(new Lookup(find, trace, options), !trace)));
  return settled.flatMap((outcome) => (outcome.status === "fulfilled" && outcome.value ? [outcome.value] : []));
}

type Source = (look: Lookup) => Promise<Asset | undefined>;

/** 每一类东西按顺序试的来源。 */
const SOURCES: Record<string, Source[]> = {
  book: [doubanBook, (look) => apple(look, "ebook", { han: [], kana: ["jp"], hangul: ["kr"], latin: ["us"] }[look.script]), openLibrary, (look) => wikipedia(look, "cover", BOOK)],
  // 苹果的中文区没有电影，中文片名靠豆瓣和维基。
  film: [doubanFilm, (look) => apple(look, "movie", { han: [], kana: ["jp"], hangul: ["kr"], latin: ["us"] }[look.script]), (look) => wikipedia(look, "cover", FILM)],
  // 苹果的国区搜不到音乐，中文歌查港区（繁体名，比对时化成简体）。按单曲搜，专辑名也比：单曲的图就是它所在专辑的封面。
  music: [(look) => apple(look, "song", { han: ["hk", "jp"], kana: ["jp"], hangul: ["kr"], latin: ["us"] }[look.script]), deezer, coverArt, (look) => wikipedia(look, "art", MUSIC)],
  // 国区没有的 App（Claude）去美区找，美区没有的国内 App 去国区找。苹果目录取不到，在维基里找到这个 App，用它官网的图标。
  app: [(look) => apple(look, "software", { han: ["cn", "us"], kana: ["jp", "us"], hangul: ["kr", "us"], latin: ["us", "cn"] }[look.script]), (look) => wikipedia(look, "icon", APP, appIcon)],
  place: [(look) => wikipedia(look, "photo", PLACE)],
  dish: [(look) => wikipedia(look, "photo", DISH)],
  species: [(look) => wikipedia(look, "photo", SPECIES)],
  product: [(look) => wikipedia(look, "photo", PRODUCT)],
  person: [(look) => wikipedia(look, "avatar", PERSON)],
  // 队伍、公司、品牌、航空公司、银行、学校、机构的标志：维基数据登记的标志图（P154），
  // 没登记就用官网图标，再不行用条目主图里像标志的那张。主图常是总部大楼、球场，不是标志的不要。
  // 开源项目写成 GitHub 上的「账号/仓库」，用那个账号的头像。
  org: [githubOwner, (look) => wikipedia(look, "logo", ORG, orgLogo)],
  // 作品和风格的图照原样画（kind art：不调色、按原比例），海报、地图常是竖的或横的长条。
  // 维基没有、或者条目里的图太小时，找博物馆的开放图库。
  art: [(look) => wikipedia(look, "art", ART), articArtwork, metArtwork],
  style: [(look) => wikipedia(look, "art", STYLE)],
  // 卡片信息量偏少，要多用图。剧集先找豆瓣（国产剧、日韩剧都有），再找苹果目录的整季，最后维基；
  // 播客找苹果的播客目录；游戏先找苹果目录（手游），再找维基里说自己是游戏的条目。
  series: [doubanFilm, (look) => bangumi(look, 2), (look) => apple(look, "tvSeason", { han: [], kana: ["jp"], hangul: ["kr"], latin: ["us"] }[look.script]), (look) => wikipedia(look, "cover", FILM)],
  podcast: [(look) => apple(look, "podcast", { han: ["cn", "tw"], kana: ["jp"], hangul: ["kr"], latin: ["us"] }[look.script])],
  // 主机、PC 游戏先找 Steam 的竖版封面（1200×1800），手游 Steam 上没有，名字对不上就往下找苹果目录。
  game: [steamGame, (look) => apple(look, "software", { han: ["cn", "us"], kana: ["jp"], hangul: ["kr"], latin: ["us"] }[look.script]), (look) => bangumi(look, 4), (look) => wikipedia(look, "cover", GAME)],
  // 一段视频（q 是网址）：YouTube 用它的封面图，别的网站（B 站等）用那一页自己的配图。
  video: [videoThumb],
  // 一个 App 的界面截图（q 是 App 名）：新功能、产品发布时比图标有用。
  screen: [appScreenshot],
  // 查到的一篇文章、一个菜谱、一场活动（q 是原文网址）：那一页自己的配图（近期的消息卡没有图）。
  page: [pageImage],
  // 一张说明性的图：Sofy 写一段英文描述，
  // 去维基共享资源里搜文件（照片、示意图、图解、地图），讲原理、讲样子、讲过程时用。
  image: [commonsImage, openverseImage],
};

/** 签 /media/ 网页配图用的钥匙：Worker 和 SofyAgent 起来时从 env 交进来（useMediaKeys）。没有就不取网页配图。 */
let mediaSecret: string | undefined;
/** 验签时也认的上一把（换钥匙时已经在卡上的签名）。 */
let previousMediaSecret: string | undefined;

/** previous：换钥匙以前的那把，验签时也认；不给就只认 secret。 */
export function useMediaSecret(secret: string | undefined, previous?: string): void {
  mediaSecret = secret;
  previousMediaSecret = previous && previous !== secret ? previous : undefined;
}

/**
 * 从 env 拿签名的钥匙：签用 MEDIA_SIGNING_KEY，没配照旧用 ADMIN_TOKEN；验签时上一把也认（MEDIA_SIGNING_KEY_PREVIOUS，
 * 没配就是以前一直用的 ADMIN_TOKEN），配上新钥匙以后已经在卡上的图不断。换口令（ADMIN_TOKEN）以后，以前用口令签的那些图就不认了。
 */
export function useMediaKeys(env: Pick<Env, "MEDIA_SIGNING_KEY" | "MEDIA_SIGNING_KEY_PREVIOUS" | "ADMIN_TOKEN">): void {
  useMediaSecret(env.MEDIA_SIGNING_KEY || env.ADMIN_TOKEN, env.MEDIA_SIGNING_KEY_PREVIOUS || env.ADMIN_TOKEN);
}

/** 签名对不对：现在这把或上一把签出来的都算。 */
export async function mediaSigned(url: string, signature: string): Promise<boolean> {
  for (const secret of [mediaSecret, previousMediaSecret]) if (secret && (await signMedia(url, secret)) === signature) return true;
  return false;
}

/** 网页头里的分享配图（og:image），签好名走 /media/。网址得是卡上认得的（查到过的），这在写卡那一步已经筛过。 */
export async function pageImage(look: Lookup): Promise<Asset | undefined> {
  const url = look.q;
  if (!/^https?:\/\/[^\s]+$/i.test(url)) {
    look.note("网页", "q 不是网址", "not_url");
    return undefined;
  }
  if (!mediaSecret) {
    look.note("网页", "没配签名的钥匙", "no_key");
    return undefined;
  }
  let meta: Awaited<ReturnType<typeof fetchPageMeta>>;
  try {
    meta = await fetchPageMeta(url, look.requestTimeout);
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    look.note("网页", timeout ? "超时" : `出错：${error instanceof Error ? error.message : String(error)}`, timeout ? "timeout" : "error");
    return undefined;
  }
  if (!meta.image) {
    look.note("网页", "网页里没有配图", "no_image");
    return undefined;
  }
  // 分享图常是缩过的小图：换成原图、量过尺寸，太小太扁的不要（quality.ts）。
  const image = await bestVariant(look, "网页配图", meta.image.url);
  if (!image) return undefined;
  const host = new URL(url).hostname;
  const icon = meta.icon ? await signedMediaPath(meta.icon.url) : await siteIconPath(look, host);
  return look.found("网页", image.url, {
    kind: "photo",
    src: await signedMediaPath(image.url),
    ratio: image.size ? ratioOf(image.size) : meta.image.ratio,
    from: host.replace(/^www\./, ""),
    ...(icon ? { icon } : {}),
  });
}

/** 配了签名的钥匙没有：没配就不能转发别处的图。 */
export function canSignMedia(): boolean {
  return Boolean(mediaSecret);
}

/** 别处的图（网页配图、网站自己写明的图标）走 /media/ 要带这边签的名。先看 canSignMedia。 */
export async function signedMediaPath(url: string): Promise<string> {
  return `${mediaPath(url)}.${await signMedia(url, mediaSecret!)}`;
}

/** 网页没写明方图标时：谷歌的网站图标服务给的那张，够大（MIN_ROW_ICON_PX）才要。 */
async function siteIconPath(look: Lookup, host: string): Promise<string | undefined> {
  const url = googleIconUrl(host);
  const response = await look.get("网站图标", url);
  if (!response) return undefined;
  const width = pngWidth(new Uint8Array(await response.arrayBuffer()));
  if (width < MIN_ROW_ICON_PX) {
    look.note("网站图标", width ? `${host} 的图标只有 ${width}px` : `${host} 的图标不是 PNG`, "small_icon");
    return undefined;
  }
  return mediaPath(url);
}

/** 行里的方图标至少这么大（像素）：格子 40pt，三倍屏要 120，再小一点还看得过去。 */
const MIN_ROW_ICON_PX = 96;

/**
 * GitHub 上的「账号/仓库」（模型把开源项目写成 org，q 是 example-org/hermes-agent-orange-book，维基里当然没有）：
 * 用那个账号在 GitHub 上的头像当标志（机构的号就是它的标志，个人的号是作者的头像）。q 不是这个样子就不管，交给维基。
 */
async function githubOwner(look: Lookup): Promise<Asset | undefined> {
  const match = /^(?:https?:\/\/github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([\w.-]+?)(?:\.git)?\/?$/.exec(look.q);
  const [, owner, repo] = match ?? [];
  if (!owner || !repo) return undefined;
  if (!/^https?:\/\//i.test(look.q)) {
    // 光写「账号/仓库」的：AC/DC 这种名字也长这样，仓库得真有才算。
    const page = await look.get("GitHub", `https://github.com/${owner}/${repo}`);
    if (!page) return undefined;
    void page.body?.cancel();
  }
  const response = await look.get("GitHub", `https://github.com/${owner}.png?size=240`);
  if (!response) return undefined;
  void response.body?.cancel();
  // github.com/<账号>.png 跳到 avatars.githubusercontent.com 上那张，转发用跳过去的地址（只转这一家的头像）。
  if (!/^image\//i.test(response.headers.get("content-type") ?? "") || !AVATAR_HOST.test(response.url)) {
    look.note("GitHub", `${owner} 没有头像`, "no_image");
    return undefined;
  }
  return look.found("GitHub", owner, { kind: "logo", src: mediaPath(response.url), ratio: 1, from: "GitHub" });
}

const AVATAR_HOST = /^https:\/\/avatars\.githubusercontent\.com\//;

async function resolveOne(look: Lookup, useKept: boolean): Promise<Asset | undefined> {
  const sources = SOURCES[look.find.find];
  if (!sources) return undefined;
  // 代码站（GitHub、npm……）的网页配图都是自动生成的字卡，存过的也不要（page-meta.ts 的 isAutoCard）。
  if ((look.find.find === "page" || look.find.find === "video") && isAutoCard("", look.q)) {
    look.note("网页", "代码站的分享图是自动生成的字卡，不配", "auto_card");
    return undefined;
  }
  const kept = useKept ? await recall(look) : undefined;
  if (kept) return kept;
  for (const [rank, source] of sources.entries()) {
    if (look.outOfTime) {
      look.note("", "没时间了，后面的来源不试了");
      break;
    }
    try {
      const asset = await source(look);
      if (asset) {
        await keep(look, asset, rank === 0);
        return asset;
      }
    } catch (error) {
      look.note("", `出错：${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }
  // 每个来源卡在哪一步（超时、没有条目、对不上……）记成短码，不写名字和网址；要看每一步的原话用 POST /admin/resolve。
  log.warn("cards.asset_missing", { find: look.find.find, chars: look.q.length, ...(URL_KINDS.has(look.find.find) ? { host: hostOf(look.q) } : {}), tried: look.reasons });
  return undefined;
}

/** q 是网址的几类：日志里记一下是哪个网站（不记整个网址）。 */
const URL_KINDS = new Set(["page", "video"]);

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

/**
 * 取到的图在边缘缓存里留着，同一样东西下回不再问：第一个来源给的留 30 天；
 * 退而求其次的（苹果目录限流时用的官网图标）只留一天，过一天再问第一个来源。取图的规矩改了，把 KEPT 里的版本加一，旧的就不用了。
 */
// 2：网页的图带上了方的站点图标（icon），1 里存的没有。
const KEPT = "https://card-assets.sofy.internal/2/";

function keptKey(look: Lookup): string {
  return `${KEPT}${encodeURIComponent(look.key)}/${encodeURIComponent(look.label)}`;
}

async function recall(look: Lookup): Promise<Asset | undefined> {
  if (typeof caches === "undefined") return undefined;
  try {
    const hit = await caches.default.match(keptKey(look));
    return hit ? ((await hit.json()) as Asset) : undefined;
  } catch {
    return undefined;
  }
}

async function keep(look: Lookup, asset: Asset, best: boolean): Promise<void> {
  if (typeof caches === "undefined") return;
  const seconds = best ? 30 * 86400 : 86400;
  try {
    await caches.default.put(keptKey(look), new Response(JSON.stringify(asset), { headers: { "content-type": "application/json", "cache-control": `public, max-age=${seconds}` } }));
  } catch {
    // 存不上就下回再取。
  }
}

/**
 * 限流了的地方先歇一阵：同一台机器发出去的请求走同一个出口，对方按出口限频，接着问只会接着被拒，还占着卡的时间。
 * 歇多久听对方的 Retry-After，没说就一分钟，最多十分钟。苹果目录限流时也回 403。主机 → 歇到几点。
 */
export const resting = new Map<string, number>();

export function rest(host: string, retryAfter: string | null): void {
  const seconds = Number(retryAfter);
  resting.set(host, Date.now() + (seconds > 0 ? Math.min(seconds, 600) : 60) * 1000);
}

export type Script = "han" | "kana" | "hangul" | "latin";

/** 名字是哪种文字：决定先查哪个区的目录、哪种语言的维基。 */
export function scriptOf(text: string): Script {
  if (/[぀-ヿ]/.test(text)) return "kana";
  if (/[가-힯ᄀ-ᇿ]/.test(text)) return "hangul";
  if (/[㐀-鿿豈-﫿]/.test(text)) return "han";
  return "latin";
}

export interface Candidate<T> {
  item: T;
  titles: (string | undefined)[];
  by?: string | undefined;
}
