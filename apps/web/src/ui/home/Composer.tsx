import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DraftFile, DraftPhoto, HomeSnapshot, HomeStore } from "@sofy/client/home";
import { useBackLayer } from "../back.ts";
import { FileRowLabel, fileSubtitle } from "../bodies/index.ts";
import { t, type MessageId } from "../i18n.ts";
import { Glyph } from "../kit/Glyph.tsx";
import { ClayObject } from "../kit/kit.tsx";
import { draftPhoto, isImage } from "./photos.ts";

/** 一次最多带几样（和 iPhone、服务端一样）。 */
const MAX_PICK = 4;

/**
 * 选好、拖进来、粘贴进来的几样：图当照片发（Sofy 直接看图），别的当文件传（选好就开始传）。
 * 浏览器读不出来的图（Chrome 里的 HEIC）说一声。
 */
export async function attachFiles(store: HomeStore, files: readonly File[]): Promise<void> {
  for (const file of files.slice(0, MAX_PICK)) {
    if (isImage(file)) {
      const photo = await draftPhoto(file);
      if (photo) store.addPhoto(photo);
      else store.toast(t("composer.photoUnreadable"));
    } else {
      store.addFile(file, file.name);
    }
  }
}

/** 手指点的设备（手机、平板）：加号里多一个「拍一张」，回车照样发，发完收起键盘。 */
const touchFirst = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;

/**
 * 底部（照 iPhone 的 Composer）：左边独立的加号玻璃圆按钮，右边玻璃输入框，里面最右是墨色圆钮：
 * 有字（或者有待发的照片、文件）是发送；Sofy 正在回话是停下；都没有时是灰的发送。
 * 网页版没有按住说话：语音在安卓壳里接上系统的录音再做。
 */
export function Composer(props: {
  name: string;
  store: HomeStore;
  snapshot: HomeSnapshot;
  onDraftChange: (hasText: boolean) => void;
}) {
  const { store, snapshot } = props;
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const hasDraft = text.trim() !== "" || snapshot.draftPhotos.length > 0 || snapshot.draftFiles.length > 0;
  const action: "send" | "stop" | "idle" = hasDraft ? "send" : snapshot.replying ? "stop" : "idle";

  const onDraftChange = useRef(props.onDraftChange);
  onDraftChange.current = props.onDraftChange;
  const hasText = text.trim() !== "";
  useEffect(() => onDraftChange.current(hasText), [hasText]);

  // 主控台里点了「说说最近在忙什么」这类：开头写进输入框，光标停在最后，键盘弹起，他接着说完，不替他发。
  const prefillTick = snapshot.prefill?.tick ?? 0;
  useEffect(() => {
    const prefill = snapshot.prefill;
    if (!prefill) return;
    setText(prefill.text);
    const element = field.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    requestAnimationFrame(() => element.setSelectionRange(prefill.text.length, prefill.text.length));
    // 只在开头变了的那一下写，他之后改的字不被盖掉。
  }, [prefillTick]);

  // 跟着字长高，最多十行；屏幕矮（键盘起来了）时少几行，不超过可见区域的三成（CSS 里的 max-height）。
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [text]);

  const send = () => {
    if (!store.say(text)) return;
    setText("");
    // 手机上发出去就收起键盘：底下腾出地方看 Sofy 回话。电脑上留着光标接着打。
    if (touchFirst) field.current?.blur();
  };

  const primary = () => {
    if (action === "send") send();
    else if (action === "stop") store.stop();
  };

  return (
    <>
      {snapshot.draftPhotos.length > 0 ? <PhotoStrip photos={snapshot.draftPhotos} onRemove={(photo) => store.removePhoto(photo.id)} /> : null}
      {snapshot.draftFiles.length > 0 ? <FileStrip files={snapshot.draftFiles} onRemove={(file) => store.removeFile(file.id)} /> : null}
      <div className="composer">
        <AttachButton
          onPick={(files) => {
            void attachFiles(store, files);
            if (!touchFirst) field.current?.focus();
          }}
        />
        <div className="composer-field glass">
          <textarea
            ref={field}
            rows={1}
            value={text}
            placeholder={t("composer.placeholder", { name: props.name })}
            aria-label={t("composer.placeholder", { name: props.name })}
            enterKeyHint="send"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              // 打拼音、假名时的回车是选字，不是发送。
              if (event.key !== "Enter" || event.shiftKey || event.altKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              send();
            }}
            onPaste={(event) => {
              const files = [...event.clipboardData.files];
              if (files.length === 0) return;
              event.preventDefault();
              void attachFiles(store, files);
            }}
          />
          <button
            type="button"
            className="composer-send pressable"
            disabled={action === "idle"}
            onClick={primary}
            aria-label={t(action === "stop" ? "composer.stop" : "composer.send")}
            title={t(action === "stop" ? "composer.stop" : "composer.send")}
          >
            {action === "stop" ? <span className="stop-square" /> : <Glyph name="send" size={20} />}
          </button>
        </div>
      </div>
    </>
  );
}

/** 加号点开一个托盘：照片、拍一张（手机上）、文件，一样一件黏土物件。 */
function AttachButton(props: { onPick: (files: File[]) => void }) {
  const [open, setOpen] = useState(false);
  useBackLayer(open, () => setOpen(false));
  const anchor = useRef<HTMLDivElement>(null);
  const inputs = { photos: useRef<HTMLInputElement>(null), camera: useRef<HTMLInputElement>(null), files: useRef<HTMLInputElement>(null) };

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event instanceof PointerEvent && anchor.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const sources: { key: keyof typeof inputs; object: string; title: MessageId }[] = [
    { key: "photos", object: "photos", title: "composer.photos" },
    ...(touchFirst ? [{ key: "camera" as const, object: "camera", title: "composer.camera" as const }] : []),
    { key: "files", object: "folder", title: "composer.files" },
  ];

  const picked = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    // 清掉，同一个文件拿掉以后还能再选一次。
    input.value = "";
    if (files.length > 0) props.onPick(files);
  };

  return (
    <div className="attach-anchor" ref={anchor}>
      <button
        type="button"
        className="glass glass-circle pressable composer-add"
        aria-label={t("composer.add")}
        title={t("composer.add")}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Glyph name="plus" size={22} />
      </button>
      {open ? (
        <div className="attach-tray glass" role="menu">
          {sources.map((source) => (
            <button
              key={source.key}
              type="button"
              role="menuitem"
              className="attach-item pressable"
              onClick={() => {
                setOpen(false);
                inputs[source.key].current?.click();
              }}
            >
              <ClayObject name={source.object} size={52} />
              <span>{t(source.title)}</span>
            </button>
          ))}
        </div>
      ) : null}
      <input ref={inputs.photos} type="file" accept="image/*" multiple hidden onChange={(event) => picked(event.currentTarget)} />
      <input ref={inputs.camera} type="file" accept="image/*" capture="environment" hidden onChange={(event) => picked(event.currentTarget)} />
      <input ref={inputs.files} type="file" multiple hidden onChange={(event) => picked(event.currentTarget)} />
    </div>
  );
}

/** 输入框上方待发的照片，右上角一个叉拿掉。 */
function PhotoStrip(props: { photos: readonly DraftPhoto[]; onRemove: (photo: DraftPhoto) => void }) {
  return (
    <div className="draft-strip">
      {props.photos.map((photo) => (
        <div key={photo.id} className="draft-photo">
          <img src={photo.url} alt="" draggable={false} />
          <button
            type="button"
            className="draft-remove pressable"
            aria-label={t("composer.removePhoto")}
            title={t("composer.removePhoto")}
            onClick={() => {
              URL.revokeObjectURL(photo.url);
              props.onRemove(photo);
            }}
          >
            <Glyph name="close" size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** 输入框上方待发的文件：传的时候转圈，传坏了标红，右上角的叉拿掉。 */
function FileStrip(props: { files: readonly DraftFile[]; onRemove: (file: DraftFile) => void }) {
  return (
    <div className="draft-strip">
      {props.files.map((file) => (
        <div key={file.id} className={`draft-file ${file.state === "failed" ? "failed" : ""}`}>
          <FileRowLabel
            name={file.name}
            kind={file.ref?.kind ?? null}
            subtitle={file.state === "uploading" ? t("composer.uploading") : file.state === "failed" || !file.ref ? t("composer.uploadFailed") : fileSubtitle(file.ref)}
          />
          {file.state === "uploading" ? <span className="spinner" aria-hidden /> : null}
          <button type="button" className="draft-remove pressable" aria-label={t("composer.removeFile")} title={t("composer.removeFile")} onClick={() => props.onRemove(file)}>
            <Glyph name="close" size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}
