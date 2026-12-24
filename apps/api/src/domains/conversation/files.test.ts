import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { cleanFileName, extractText, htmlToText, kindOf } from "./files.ts";

test("按扩展名分类，不认识的算 other", () => {
  assert.equal(kindOf("报告.PDF"), "pdf");
  assert.equal(kindOf("README.md"), "markdown");
  assert.equal(kindOf("data.tsv"), "csv");
  assert.equal(kindOf("main.swift"), "code");
  assert.equal(kindOf("deck.key"), "powerpoint");
  assert.equal(kindOf("noext"), "other");
});

test("文件名只留最后一段", () => {
  assert.equal(cleanFileName("../../etc/passwd"), "passwd");
  assert.equal(cleanFileName("a\u0000b.txt"), "ab.txt");
  assert.equal(cleanFileName("  "), "未命名文件");
});

test("网页去掉脚本和样式，留下正文和换行", () => {
  const text = htmlToText("<html><head><title>x</title><style>p{}</style></head><body><h1>标题</h1><p>第一段 &amp; 第二句</p><script>alert(1)</script><ul><li>甲</li><li>乙</li></ul></body></html>");
  assert.ok(text.includes("# 标题"));
  assert.ok(text.includes("第一段 & 第二句"));
  assert.ok(text.includes("· 甲"));
  assert.ok(!text.includes("alert"));
  assert.ok(!text.includes("p{}"));
});

test("GB18030 的老文本也读得出来", async () => {
  // "你好" 的 GBK 编码
  const { text } = await extractText("text", "txt", new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]));
  assert.equal(text, "你好");
});

test("Word：段落、标题、表格", async () => {
  const document = `<?xml version="1.0"?><w:document><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>季度总结</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">收入增长 </w:t></w:r><w:r><w:t>12%</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>月份</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>收入</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  </w:body></w:document>`;
  const { text } = await extractText("word", "docx", zipSync({ "word/document.xml": strToU8(document) }));
  assert.ok(text.includes("# 季度总结"));
  assert.ok(text.includes("收入增长 12%"));
  assert.ok(text.includes("| 月份 | 收入 |"));
});

test("Excel：共享字符串、空单元格、表名", async () => {
  const files = {
    "xl/workbook.xml": strToU8(`<workbook><sheets><sheet name="预算" sheetId="1"/></sheets></workbook>`),
    "xl/sharedStrings.xml": strToU8(`<sst><si><t>项目</t></si><si><t>金额</t></si><si><t>房租, 水电</t></si></sst>`),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
      <row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>4500</v></c></row>
    </sheetData></worksheet>`),
  };
  const { text } = await extractText("excel", "xlsx", zipSync(files));
  assert.equal(text, "【预算】\n项目,,金额\n\"房租, 水电\",,4500");
});

test("PPT：按页数", async () => {
  const slide = (words: string) => strToU8(`<p:sld><a:p><a:r><a:t>${words}</a:t></a:r></a:p></p:sld>`);
  const { text, pages } = await extractText("powerpoint", "pptx", zipSync({ "ppt/slides/slide2.xml": slide("第二页"), "ppt/slides/slide1.xml": slide("第一页") }));
  assert.equal(pages, 2);
  assert.equal(text, "【第 1 页】\n第一页\n\n【第 2 页】\n第二页");
});

test("坏文件不抛错，文字留空", async () => {
  const { text } = await extractText("word", "docx", new Uint8Array([1, 2, 3]));
  assert.equal(text, "");
});
