import { fetchPageMeta, isAutoCard } from "../../../../platform/page-meta.ts";
import type { FindRef } from "../skill.generated.js";
import { Lookup } from "../lookup.ts";
import { resolveFinds, type ResolveOptions, WORKS } from "../resolve-core.ts";
import { mediaPath } from "../media.ts";
import { detailProblem, looksDrawn, probeImage, type ImageSize } from "../quality.ts";
import { commonsCandidates, type StockImage } from "../wiki.ts";
import { openverseCandidates } from "../open-sources.ts";

/**
 * 一个图格怎么找（模板先定、按格子找）。写卡的模型照模板写：这一格要的是哪样真东西（find + q），
 * 还是一张说明性的照片（about：两三组拍得出来的英文词），要不要用原文自己的图（page）。三样可以都写。
 *
 * 每样都去找、各拿几张，放在一起用同一把尺子量（scoreCandidate）：对得上这一格的是什么（来源的分）、清不清楚（短边）、
 * 比例合不合这一格、打不打得开（真去量一次，打不开、不是图的不要：线上 403 的死图就是这么来的）。留分最高的那张。
 * 取图的办法沿用卡片库：照片在 Openverse 和维基共享资源里按简单的英文词搜（card-gen 的 i-sources.txt），
 * 真东西用各自的目录（resolve-core.ts 的 SOURCES），原文的图读网页（分享图加正文里的图）。
 */

export interface SlotSpec {
  /** 真东西的类（book、film、org、person、place……，见 resolve-core.ts 的 SOURCES）。 */
  find?: string;
  q?: string;
  name?: string;
  /** 说明性照片的英文描述，一两组，越具体越好：「podcast microphone studio」。 */
  about?: string[];
  /** 用原文自己的图。 */
  page?: boolean;
  /** 卡上讲到的别的真东西（写卡时 finds 里的产品、公司、App、人……）：官方图一起当候选。只由代码加（mergeSpecs），模型写的不认。 */
  also?: { find: string; q: string; name?: string }[];
  /** 已经拿在手里的图（视频的封面）：直接当候选。只由代码加。 */
  given?: SlotCandidate[];
}

/**
 * 一格模型写的找法，加上这张卡本来就有的（defaults：原文的图、写卡时点名的真东西）：几样一起当候选、同一把尺子打分，
 * 不只看模型写的那一样。
 * 模型什么都没写也用 defaults：原文和点名的东西都是这件事本身的图，不会配上不相干的。
 */
export function mergeSpecs(spec: SlotSpec | undefined, defaults: SlotSpec | undefined): SlotSpec | undefined {
  if (!defaults) return spec;
  if (!spec) return defaults;
  const also = [...(spec.also ?? []), ...(defaults.find && defaults.q ? [{ find: defaults.find, q: defaults.q }] : []), ...(defaults.also ?? [])].filter((entry) => !(entry.find === spec.find && entry.q === spec.q));
  return {
    ...spec,
    ...(spec.page || defaults.page ? { page: true } : {}),
    ...(also.length ? { also: also.slice(0, 3) } : {}),
    ...(spec.given || defaults.given ? { given: [...(spec.given ?? []), ...(defaults.given ?? [])] } : {}),
  };
}

/** 模型在图格里写的东西认成 SlotSpec；写的是网址就当原文的图（只认原文那一个网址，别的不认）。 */
export function parseSlotSpec(value: unknown): SlotSpec | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const text = (input: unknown, max: number) => (typeof input === "string" && input.trim() ? input.trim().slice(0, max) : undefined);
  const find = text(raw.find, 12);
  const q = text(raw.q, 120);
  const about = (Array.isArray(raw.about) ? raw.about : typeof raw.about === "string" ? [raw.about] : [])
    .map((entry) => text(entry, 60))
    .filter((entry): entry is string => !!entry && /[a-z]/i.test(entry))
    .slice(0, 2);
  const spec: SlotSpec = {
    ...(find && q && find !== "page" && find !== "image" ? { find, q, ...(text(raw.name, 24) ? { name: text(raw.name, 24)! } : {}) } : {}),
    ...(about.length ? { about } : find === "image" && q ? { about: [q] } : {}),
    ...(raw.page === true || find === "page" ? { page: true } : {}),
  };
  return spec.find || spec.about || spec.page ? spec : undefined;
}

/** 这一格要什么样的图：比例、短边至少多少、是不是照片（照片格不收标志、图标）。 */
export interface SlotShape {
  ratio: number;
  minShort: number;
  photo: boolean;
  /** 卡上的标题、要点压在这张图上（照片做底）：只收干净的照片，不收自带字的（busy）。 */
  clean?: boolean;
  /** 认一项东西的小图标（横条排行行首）：只收这一项本身的图，不收图库按描述搜来的照片。 */
  own?: boolean;
}

export function shapeOf(slot: { key: string; itemKey?: string; type: string; note?: string }, photoGround: boolean): SlotShape {
  const name = `${slot.key}.${slot.itemKey ?? ""}`.toLowerCase();
  // 门槛按这一格在卡上画多大、两倍屏够清楚就行。
  // 卡片库写了几乘几（pt）的照它；整张卡的底 174pt 见方，要 340；卡上一块配图（新闻卡、要点卡的图）240；小缩略图、头像 120。
  const drawn = /(\d{2,3})\s*[×x*]\s*(\d{2,3})/.exec(slot.note ?? "");
  const sized = drawn ? { ratio: Number(drawn[1]) / Number(drawn[2]), minShort: Math.max(96, 2 * Math.min(Number(drawn[1]), Number(drawn[2]))) } : undefined;
  if (slot.type === "avatar") return { ratio: 1, minShort: sized?.minShort ?? 120, photo: false };
  // 行首认一项的小图标：图库按描述搜来的照片配到「买东西」上是一张人像，只收这一项本身的图。
  if (/icon/.test(name)) return { ratio: 1, minShort: sized?.minShort ?? 96, photo: false, own: true };
  // 视频的封面铺满整张卡；书影音的封面竖着。都不收标志、图标（photo）。
  if (/poster/.test(name)) return { ratio: 1, minShort: 340, photo: true };
  if (/cover/.test(name)) return { ratio: sized?.ratio ?? 0.7, minShort: sized?.minShort ?? 240, photo: true };
  // 照片做底：卡上的字压在图上，图本身再带一堆字就乱。
  if (photoGround) return { ratio: 1, minShort: 340, photo: true, clean: true };
  if (sized) return { ...sized, photo: true };
  if (/thumb/.test(name)) return { ratio: 1, minShort: 120, photo: true };
  if (slot.itemKey === undefined) return { ratio: 1.6, minShort: 240, photo: true };
  return { ratio: 1, minShort: 200, photo: true };
}

/** 一张候选的图。 */
export interface SlotCandidate {
  /** 原图的地址（取来存进 R2 用）。豆瓣的封面（covers/）没有，直接用 src。 */
  upstream?: string;
  /** 不存的时候卡上用的地址（media/…、covers/…、https://…）。 */
  src: string;
  kind: string;
  from: string;
  /** 来源的分：对得上是哪样东西的高（按名字对上的目录 3、正文里的图 2.6、分享图 2.2、按描述搜的照片 1.6）。 */
  prior: number;
  ratio?: number;
  size?: ImageSize;
  /** 看着像网站统一的那张（横幅、默认分享图）。 */
  generic?: boolean;
  /**
   * 多半自带字的图：分享图（og，常是标题压在图上的海报）、App 截图、书影音的封面。这些是做好的版面，上面常常已经一堆字。
   * 正文里的图多半是现场照片，不算。
   * 卡上的字要压在图上的格子（照片做底）不收它们，见 SlotShape.clean。
   */
  busy?: boolean;
  /** 量过打得开。 */
  reachable?: boolean;
  /** 图库里按一句描述搜来的说明性照片（Openverse、维基共享资源）：不是这件事本身的图。 */
  stock?: boolean;
}

const MAX_RATIO = 2.6;
const MIN_RATIO = 0.38;

/**
 * 一张候选在这一格的分，不合适是 undefined。量不到尺寸（没去量、网站不给读）的扣一点，量过打不开的不要。
 * 分 = 来源的分 + 清楚（短边到 1600 为止，最多 0.8）- 比例差多少（对数，0.6 倍）- 像网站统一的那张（1.5）。
 */
export function scoreCandidate(candidate: SlotCandidate, shape: SlotShape): number | undefined {
  if (candidate.reachable === false) return undefined;
  if (shape.photo && (candidate.kind === "logo" || candidate.kind === "icon")) return undefined;
  // 照片做底只用这件事自己的图（原文里的、点名的那样东西）：图库按描述搜来的照片压在字下面，常和题目对不上
  //没有就用色底。
  if (shape.clean && (candidate.busy || candidate.stock || (!candidate.size && /\.(?:png|gif)(?:[?#]|$)/i.test(candidate.upstream ?? candidate.src)))) return undefined;
  if (shape.own && candidate.stock) return undefined;
  const ratio = candidate.size ? candidate.size.width / candidate.size.height : candidate.ratio;
  if (ratio !== undefined && shape.photo && (ratio > MAX_RATIO || ratio < MIN_RATIO)) return undefined;
  let score = candidate.prior;
  if (candidate.size) {
    const short = Math.min(candidate.size.width, candidate.size.height);
    if (short < shape.minShort) return undefined;
    // 照片做底：字压在图上，糊的、一片灰的图看着像没加载出来，截图、表格（无损格式）上一堆字，尺寸够也不要。
    if (shape.clean && (detailProblem(candidate.size) || looksDrawn(candidate.size))) return undefined;
    score += (Math.min(short, 1600) / 1600) * 0.8;
  } else score -= 0.8;
  if (ratio !== undefined) score -= Math.abs(Math.log(ratio / shape.ratio)) * 0.6;
  if (candidate.generic) score -= 1.5;
  return Math.round(score * 1000) / 1000;
}

/** 网站统一的分享图：文件名像默认图、横幅、站标，或者就叫 cover、share。 */
export function looksGeneric(url: string): boolean {
  const file = (url.split(/[?#]/)[0] ?? "").split("/").pop() ?? "";
  return /^(?:cover|share|default|og|og[-_]?image|banner|logo|site|wechat|weixin|thumb|placeholder)[-_.\d]*\.(?:jpe?g|png|webp)$/i.test(file) || /default|share[-_]?img|og[-_]?default|\/logo/i.test(url);
}

/** media/… 的地址原来是哪：签过名的去掉签名，解开 base64。不是 media/ 的（https、covers/）原样或 undefined。 */
export function upstreamOf(src: string): string | undefined {
  if (/^https?:\/\//.test(src)) return src;
  const encoded = /^media\/([A-Za-z0-9_-]+)(?:\.[0-9a-f]{24})?$/.exec(src)?.[1];
  if (!encoded || encoded.startsWith("s-")) return undefined;
  try {
    return atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    return undefined;
  }
}

export interface SlotContext {
  /** 这张卡的原文网址（page 的图从这里读）。 */
  pageUrl?: string;
  options?: ResolveOptions;
  /** 这张卡别的格子、同一期别的卡已经用了的图：同一张不放两次（编一期时几张卡共用一份）。 */
  used: Set<string>;
  /** 每格找的经过，一格一条「候选/量过打得开/合格」（日志用：找不到图时看是没候选、打不开还是太小）。 */
  trace?: string[];
}

/** 按一个 SlotSpec 去各处找候选（并行）。原文的网页一张卡只读一次（pages 缓存）。 */
export async function gatherCandidates(spec: SlotSpec, context: SlotContext, pages: Map<string, Promise<SlotCandidate[]>>): Promise<SlotCandidate[]> {
  const jobs: Promise<SlotCandidate[]>[] = [Promise.resolve(spec.given ?? [])];
  if (spec.find && spec.q) jobs.push(subjectCandidates(spec, context.options));
  for (const other of spec.also ?? []) jobs.push(subjectCandidates(other, context.options, 0.4));
  for (const about of spec.about ?? []) jobs.push(stockCandidates(about, context.options));
  if (spec.page && context.pageUrl) {
    if (!pages.has(context.pageUrl)) pages.set(context.pageUrl, pageCandidates(context.pageUrl, context.options));
    jobs.push(pages.get(context.pageUrl)!);
  }
  const settled = await Promise.allSettled(jobs);
  return settled.flatMap((outcome) => (outcome.status === "fulfilled" ? outcome.value : []));
}

/**
 * 真东西：照 resolve-core.ts 的来源顺序取，取到的那张就是一个候选（名字对上了才会取到）。
 * discount：不是这一格点名要的、是卡上顺带讲到的（mergeSpecs 的 also），分低一点，原文正文的图能排在它前面。
 */
async function subjectCandidates(spec: { find?: string; q?: string; name?: string }, options: ResolveOptions = {}, discount = 0): Promise<SlotCandidate[]> {
  const [asset] = await resolveFinds([{ find: spec.find!, q: spec.q!, ...(spec.name ? { name: spec.name } : {}) } as FindRef], undefined, options);
  if (!asset) return [];
  const upstream = upstreamOf(asset.src);
  // 作品的封面、App 的截图是做好的版面，自带字；人、地方、菜、产品的照片是干净的。
  const busy = asset.kind === "cover" || spec.find === "screen";
  return [{ src: asset.src, ...(upstream ? { upstream } : {}), kind: asset.kind, from: asset.from, prior: (WORKS.has(spec.find!) ? 3.2 : 3) - discount, ratio: asset.ratio, ...(busy ? { busy } : {}) }];
}

/** 说明性的照片：Openverse 和维基共享资源各拿前三张（尺寸两边的接口都给了，不用再量）。 */
async function stockCandidates(about: string, options: ResolveOptions = {}): Promise<SlotCandidate[]> {
  const look = new Lookup({ find: "image", q: about } as FindRef, undefined, options);
  const [open, commons] = await Promise.all([openverseCandidates(look).catch(() => [] as StockImage[]), commonsCandidates(look).catch(() => [] as StockImage[])]);
  // 说明性的照片只认标题里每个词都对得上的：多数词对上就收，会收进「esports arena crowd」配一张橄榄球啦啦队。
  const relevant = (hit: StockImage) => everyWordIn(about, hit.title);
  return [...open.filter(relevant).slice(0, 3), ...commons.filter(relevant).slice(0, 3)].map((hit) => {
    const height = Math.round(hit.short / Math.min(1, hit.ratio));
    const width = Math.round(height * hit.ratio);
    return { upstream: hit.url, src: mediaPath(hit.url), kind: "photo", from: hit.from, prior: 1.6 + Math.min(hit.score, 3) * 0.1, ratio: hit.ratio, size: { width, height }, reachable: undefined, stock: true };
  });
}

/** 原文的图：正文里的（按先后，第一张分高一点）和分享图。代码站自动生成的字卡不要。 */
async function pageCandidates(url: string, options: ResolveOptions = {}): Promise<SlotCandidate[]> {
  if (isAutoCard("", url)) return [];
  const meta = await fetchPageMeta(url, options.patient ? 8000 : 4000).catch(() => undefined);
  if (!meta) return [];
  const host = new URL(url).hostname.replace(/^www\./, "");
  const out: SlotCandidate[] = (meta.images ?? []).slice(0, 4).map((image, index) => ({ upstream: image, src: image, kind: "photo", from: host, prior: 2.6 - index * 0.1, generic: looksGeneric(image) }));
  if (meta.image) out.push({ upstream: meta.image.url, src: meta.image.url, kind: "photo", from: host, prior: 2.2, ratio: meta.image.ratio, generic: looksGeneric(meta.image.url), busy: true });
  return out;
}

/** 量一张候选：读文件头拿真实尺寸，顺便知道打不打得开。量过的不再量。 */
async function measure(candidate: SlotCandidate, options: ResolveOptions = {}): Promise<SlotCandidate> {
  if (candidate.reachable !== undefined || !candidate.upstream) return candidate;
  const look = new Lookup({ find: "image", q: candidate.upstream } as FindRef, undefined, options);
  const size = await probeImage(look, "量图", candidate.upstream).catch(() => undefined);
  return size ? { ...candidate, size, reachable: true } : { ...candidate, reachable: false };
}

/** 一格找到的图。 */
export interface SlotPick extends SlotCandidate {
  score: number;
}

/**
 * 找一格：候选都拿来，先按不量也能算的分排，前几名真去量（打不打得开、多大），再按量过的分挑最好的。
 * 已经被这张卡别的格子用了的不要。一张都不合适是 undefined。
 */
export async function findSlot(spec: SlotSpec, shape: SlotShape, context: SlotContext, pages: Map<string, Promise<SlotCandidate[]>> = new Map()): Promise<SlotPick | undefined> {
  const pool = (await gatherCandidates(spec, context, pages)).filter((candidate) => !context.used.has(candidate.upstream ?? candidate.src));
  // 先粗排，只量前六张：一张卡的几个格子并行，量太多张会超时。粗排只看来源和比例，不看尺寸（还没量的没有尺寸，
  // 按尺寸排会让接口自带尺寸的图库照片把原文的图、对上名字的封面挤出去）。
  const rough = pool
    .map((candidate) => ({ candidate, score: scoreCandidate({ ...candidate, size: undefined }, { ...shape, minShort: 0 }) }))
    .filter((entry): entry is { candidate: SlotCandidate; score: number } => entry.score !== undefined)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  const measured = await Promise.all(rough.map(({ candidate }) => measure(candidate, context.options)));
  let best: SlotPick | undefined;
  let fit = 0;
  for (const candidate of measured) {
    const score = scoreCandidate(candidate, shape);
    if (score === undefined) continue;
    fit += 1;
    if (!best || score > best.score) best = { ...candidate, score };
  }
  // 「候选/打得开/合格」后面记候选从哪来（来源:几张）和挑中的那张的来源：看得出截图、别家报道的图有没有参与。
  const sources = [...pool.reduce((tally, candidate) => tally.set(candidate.from, (tally.get(candidate.from) ?? 0) + 1), new Map<string, number>())].map(([from, count]) => `${from}:${count}`).join(" ");
  context.trace?.push(`${pool.length}/${measured.filter((candidate) => candidate.reachable !== false).length}/${fit}${best ? `@${best.from}` : ""}${sources ? `[${sources}]` : ""}`);
  if (best) context.used.add(best.upstream ?? best.src);
  return best;
}

/** 描述里每个实词（三个字母以上）都在图的标题里（去掉复数、ing、ed 再比）。 */
export function everyWordIn(about: string, title: string): boolean {
  const text = title.toLowerCase().replace(/[_\-|,.()]/g, " ");
  const stem = (word: string) => word.replace(/(ing|es|s|ed)$/, "");
  const words = [...new Set(about.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 3 && !["the", "and", "with", "for", "photo", "image", "picture"].includes(word)))];
  return words.length > 0 && words.every((word) => text.includes(stem(word)));
}
