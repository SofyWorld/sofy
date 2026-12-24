/**
 * 点开一个文件全屏读（照 iPhone 的 Files/FileReader.swift）：Markdown、文本、代码、表格自己排版；
 * PDF 交给浏览器自己的阅读器；图片直接显示；网页关在不跑脚本、不联网的 iframe 里；
 * Word、Excel、PPT 这些网页上看不了，给一个下载（iPhone 上交给系统的 QuickLook）。
 * 左上角分享（手机上，浏览器能分享文件时）或者下载，文件名是原来的名字。
 * 取过的原件在内存里留几份，同一个文件再打开不用再取。
 */
import type { FileRef } from "@sofy/protocol";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, type SofyApi } from "@sofy/client/api";
import { lang, t } from "../i18n.ts";
import { Sheet } from "../kit/kit.tsx";
import { Glyph } from "../kit/Glyph.tsx";
import { ChipButton } from "./CardShell.tsx";
import { columnWidths, parseCSV, type CSVTableData } from "@sofy/client/bodies/csv";
import { FileGlyph, fileSubtitle } from "./FileParts.tsx";
import { decodeFileText, displayType, fileExt, fileTitle, isImageFile, knownKind, prettyJSON, textParagraphs } from "@sofy/client/bodies/files";
import { MarkdownView } from "./MarkdownView.tsx";
import { openableLink } from "@sofy/client/bodies/page-document";
import "./bodies.css";

export function FileReaderSheet(props: { file: FileRef; api: SofyApi; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={props.open} onClose={props.onClose} label={fileTitle(props.file.name)}>
      {props.open && <FileReader file={props.file} api={props.api} />}
    </Sheet>
  );
}

type Phase = { kind: "loading" } | { kind: "ready"; blob: Blob; url: string } | { kind: "failed"; message: string };

/** 最近取过的几份原件（按文件 id）。 */
const cache = new Map<string, Blob>();
const CACHE_LIMIT = 8;

async function loadFile(api: SofyApi, file: FileRef): Promise<Blob> {
  const cached = cache.get(file.id);
  if (cached) return cached;
  const fetched = await api.file(file.id);
  const type = displayType(file, fetched.type);
  const blob = fetched.type === type ? fetched : new Blob([fetched], { type });
  cache.set(file.id, blob);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return blob;
}

/** 取不下来时说什么（照 iPhone 的 FileTransfer）：没连上、找不到了，其余带上状态码。 */
function failure(error: unknown): string {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 0) return t("file.offline");
  if (status === 404) return t("file.notFound");
  return t("file.fetchFailed", { status: String(status) });
}

function FileReader(props: { file: FileRef; api: SofyApi }) {
  const { file, api } = props;
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });

  useEffect(() => {
    let alive = true;
    let url: string | null = null;
    setPhase({ kind: "loading" });
    loadFile(api, file).then(
      (blob) => {
        if (!alive) return;
        url = URL.createObjectURL(blob);
        setPhase({ kind: "ready", blob, url });
      },
      (error: unknown) => {
        if (alive) setPhase({ kind: "failed", message: failure(error) });
      },
    );
    return () => {
      alive = false;
      // 晚一点再收回：刚用新标签页打开的 PDF 还要从这个地址读。
      if (url) {
        const stale = url;
        window.setTimeout(() => URL.revokeObjectURL(stale), 60_000);
      }
    };
    // 同一个文件（id）只取一次；api 换了（换号）再取。
  }, [api, file.id, attempt]);

  return (
    <div className="file-reader">
      <div className="file-reader-head">
        <h2 className="file-reader-title">{fileTitle(file.name)}</h2>
      </div>
      {phase.kind === "ready" && <SaveButton file={file} blob={phase.blob} url={phase.url} />}
      <div className="file-reader-body" aria-busy={phase.kind === "loading"}>
        {phase.kind === "loading" && <Centered>{<span className="spinner file-reader-spinner" />}</Centered>}
        {phase.kind === "failed" && (
          <Centered>
            <Glyph name="alert" size={36} className="file-reader-alert" />
            <p className="file-reader-state-title">{t("file.failedTitle")}</p>
            <p className="file-reader-state-detail">{phase.message}</p>
            <ChipButton title={t("file.retry")} onClick={() => setAttempt((value) => value + 1)} />
          </Centered>
        )}
        {phase.kind === "ready" && <FileContent file={file} blob={phase.blob} url={phase.url} />}
      </div>
    </div>
  );
}

function Centered(props: { children: ReactNode }) {
  return <div className="file-reader-state">{props.children}</div>;
}

/** 左上角：手机上浏览器能分享文件就分享（分享面板里也能存到文件）；别的时候直接下载，文件名是原来的名字。 */
function SaveButton(props: { file: FileRef; blob: Blob; url: string }) {
  const shareable = new File([props.blob], props.file.name, { type: props.blob.type });
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  const canShare = coarse && typeof navigator.canShare === "function" && navigator.canShare({ files: [shareable] });
  const share = async () => {
    try {
      await navigator.share({ files: [shareable], title: props.file.name });
    } catch {
      // 他关掉了分享面板：不用说什么。
    }
  };
  return (
    <button
      type="button"
      className="file-reader-action pressable"
      onClick={canShare ? share : () => downloadFile(props.url, props.file.name)}
      aria-label={t(canShare ? "file.share" : "file.download")}
      title={t(canShare ? "file.share" : "file.download")}
    >
      <Glyph name={canShare ? "share" : "download"} size={16} />
    </button>
  );
}

function downloadFile(url: string, name: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
}

/** 按类型选排版。 */
function FileContent(props: { file: FileRef; blob: Blob; url: string }) {
  const { file, blob, url } = props;
  const ext = fileExt(file.name);
  if (isImageFile(file.name, blob.type)) {
    return (
      <div className="file-image">
        <img src={url} alt={file.name} />
      </div>
    );
  }
  switch (knownKind(file.kind)) {
    case "pdf":
      return (
        <div className="file-pdf">
          <iframe src={url} title={file.name} />
          <a className="file-pdf-open glass pressable" href={url} target="_blank" rel="noopener">
            <span>{t("file.pdfOpen")}</span>
            <Glyph name="linkOut" size={14} />
          </a>
        </div>
      );
    case "markdown":
      return <TextFile blob={blob}>{(text) => <ReadingColumn>{<MarkdownView source={text} />}</ReadingColumn>}</TextFile>;
    case "text":
      return <TextFile blob={blob}>{(text) => <ReadingColumn>{<PlainText text={text} />}</ReadingColumn>}</TextFile>;
    case "code":
      return <TextFile blob={blob}>{(text) => <ReadingColumn>{<CodeText text={prettyJSON(text, ext)} />}</ReadingColumn>}</TextFile>;
    case "csv":
      return <TextFile blob={blob}>{(text) => <CSVTable table={parseCSV(text, ext === "tsv" ? "\t" : undefined)} />}</TextFile>;
    case "html":
      return <TextFile blob={blob}>{(text) => <SafeHTML html={text} title={file.name} />}</TextFile>;
    default:
      return <DownloadPanel file={file} url={url} />;
  }
}

/** 文本类文件先读出字再排；大文件也不卡住打开的动画。 */
function TextFile(props: { blob: Blob; children: (text: string) => ReactNode }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    props.blob.arrayBuffer().then(
      (buffer) => alive && setText(decodeFileText(new Uint8Array(buffer))),
      () => alive && setText(""),
    );
    return () => {
      alive = false;
    };
  }, [props.blob]);
  if (text === null) return <Centered>{<span className="spinner file-reader-spinner" />}</Centered>;
  return <>{props.children(text)}</>;
}

/** 正文一栏：两边留 20，最宽 680，居中；上 20、下 52。 */
function ReadingColumn(props: { children: ReactNode }) {
  return <div className="file-column">{props.children}</div>;
}

/** 纯文本：按空行分段，段里的换行照留。 */
function PlainText(props: { text: string }) {
  const chunks = textParagraphs(props.text);
  if (chunks.length === 0) return <p className="file-reader-empty">{t("file.empty")}</p>;
  return (
    <div className="file-text">
      {chunks.map((chunk, index) => (
        <p key={index} className="reading-text">
          {chunk}
        </p>
      ))}
    </div>
  );
}

/** 代码：等宽 13，不折行，整页左右滑。 */
function CodeText(props: { text: string }) {
  if (props.text.trim() === "") return <p className="file-reader-empty">{t("file.empty")}</p>;
  return (
    <pre className="file-code">
      <code>{props.text.replace(/\r\n/g, "\n")}</code>
    </pre>
  );
}

/** 表格：第一行当表头钉在上面，上下左右都能滑；每列按内容估个宽度；隔一行一道浅灰。 */
function CSVTable(props: { table: CSVTableData }) {
  const { table } = props;
  if (table.header.length === 0) return <p className="file-reader-empty padded">{t("file.tableEmpty")}</p>;
  const widths = columnWidths(table);
  const cell = (cells: string[], column: number) => <span className="file-csv-cell">{cells[column] ?? ""}</span>;
  return (
    <div className="file-csv">
      <table style={{ width: widths.reduce((sum, width) => sum + width + 16, 0) }}>
        <colgroup>
          {widths.map((width, column) => (
            <col key={column} style={{ width: width + 16 }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {widths.map((_, column) => (
              <th key={column}>{cell(table.header, column)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, index) => (
            <tr key={index}>
              {widths.map((_, column) => (
                <td key={column}>{cell(row, column)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.totalRows > table.rows.length && <p className="file-csv-note">{t("file.tableTruncated", { total: table.totalRows, shown: table.rows.length })}</p>}
    </div>
  );
}

/**
 * 网页关在笼子里看：iframe 不给跑脚本，内容安全策略再挡一层（图片、样式、字体只放内嵌的），不联网。
 * 链接：网页、邮件、电话在新标签页打开；页内锚点照跳；别的链接拿掉。原文没写 lang 按界面语言补上。
 */
function SafeHTML(props: { html: string; title: string }) {
  return <iframe className="file-html" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={caged(props.html)} title={props.title} />;
}

const HTML_DEFAULTS = `html { -webkit-text-size-adjust: 100%; }
body { font: 16px/1.7 -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans", "Noto Sans SC", system-ui, sans-serif; margin: 20px; color: #111114; background: transparent; word-wrap: break-word; }
h1, h2 { font-family: ui-serif, "New York", "Songti SC", "Noto Serif SC", Georgia, serif; font-weight: 600; line-height: 1.35; }
img, video, svg, table { max-width: 100%; height: auto; }
pre, code { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 14px; }
pre { overflow-x: auto; background: #F5F5F7; padding: 12px; border-radius: 12px; }
table { border-collapse: collapse; display: block; overflow-x: auto; }
td, th { border-bottom: 0.5px solid #E5E5EA; padding: 8px 12px 8px 0; text-align: left; vertical-align: top; }
blockquote { margin: 0; padding-left: 14px; border-left: 3px solid #E5E5EA; color: #4A4B52; }
a[href] { color: #2F44FF; }
@media (prefers-color-scheme: dark) {
  body { color: #F2F2F4; }
  pre { background: #18181B; }
  td, th { border-color: #2A2A30; }
  blockquote { border-color: #2A2A30; color: #B8B9C0; }
  a[href] { color: #7383FF; }
}`;

function caged(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, base, meta[http-equiv]").forEach((element) => element.remove());
  doc.querySelectorAll("a[href], area[href]").forEach((element) => {
    const href = element.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      element.removeAttribute("target");
      return;
    }
    const link = /^[a-z][a-z0-9+.-]*:/i.test(href) ? openableLink(href) : null;
    if (link) {
      element.setAttribute("href", link);
      element.setAttribute("target", "_blank");
      element.setAttribute("rel", "noopener noreferrer");
    } else {
      element.removeAttribute("href");
    }
  });
  if (!doc.documentElement.getAttribute("lang")) doc.documentElement.setAttribute("lang", lang);
  const head = doc.head;
  const add = (tag: string, attributes: Record<string, string>, text?: string) => {
    const element = doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    if (text) element.textContent = text;
    return element;
  };
  // 放在最前面：内容安全策略要在任何要联网的东西之前；默认排版写在原文的样式前面，原文自己的样式盖过它。
  head.prepend(
    add("meta", { "http-equiv": "Content-Security-Policy", content: "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; media-src data:" }),
    add("meta", { name: "viewport", content: "width=device-width, initial-scale=1" }),
    add("meta", { name: "color-scheme", content: "light dark" }),
    add("style", {}, HTML_DEFAULTS),
  );
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

/** 网页上看不了的（Word、Excel、PPT、RTF、电子书、别的）：大一点的文件图标、名字，下载下来用对应的软件打开。 */
function DownloadPanel(props: { file: FileRef; url: string }) {
  return (
    <Centered>
      <FileGlyph kind={knownKind(props.file.kind)} size={64} />
      <p className="file-reader-state-title">{props.file.name}</p>
      <p className="file-reader-state-detail">{fileSubtitle(props.file)}</p>
      <p className="file-reader-state-detail">{t("file.noPreview")}</p>
      <ChipButton title={t("file.download")} icon={<Glyph name="download" size={14} />} primary onClick={() => downloadFile(props.url, props.file.name)} />
    </Centered>
  );
}
