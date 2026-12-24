import type { SofyApi } from "@sofy/client/api";
import type { DraftPhoto } from "@sofy/client/home";

/** 长边最多 1280、JPEG 质量 0.7：和 iPhone 的 DraftPhoto.make 一样，太大的图模型看不过来，也会把消息撑爆。 */
const LONGEST = 1280;
const QUALITY = 0.7;

/**
 * 选好、拍好、拖进来、粘贴进来的一张图：按 EXIF 摆正，缩小，压成 JPEG，带一份 base64 发给 Sofy。
 * 浏览器读不出来的格式（Chrome 里的 HEIC 之类）返回 null。
 */
export async function draftPhoto(file: Blob): Promise<DraftPhoto | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height, 1));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    return null;
  }
  // 透明的 PNG 压成 JPEG 会是黑底：先垫白。
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
  if (!jpeg) return null;
  const data = await base64(jpeg);
  if (!data) return null;
  return { id: crypto.randomUUID(), url: URL.createObjectURL(jpeg), width, height, data };
}

/** 头像：从中间裁成正方形，边长不超过 512 的 JPEG，base64（和 iPhone 换头像一样）。读不出来返回 null。 */
export async function avatarJPEG(file: Blob): Promise<string | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  const crop = Math.min(bitmap.width, bitmap.height);
  const side = Math.max(1, Math.min(512, crop));
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    return null;
  }
  context.fillStyle = "#fff";
  context.fillRect(0, 0, side, side);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, side, side);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return jpeg ? base64(jpeg) : null;
}

/** 是不是图（选文件、拖进来的时候，图当照片发，Sofy 直接看图；别的当文件传）。 */
export function isImage(file: File): boolean {
  if (file.type) return file.type.startsWith("image/") && file.type !== "image/svg+xml";
  return /\.(jpe?g|png|gif|webp|heic|heif|bmp|avif)$/i.test(file.name);
}

function base64(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : "";
      const comma = url.indexOf(",");
      resolve(comma >= 0 ? url.slice(comma + 1) : null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}

const loadedPhotos = new Map<string, string>();
const loadingPhotos = new Map<string, Promise<string>>();

/** 后端存着的一张照片（对话里的、他的头像）：带着登录去取（/images/<id>），取过的这次打开都记着。 */
export function photoURL(api: SofyApi, id: string): Promise<string> {
  const loading =
    loadingPhotos.get(id) ??
    api.image(id).then((blob) => {
      const url = URL.createObjectURL(blob);
      loadedPhotos.set(id, url);
      return url;
    });
  loadingPhotos.set(id, loading);
  loading.catch(() => loadingPhotos.delete(id));
  return loading;
}

/** 这次打开已经取过的照片，没取过是 undefined。 */
export function loadedPhoto(id: string): string | undefined {
  return loadedPhotos.get(id);
}
