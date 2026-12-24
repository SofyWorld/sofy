import type { Lookup } from "./lookup.ts";

/**
 * 卡上的图够不够清楚。以前拿到就用：网页的分享图常是 300 来像素的小图，
 * 放到 174pt 宽的卡上（三倍屏要 522px）是糊的。现在先把常见网站地址里的缩放参数去掉换原图，再读文件头量真实尺寸，太小、太扁太长的不要。
 * 量的时候只要前 64KB（尺寸写在文件头里），请求带 Range，不支持的网站也只读这么多就停。
 */

/** 照片、海报短边至少多少像素：卡 174pt，三倍屏铺满要 522，再小一点看得过去。 */
export const MIN_SHORT_SIDE = 480;
/** 太扁太长的图放进方卡里只剩一条：宽高比在这个范围外的不要。 */
export const MAX_RATIO = 2.6;
export const MIN_RATIO = 0.38;
const PROBE_BYTES = 65_536;

export interface ImageSize {
  width: number;
  height: number;
  /** 整个文件多少字节（量图时从 Content-Range、Content-Length 读；读不到没有）。 */
  bytes?: number;
  /** 文件格式（按文件头认）。 */
  format?: "jpeg" | "png" | "webp" | "gif";
  /** 无损压缩（PNG、GIF、无损的 WebP）：截图、表格、示意图存成这样，照片几乎都是有损的 JPEG、WebP。 */
  lossless?: boolean;
}

/**
 * 是不是截图、表格、示意图这类带字的版面：存成无损格式的就是（文章站正文里的表格、界面截图都是 PNG，照片是 JPEG）。
 * 照片做底、卡上的字压在上面的格子不收。
 */
export function looksDrawn(size: ImageSize): boolean {
  return size.lossless === true;
}

/**
 * 每个像素至少几字节才算有细节：压缩后的大小是图里有多少细节的现成量法，糊的、一片灰的图压得特别小
 * 正常照片 JPEG 每像素 0.15 到 0.3 字节，WebP 省三四成；放大过的小图、模糊图、大片纯色在 0.02 上下。GIF 不量。
 */
const MIN_BYTES_PER_PIXEL = { jpeg: 0.03, png: 0.03, webp: 0.018 } as const;

/** 图太糊或太空（细节太少）：照片做底、字压在上面的格子不收。不知道大小、格式的不判。 */
export function detailProblem(size: ImageSize): "flat" | undefined {
  if (!size.bytes || !size.format || size.format === "gif") return undefined;
  return size.bytes / (size.width * size.height) < MIN_BYTES_PER_PIXEL[size.format] ? "flat" : undefined;
}

/** 按文件头认格式。 */
export function imageFormat(bytes: Uint8Array): ImageSize["format"] {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpeg";
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return "gif";
  if (bytes.length >= 12 && text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 4) === "WEBP") return "webp";
  return undefined;
}

/** 整个文件多大：206 看 Content-Range 的总数，200 看 Content-Length。 */
export function totalBytes(response: Pick<Response, "status" | "headers">): number | undefined {
  const range = /\/(\d+)\s*$/.exec(response.headers.get("content-range") ?? "")?.[1];
  if (range) return Number(range);
  const length = Number(response.headers.get("content-length"));
  return response.status === 200 && length > 0 ? length : undefined;
}

/** 从文件头读宽高：JPEG（SOF 段）、PNG（IHDR）、WebP（VP8 / VP8L / VP8X）、GIF。认不出就是 undefined。 */
export function imageSize(bytes: Uint8Array): ImageSize | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = (index: number) => bytes[index] ?? 0;
  if (bytes.length >= 24 && at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return { width: view.getUint32(16), height: view.getUint32(20) };
  if (bytes.length >= 10 && at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46) return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (bytes.length >= 30 && text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 4) === "WEBP") {
    const chunk = text(bytes, 12, 4);
    if (chunk === "VP8 ") return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = view.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") return { width: 1 + (at(24) | (at(25) << 8) | (at(26) << 16)), height: 1 + (at(27) | (at(28) << 8) | (at(29) << 16)) };
    return undefined;
  }
  if (at(0) === 0xff && at(1) === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (at(offset) !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = at(offset + 1);
      // SOF0–SOF15，去掉 DHT（C4）、JPG（C8）、DAC（CC）。
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      offset += 2 + view.getUint16(offset + 2);
    }
  }
  return undefined;
}

function text(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

/** 尺寸为什么不行：太小、太扁、太长。行就是 undefined。 */
export function sizeProblem(size: ImageSize, minShort = MIN_SHORT_SIDE): "small" | "strip" | undefined {
  if (Math.min(size.width, size.height) < minShort) return "small";
  const ratio = size.width / size.height;
  return ratio > MAX_RATIO || ratio < MIN_RATIO ? "strip" : undefined;
}

/**
 * 常见网站的图地址里带着缩放参数，去掉就是原图（或大图）。只改认得的写法，改不了就原样。候选按先后试，第一个是最大的。
 * B站 @100w_100h；微博 /thumb150/、/orj360/、/mw690/ → /large/；WordPress -300x200.jpg；WordPress 的图床 ?resize=、?w=；
 * 知乎 _b、_r 之外的小尺寸；YouTube 的封面换成 1280 的 maxresdefault（不是每段都有，没有时回 hqdefault）；苹果目录的尺寸改大。
 */
export function largerVariants(url: string): string[] {
  const out: string[] = [];
  const add = (candidate: string) => {
    if (candidate !== url && !out.includes(candidate)) out.push(candidate);
  };
  if (/^https?:\/\/i\d\.hdslb\.com\//.test(url)) add(url.replace(/@[^/]*$/, ""));
  if (/sinaimg\.cn\//.test(url)) add(url.replace(/\/(?:thumb\d+|orj\d+|mw\d+|bmiddle|small|square|thumbnail|wap\d+)\//, "/large/"));
  if (/\/wp-content\/uploads\//.test(url)) add(url.replace(/-\d{2,4}x\d{2,4}(\.(?:jpe?g|png|webp))(\?.*)?$/i, "$1"));
  if (/^https?:\/\/i\d\.wp\.com\//.test(url) || /[?&](?:resize|fit|w)=\d/.test(url)) add(url.replace(/[?&](?:resize|fit|w|h|width|height)=[^&]*/g, "").replace(/\?$/, ""));
  if (/zhimg\.com\//.test(url)) add(url.replace(/_(?:xs|s|m|l|xl|hd|ipico|xld|qhd|720w|200x0|250x0|xll)\.(jpe?g|png|webp)/, "_r.$1"));
  if (/^https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/(?:hq|mq|sd)default\.jpg$/.test(url)) add(url.replace(/\/\w+default\.jpg$/, "/maxresdefault.jpg"));
  if (/mzstatic\.com\//.test(url)) add(url.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)$/, "/1200x1200bb.jpg"));
  return out;
}

/** 量一张图：读前 64KB 拿尺寸。读不到（出错、不是图）是 undefined，原因记在 look 里。 */
export async function probeImage(look: Lookup, source: string, url: string, headers: Record<string, string> = {}): Promise<ImageSize | undefined> {
  const response = await look.get(source, url, { range: `bytes=0-${PROBE_BYTES - 1}`, ...headers });
  if (!response) return undefined;
  if (!/^image\//i.test(response.headers.get("content-type") ?? "image/")) {
    void response.body?.cancel();
    look.note(source, "不是图片", "not_image");
    return undefined;
  }
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (length < PROBE_BYTES) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.byteLength;
  }
  void reader.cancel().catch(() => undefined);
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const size = imageSize(bytes);
  if (!size) {
    look.note(source, "读不出尺寸", "no_size");
    return undefined;
  }
  const total = totalBytes(response);
  const format = imageFormat(bytes);
  const lossless = format === "png" || format === "gif" || (format === "webp" && text(bytes, 12, 4) === "VP8L");
  return { ...size, ...(total ? { bytes: total } : {}), ...(format ? { format, lossless } : {}) };
}

/**
 * 挑这张图最清楚的那个地址：先试去掉缩放参数的大图，量得到又够大就用它；再量原地址。都量过了还太小、太扁，就不要（undefined）。
 * 量不出尺寸（网站不给读、不是常见格式）时照旧用原地址，比没图好：这时 size 是 undefined。
 */
export async function bestVariant(look: Lookup, source: string, url: string, options: { minShort?: number; headers?: Record<string, string> } = {}): Promise<{ url: string; size?: ImageSize } | undefined> {
  for (const candidate of largerVariants(url)) {
    const size = await probeImage(look, source, candidate, options.headers);
    if (size && !sizeProblem(size, options.minShort)) return { url: candidate, size };
  }
  const size = await probeImage(look, source, url, options.headers);
  if (!size) return { url };
  const problem = sizeProblem(size, options.minShort);
  if (problem) {
    look.note(source, problem === "small" ? `图太小：${size.width}×${size.height}` : `图太扁或太长：${size.width}×${size.height}`, problem === "small" ? "small_image" : "strip_image");
    return undefined;
  }
  return { url, size };
}

export function ratioOf(size: ImageSize): number {
  return Math.round((size.width / size.height) * 1000) / 1000;
}
