import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Lookup } from "./lookup.ts";
import { resting } from "./resolve-core.ts";
import { bestVariant, imageSize, largerVariants, sizeProblem, detailProblem, imageFormat, totalBytes } from "./quality.ts";
import { commonsScore } from "./wiki.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  resting.clear();
});

function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function jpeg(width: number, height: number): Uint8Array {
  // SOI，一个 APP0 段（长 16），再是 SOF0：长度、精度、高、宽。
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...new Array(14).fill(0), 0xff, 0xc0, 0, 17, 8, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const view = new DataView(bytes.buffer);
  view.setUint16(25, height);
  view.setUint16(27, width);
  return bytes;
}

test("从文件头读出宽高：PNG、JPEG、GIF、WebP", () => {
  assert.deepEqual(imageSize(png(1200, 800)), { width: 1200, height: 800 });
  assert.deepEqual(imageSize(jpeg(1280, 720)), { width: 1280, height: 720 });
  assert.deepEqual(imageSize(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 0x01, 0xf0, 0x00])), { width: 320, height: 240 });
  const webp = new Uint8Array(30);
  webp.set([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBPVP8X")]);
  webp.set([0x7f, 0x02, 0x00, 0xdf, 0x01, 0x00], 24);
  assert.deepEqual(imageSize(webp), { width: 640, height: 480 });
  assert.equal(imageSize(new Uint8Array([1, 2, 3])), undefined);
});

test("太小、太扁太长的不要", () => {
  assert.equal(sizeProblem({ width: 300, height: 200 }), "small");
  assert.equal(sizeProblem({ width: 3000, height: 600 }), "strip");
  assert.equal(sizeProblem({ width: 1200, height: 800 }), undefined);
});

test("认得的网站去掉缩放参数换原图", () => {
  assert.deepEqual(largerVariants("https://i0.hdslb.com/bfs/archive/a.jpg@320w_200h"), ["https://i0.hdslb.com/bfs/archive/a.jpg"]);
  assert.deepEqual(largerVariants("https://wx1.sinaimg.cn/orj360/abc.jpg"), ["https://wx1.sinaimg.cn/large/abc.jpg"]);
  assert.deepEqual(largerVariants("https://site.com/wp-content/uploads/2026/11/photo-300x200.jpg"), ["https://site.com/wp-content/uploads/2026/11/photo.jpg"]);
  assert.deepEqual(largerVariants("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"), ["https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg"]);
  assert.deepEqual(largerVariants("https://example.com/a.jpg"), []);
});

function serve(images: Record<string, Uint8Array | number>): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    asked.push(url);
    const image = images[url];
    if (image === undefined || typeof image === "number") return new Response("", { status: image ?? 404 });
    return new Response(image, { status: 206, headers: { "content-type": "image/png" } });
  }) as typeof fetch;
  return asked;
}

const look = () => new Lookup({ find: "page", q: "https://news.example.com/a", name: "" });

test("小图换成原图；原图没有就量原地址，太小就不要", async () => {
  serve({ "https://wx1.sinaimg.cn/large/a.jpg": png(1600, 1000), "https://wx1.sinaimg.cn/orj360/a.jpg": png(360, 225) });
  assert.deepEqual(await bestVariant(look(), "网页配图", "https://wx1.sinaimg.cn/orj360/a.jpg"), { url: "https://wx1.sinaimg.cn/large/a.jpg", size: { width: 1600, height: 1000, format: "png", lossless: true } });
  serve({ "https://wx1.sinaimg.cn/orj360/b.jpg": png(360, 225) });
  const small = look();
  assert.equal(await bestVariant(small, "网页配图", "https://wx1.sinaimg.cn/orj360/b.jpg"), undefined);
  assert.ok(small.reasons.includes("网页配图:small_image"));
});

test("量不出尺寸时照旧用原地址", async () => {
  serve({});
  assert.deepEqual(await bestVariant(look(), "网页配图", "https://example.com/a.jpg"), { url: "https://example.com/a.jpg" });
});

test("维基共享资源：精选、优质的图分高，再看原图多大", () => {
  assert.ok(commonsScore("Featured pictures on Wikimedia Commons", 800) > commonsScore("Quality images", 2000));
  assert.ok(commonsScore("Quality images", 800) > commonsScore("Food", 4000));
  assert.ok(commonsScore("", 2000) > commonsScore("", 900));
});

test("认图片格式看文件开头，不看对方写的类型", async () => {
  const { sniffImage } = await import("./media.ts");
  assert.equal(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), "image/webp");
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffImage(new TextEncoder().encode("<html>")), undefined);
});

test("图太糊、一片灰（压缩后每个像素的字节太少）照片底不收；量不到大小、GIF 不判", () => {
  assert.equal(detailProblem({ width: 1200, height: 800, bytes: 180_000, format: "jpeg" }), undefined);
  assert.equal(detailProblem({ width: 1200, height: 800, bytes: 18_000, format: "jpeg" }), "flat", "放大过的模糊图");
  assert.equal(detailProblem({ width: 1200, height: 800, bytes: 40_000, format: "webp" }), undefined);
  assert.equal(detailProblem({ width: 1200, height: 800, bytes: 12_000, format: "webp" }), "flat");
  assert.equal(detailProblem({ width: 1200, height: 800 }), undefined);
  assert.equal(detailProblem({ width: 1200, height: 800, bytes: 1000, format: "gif" }), undefined);
});

test("文件总大小从 Content-Range 或 200 的 Content-Length 读，格式按文件头认", () => {
  assert.equal(totalBytes({ status: 206, headers: new Headers({ "content-range": "bytes 0-65535/241337" }) }), 241337);
  assert.equal(totalBytes({ status: 200, headers: new Headers({ "content-length": "5120" }) }), 5120);
  assert.equal(totalBytes({ status: 206, headers: new Headers({ "content-length": "65536" }) }), undefined, "只是这一段的长度");
  assert.equal(imageFormat(new Uint8Array([0xff, 0xd8, 0xff])), "jpeg");
  assert.equal(imageFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), "png");
  assert.equal(imageFormat(new Uint8Array([1, 2])), undefined);
});
