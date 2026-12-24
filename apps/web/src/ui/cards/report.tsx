/**
 * 卡的详情报告：
 * 点开详情就要（read_card），写好了直接来，没写好边写边来（card_report 每次是到目前为止的全文）。
 * 正文是 Markdown，[1] 这样的编号换成能点的上标，文末列出处；还没来、写不了时退回卡上的内容块。
 * 正文里的图（```plate 段）是一张张小卡面，和顶上的卡面同一个 ComposedCard 画，条目不截（iPhone CardReportView 一样）。
 */
import type { CardReportMessage } from "@sofy/protocol";
import { readFace } from "@sofy/client/cards/face";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { MarkdownView } from "../bodies/MarkdownView.tsx";
import { t } from "../i18n.ts";
import { ComposedCard } from "./ComposedCard.tsx";
import { canSpeak, speak } from "../home/speech.ts";

export interface Reports {
  report(key: string): CardReportMessage | undefined;
  /** 要这张卡的报告；没连上返回 false。 */
  read(key: string): boolean;
}

const ReportContext = createContext<Reports | null>(null);

export function ReportProvider(props: { reports: Reports; children: ReactNode }) {
  return <ReportContext.Provider value={props.reports}>{props.children}</ReportContext.Provider>;
}

/** 这张卡的报告：打开就要一次（同一张卡写着的时候不重复要）。没有 key、外面没接报告的，返回 null。 */
export function useCardReport(key: string | undefined): { report: CardReportMessage | undefined } | null {
  const reports = useContext(ReportContext);
  useEffect(() => {
    if (key && reports) reports.read(key);
    // 只在打开、换了一张卡时要；报告一段段来不用再要。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reports !== null]);
  if (!key || !reports) return null;
  return { report: reports.report(key) };
}

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const superscript = (n: number) => [...String(n)].map((digit) => SUPERSCRIPT[Number(digit)]).join("");

/**
 * 正文里的 [1]、[2,5] 换成上标：有这个出处的写成链接，没有的（还在写、出处没到）只写上标。
 * 代码块里的不动。
 */
export function citeLinks(markdown: string, sources: CardReportMessage["sources"]): string {
  const urls = new Map(sources.map((source) => [source.n, source.url]));
  let fenced = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (/^\s*```/.test(line)) fenced = !fenced;
      if (fenced) return line;
      return line.replace(/\[(\d+(?:\s*[,，、]\s*\d+)*)\](?!\()/g, (_, list: string) =>
        list
          .split(/[,，、]/)
          .map((part) => {
            const n = Number(part.trim());
            const url = urls.get(n);
            // 每个上标前一个极窄的空格：连着的 [13][15] 不挤成「1315」。
            return url ? `\u200A[${superscript(n)}](${url})` : `\u200A${superscript(n)}`;
          })
          .join(""),
      );
    })
    .join("\n");
}

/** 念出来的字：去掉图、表格、出处编号和 Markdown 记号（照 iPhone CardReportView.spoken）。 */
export function spokenText(markdown: string): string {
  return reportParts(markdown)
    .flatMap((part) => (part.kind === "text" ? [part.text] : []))
    .map((text) =>
      text
        .split("\n")
        .filter((line) => !line.trim().startsWith("|") && !line.startsWith("```"))
        .map((line) => line.replace(/\[\d+(?:\s*[,，、]\s*\d+)*\]/g, "").replace(/^#{1,6}\s*/, "").replace(/^\s*(?:[-*+]|\d+\.)\s+/, "").replace(/[*_`>=]/g, "").trim())
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}

export type ReportPart = { kind: "text"; text: string } | { kind: "plate"; index: number };

/** 正文切成一段段字和一块块图。图按 ```plate 段出现的顺序对上 report.plates；还没写完的那段图不画。 */
export function reportParts(markdown: string): ReportPart[] {
  const parts: ReportPart[] = [];
  let text: string[] = [];
  let inPlate = false;
  let plates = 0;
  const flush = () => {
    const chunk = text.join("\n").trim();
    if (chunk) parts.push({ kind: "text", text: chunk });
    text = [];
  };
  for (const line of markdown.split("\n")) {
    const trimmed = line.trim();
    if (inPlate) {
      if (trimmed === "```") {
        inPlate = false;
        parts.push({ kind: "plate", index: plates++ });
      }
    } else if (trimmed.startsWith("```plate")) {
      flush();
      inPlate = true;
    } else {
      text.push(line);
    }
  }
  flush();
  return parts;
}

/** 报告本身：正文、写着时末尾一个闪的光标、写完列出处。还没来一个字时画一行「正在写」。 */
export function ReportView(props: { report: CardReportMessage }) {
  const { report } = props;
  if (!report.markdown) {
    return (
      <div className="sc-report-waiting" aria-busy>
        <span className="spinner" aria-hidden />
        <span>{t("card.report.writing")}</span>
      </div>
    );
  }
  return (
    <article className={`sc-report ${report.done ? "" : "writing"}`} aria-busy={!report.done}>
      {report.done && canSpeak ? (
        <button type="button" className="sc-report-listen pressable" onClick={() => speak(spokenText(report.markdown))}>
          {t("card.report.listen")}
        </button>
      ) : null}
      {reportParts(report.markdown).map((part, at) => {
        if (part.kind === "text") return <MarkdownView key={at} source={citeLinks(part.text, report.sources)} />;
        const face = readFace(report.plates?.[part.index]);
        return face ? (
          <div key={at} className="sc-report-plate">
            <ComposedCard face={face} images={face.assets ?? []} full />
          </div>
        ) : null;
      })}
      {report.done && report.sources.length > 0 ? (
        <section className="sc-report-sources">
          <h3 className="sc-report-sources-title">{t("card.report.sources")}</h3>
          <ol>
            {report.sources.map((source) => (
              <li key={source.n} value={source.n}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.title}
                </a>
                {source.site ? <span className="sc-report-source-meta">{source.site}</span> : null}
                {source.date ? <span className="sc-report-source-meta">{source.date}</span> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </article>
  );
}
