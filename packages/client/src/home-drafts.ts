import type { FileRef } from "@sofy/protocol";
import { MAX_FILE_BYTES, type DraftFile, type DraftPhoto, type HomeText } from "./home-types.ts";

const MAX_ATTACHMENTS = 4;

export interface DraftHooks {
  newId(): string;
  /** 传一个文件，拿到 id。没有就是传不了。 */
  upload?(file: Blob, name: string): Promise<FileRef>;
  /** 现在连着服务端。 */
  online(): boolean;
  /** 待发的变了，出一帧。 */
  changed(): void;
}

/** 输入框上方待发的照片和文件。加不进去时返回要弹的那句话，HomeStore 去弹。 */
export class Drafts {
  photos: DraftPhoto[] = [];
  files: DraftFile[] = [];

  readonly #hooks: DraftHooks;

  constructor(hooks: DraftHooks) {
    this.#hooks = hooks;
  }

  addPhoto(photo: DraftPhoto): HomeText | null {
    if (this.photos.length >= MAX_ATTACHMENTS) return "chat.photoLimit";
    this.photos = [...this.photos, photo];
    this.#hooks.changed();
    return null;
  }

  removePhoto(id: string): void {
    this.photos = this.photos.filter((photo) => photo.id !== id);
    this.#hooks.changed();
  }

  /** 选了一个文件：马上开始传。 */
  addFile(file: Blob, name: string): HomeText | null {
    if (this.files.length >= MAX_ATTACHMENTS) return "chat.fileLimit";
    if (file.size > MAX_FILE_BYTES) return "chat.fileTooBig";
    const upload = this.#hooks.upload;
    if (!upload || !this.#hooks.online()) return "chat.fileOffline";
    const draft: DraftFile = { id: this.#hooks.newId(), name, size: file.size, state: "uploading" };
    this.files = [...this.files, draft];
    this.#hooks.changed();
    const settle = (patch: Partial<DraftFile>) => {
      // 传完之前他已经拿掉了，或者这句已经发了：不用再管。
      if (!this.files.some((item) => item.id === draft.id)) return;
      this.files = this.files.map((item) => (item.id === draft.id ? { ...item, ...patch } : item));
      this.#hooks.changed();
    };
    upload(file, name).then(
      (ref) => settle({ state: "ready", ref }),
      () => settle({ state: "failed" }),
    );
    return null;
  }

  removeFile(id: string): void {
    this.files = this.files.filter((file) => file.id !== id);
    this.#hooks.changed();
  }

  /** 还不能发的原因：有文件没传完、传坏了。能发返回 null。 */
  blocked(): HomeText | null {
    if (this.files.some((file) => file.state === "uploading")) return "chat.fileUploading";
    if (this.files.some((file) => file.state === "failed")) return "chat.fileFailed";
    return null;
  }

  /** 发出去了：都清掉（不出帧，跟着发的那一帧走）。 */
  clear(): void {
    this.photos = [];
    this.files = [];
  }
}
