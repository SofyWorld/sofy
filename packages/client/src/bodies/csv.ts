/**
 * 表格文件（CSV、TSV）读成表（照 iPhone 的 Files/FileReader.swift 里的 CSVParser 和 CSVTable 的列宽）。
 * 不碰 DOM，测试直接跑。
 */

export interface CSVTableData {
  header: string[];
  rows: string[][];
  /** 太长没全显示时，原来一共几行（不算表头）。 */
  totalRows: number;
}

/** 最多显示多少行：再多也翻不过来，完整的下载下来用表格软件看。 */
export const CSV_MAX_ROWS = 3000;

/** 第一行里逗号、制表符、分号哪个多就按哪个分。 */
function sniffDelimiter(firstLine: string): string {
  let best = ",";
  let bestCount = 0;
  for (const candidate of [",", "\t", ";"]) {
    let count = 0;
    for (const char of firstLine) if (char === candidate) count++;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

/** 按 RFC 4180 解析：引号里的逗号、换行、两个引号转义。separator 不给就看第一行里逗号、制表符、分号哪个多。 */
export function parseCSV(text: string, separator?: string): CSVTableData {
  const body = text.startsWith("﻿") ? text.slice(1) : text;
  const firstBreak = body.search(/\r|\n/);
  const delimiter = separator ?? sniffDelimiter(firstBreak < 0 ? body : body.slice(0, firstBreak));
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let total = 0;

  const endRow = () => {
    row.push(field);
    field = "";
    if (!(row.length === 1 && row[0] === "")) {
      total += 1;
      if (rows.length <= CSV_MAX_ROWS) rows.push(row);
    }
    row = [];
  };

  const chars = [...body];
  for (let index = 0; index < chars.length; index++) {
    const char = chars[index]!;
    if (quoted) {
      if (char === '"') {
        if (chars[index + 1] === '"') {
          field += '"';
          index++;
        } else quoted = false;
      } else field += char;
    } else if (char === '"' && field === "") {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && chars[index + 1] === "\n") index++;
      endRow();
    } else field += char;
  }
  if (field !== "" || row.length > 0) endRow();
  return { header: rows[0] ?? [], rows: rows.slice(1), totalRows: Math.max(total - 1, 0) };
}

/** 每列按内容估个宽度：英文数字算 8，别的算 15，加 24 的边，夹在 72 到 260 之间。只看前 200 行。 */
export function columnWidths(table: CSVTableData): number[] {
  const sample = [table.header, ...table.rows.slice(0, 200)];
  const columns = Math.max(table.header.length, ...table.rows.slice(0, 200).map((row) => row.length), 0);
  const widths: number[] = [];
  for (let column = 0; column < columns; column++) {
    let longest = 0;
    for (const row of sample) {
      const cell = row[column];
      if (cell === undefined) continue;
      let width = 0;
      for (const char of cell) width += char.codePointAt(0)! < 128 ? 8 : 15;
      longest = Math.max(longest, width);
    }
    widths.push(Math.min(Math.max(longest + 24, 72), 260));
  }
  return widths;
}
