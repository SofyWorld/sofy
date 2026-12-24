import type { FoundSource } from "../tools/web.ts";

/** 报告的出处哪些不用：不像正经文章的、抓错了页的、讲别家手表的。 */

/** 网页标题常带着站名、栏目、「打开APP」这种尾巴：在 - | _ 处截掉后面的，前面那段太短才留着。 */
export function cleanTitle(title: string): string {
  const head = title.split(/\s+[-|_–—]\s+|_(?=[^_]*$)/)[0]!.trim();
  const cut = head.length >= 8 ? head : title.trim();
  return cut.length > 60 ? `${cut.slice(0, 58)}…` : cut;
}

/** 下载页、应用商店、插件市场。 */
const STORE = /(skill|插件|应用|app|软件|扩展|模板)\s*下载|商店|应用市场|应用宝|app\s*store|google\s*play|chrome\s*web\s*store|插件市场|扩展商店/i;

/**
 * 不像正经出处的：
 * 标题是一串编号开头的条目、网址是云存储里的文件，不是一篇有人署名的文章。
 */
export function junkSource(source: Pick<FoundSource, "title" | "url"> & { site?: string }): boolean {
  if (/^\s*[[【(（]?\s*\d{3,}\s*[\]】)）]/.test(source.title)) return true;
  // 下载页、商店里的条目
  // 是一个能装的东西的介绍页，不是讲这件事的文章。
  if (STORE.test(source.title) || STORE.test(source.site ?? "")) return true;
  try {
    const host = new URL(source.url).hostname;
    return /(^|\.)(storage\.googleapis\.com|googleusercontent\.com|amazonaws\.com|blob\.core\.windows\.net|aliyuncs\.com|myqcloud\.com)$/.test(host) || (host.endsWith("googleapis.com") && !host.startsWith("www."));
  } catch {
    return true;
  }
}

/**
 * 读到的原文和标题讲的不是一回事：
 * 搜索给的标题对，抓回来的却是别的页。标题里的词（中文两个字一组、英文四个字母以上的词）在原文里出现不到三成就不用。
 * 原文太短、标题太短的不判。
 */
export function offTopicPage(title: string, content: string | undefined): boolean {
  if (!content || content.length < 400) return false;
  const head = cleanTitle(title).toLowerCase();
  const han = [...head.matchAll(/[\u4e00-\u9fa5]{2,}/g)].flatMap((run) => [...run[0]].slice(0, -1).map((char, at) => char + run[0][at + 1]));
  const words = [...head.matchAll(/[a-z]{4,}/g)].map((match) => match[0]);
  const terms = [...new Set([...han, ...words])];
  if (terms.length < 4) return false;
  const body = content.toLowerCase();
  return terms.filter((term) => body.includes(term)).length / terms.length < 0.3;
}

/** 手表、手环的牌子。 */
const WEARABLES: RegExp[] = [/garmin|佳明/i, /fitbit/i, /oura/i, /whoop/i, /apple\s*watch|苹果手表/i, /huawei|华为/i, /xiaomi|小米|红米/i, /amazfit|华米|zepp/i, /polar|博能/i, /coros|高驰/i, /suunto|颂拓/i, /galaxy|samsung|三星/i, /pixel\s*watch/i, /withings/i, /oppo/i, /vivo/i, /honor|荣耀/i];

/**
 * 出处讲的是别家的手表：标题里点了一两家牌子，
 * 都不是他用的，就不用。点了三家以上的是横评，算通用；没点牌子的也算通用。不知道他用什么就不筛。
 */
export function otherWearable(title: string, devices: readonly string[]): boolean {
  if (!devices.length) return false;
  const named = WEARABLES.filter((brand) => brand.test(title));
  if (!named.length || named.length >= 3) return false;
  return !named.some((brand) => devices.some((device) => brand.test(device)));
}
