import assert from "node:assert/strict";
import { test } from "node:test";
import { columnWidths, CSV_MAX_ROWS, parseCSV } from "./csv.ts";
import { decodeFileText, displayType, fileExt, fileKindFromName, fileTitle, formatBytes, isImageFile, knownKind, middleEllipsis, prettyJSON, subtitleParts, textParagraphs } from "./files.ts";
import { doorInk, hostInk, inviteEnded, worldInk } from "./world.ts";

test("按扩展名认类型，和后端同一套；认不出的是 other", () => {
  assert.equal(fileKindFromName("合同.PDF"), "pdf");
  assert.equal(fileKindFromName("笔记.md"), "markdown");
  assert.equal(fileKindFromName("data.tsv"), "csv");
  assert.equal(fileKindFromName("报价.numbers"), "excel");
  assert.equal(fileKindFromName("main.swift"), "code");
  assert.equal(fileKindFromName("照片.heic"), "other");
  assert.equal(fileKindFromName("README"), "other");
  assert.equal(knownKind("hologram"), "other");
  assert.equal(fileExt(".bashrc"), "");
  assert.equal(fileTitle("2026 租房合同.final.docx"), "2026 租房合同.final");
  assert.equal(fileTitle("没有扩展名"), "没有扩展名");
});

test("文件卡第二行：Office 文件写扩展名，PDF、Markdown 写缩写，页数读得出来才有，PPT 是幻灯片", () => {
  assert.deepEqual(subtitleParts({ name: "报价.xlsx", kind: "excel" }), { type: { literal: "XLSX" }, pages: null, slides: false });
  assert.deepEqual(subtitleParts({ name: "论文.pdf", kind: "pdf", pages: 12 }), { type: { literal: "PDF" }, pages: 12, slides: false });
  assert.deepEqual(subtitleParts({ name: "路演.pptx", kind: "powerpoint", pages: 18 }), { type: { literal: "PPTX" }, pages: 18, slides: true });
  assert.deepEqual(subtitleParts({ name: "日志.log", kind: "text", pages: 0 }), { type: { kind: "text" }, pages: null, slides: false });
  assert.deepEqual(subtitleParts({ name: "合同", kind: "word" }), { type: { kind: "word" }, pages: null, slides: false });
});

test("字节数：按 1000 进位，KB 不带小数、MB 一位、GB 两位，进位后满 1000 换下一级", () => {
  assert.equal(formatBytes(512, "en-US"), "512 bytes");
  assert.equal(formatBytes(512, "zh-CN"), "512字节");
  assert.equal(formatBytes(12_400, "en-US"), "12 KB");
  assert.equal(formatBytes(2_340_000, "zh-CN"), "2.3 MB");
  assert.equal(formatBytes(999_600, "en-US"), "1 MB");
  assert.equal(formatBytes(1_250_000_000, "en-US"), "1.25 GB");
});

test("图片按类型或扩展名认；名字太长从中间截，留住扩展名", () => {
  assert.equal(isImageFile("a.bin", "image/png"), true);
  assert.equal(isImageFile("相册.JPG"), true);
  assert.equal(isImageFile("a.pdf", "application/pdf"), false);
  assert.equal(middleEllipsis("短名字.pdf", 20), "短名字.pdf");
  assert.equal(middleEllipsis("二〇二六年第三季度项目进度汇报最终版.pdf", 15), "二〇二六年第三季度…终版.pdf");
});

test("CSV：引号里的逗号、换行、两个引号；自动认分隔符；空行跳过；表头不算行数", () => {
  const table = parseCSV('﻿名字,备注\r\n"王小雨","说了""好""，\n下周来"\r\n\r\n李雷,无\n');
  assert.deepEqual(table.header, ["名字", "备注"]);
  assert.deepEqual(table.rows, [["王小雨", '说了"好"，\n下周来'], ["李雷", "无"]]);
  assert.equal(table.totalRows, 2);
  assert.deepEqual(parseCSV("a;b;c\n1;2;3").header, ["a", "b", "c"]);
  assert.deepEqual(parseCSV("a,b\tc", "\t").header, ["a,b", "c"]);
});

test("CSV 太长只留前 3000 行，记着原来一共几行；列宽按字估", () => {
  const text = ["h"].concat(Array.from({ length: CSV_MAX_ROWS + 50 }, (_, i) => String(i))).join("\n");
  const table = parseCSV(text);
  assert.equal(table.rows.length, CSV_MAX_ROWS);
  assert.equal(table.totalRows, CSV_MAX_ROWS + 50);
  assert.deepEqual(columnWidths({ header: ["月份", "x"], rows: [["一月份的房租和水电", "1"]], totalRows: 1 }), [159, 72]);
  assert.deepEqual(columnWidths({ header: ["a"], rows: [["x".repeat(80)]], totalRows: 1 }), [260]);
});

test("世界的颜色：深色版每个通道往白提 15%；换了装的 Sofy 身体用墨色；画好造型的用自己的颜色", () => {
  assert.deepEqual(worldInk("#DD5B32"), { light: "#DD5B32", dark: "#E27350" });
  assert.equal(worldInk("not a color"), null);
  const host = { id: "h", name: "司马迁", identity: "太史公", costume: "generic", color: "#8b3a2f" };
  assert.deepEqual(hostInk(host), { light: "#8B3A2F", dark: "#9C574E" });
  assert.equal(hostInk({ ...host, outfit: { hat: "douli" } }), null);
  assert.deepEqual(doorInk({ ...host, outfit: { hat: "douli" } }), { light: "#8B3A2F", dark: "#9C574E" });
  assert.deepEqual(hostInk({ ...host, costume: "li-bai" }), { light: "#3B7F78", dark: "#4E9C94" });
});

test("任意门走完了：status 里写「走完」，或者英文的 ended、finished", () => {
  assert.equal(inviteEnded({ status: "第 2 集走完了" }), true);
  assert.equal(inviteEnded({ status: "Episode 2 has Ended" }), true);
  assert.equal(inviteEnded({ status: "停在东市灯谜摊前" }), false);
  assert.equal(inviteEnded({}), false);
});

test("文件里的字：UTF-8 带不带 BOM 都认，不是 UTF-8 按 GB18030 读", () => {
  assert.equal(decodeFileText(new TextEncoder().encode("\uFEFF租房合同")), "租房合同");
  assert.equal(decodeFileText(new Uint8Array([0xc4, 0xe3, 0xba, 0xc3])), "你好");
});

test("JSON 排好缩进、键按字母排；别的代码和坏 JSON 原样；纯文本按空行分段", () => {
  assert.equal(prettyJSON('{"b":1,"a":{"d":[1,2],"c":"x/y"}}', "json"), '{\n  "a": {\n    "c": "x/y",\n    "d": [\n      1,\n      2\n    ]\n  },\n  "b": 1\n}');
  assert.equal(prettyJSON("{坏的", "json"), "{坏的");
  assert.equal(prettyJSON('{"b":1}', "js"), '{"b":1}');
  assert.deepEqual(textParagraphs("第一段\r\n接着\r\n\r\n   \n\n第二段"), ["第一段\n接着", "第二段"]);
});

test("交给浏览器的类型：PDF、图片按扩展名补上，别的用服务器给的", () => {
  assert.equal(displayType({ name: "真题.pdf", kind: "pdf" }, "application/octet-stream"), "application/pdf");
  assert.equal(displayType({ name: "照片.JPG", kind: "other" }, ""), "image/jpeg");
  assert.equal(displayType({ name: "笔记.md", kind: "markdown" }, "text/markdown; charset=utf-8"), "text/markdown; charset=utf-8");
  assert.equal(displayType({ name: "合同.docx", kind: "word" }, ""), "application/octet-stream");
});
