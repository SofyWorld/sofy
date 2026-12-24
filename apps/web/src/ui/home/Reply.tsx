import { Fragment } from "react";
import { inlineRuns, lineGap, type ReplyLine } from "@sofy/client/markdown";
import { NoteGlyph } from "./NoteGlyph.tsx";

/**
 * 一行字里的加粗、==高亮==、`代码`、链接。中文不用粗体（发闷），加粗是半粗；
 * 高亮是一句里最要紧的那几个字：半粗，字的下半截被一支马克笔划一道（颜色从五个任务色里按字算，同一句每次同一支）。
 */
export function Runs(props: { text: string; emphasis?: boolean }) {
  const runs = inlineRuns(props.text, props.emphasis ?? true);
  return (
    <>
      {runs.map((run, index) => {
        let node = <Fragment key={index}>{run.text}</Fragment>;
        if (run.code) node = <code key={index}>{run.text}</code>;
        if (run.strong && !run.mark) node = <strong key={index}>{node}</strong>;
        if (run.mark) node = <mark key={index} className={`marker tone-${run.mark}`}>{node}</mark>;
        if (run.href) {
          node = (
            <a key={index} href={run.href} target="_blank" rel="noopener noreferrer">
              {node}
            </a>
          );
        }
        return node;
      })}
    </>
  );
}

/** 气泡里的几行：小标题、段落、列表、来源，行距照 iPhone。 */
export function ReplyLines(props: { lines: readonly ReplyLine[] }) {
  return (
    <>
      {props.lines.map((line, index) => {
        const gap = index > 0 ? lineGap(props.lines[index - 1]!, line) : 0;
        return (
          <div key={index} className={`reply-line ${line.kind}`} style={gap ? { marginTop: gap } : undefined}>
            <Line line={line} />
          </div>
        );
      })}
    </>
  );
}

function Line(props: { line: ReplyLine }) {
  const line = props.line;
  switch (line.kind) {
    case "heading":
      return <Runs text={line.text} emphasis={false} />;
    case "paragraph":
      return <Runs text={line.text} />;
    case "bullet":
      return (
        <>
          <span className="reply-mark" aria-hidden>
            •
          </span>
          <span>
            <Runs text={line.text} />
          </span>
        </>
      );
    case "numbered":
      return (
        <>
          <span className="reply-mark numeral">{line.number}.</span>
          <span>
            <Runs text={line.text} />
          </span>
        </>
      );
    case "source":
      return (
        <>
          <NoteGlyph symbol={line.symbol} />
          <span className="reply-source">{line.title}</span>
        </>
      );
  }
}
