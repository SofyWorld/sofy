#!/usr/bin/env node
/**
 * 更新随包带的中国放假安排（src/data/holiday-cn.ts）。线上每天先去 holiday-cn 取最新的，取不到才用随包的这份；
 * 国务院每年十一月前后发下一年的通知，holiday-cn 更新以后跑一次，把新的一年带进包里。
 *   node scripts/reference/holiday-cn.mjs 2024 2025 2026 2027
 * 要翻墙的机器加 HTTPS_PROXY（Node 的 fetch 不认，所以这里用 curl）。
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const years = process.argv.slice(2).map(Number).filter((year) => year > 2000);
if (!years.length) {
  console.error("用法：node scripts/reference/holiday-cn.mjs <年份>…");
  process.exit(1);
}
const rows = [];
for (const year of years) {
  const file = JSON.parse(execFileSync("curl", ["-sSL", `https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/${year}.json`], { encoding: "utf8" }));
  if (!file.days?.length) {
    console.warn(`${year} 年的通知还没发，跳过`);
    continue;
  }
  rows.push(`  ${year}: ${JSON.stringify(file.days.map((day) => [day.date.slice(5), day.name, day.isOffDay ? 1 : 0]))},`);
}
const header = `/**
 * 中国法定节假日和调休，取自 holiday-cn（https://github.com/NateScarlet/holiday-cn，MIT），按国务院每年的通知整理。
 * 线上先去取最新的（days.ts），取不到才用这份；新一年的通知出来后跑 scripts/reference/holiday-cn.mjs 更新。
 * 一行：[月-日, 节日名, 1 放假 / 0 调休上班]。
 */
export const HOLIDAY_CN: Record<number, [string, string, 0 | 1][]> = {
`;
writeFileSync(fileURLToPath(new URL("../../src/platform/data/holiday-cn.ts", import.meta.url)), `${header}${rows.join("\n")}\n};\n`);
console.log(`写好了 ${rows.length} 年`);
