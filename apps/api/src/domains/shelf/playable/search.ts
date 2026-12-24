import { searchAllResults, type WebAccess } from "../../tools/web.ts";
import type { WebSearch } from "./sources.ts";

/** 平时查资料的那个网页搜索（DeepSeek 的搜索工具，Sofy 本来就在用，不另要钥匙），只要标题和网址，十条都给（视频页常排在后面）。 */
export function webSearch(web: WebAccess): WebSearch {
  return (query) => searchAllResults(web, query);
}
