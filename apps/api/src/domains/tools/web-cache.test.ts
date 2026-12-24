import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { migratedSql } from "@sofy/sql/testing";
import { WEB_CACHE_MIGRATIONS, WebCacheStore } from "./web-cache.ts";
import { readPageText, searchAllResults, type WebAccess, type WebUse } from "./web.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** 假的 DeepSeek 搜索、读网页：数发出去几次，按路径回固定的结果。 */
function fakeDeepSeek(reply: (path: string) => Response | Promise<Response>): { sent: string[] } {
  const sent: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const path = String(input).split("/").pop()!;
    sent.push(path);
    return reply(path);
  }) as typeof fetch;
  return { sent };
}

function access(cache?: WebCacheStore): WebAccess & { uses: WebUse[] } {
  const uses: WebUse[] = [];
  return { env: { DEEPSEEK_API_KEY: "k" } as Env, spent: (use) => void uses.push(use), ...(cache ? { cache } : {}), uses };
}

const SEARCH = { results: [{ title: "B站 视频", url: "https://www.bilibili.com/video/BV1xx411c7mD" }] };
const PAGE = { title: "原文", content: "正文".repeat(200) };

test("每次真发出去的搜索、读网页都记一笔，不靠调用的地方自己记", async () => {
  const deepseek = fakeDeepSeek((path) => Response.json(path === "search" ? SEARCH : PAGE));
  const web = access();
  await searchAllResults(web, "混元 发布");
  await readPageText(web, "https://example.com/a");
  assert.deepEqual(deepseek.sent, ["search", "fetch"]);
  assert.deepEqual(web.uses.map(({ path, query, results }) => ({ path, query, results })), [
    { path: "search", query: "混元 发布", results: 1 },
    { path: "fetch", query: "https://example.com/a", results: null },
  ]);
});

test("给了缓存的，同样的请求几小时内不再花钱；过了时间、没搜到的照样去查", async () => {
  const deepseek = fakeDeepSeek((path) => Response.json(path === "search" ? SEARCH : PAGE));
  const web = access(new WebCacheStore(migratedSql(WEB_CACHE_MIGRATIONS)));
  const first = await searchAllResults(web, "混元 发布");
  const again = await searchAllResults(web, "混元 发布");
  await readPageText(web, "https://example.com/a");
  await readPageText(web, "https://example.com/a");
  assert.deepEqual(again, first);
  assert.deepEqual(deepseek.sent, ["search", "fetch"]);
  assert.equal(web.uses.length, 2);

  globalThis.fetch = (async () => Response.json({ results: [] })) as typeof fetch;
  await searchAllResults(web, "什么都没有");
  await searchAllResults(web, "什么都没有");
  assert.equal(web.uses.length, 4);
});

test("回了错不收钱不记；发出去没等到回的往高估，记一笔", async () => {
  fakeDeepSeek(() => new Response("busy", { status: 503 }));
  const web = access();
  await assert.rejects(searchAllResults(web, "q"));
  assert.equal(web.uses.length, 0);
  fakeDeepSeek(() => Promise.reject(new Error("timeout")));
  await assert.rejects(searchAllResults(web, "q"));
  assert.deepEqual(web.uses.map((use) => use.results), [null]);
});
