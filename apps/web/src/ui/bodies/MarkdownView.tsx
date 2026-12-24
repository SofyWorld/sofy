/**
 * Markdown 排成能读的文章（照 iPhone 的 Files/MarkdownDocument.swift 的 MarkdownBlockView）：
 * 一二级标题宋体（28、20），三级 17 半粗，四级以下 15 半粗、第二级墨色；正文 16，行距放宽；
 * 列表记号灰色、右对齐在 18 宽里，嵌一层缩 22；引用左边一道 3 宽的竖线，嵌一层缩 14；
 * 代码浅灰底、圆角 12、等宽 13，宽了左右滑；表格表头半粗，格子之间细线，宽了左右滑；分隔线 0.5。
 * 块和块之间空多少照 iPhone（spacingAbove）。
 */
import type { CSSProperties, ReactNode } from "react";
import { parseMarkdown, safeHref, spacingAbove, type MarkdownBlock, type Run } from "@sofy/client/bodies/markdown-document";
import "./bodies.css";

export function MarkdownView(props: { source: string }) {
  const blocks = parseMarkdown(props.source);
  return (
    <div className="md">
      {blocks.map((block, index) => (
        <BlockView key={index} block={block} top={index === 0 ? 0 : spacingAbove(block)} />
      ))}
    </div>
  );
}

function BlockView(props: { block: MarkdownBlock; top: number }) {
  const { block } = props;
  const style = props.top ? { marginTop: props.top } : undefined;
  switch (block.kind) {
    case "heading": {
      const level = Math.min(Math.max(block.level, 1), 6);
      const Tag = (["h1", "h2", "h3", "h4", "h5", "h6"] as const)[level - 1]!;
      return (
        <Tag className={`md-h md-h${Math.min(level, 4)}`} style={style}>
          <Runs runs={block.text} />
        </Tag>
      );
    }
    case "paragraph":
      return (
        <Quoted depth={block.quote} style={style}>
          <p className={`md-p ${block.quote > 0 ? "quoted" : ""}`}>
            <Runs runs={block.text} />
          </p>
        </Quoted>
      );
    case "listItem":
      return (
        <Quoted depth={block.quote} style={style}>
          <div className={`md-li ${block.quote > 0 ? "quoted" : ""}`} style={block.depth ? { paddingInlineStart: block.depth * 22 } : undefined}>
            <span className="md-marker" aria-hidden={block.marker === null}>
              {block.marker ?? ""}
            </span>
            <p className="md-p">
              <Runs runs={block.text} />
            </p>
          </div>
        </Quoted>
      );
    case "code":
      return (
        <div className="md-code" style={style}>
          {block.language && <p className="md-code-language">{block.language}</p>}
          <pre>
            <code>{block.code}</code>
          </pre>
        </div>
      );
    case "table": {
      const columns = Math.max(block.header.length, ...block.rows.map((row) => row.length));
      const cells = (row: Run[][]) => Array.from({ length: columns }, (_, column) => row[column] ?? []);
      return (
        <div className="md-table" style={style}>
          <table>
            {block.header.length > 0 && (
              <thead>
                <tr>
                  {cells(block.header).map((cell, column) => (
                    <th key={column}>
                      <div className="md-cell">
                        <Runs runs={cell} />
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {block.rows.map((row, index) => (
                <tr key={index}>
                  {cells(row).map((cell, column) => (
                    <td key={column}>
                      <div className="md-cell">
                        <Runs runs={cell} />
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case "rule":
      return <hr className="md-rule" style={style} />;
  }
}

/** 引用：左边一道竖线，嵌几层就缩几层（竖线只有一道，跟着最里面那层）。 */
function Quoted(props: { depth: number; style?: CSSProperties; children: ReactNode }) {
  if (props.depth <= 0) return <div style={props.style}>{props.children}</div>;
  return (
    <div className="md-quote" style={{ ...props.style, marginInlineStart: (props.depth - 1) * 14 }}>
      {props.children}
    </div>
  );
}

/** 一段里的字：加粗、斜体、删除线、行内代码、链接叠在一起。链接只放网页、邮件、电话，在新标签页打开。 */
function Runs(props: { runs: Run[] }) {
  return (
    <>
      {props.runs.map((run, index) => {
        if (run.br) return <br key={index} />;
        let node: ReactNode = run.text;
        if (run.code) node = <code className="md-inline-code">{node}</code>;
        if (run.del) node = <del>{node}</del>;
        if (run.em) node = <em>{node}</em>;
        if (run.strong) node = <strong>{node}</strong>;
        const href = run.href ? safeHref(run.href) : null;
        if (href) {
          node = (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {node}
            </a>
          );
        }
        return <span key={index}>{node}</span>;
      })}
    </>
  );
}
