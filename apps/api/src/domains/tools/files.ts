import type { FileRef } from "@sofy/protocol";
import { defineTool, functionTool, optionalText, text, TOOL_FAILED, ToolInputError } from "./kit.ts";

/**
 * 文件：他发来的文件，刚发时文字已经放进上下文；长文件后面的部分、以前发的文件，用 read_file 翻。
 * Sofy 整理好的资料用 write_document 写成一份 Markdown 文件递给他，App 里全屏排版着读、能分享出去。
 */

/** read_file 一次最多交给模型多少字。 */
const READ_CHARS = 12_000;
/** 一份资料最多多长。 */
const DOCUMENT_CHARS = 60_000;

export const readFileTool = defineTool<{ id: string; from: number }>({
  name: "read_file",
  runsOn: "server",
  definition: () =>
    functionTool(
      "read_file",
      `读他发来的文件或你写过的资料里的文字（排版已经去掉）。对话里的文件后面都带着 [file id]。刚发来的文件开头已经给你了，长文件后面的部分、更早发过的文件用它翻。引用要准，说清在第几页、哪一节；文件里没有的别编。一次最多 ${READ_CHARS} 字。`,
      {
        type: "object",
        properties: {
          id: { type: "string", description: "文件 id，就是 [file …] 里的那串" },
          from: { type: "integer", description: "从第几个字开始读，默认 0。接着上次读就填上次读到的位置。" },
        },
        required: ["id"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const id = text(args, "id", 64);
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new ToolInputError("id 不对，用 [file …] 里的那串");
    const from = args.from === undefined ? 0 : args.from;
    if (!Number.isInteger(from) || (from as number) < 0) throw new ToolInputError("from 是不小于 0 的整数");
    return { id, from: from as number };
  },
  async run({ id, from }, { host }) {
    const content = host.readFile(id, from, READ_CHARS);
    if (!content) return `${TOOL_FAILED}没有这个文件。`;
    if (!content.text.trim()) return from > 0 ? `《${content.name}》读完了，一共 ${content.storedChars} 字。` : `《${content.name}》里读不出文字。照实跟他说。`;
    const end = from + content.text.length;
    const tail = end < content.storedChars
      ? `\n（读到第 ${end} 字，全文 ${content.chars} 字，接着读 from 填 ${end}）`
      : content.chars > content.storedChars ? `\n（存下来的部分读完了；原文更长，后面的 ${content.chars - content.storedChars} 字没存，照实说）` : "\n（读完了）";
    return `《${content.name}》第 ${from} 到 ${end} 字：\n${content.text}${tail}`;
  },
});

export const writeDocumentTool = defineTool<{ title: string; markdown: string; summary?: string }>({
  name: "write_document",
  runsOn: "server",
  definition: () =>
    functionTool(
      "write_document",
      "把整理好的东西写成一份资料（Markdown 文件）递给他：读书笔记、会议纪要、方案、行程、清单、总结、改好的稿子这类他要留着看、要转给别人的东西。对话里会出现一张文件卡，他点开全屏读，能分享、存到文件里。几句话能说完的事不写文件；一件事的结论和提醒用 show_card。一轮最多一份。",
      {
        type: "object",
        properties: {
          title: { type: "string", description: "资料的名字，也是文件名，比如\"《原则》读书笔记\"\"杭州三日行程\"。不超过 30 字，不带扩展名。" },
          markdown: {
            type: "string",
            description: `正文，标准 Markdown：# 标题、## 小节、段落、- 列表、1. 有序列表、> 引用、**加粗**、表格、代码块都能排出来。开头不用再写一遍标题。不超过 ${DOCUMENT_CHARS} 字。`,
          },
          summary: { type: "string", description: "可选，卡片上的一句话，说这份资料是什么、有什么，不超过 40 字。" },
        },
        required: ["title", "markdown"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const summary = optionalText(args, "summary", 40);
    return { title: text(args, "title", 30), markdown: text(args, "markdown", DOCUMENT_CHARS), ...(summary ? { summary } : {}) };
  },
  async run({ title, markdown, summary }, { host, turn }) {
    if (turn.wroteDocument) return `${TOOL_FAILED}这一轮已经写过一份了。`;
    const name = `${title.replace(/[\\/:*?"<>|]/g, " ").trim()}.md`;
    // 模型常常还是自己写了一级标题：有就不再加，免得开头两个一样的标题。
    const body = /^#\s/.test(markdown) ? markdown : `# ${title}\n\n${markdown}`;
    const file: FileRef = await host.saveDocument(name, `${body}\n`);
    host.post({ type: "document", file, ...(summary ? { summary } : {}) });
    turn.wroteDocument = true;
    return `写好了，《${title}》已经作为一张文件卡递给他了 [file ${file.id}]。用一两句告诉他写好了、最要紧的是什么，不要说卡在上面还是下面，也不要把内容再念一遍。`;
  },
});
