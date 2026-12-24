import type { Asset } from "./resolve-core.ts";
import { canSignMedia, signedMediaPath } from "./resolve-core.ts";
import type { Lookup } from "./lookup.ts";
import { mediaPath } from "./media.ts";
import { MIN_SHORT_SIDE, bestVariant, ratioOf } from "./quality.ts";
import { imageMatches, type StockImage } from "./wiki.ts";

/**
 * 不要钥匙、图又清楚的公开来源：
 * - 游戏：Steam 商店的公开搜索，用官方的竖版封面（1200×1800）。主机、PC 游戏比苹果目录和维基全，图也大得多。
 * - 作品：芝加哥艺术博物馆、大都会博物馆的开放图库，馆藏的高清扫描，比维基条目里的缩略图清楚。
 * - 说明性的照片：Openverse（汇总维基共享资源、Flickr、rawpixel 等能商用的 CC 图），只要大图。
 * 都要对上名字（作品）或者描述里多数的词（照片），对不上宁可不配。
 */

/** Steam：按名字搜商店，名字对上了用它的竖版封面；老游戏没有竖版的用横版头图。 */
export async function steamGame(look: Lookup): Promise<Asset | undefined> {
  type Item = { type?: string; id?: number; name?: string };
  const lang = look.script === "han" ? "schinese" : look.script === "kana" ? "japanese" : look.script === "hangul" ? "koreana" : "english";
  for (const term of look.terms("title")) {
    const data = await look.json<{ items?: Item[] }>("Steam", `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=${lang}&cc=US`);
    if (!data) return undefined;
    const hit = look.best("Steam", (data.items ?? []).filter((item) => item.type === "app" && item.id).map((item) => ({ item, titles: [item.name] })));
    if (!hit?.id) continue;
    const base = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${hit.id}`;
    for (const [file, ratio] of [["library_600x900_2x.jpg", 0.667], ["header.jpg", 2.14]] as const) {
      const image = await bestVariant(look, "Steam", `${base}/${file}`, { minShort: file === "header.jpg" ? 200 : MIN_SHORT_SIDE });
      if (image?.size) return look.found("Steam", hit.name ?? term, { kind: "cover", src: mediaPath(image.url), ratio: ratioOf(image.size) || ratio, from: "Steam" });
    }
  }
  return undefined;
}

/** 芝加哥艺术博物馆：作品名对上了，用它的 IIIF 高清图（843 宽是馆方推荐的尺寸，缓存最全）。 */
export async function articArtwork(look: Lookup): Promise<Asset | undefined> {
  type Work = { title?: string; artist_title?: string; image_id?: string | null; thumbnail?: { width?: number; height?: number } | null };
  const data = await look.json<{ data?: Work[] }>("芝加哥艺术博物馆", `https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(look.q)}&fields=title,artist_title,image_id,thumbnail&limit=8`);
  if (!data) return undefined;
  const hit = look.best("芝加哥艺术博物馆", (data.data ?? []).filter((item) => item.image_id).map((item) => ({ item, titles: [item.title], by: item.artist_title })));
  if (!hit?.image_id) return undefined;
  const width = hit.thumbnail?.width ?? 0;
  const height = hit.thumbnail?.height ?? 0;
  return look.found("芝加哥艺术博物馆", [hit.title, hit.artist_title].filter(Boolean).join(" / "), {
    kind: "art",
    src: mediaPath(`https://www.artic.edu/iiif/2/${hit.image_id}/full/843,/0/default.jpg`),
    ratio: width && height ? Math.round((width / height) * 1000) / 1000 : 0.8,
    from: "芝加哥艺术博物馆",
  });
}

/** 大都会博物馆：搜出来的前几件逐件看，作品名对上、有公开的图就用。 */
export async function metArtwork(look: Lookup): Promise<Asset | undefined> {
  type Found = { objectIDs?: number[] | null };
  type Work = { title?: string; artistDisplayName?: string; primaryImage?: string; primaryImageSmall?: string; isPublicDomain?: boolean };
  const source = "大都会博物馆";
  const data = await look.json<Found>(source, `https://collectionapi.metmuseum.org/public/collection/v1.1/search?hasImages=true&q=${encodeURIComponent(look.q)}`);
  const ids = (data?.objectIDs ?? []).slice(0, 4);
  const works: Work[] = [];
  for (const id of ids) {
    const work = await look.json<Work>(source, `https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`);
    if (work?.primaryImageSmall && work.isPublicDomain !== false) works.push(work);
    if (look.outOfTime) break;
  }
  // 馆藏的名字很长（「Under the Wave off Kanagawa …, also known as The Great Wave, from the series …」），包含着要的名字也算。
  const hit = look.best(source, works.map((item) => ({ item, titles: [item.title], by: item.artistDisplayName })), { loose: true });
  // primaryImageSmall 是 web-large（长边 1000 左右），够卡用；primaryImage 是几十 MB 的原图，不要。
  const url = hit?.primaryImageSmall;
  if (!hit || !url) return undefined;
  const image = await bestVariant(look, source, url);
  if (!image) return undefined;
  return look.found(source, [hit.title, hit.artistDisplayName].filter(Boolean).join(" / "), { kind: "art", src: mediaPath(image.url), ratio: image.size ? ratioOf(image.size) : 1, from: source });
}

/**
 * Openverse：按描述（英文）搜能商用的大图，标题和标签里要找得到描述里多数的词。维基共享资源上的图换成 960 宽的缩略图走 /media/，
 * 别的网站（Flickr、rawpixel……）的图签名后走 /media/。
 */
export async function openverseImage(look: Lookup): Promise<Asset | undefined> {
  for (const hit of await openverseCandidates(look)) {
    const src = /^https:\/\/thumb\.wikimedia\.org\//.test(hit.url) || /^https:\/\/upload\.wikimedia\.org\//.test(hit.url) ? mediaPath(hit.url) : canSignMedia() ? await signedMediaPath(hit.url) : undefined;
    if (src) return look.found("Openverse", hit.title, { kind: "photo", src, ratio: hit.ratio, from: hit.from });
  }
  return undefined;
}

/** Openverse 按描述搜到的、对得上的大图，按搜出来的先后（模板的图格要几张候选一起比，见 template/slots.ts）。维基共享资源上的换成 960 宽的缩略图。 */
export async function openverseCandidates(look: Lookup): Promise<StockImage[]> {
  type Hit = { url?: string; title?: string; width?: number; height?: number; source?: string; tags?: { name?: string }[] };
  const source = "Openverse";
  const data = await look.json<{ results?: Hit[] }>(source, `https://api.openverse.org/v1/images/?q=${encodeURIComponent(look.q)}&license_type=commercial&size=large&mature=false&page_size=12`);
  const out: StockImage[] = [];
  for (const [index, hit] of (data?.results ?? []).entries()) {
    if (!hit.url || !hit.width || !hit.height || Math.min(hit.width, hit.height) < 720) continue;
    const ratio = hit.width / hit.height;
    if (ratio > 2.4 || ratio < 0.42) continue;
    if (!imageMatches(look.q, [hit.title, ...(hit.tags ?? []).map((tag) => tag.name)].filter(Boolean).join(" "))) continue;
    const commons = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/([0-9a-f]\/[0-9a-f]{2})\/([^/?]+)$/.exec(hit.url);
    const url = commons ? `https://upload.wikimedia.org/wikipedia/commons/thumb/${commons[1]}/${commons[2]}/960px-${commons[2]}` : hit.url;
    const short = Math.min(hit.width, hit.height);
    out.push({ title: hit.title ?? look.q, url, ratio: Math.round(ratio * 1000) / 1000, short, score: Math.min(short, 2000) / 2000 - index * 0.01, from: hit.source === "wikimedia" ? "维基共享资源" : (hit.source ?? source) });
  }
  if (!out.length) look.note(source, data ? "搜到的对不上描述，或者太小" : "没搜到", "not_found");
  return out;
}
