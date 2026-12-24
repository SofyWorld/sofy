import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatMessage, Usage } from "../../platform/llm.ts";
import { breakdownTurn, cardArgumentTokens, commonPrefixChars, divergenceAt, expectedHits, fitError, promptPieces, replayReport, summarizeTurns, toolWallMs } from "./replay-metrics.ts";
import { contentHash, REPLAY_MIGRATIONS, ReplayStore, type ReplayCall } from "./replay.ts";
import { migratedSql } from "@sofy/sql/testing";
import type { ReplyTrace } from "./trace.ts";

const round = (extra: Partial<Usage & { tools: string[] }>): Usage & { tools: string[] } => ({ model: "deepseek:deepseek-flash", prompt: 16_000, cached: 1_000, completion: 100, reasoning: 0, ms: 2_000, firstMs: 1_200, tools: [], ...extra });
const trace = (extra: Partial<ReplyTrace>): ReplyTrace => ({ contextMs: 300, totalMs: 0, rounds: [], tools: [], scenarios: [], toolCount: 30, trigger: "user", outcome: "spoke", ...extra });

test("首字拆开（老记录）：先查、再写卡、最后才开口，开口前的调用、工具各算各的", () => {
  // 第 0 次调用查两次，第 1 次想了 960 token 写卡（没说话），第 2 次才开口。
  const row = breakdownTurn(trace({
    contextMs: 91,
    firstTextMs: 15_814,
    rounds: [
      round({ ms: 2_369, firstMs: 1_502, reasoning: 51, completion: 120, tools: ["search_web", "search_web"] }),
      round({ ms: 10_206, firstMs: 1_175, reasoning: 960, completion: 1_500, tools: ["show_card"] }),
      round({ ms: 1_716, firstMs: 987, reasoning: 23, completion: 60 }),
    ],
    tools: [{ name: "search_web", ms: 603, ok: true }, { name: "search_web", ms: 691, ok: true }, { name: "show_card", ms: 575, ok: true }],
  }));
  assert.equal(row.speakingRound, 2);
  assert.equal(row.preRoundsMs, 2_369 + 10_206);
  assert.equal(row.preToolsMs, 603 + 691 + 575);
  assert.equal(row.ttftMs, 987);
  assert.deepEqual(row.toolsBeforeSpeech, ["search_web", "search_web", "show_card"]);
  assert.equal(row.lookedUp, true);
  // 开口那次想了 23 token：按这次的出字速度（60 token / 729 ms）估，不到 0.3 秒。
  assert.ok(row.thinkMs > 200 && row.thinkMs < 400, String(row.thinkMs));
  const total = row.contextMs + row.preRoundsMs + row.preToolsMs + row.ttftMs + row.thinkMs + row.otherMs;
  assert.ok(Math.abs(total - 15_814) < 2, "几段加起来就是首字");
});

test("首字拆开（新记录）：每次调用带 textMs，在哪次开的口、想了多久都是量出来的", () => {
  const row = breakdownTurn(trace({
    contextMs: 200,
    firstTextMs: 200 + 3_100 + 50,
    rounds: [round({ ms: 4_000, firstMs: 1_100, textMs: 3_100, reasoning: 300 })],
  }));
  assert.equal(row.speakingRound, 0);
  assert.equal(row.ttftMs, 1_100);
  assert.equal(row.thinkMs, 2_000);
  assert.equal(row.otherMs, 50);
  assert.equal(row.reasoning0, 300);
});

test("总账：开口前调工具的比例、第 0 次调用想过的比例、首轮命中按轮平均", () => {
  const summary = summarizeTurns([
    trace({ firstTextMs: 2_000, rounds: [round({ ms: 2_500, firstMs: 1_500, textMs: 1_700, cached: 8_000 })] }),
    trace({ firstTextMs: 6_000, rounds: [round({ ms: 2_000, tools: ["search_web"], toolMs: 1_500 }), round({ textMs: 1_000, reasoning: 200 })], tools: [{ name: "search_web", ms: 600, ok: true, round: 0 }] }),
    trace({ outcome: "acted", rounds: [round({ tools: ["set_reminder"], reasoning: 50 })], tools: [{ name: "set_reminder", ms: 10, ok: true, round: 0 }] }),
  ]);
  assert.equal(summary.turns, 3);
  assert.equal(summary.spoke, 2);
  assert.equal(summary.toolsBeforeSpeech.share, 0.5);
  assert.deepEqual(summary.toolsBeforeSpeech.top, [["search_web", 1]]);
  assert.equal(summary.thought0.share, 0.33);
  assert.equal(summary.lookedUp, 0.33);
  assert.equal(summary.firstRoundHit, Math.round(((8_000 + 1_000 + 1_000) / 3 / 16_000) * 100) / 100);
});

// MARK: 前缀

function replayCall(id: number, minutes: number, messages: { role: "system" | "user" | "assistant"; content: string }[], blobs: Record<string, string>, usage: Partial<Usage> = {}, tools?: string): ReplayCall {
  const refs = messages.map((message) => {
    const text = JSON.stringify(message);
    blobs[contentHash(text)] = text;
    return { role: message.role, hash: contentHash(text), chars: text.length };
  });
  if (tools) blobs[contentHash(tools)] = tools;
  const chars = messages.reduce((sum, message) => sum + message.content.length, 0) + (tools?.length ?? 0);
  return {
    id,
    kind: "reply",
    round: 0,
    trigger: "user",
    startedAt: new Date(Date.parse("2026-11-05T01:00:00Z") + minutes * 60_000).toISOString(),
    params: {},
    ...(tools ? { tools: { hash: contentHash(tools), names: ["t"], chars: tools.length } } : {}),
    messages: refs,
    output: { text: "", reasoning: "", toolCalls: [] },
    usage: { model: "deepseek:deepseek-flash", prompt: chars, cached: 0, completion: 10, reasoning: 0, ms: 1000, ...usage },
  };
}

test("开头一样的字数：整段一样的接着往下比，第一处不一样的那段比到分叉为止", () => {
  assert.equal(commonPrefixChars(["abc", "def", "ghi"], ["abc", "dXf", "ghi"]), 4);
  assert.equal(commonPrefixChars(["abc"], ["abc", "more"]), 3);
  assert.equal(commonPrefixChars([], ["abc"]), 0);
});

test("工具说明排在哪：三种拼法的先后", () => {
  const blobs: Record<string, string> = {};
  const call = replayCall(1, 0, [{ role: "system", content: "人设" }, { role: "system", content: "摘要" }, { role: "user", content: "在吗" }, { role: "system", content: "这一轮" }, { role: "user", content: "嗯" }], blobs, {}, "TOOLS");
  const heads = (toolsAt: "first" | "after-lead-system" | "hoisted") => promptPieces(call, blobs, toolsAt).map((piece) => (piece.startsWith("<tools>") ? "tools" : piece));
  assert.deepEqual(heads("first"), ["tools", "<system>人设", "<system>摘要", "<user>在吗", "<system>这一轮", "<user>嗯"]);
  assert.deepEqual(heads("after-lead-system"), ["<system>人设", "<system>摘要", "tools", "<user>在吗", "<system>这一轮", "<user>嗯"]);
  assert.deepEqual(heads("hoisted"), ["<system>人设", "<system>摘要", "<system>这一轮", "tools", "<user>在吗", "<user>嗯"]);
});

test("预期命中：和留存期内更早的调用比开头，折成 token、按 64 一块取整；拼法和服务商一样时误差最小", () => {
  const blobs: Record<string, string> = {};
  const persona = "人".repeat(3_000);
  const tools = "T".repeat(6_000);
  const first = replayCall(1, 0, [{ role: "system", content: persona }, { role: "user", content: "在吗" }], blobs, {}, tools);
  // 第二轮人设后面多了一段画像：工具说明排在消息前面的话，工具和人设都还命中。
  const second = replayCall(2, 3, [{ role: "system", content: `${persona}画像变了` }, { role: "user", content: "在吗" }], blobs, { cached: 9_000 }, tools);
  const late = replayCall(3, 60 * 10, [{ role: "system", content: persona }, { role: "user", content: "在吗" }], blobs, {}, tools);
  const rows = expectedHits([first, second, late], blobs, "first", 6 * 3_600_000);
  assert.equal(rows[0]!.expected, 0);
  assert.equal(rows[1]!.against?.id, 1);
  assert.equal(rows[1]!.expected % 64, 0);
  assert.ok(rows[1]!.expected >= 8_900 && rows[1]!.expected <= 9_100, String(rows[1]!.expected));
  // 隔了十个小时，过了留存期，不算。
  assert.equal(rows[2]!.expected, 0);
  const after = expectedHits([first, second], blobs, "after-lead-system");
  assert.ok(after[1]!.expected < 3_100, "工具说明排在人设后面时，人设一变工具说明也没命中");
  assert.ok(fitError(rows.slice(0, 2)) < fitError(after));
});

test("卡参数多少 token：参数字数按这次输出的「token / 字」折算，思考不算", () => {
  const call = replayCall(1, 0, [{ role: "user", content: "推荐三部电影" }], {});
  call.output = { text: "这三部。", reasoning: "想", toolCalls: [{ name: "show_card", arguments: "x".repeat(996) }, { name: "remember", arguments: "{}" }] };
  call.usage = { ...call.usage, completion: 600, reasoning: 100 };
  // 输出 1002 字、500 token（去掉思考），卡参数 996 字约 497 token。
  assert.deepEqual(cardArgumentTokens([call]), [497]);
});

test("一次调用里工具实际等了多久：只读的一拨一起跑，取最慢的；有副作用的挨个跑，加起来；两拨同时进行", () => {
  assert.equal(toolWallMs([{ name: "search_web", ms: 600, ok: true }, { name: "search_web", ms: 700, ok: true }]), 1300);
  assert.equal(toolWallMs([{ name: "search_web", ms: 600, ok: true, parallel: true }, { name: "search_web", ms: 700, ok: true, parallel: true }, { name: "read_page", ms: 900, ok: true, parallel: true }]), 900);
  assert.equal(toolWallMs([{ name: "search_web", ms: 600, ok: true, parallel: true }, { name: "set_reminder", ms: 100, ok: true }, { name: "show_card", ms: 300, ok: true }]), 600);
  assert.equal(toolWallMs([]), 0);
});

test("一份报告（/admin/replay-metrics 交出去的）：首字、前缀命中、没命中在哪一段、卡参数、花费都是数，不带一个字的原文", () => {
  const store = new ReplayStore(migratedSql(REPLAY_MIGRATIONS));
  const persona = { role: "system" as const, content: "你是 Sofy，说话像朋友。".repeat(40) };
  const said = "我下周三去协和医院复查甲状腺";
  const usage = (prompt: number, cached: number): Usage => ({ model: "deepseek:deepseek-flash", prompt, cached, completion: 120, reasoning: 0, ms: 1800, firstMs: 900, textMs: 900 });
  const at = (minutes: number) => new Date(Date.parse("2026-11-05T01:00:00Z") + minutes * 60_000);
  const record = (minutes: number, messages: ChatMessage[], cached: number, turn: string, card = false) =>
    store.record("reply", { messages, params: {}, output: { text: "好", reasoning: "", toolCalls: card ? [{ name: "show_card", arguments: JSON.stringify({ title: said, blocks: [] }) }] : [] }, usage: usage(4_000, cached), startedAt: at(minutes).toISOString() }, { turn, round: 0, trigger: "user" }, at(minutes));
  record(0, [persona, { role: "user", content: "在吗" }], 0, "t1");
  record(5, [persona, { role: "user", content: "在吗" }, { role: "assistant", content: "在" }, { role: "user", content: said }], 3_000, "t2", true);
  record(9, [{ role: "system", content: `现在是 ${at(9).toISOString()}` }, persona, { role: "user", content: said }], 0, "t3");
  const page = store.list({ days: 7, limit: 10 }, at(10));
  const trace = (turn: string, minutes: number) => ({ at: at(minutes).toISOString(), kind: "reply", cost: 0.001, ms: 2_000, data: { contextMs: 100, firstTextMs: 1_000, totalMs: 2_000, rounds: [{ ...usage(4_000, 0), tools: [] }], tools: [], scenarios: [], toolCount: 20, trigger: "user", outcome: "spoke", turn } });
  const report = replayReport({
    traces: [trace("t3", 9), trace("t2", 5), trace("t1", 0), { at: at(8).toISOString(), kind: "search", cost: 0.00075, ms: 400, data: { query: "协和医院 甲状腺 复查", results: 3 } }],
    calls: page.calls,
    blobs: page.blobs,
    enabled: true,
    days: 7,
    since: at(-60).getTime(),
    ttlMs: 6 * 3_600_000,
    now: at(10).getTime(),
  });
  assert.equal(report.calls, 3);
  assert.equal(report.turns_user.turns, 3);
  assert.equal(report.turns_user.firstText.p50, 1_000);
  assert.equal(report.prefixFit?.length, 3);
  assert.ok(report.prefix?.["回话首轮（他发起）"]);
  assert.equal(report.cardTokens?.n, 1);
  assert.deepEqual(Object.keys(report.spend).sort(), ["reply", "search"]);
  // 第三次开头换成了带时间的系统消息：和最像的那次从第 0 段（system）就不一样，只给位置。
  const third = report.worst?.find((row) => row.id === page.calls[0]!.id);
  assert.deepEqual(third?.divergence && "piece" in third.divergence ? [third.divergence.piece, third.divergence.role] : null, [0, "system"]);
  const text = JSON.stringify(report);
  for (const secret of [said, "协和", "说话像朋友", "在吗"]) assert.ok(!text.includes(secret), secret);
});

test("从哪里开始不一样只给位置：第几段、什么角色、第几个字", () => {
  assert.deepEqual(divergenceAt(["<system>你是 Sofy", "<user>在吗"], ["<system>你是 Sofy", "<user>在不在"]), { piece: 1, role: "user", char: 7 });
  assert.deepEqual(divergenceAt(["<system>a"], ["<system>a"]), { same: true });
  assert.deepEqual(divergenceAt(["<system>a"], ["<system>a", "<user>b"]), { samePieces: 1 });
});
