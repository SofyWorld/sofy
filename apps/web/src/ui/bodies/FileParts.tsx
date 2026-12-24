/**
 * 文件卡上的零件（照 iPhone 的 Files/FileCards.swift、FileModels.swift）：第二行的字、一页折了角的纸、图标加两行字。
 * 对话里的文件、资料卡、阅读器、输入框上方待发的文件都用它们。
 */
import type { FileKind, FileRef } from "@sofy/protocol";
import { useLayoutEffect, useRef, useState } from "react";
import { locale, t } from "../i18n.ts";
import { formatBytes, middleEllipsis, subtitleParts } from "@sofy/client/bodies/files";
import { FileKindSymbol } from "./glyphs.tsx";
import "./bodies.css";

/** 文件卡第二行："PDF，12 页，2.3 MB"。整句一个翻译串，分隔符跟着语言走。 */
export function fileSubtitle(file: FileRef): string {
  const parts = subtitleParts(file);
  const type = "literal" in parts.type ? parts.type.literal : kindLabel(parts.type.kind);
  const size = formatBytes(file.size, locale);
  if (parts.pages === null) return t("file.subtitle", { type, size });
  return t(parts.slides ? "file.subtitleSlides" : "file.subtitlePages", { type, pages: parts.pages, size });
}

/** 文件卡上的类型名。 */
function kindLabel(kind: FileKind): string {
  switch (kind) {
    case "pdf":
      return "PDF";
    case "markdown":
      return "Markdown";
    case "rtf":
      return "RTF";
    case "html":
      return t("file.kind.html");
    case "text":
      return t("file.kind.text");
    case "code":
      return t("file.kind.code");
    case "csv":
    case "excel":
      return t("file.kind.table");
    case "word":
      return t("file.kind.word");
    case "powerpoint":
      return t("file.kind.slides");
    case "epub":
      return t("file.kind.ebook");
    case "other":
      return t("file.kind.other");
  }
}

/** 一页折了角的纸，中间是类型的符号。宽是高的 0.8；kind 是 null 时（还在传）画一页空白的纸。 */
export function FileGlyph(props: { kind: FileKind | null; size?: number }) {
  const size = props.size ?? 40;
  const w = size * 0.8;
  const h = size;
  const fold = w * 0.28;
  const r = w * 0.12;
  const n = (value: number) => Math.round(value * 100) / 100;
  const d =
    `M${n(r)} 0L${n(w - fold)} 0L${n(w)} ${n(fold)}L${n(w)} ${n(h - r)}Q${n(w)} ${n(h)} ${n(w - r)} ${n(h)}` +
    `L${n(r)} ${n(h)}Q0 ${n(h)} 0 ${n(h - r)}L0 ${n(r)}Q0 0 ${n(r)} 0Z`;
  return (
    <span className="file-glyph" style={{ width: w, height: h }} aria-hidden>
      <svg className="file-glyph-page" width={n(w)} height={h} viewBox={`0 0 ${n(w)} ${h}`}>
        <path d={d} />
      </svg>
      <FileKindSymbol kind={props.kind} size={size * 0.44} className="file-glyph-symbol" style={{ transform: `translateY(${n(size * 0.04)}px)` }} />
    </span>
  );
}

/** 图标加两行字：文件名（最多两行，太长从中间截、留住扩展名）和类型、大小。 */
export function FileRowLabel(props: { name: string; kind: FileKind | null; subtitle: string }) {
  return (
    <span className="file-row">
      <FileGlyph kind={props.kind} />
      <span className="file-row-text">
        <MiddleTruncated className="file-row-name" text={props.name} lines={2} />
        <span className="file-row-subtitle">{props.subtitle}</span>
      </span>
    </span>
  );
}

/**
 * 最多 lines 行，放不下从中间截掉（iPhone 的 .truncationMode(.middle)）：按这一栏的宽和字体量出能留几个字。
 * 量不准时还有 CSS 的行数限制兜着。
 */
function MiddleTruncated(props: { text: string; lines: number; className?: string }) {
  const element = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(props.text);
  useLayoutEffect(() => {
    const span = element.current;
    if (!span) return;
    const fit = () => {
      const width = span.clientWidth;
      const context = measuringContext();
      if (!width || !context) return setShown(props.text);
      const style = getComputedStyle(span);
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const fontSize = Number.parseFloat(style.fontSize) || 16;
      // 一行接一行折，每行末尾大概要空出一个字。
      const budget = width * props.lines - fontSize * (props.lines - 1) - 2;
      if (context.measureText(props.text).width <= budget) return setShown(props.text);
      let low = 1;
      let high = [...props.text].length - 1;
      let best = middleEllipsis(props.text, 1);
      while (low <= high) {
        const keep = (low + high) >> 1;
        const candidate = middleEllipsis(props.text, keep);
        if (context.measureText(candidate).width <= budget) {
          best = candidate;
          low = keep + 1;
        } else {
          high = keep - 1;
        }
      }
      setShown(best);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(span);
    return () => observer.disconnect();
  }, [props.text, props.lines]);
  return (
    <span ref={element} className={props.className} title={shown === props.text ? undefined : props.text}>
      {shown}
    </span>
  );
}

let measuring: CanvasRenderingContext2D | null | undefined;

function measuringContext(): CanvasRenderingContext2D | null {
  if (measuring === undefined) measuring = document.createElement("canvas").getContext("2d");
  return measuring;
}
