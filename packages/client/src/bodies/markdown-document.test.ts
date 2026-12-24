import assert from "node:assert/strict";
import { test } from "node:test";
import { parseInline, parseMarkdown, safeHref, spacingAbove, type MarkdownBlock, type Run } from "./markdown-document.ts";

const plain = (runs: Run[]) => runs.map((run) => run.text).join("");
const kinds = (blocks: MarkdownBlock[]) => blocks.map((block) => block.kind);

test("标题、段落、分隔线、代码各成一块；Setext 标题也认", () => {
  const blocks = parseMarkdown("# 租房清单\n\n先看合同。\n\n---\n\n```bash\nnpm i\n```\n\n小结\n===\n\n### 三级 ###");
  assert.deepEqual(kinds(blocks), ["heading", "paragraph", "rule", "code", "heading", "heading"]);
  assert.deepEqual(blocks[0], { kind: "heading", level: 1, text: [{ text: "租房清单" }] });
  assert.deepEqual(blocks[3], { kind: "code", code: "npm i", language: "bash" });
  assert.equal((blocks[4] as { level: number }).level, 1);
  assert.deepEqual(blocks[5], { kind: "heading", level: 3, text: [{ text: "三级" }] });
});

test("段落里换行：中文接着写不加空格，英文加一个空格；行尾两个空格是硬换行", () => {
  const [chinese] = parseMarkdown("第一行\n第二行");
  assert.equal(plain((chinese as { text: Run[] }).text), "第一行第二行");
  const [english] = parseMarkdown("first line\nsecond line");
  assert.equal(plain((english as { text: Run[] }).text), "first line second line");
  const [hard] = parseMarkdown("上一行  \n下一行");
  assert.deepEqual((hard as { text: Run[] }).text, [{ text: "上一行" }, { text: "\n", br: true }, { text: "下一行" }]);
});

test("列表：记号只在一项的第一段，嵌套的记层数，有序的从写的数接着数", () => {
  const blocks = parseMarkdown("3. 第一步\n4. 第二步\n\n   第二步的补充\n   - 小点\n     - 更小\n5. 第三步");
  assert.deepEqual(
    blocks.map((block) => (block.kind === "listItem" ? [block.marker, block.depth, plain(block.text)] : block.kind)),
    [
      ["3.", 0, "第一步"],
      ["4.", 0, "第二步"],
      [null, 0, "第二步的补充"],
      ["•", 1, "小点"],
      ["•", 2, "更小"],
      ["5.", 0, "第三步"],
    ],
  );
});

test("换了记号是另一个列表；空行隔开的同种记号还是一个列表", () => {
  const blocks = parseMarkdown("- 甲\n\n- 乙\n\n* 丙");
  assert.deepEqual(
    blocks.map((block) => (block.kind === "listItem" ? block.marker : block.kind)),
    ["•", "•", "•"],
  );
  const ordered = parseMarkdown("1. 一\n1. 二\n1. 三");
  assert.deepEqual(
    ordered.map((block) => (block.kind === "listItem" ? block.marker : null)),
    ["1.", "2.", "3."],
  );
});

test("引用记层数，懒续行接进同一段；引用里的列表也带层数", () => {
  const blocks = parseMarkdown("> 第一层\n接着写\n>> 第二层\n\n> - 引用里的列表");
  assert.deepEqual(blocks[0], { kind: "paragraph", text: [{ text: "第一层接着写" }], quote: 1 });
  assert.deepEqual(blocks[1], { kind: "paragraph", text: [{ text: "第二层" }], quote: 2 });
  assert.deepEqual(blocks[2], { kind: "listItem", marker: "•", depth: 0, text: [{ text: "引用里的列表" }], quote: 1 });
});

test("表格：表头和每一行按表头的列数补齐，格子里的行内样式照认；列数对不上不算表", () => {
  const [table] = parseMarkdown("| 房间 | 月租 | 备注 |\n| --- | ---: | :-: |\n| 主卧 | **3200** |\n| 次卧 | 2600 | 朝北 | 多余 |");
  assert.equal(table!.kind, "table");
  const data = table as Extract<MarkdownBlock, { kind: "table" }>;
  assert.deepEqual(data.header.map(plain), ["房间", "月租", "备注"]);
  assert.deepEqual(data.rows.map((row) => row.map(plain)), [["主卧", "3200", ""], ["次卧", "2600", "朝北"]]);
  assert.deepEqual(data.rows[0]![1], [{ text: "3200", strong: true }]);
  assert.deepEqual(kinds(parseMarkdown("a | b\n--- | --- | ---")), ["paragraph"]);
});

test("缩进四格是代码；代码里的空行留着，首尾空行去掉", () => {
  const blocks = parseMarkdown("说明：\n\n    let a = 1\n\n    let b = 2\n");
  assert.deepEqual(blocks[1], { kind: "code", code: "let a = 1\n\nlet b = 2", language: null });
});

test("行内：加粗、斜体、删除线、代码、链接，嵌套的样子叠起来", () => {
  assert.deepEqual(parseInline("**粗** *斜* ~~删~~ `code` [链接](https://a.com)"), [
    { text: "粗", strong: true },
    { text: " " },
    { text: "斜", em: true },
    { text: " " },
    { text: "删", del: true },
    { text: " " },
    { text: "code", code: true },
    { text: " " },
    { text: "链接", href: "https://a.com" },
  ]);
  assert.deepEqual(parseInline("***都要***"), [{ text: "都要", strong: true, em: true }]);
  assert.deepEqual(parseInline("[**粗链接**](https://b.com \"标题\")"), [{ text: "粗链接", strong: true, href: "https://b.com" }]);
});

test("加粗的记号贴着中文标点也认；5 * 3 * 2 这种不当斜体；词中间的下划线不当斜体", () => {
  assert.deepEqual(parseInline("**“三个月押金”**太多了"), [{ text: "“三个月押金”", strong: true }, { text: "太多了" }]);
  assert.deepEqual(parseInline("中文**加粗。**接着"), [{ text: "中文" }, { text: "加粗。", strong: true }, { text: "接着" }]);
  assert.equal(plain(parseInline("5 * 3 * 2")), "5 * 3 * 2");
  assert.deepEqual(parseInline("snake_case_name"), [{ text: "snake_case_name" }]);
  assert.deepEqual(parseInline("**没收尾"), [{ text: "**没收尾" }]);
});

test("转义、实体、自动链接、引用式链接、图片只留替代文字、<br> 换行", () => {
  assert.deepEqual(parseInline("\\*不是斜体\\* &amp; &#x4E2D;"), [{ text: "*不是斜体* & 中" }]);
  assert.deepEqual(parseInline("<https://example.com>"), [{ text: "https://example.com", href: "https://example.com" }]);
  const [paragraph] = parseMarkdown("见[租房合同范本][1]和[附录]。\n\n[1]: https://example.com/a\n[附录]: <https://example.com/b> \"附录\"");
  assert.deepEqual((paragraph as { text: Run[] }).text, [
    { text: "见" },
    { text: "租房合同范本", href: "https://example.com/a" },
    { text: "和" },
    { text: "附录", href: "https://example.com/b" },
    { text: "。" },
  ]);
  assert.deepEqual(parseInline("![一张图](a.png)在这"), [{ text: "一张图在这" }]);
  assert.deepEqual(parseInline("上<br>下"), [{ text: "上" }, { text: "\n", br: true }, { text: "下" }]);
});

test("块之间空多少照 iPhone；链接只放网页、邮件、电话", () => {
  const [h2, h3, item, more, rule, paragraph] = [
    ...parseMarkdown("## 二\n\n### 三\n\n- 项\n\n  第二段\n\n---\n\n段"),
  ];
  assert.deepEqual([h2, h3, item, more, rule, paragraph].map((block) => spacingAbove(block!)), [32, 24, 8, 4, 24, 14]);
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("mailto:a@b.com"), "mailto:a@b.com");
});
