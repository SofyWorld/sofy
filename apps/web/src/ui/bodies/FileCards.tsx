/**
 * 文件在对话里的样子（照 iPhone 的 Files/FileCards.swift）：一页折了角的纸、文件名、类型和大小，点一下打开阅读器。
 * 他发来的文件是浅灰底的一块（FileTile，靠右排在他的话上面）；Sofy 整理好递给他的资料是一张卡（DocumentCard）。
 */
import type { FileRef } from "@sofy/protocol";
import { useState } from "react";
import type { SofyApi } from "@sofy/client/api";
import { t } from "../i18n.ts";
import { Glyph } from "../kit/Glyph.tsx";
import { BodyShell, ChipButton } from "./CardShell.tsx";
import { FileGlyph, FileRowLabel, fileSubtitle } from "./FileParts.tsx";
import { FileReaderSheet } from "./FileReader.tsx";
import { fileTitle, knownKind } from "@sofy/client/bodies/files";
import "./bodies.css";

/** 他发来的一个文件：浅灰底，最宽 280，靠右。点一下全屏读。 */
export function FileTile(props: { file: FileRef; api: SofyApi }) {
  const [open, setOpen] = useState(false);
  const subtitle = fileSubtitle(props.file);
  return (
    <>
      <button
        type="button"
        className="file-tile pressable"
        onClick={() => setOpen(true)}
        aria-label={t("file.a11y", { name: props.file.name, subtitle })}
        aria-haspopup="dialog"
      >
        <FileRowLabel name={props.file.name} kind={knownKind(props.file.kind)} subtitle={subtitle} />
      </button>
      <FileReaderSheet file={props.file} api={props.api} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Sofy 整理好递给他的资料：一张卡，标题是资料名，下面一句是什么，点卡或"打开"全屏读。 */
export function DocumentCard(props: { file: FileRef; summary?: string; api: SofyApi }) {
  const [open, setOpen] = useState(false);
  const show = () => setOpen(true);
  return (
    <>
      <BodyShell
        className="document-card"
        eyebrow={t("file.organized")}
        title={fileTitle(props.file.name)}
        detail={props.summary}
        onClick={show}
        actions={<ChipButton title={t("file.open")} icon={<Glyph name="search" size={14} />} primary onClick={show} />}
      >
        <div className="document-file">
          <FileGlyph kind={knownKind(props.file.kind)} size={34} />
          <span className="document-subtitle">{fileSubtitle(props.file)}</span>
        </div>
      </BodyShell>
      <FileReaderSheet file={props.file} api={props.api} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
