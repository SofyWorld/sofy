import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ModelRequestError, ModelUnavailableError, requestToolCall, retryDelay, streamChat, transport, type CallRecord, type ChatMessage, type ChatRequest, type Meter, type StreamEvent, type ToolCall, type ToolDefinition, type Usage } from "./llm.ts";

const MODEL = "deepseek:deepseek-flash";
const env = { DEEPSEEK_API_KEY: "sk-test" } as Env;
const encoder = new TextEncoder();

const realFetch = globalThis.fetch;
const realTransport = { ...transport };
// 重来前的等待改短，测试不用真等；限时各条测试按需要自己改。
const FAST = { backoffMs: [1, 1] };
Object.assign(transport, FAST);
afterEach(() => {
  globalThis.fetch = realFetch;
  Object.assign(transport, realTransport, FAST);
});

interface Sent {
  url: string;
  method?: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  signal?: AbortSignal | null;
}

/** 换掉 fetch：记下发出去的请求，回 respond 给的响应。 */
function stubFetch(respond: (sent: Sent) => Response): Sent[] {
  const requests: Sent[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const sent: Sent = {
      url: String(input),
      method: init?.method,
      headers: Object.fromEntries(new Headers(init?.headers)),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      signal: init?.signal,
    };
    requests.push(sent);
    return respond(sent);
  }) as typeof fetch;
  return requests;
}

/** 服务商的流式响应。每个参数是一个网络包，包在哪里切开由测试决定。 */
function sse(...packets: (string | Uint8Array)[]): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        const packet = packets.shift();
        if (packet === undefined) controller.close();
        else controller.enqueue(typeof packet === "string" ? encoder.encode(packet) : packet);
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );
}

const data = (chunk: unknown) => `data: ${JSON.stringify(chunk)}\n\n`;
/** 只带 delta 的一片，外面的字段和 DeepSeek 发的一样。 */
const delta = (value: Record<string, unknown>) =>
  data({ id: "chatcmpl-1", object: "chat.completion.chunk", model: "deepseek-flash", choices: [{ index: 0, delta: value, logprobs: null, finish_reason: null }] });
const DONE = "data: [DONE]\n\n";

/** 读完一轮，交回所有事件。 */
async function collect(spec: string, request: ChatRequest, environment: Env = env): Promise<StreamEvent[]> {
  const events: StreamEvent[] = [];
  for await (const event of streamChat(spec, environment, request)) events.push(event);
  return events;
}

const USAGE = { prompt_tokens: 1200, completion_tokens: 60, total_tokens: 1260, prompt_cache_hit_tokens: 1024, prompt_cache_miss_tokens: 176, completion_tokens_details: { reasoning_tokens: 20 } };

/** DeepSeek 开着思考的一轮：先想，再说两段，再调 set_reminder，最后一片带用量。 */
const ROUND = [
  ": keep-alive\n\n",
  delta({ role: "assistant", content: null, reasoning_content: "" }),
  delta({ content: null, reasoning_content: "他说明晚" }),
  delta({ content: null, reasoning_content: "要给妈打电话。" }),
  delta({ content: "好，", reasoning_content: null }),
  delta({ content: "明晚七点提醒你。", reasoning_content: null }),
  delta({ tool_calls: [{ index: 0, id: "call_0_7f3a", type: "function", function: { name: "set_reminder", arguments: "" } }] }),
  delta({ tool_calls: [{ index: 0, function: { arguments: '{"text":"给妈' } }] }),
  delta({ tool_calls: [{ index: 0, function: { arguments: '打电话","at":"2026-10-28T19:00"}' } }] }),
  data({ choices: [{ index: 0, delta: { content: "" }, logprobs: null, finish_reason: "tool_calls" }], usage: USAGE }),
  DONE,
].join("");

const REMINDER_CALL: ToolCall = { id: "call_0_7f3a", type: "function", function: { name: "set_reminder", arguments: '{"text":"给妈打电话","at":"2026-10-28T19:00"}' } };

const ROUND_EVENTS: StreamEvent[] = [
  { type: "text", text: "好，" },
  { type: "text", text: "明晚七点提醒你。" },
  { type: "end", toolCalls: [REMINDER_CALL], reasoning: "他说明晚要给妈打电话。" },
];

const REMINDER_TOOL: ToolDefinition = {
  type: "function",
  function: { name: "set_reminder", description: "到点提醒他一件事。", parameters: { type: "object", properties: { text: { type: "string" }, at: { type: "string" } }, required: ["text", "at"] } },
};
const WORLD_TOOL: ToolDefinition = { type: "function", function: { name: "submit_world", description: "交回这个世界的骨架。", parameters: { type: "object" } } };

test("一轮完整的流：文字逐段交出，空的文字片段不出事件，思考和工具调用都在最后唯一的 end 里", async () => {
  stubFetch(() => sse(ROUND));
  assert.deepEqual(await collect(MODEL, { messages: [] }), ROUND_EVENTS);
});

test("网络包切在任何位置（汉字的字节中间、换行前后、一个字节一个包）结果都一样", async () => {
  const bytes = encoder.encode(ROUND);
  stubFetch(() => sse(...Array.from(bytes, (byte) => Uint8Array.of(byte))));
  assert.deepEqual(await collect(MODEL, { messages: [] }), ROUND_EVENTS, "一个字节一个包");
  for (let cut = 1; cut < bytes.length; cut++) {
    stubFetch(() => sse(bytes.slice(0, cut), bytes.slice(cut)));
    assert.deepEqual(await collect(MODEL, { messages: [] }), ROUND_EVENTS, `切在第 ${cut} 个字节`);
  }
});

test("SSE 的写法差异：注释行、\\r\\n 换行、data: 后面不带空格都认", async () => {
  stubFetch(() =>
    sse(
      ": ping\r\n\r\n",
      `data:${JSON.stringify({ choices: [{ delta: { content: "早" } }] })}\r\n\r\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: "上好" }, finish_reason: "stop" }] })}\r\n\r\n`,
      "data: [DONE]\r\n\r\n",
    ),
  );
  assert.deepEqual(await collect(MODEL, { messages: [] }), [
    { type: "text", text: "早" },
    { type: "text", text: "上好" },
    { type: "end", toolCalls: [], reasoning: "" },
  ]);
});

test("[DONE] 就是结束：后面再来的片段不理", async () => {
  stubFetch(() => sse(delta({ content: "好" }), DONE, delta({ content: "多出来的" })));
  assert.deepEqual(await collect(MODEL, { messages: [] }), [
    { type: "text", text: "好" },
    { type: "end", toolCalls: [], reasoning: "" },
  ]);
});

test("不发 [DONE] 直接关流：照常结束，用量照记", async () => {
  stubFetch(() => sse(delta({ content: "好" }), data({ choices: [], usage: USAGE })));
  const usages: Usage[] = [];
  assert.deepEqual(await collect(MODEL, { messages: [], meter: (usage) => usages.push(usage) }), [
    { type: "text", text: "好" },
    { type: "end", toolCalls: [], reasoning: "" },
  ]);
  assert.equal(usages.length, 1);
});

test("reportThinking：开始想时先发一条 thinking，一轮只发一条；思考字段是空串或 null 时不发", async () => {
  stubFetch(() => sse(ROUND));
  assert.deepEqual(await collect(MODEL, { messages: [], reportThinking: true }), [{ type: "thinking" }, ...ROUND_EVENTS]);

  stubFetch(() => sse(delta({ role: "assistant", content: "", reasoning_content: "" }), delta({ content: "嗯。", reasoning_content: null }), DONE));
  assert.deepEqual(await collect(MODEL, { messages: [], reportThinking: true }), [
    { type: "text", text: "嗯。" },
    { type: "end", toolCalls: [], reasoning: "" },
  ]);
});

test("工具调用按 index 归拢：交错来的两个调用各拼各的，id 和名字只在第一段", async () => {
  stubFetch(() =>
    sse(
      delta({ tool_calls: [{ index: 0, id: "call_a", type: "function", function: { name: "set_reminder", arguments: "" } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: '{"text":"取快递",' } }] }),
      delta({ tool_calls: [{ index: 1, id: "call_b", type: "function", function: { name: "track_goal", arguments: '{"title"' } }] }),
      delta({ tool_calls: [{ index: 0, function: { arguments: '"at":"2026-10-28T18:00"}' } }, { index: 1, function: { arguments: ':"每周跑三次"}' } }] }),
      DONE,
    ),
  );
  assert.deepEqual(await collect(MODEL, { messages: [] }), [
    {
      type: "end",
      reasoning: "",
      toolCalls: [
        { id: "call_a", type: "function", function: { name: "set_reminder", arguments: '{"text":"取快递","at":"2026-10-28T18:00"}' } },
        { id: "call_b", type: "function", function: { name: "track_goal", arguments: '{"title":"每周跑三次"}' } },
      ],
    },
  ]);

  // 本机模型（Ollama）一片里就给齐好几个完整的调用。
  stubFetch(() =>
    sse(
      delta({
        tool_calls: [
          { index: 0, id: "call_x", type: "function", function: { name: "set_reminder", arguments: '{"text":"倒垃圾","at":"2026-10-28T21:00"}' } },
          { index: 1, id: "call_y", type: "function", function: { name: "track_goal", arguments: '{"title":"早睡"}' } },
        ],
      }),
      DONE,
    ),
  );
  assert.deepEqual(await collect("local:qwen3:8b", { messages: [] }), [
    {
      type: "end",
      reasoning: "",
      toolCalls: [
        { id: "call_x", type: "function", function: { name: "set_reminder", arguments: '{"text":"倒垃圾","at":"2026-10-28T21:00"}' } },
        { id: "call_y", type: "function", function: { name: "track_goal", arguments: '{"title":"早睡"}' } },
      ],
    },
  ]);
});

test("onToolArguments：参数每到一段就交出去，都在 end 之前，空段不报", async () => {
  stubFetch(() => sse(ROUND));
  const log: string[] = [];
  for await (const event of streamChat(MODEL, env, { messages: [], onToolArguments: (piece) => log.push(`参数 ${piece}`) })) log.push(event.type);
  assert.deepEqual(log, ["text", "text", '参数 {"text":"给妈', '参数 打电话","at":"2026-10-28T19:00"}', "end"]);
});

test("工具调用缺 id 或名字：整轮报 ModelRequestError，用量照样记上", async () => {
  const broken = [
    { index: 0, type: "function", function: { name: "set_reminder", arguments: "{}" } },
    { index: 0, id: "call_a", type: "function", function: { arguments: "{}" } },
  ];
  for (const call of broken) {
    stubFetch(() => sse(delta({ tool_calls: [call] }), data({ choices: [], usage: USAGE }), DONE));
    const usages: Usage[] = [];
    await assert.rejects(
      collect(MODEL, { messages: [], meter: (usage) => usages.push(usage) }),
      (error) => error instanceof ModelRequestError && error.status === 200 && error.message.includes("工具调用缺少 id 或名字"),
    );
    assert.equal(usages.length, 1);
  }
});

test("工具调用的分片没带 index：带 id 的算新的一个，不带的接在上一个后面", async () => {
  stubFetch(() =>
    sse(
      delta({ tool_calls: [{ id: "call_a", type: "function", function: { name: "set_reminder", arguments: '{"text":' } }] }),
      delta({ tool_calls: [{ function: { arguments: '"取快递"}' } }] }),
      delta({ tool_calls: [{ id: "call_b", type: "function", function: { name: "track_goal", arguments: '{"title":"早睡"}' } }] }),
      DONE,
    ),
  );
  assert.deepEqual(await collect(MODEL, { messages: [] }), [
    {
      type: "end",
      reasoning: "",
      toolCalls: [
        { id: "call_a", type: "function", function: { name: "set_reminder", arguments: '{"text":"取快递"}' } },
        { id: "call_b", type: "function", function: { name: "track_goal", arguments: '{"title":"早睡"}' } },
      ],
    },
  ]);
});

test("没说完的一轮：被过滤、被服务商打断、工具调用写到一半被截断，都报 ModelRequestError(200)，不出 end，用量照记", async () => {
  const finished = (reason: string) => data({ choices: [{ index: 0, delta: { content: "" }, finish_reason: reason }], usage: USAGE });
  const call = delta({ tool_calls: [{ index: 0, id: "call_a", type: "function", function: { name: "set_reminder", arguments: '{"text":"取' } }] });
  const cases = [
    [[delta({ content: "这个" }), finished("content_filter")], "回答被服务商过滤了"],
    [[delta({ content: "这个" }), finished("insufficient_system_resource")], "服务商资源不够，回答被打断了"],
    [[call, finished("length")], "输出被截断，工具参数不完整"],
  ] as const;
  for (const [packets, message] of cases) {
    // 发不发 [DONE] 都一样。
    for (const tail of [[DONE], []]) {
      stubFetch(() => sse(...packets, ...tail));
      const events: StreamEvent[] = [];
      const usages: Usage[] = [];
      await assert.rejects(
        async () => {
          for await (const event of streamChat(MODEL, env, { messages: [], meter: (usage) => usages.push(usage) })) events.push(event);
        },
        (error) => error instanceof ModelRequestError && error.status === 200 && error.message.includes(message),
      );
      assert.ok(events.every((event) => event.type !== "end"));
      assert.equal(usages.length, 1);
    }
  }

  // 只是话说长了被截断：照常收下。
  stubFetch(() => sse(delta({ content: "很长的一段" }), finished("length"), DONE));
  assert.deepEqual(await collect(MODEL, { messages: [] }), [
    { type: "text", text: "很长的一段" },
    { type: "end", toolCalls: [], reasoning: "" },
  ]);
});

test("用量：DeepSeek 的缓存命中和思考 token 都记上，model 是完整的「服务商:模型名」（按它查价），end 之前就记好", async (t) => {
  t.mock.method(Date, "now", () => 1_000);
  stubFetch(() => sse(ROUND));
  const usages: Usage[] = [];
  for await (const event of streamChat(MODEL, env, { messages: [], meter: (usage) => usages.push(usage) })) {
    if (event.type === "end") assert.equal(usages.length, 1);
  }
  assert.deepEqual(usages, [{ model: MODEL, prompt: 1200, cached: 1024, completion: 60, reasoning: 20, ms: 0, firstMs: 0, textMs: 0, toolMs: 0, thinkEndMs: 0 }]);
});

test("用量：OpenAI 格式（最后单独一片、choices 为空、命中缓存在 prompt_tokens_details 里）也认，缺的字段记 0", async (t) => {
  t.mock.method(Date, "now", () => 1_000);
  const usages: Usage[] = [];
  stubFetch(() =>
    sse(
      data({ choices: [{ index: 0, delta: { role: "assistant", content: "在" } }], usage: null }),
      data({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: null }),
      data({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 12, prompt_tokens_details: { cached_tokens: 512 } } }),
      DONE,
    ),
  );
  await collect("local:qwen3:8b", { messages: [], meter: (usage) => usages.push(usage) });
  assert.deepEqual(usages, [{ model: "local:qwen3:8b", prompt: 900, cached: 512, completion: 12, reasoning: 0, ms: 0, firstMs: 0, textMs: 0 }]);
});

test("服务商没给用量：不调 meter，这一轮照常结束", async () => {
  stubFetch(() => sse(delta({ content: "好" }), DONE));
  let metered = false;
  assert.deepEqual(await collect(MODEL, { messages: [], meter: () => (metered = true) }), [
    { type: "text", text: "好" },
    { type: "end", toolCalls: [], reasoning: "" },
  ]);
  assert.equal(metered, false);
});

test("耗时：ms 从发请求算到流结束，firstMs 算到第一段思考、文字或工具参数；只有空片段就没有 firstMs", async (t) => {
  let clock = 10_000;
  t.mock.method(Date, "now", () => clock);
  const usages: Usage[] = [];
  stubFetch(() => {
    clock += 300; // 等响应头
    return sse(ROUND);
  });
  for await (const event of streamChat(MODEL, env, { messages: [], reportThinking: true, meter: (usage) => usages.push(usage) })) {
    if (event.type === "thinking") clock += 500; // 想了半秒才往下说
  }
  assert.equal(usages[0]?.firstMs, 300);
  assert.equal(usages[0]?.ms, 800);

  stubFetch(() => sse(delta({ role: "assistant", content: "" }), data({ choices: [{ index: 0, delta: { content: null }, finish_reason: "stop" }], usage: USAGE }), DONE));
  await collect(MODEL, { messages: [], meter: (usage) => usages.push(usage) });
  assert.equal(usages.length, 2);
  assert.ok(!("firstMs" in usages[1]!));
});

test("耗时：textMs 到第一个正文字、toolMs 到第一段工具参数、thinkEndMs 到最后一段思考；只说空白不算开口", async (t) => {
  let clock = 0;
  t.mock.method(Date, "now", () => clock);
  const usages: Usage[] = [];
  const chunks = [
    delta({ role: "assistant", reasoning_content: "想" }),
    delta({ reasoning_content: "完了" }),
    delta({ content: "  " }),
    delta({ content: "好。" }),
    delta({ tool_calls: [{ index: 0, id: "c1", function: { name: "set_reminder", arguments: "{}" } }] }),
    data({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: USAGE }),
    DONE,
  ];
  stubFetch(() => sse(...chunks));
  for await (const event of streamChat(MODEL, env, { messages: [], tools: [REMINDER_TOOL], meter: (usage) => usages.push(usage) })) {
    if (event.type === "end") break;
    clock += 100;
  }
  // 流是一次读进来的，钟只在交出事件时走：思考没有事件，所以三段都在 0；看得出谁先谁后就够了。
  assert.equal(usages[0]?.thinkEndMs, 0);
  assert.equal(typeof usages[0]?.textMs, "number");
  assert.equal(typeof usages[0]?.toolMs, "number");
  assert.ok((usages[0]?.toolMs ?? -1) >= (usages[0]?.textMs ?? 0));
});

test("回放：挂着 record 的 meter 拿到这次原样的输入、思考参数、全部正文和工具调用；没挂的照旧只记用量", async () => {
  stubFetch(() => sse(delta({ role: "assistant", reasoning_content: "嗯" }), delta({ content: "好，" }), delta({ content: "设好了。" }), delta({ tool_calls: [{ index: 0, id: "c1", function: { name: "set_reminder", arguments: '{"text":"喝水","at":"09:00"}' } }] }), data({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: USAGE }), DONE));
  const records: CallRecord[] = [];
  const meter: Meter = Object.assign(() => {}, { record: (call: CallRecord) => records.push(call) });
  const messages: ChatMessage[] = [{ role: "system", content: "你是 Sofy" }, { role: "user", content: "九点提醒我喝水" }];
  await collect(MODEL, { messages, tools: [REMINDER_TOOL], adaptiveThinking: true, effort: "low", meter });
  assert.equal(records.length, 1);
  const call = records[0]!;
  assert.deepEqual(call.messages, messages);
  assert.deepEqual(call.tools, [REMINDER_TOOL]);
  assert.deepEqual(call.params, { model: "deepseek-flash", thinking: { type: "adaptive" }, reasoning_effort: "low" });
  assert.deepEqual(call.output, { text: "好，设好了。", reasoning: "嗯", toolCalls: [{ name: "set_reminder", arguments: '{"text":"喝水","at":"09:00"}' }], finish: "tool_calls" });
  assert.equal(call.usage.prompt, 1200);
  assert.ok(!Number.isNaN(Date.parse(call.startedAt)));
});

test("回放：这一轮不完整（被过滤）也记下来，带上原因，再照常报错", async () => {
  stubFetch(() => sse(delta({ content: "半句" }), data({ choices: [{ index: 0, delta: {}, finish_reason: "content_filter" }], usage: USAGE }), DONE));
  const records: CallRecord[] = [];
  const meter: Meter = Object.assign(() => {}, { record: (call: CallRecord) => records.push(call) });
  await assert.rejects(collect(MODEL, { messages: [], meter }), /过滤/);
  assert.equal(records[0]?.output.error, "回答被服务商过滤了");
  assert.equal(records[0]?.output.finish, "content_filter");
});

test("服务商回错误状态：重来几回还不行，ModelRequestError 带上状态码和原话（最多 300 字），一个事件都不出", async () => {
  const cases = [
    [429, '{"error":{"message":"Rate limit reached for requests","type":"rate_limit_error"}}'],
    [503, "Service Unavailable"],
  ] as const;
  for (const [status, body] of cases) {
    const sent = stubFetch(() => new Response(body, { status }));
    const events: StreamEvent[] = [];
    await assert.rejects(
      async () => {
        for await (const event of streamChat(MODEL, env, { messages: [] })) events.push(event);
      },
      (error) => error instanceof ModelRequestError && error.status === status && error.message === `模型请求失败（${status}）：${body}`,
    );
    assert.deepEqual(events, []);
    assert.equal(sent.length, transport.attempts);
  }
  stubFetch(() => new Response("x".repeat(1000), { status: 500 }));
  await assert.rejects(collect(MODEL, { messages: [] }), { message: `模型请求失败（500）：${"x".repeat(300)}` });
});

test("密钥失效、余额不够、没权限、模型名不对（401、402、403、404）：报 ModelUnavailableError，用户看到「联系不上」，不重来", async () => {
  for (const status of [401, 402, 403, 404]) {
    const sent = stubFetch(() => new Response('{"error":{"message":"Authentication Fails"}}', { status }));
    await assert.rejects(
      collect(MODEL, { messages: [] }),
      (error) => error instanceof ModelUnavailableError && error.message.includes(`（${status}）`) && error.message.includes("Authentication Fails"),
    );
    assert.equal(sent.length, 1);
  }
});

test("错误响应的正文读不出来，或者 200 却没有正文：也是 ModelRequestError", async () => {
  stubFetch(() => new Response(new ReadableStream({ start: (controller) => controller.error(new Error("connection reset")) }), { status: 502 }));
  await assert.rejects(collect(MODEL, { messages: [] }), (error) => error instanceof ModelRequestError && error.status === 502 && error.message === "模型请求失败（502）：");

  stubFetch(() => new Response(null, { status: 200 }));
  await assert.rejects(collect(MODEL, { messages: [] }), (error) => error instanceof ModelRequestError && error.status === 200);
});

test("看不懂的片段：报 ModelRequestError(200)，之前的字已经交出去，不出 end、不记账", async () => {
  stubFetch(() => sse(delta({ content: "好" }), 'data: {"choices":[{"delta":{"content":"半\n\n', data({ choices: [], usage: USAGE }), DONE));
  const events: StreamEvent[] = [];
  let metered = false;
  await assert.rejects(
    async () => {
      for await (const event of streamChat(MODEL, env, { messages: [], meter: () => (metered = true) })) events.push(event);
    },
    (error) => error instanceof ModelRequestError && error.status === 200 && error.message.includes('看不懂的流式片段：{"choices"'),
  );
  assert.deepEqual(events, [{ type: "text", text: "好" }]);
  assert.equal(metered, false);
});

test("片段是 data: null 或者不是对象：也是看不懂的片段，不是类型错误", async () => {
  for (const chunk of ["null", "42", '"好"']) {
    stubFetch(() => sse(`data: ${chunk}\n\n`, DONE));
    await assert.rejects(collect(MODEL, { messages: [] }), (error) => error instanceof ModelRequestError && error.message.includes(`看不懂的流式片段：${chunk}`));
  }
});

test("中途取消（比如超时）：signal 交给 fetch，取消的原因原样抛出，不出 end、不记账", async () => {
  const controller = new AbortController();
  const reason = new DOMException("The operation was aborted due to timeout", "TimeoutError");
  const sent = stubFetch(({ signal }) => {
    // 和真的 fetch 一样：signal 一取消，响应体就带着取消的原因出错。
    let source: ReadableStreamDefaultController<Uint8Array> | undefined;
    signal?.addEventListener("abort", () => source?.error(signal.reason));
    return new Response(
      new ReadableStream<Uint8Array>({
        start(stream) {
          source = stream;
          stream.enqueue(encoder.encode(delta({ content: "好" })));
        },
      }),
    );
  });
  const events: StreamEvent[] = [];
  let metered = false;
  await assert.rejects(
    async () => {
      for await (const event of streamChat(MODEL, env, { messages: [], signal: controller.signal, meter: () => (metered = true) })) {
        events.push(event);
        controller.abort(reason);
      }
    },
    (error) => error === reason,
  );
  // 交给 fetch 的是这一回自己的 signal：调用方一取消，它跟着取消，原因不变。
  assert.equal(sent[0]?.signal?.aborted, true);
  assert.equal(sent[0]?.signal?.reason, reason);
  assert.deepEqual(events, [{ type: "text", text: "好" }]);
  assert.equal(metered, false);
});

test("调用方中途不读了（他点了停止）：连接跟着断掉，服务商那边不再接着生成", async () => {
  let cancelled!: () => void;
  const connectionClosed = new Promise<void>((resolve) => (cancelled = resolve));
  // 服务商还在一段段往外送，没送完。
  let sentPieces = 0;
  stubFetch(() =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(stream) {
          stream.enqueue(encoder.encode(delta({ content: `第${++sentPieces}段` })));
        },
        cancel: () => cancelled(),
      }),
    ),
  );
  const events: StreamEvent[] = [];
  for await (const event of streamChat(MODEL, env, { messages: [] })) {
    events.push(event);
    break;
  }
  assert.deepEqual(events, [{ type: "text", text: "第1段" }]);
  // 连接一直不断，这条一秒后失败。
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("连接没断")), 1000)));
  await Promise.race([connectionClosed, timeout]).finally(() => clearTimeout(timer));
});

test("读完一轮再断开也不出事：end 照常交出，用量照记", async () => {
  stubFetch(() => sse(ROUND));
  let metered = 0;
  const events: StreamEvent[] = [];
  for await (const event of streamChat(MODEL, env, { messages: [], meter: () => metered++ })) {
    events.push(event);
    if (event.type === "end") break;
  }
  assert.deepEqual(events, ROUND_EVENTS);
  assert.equal(metered, 1);
});

test("配置不对：格式不对、没登记的服务商、没配密钥、不是 flash 的 DeepSeek、线上没接的 Claude，都报 ModelUnavailableError，请求不发出去", async () => {
  const sent = stubFetch(() => sse(DONE));
  const cases = [
    ["deepseek-flash", env, /服务商:模型名/],
    [":deepseek-flash", env, /服务商:模型名/],
    ["gemini:gemini-3-pro", env, /没有登记的服务商"gemini"/],
    [MODEL, {} as Env, /DEEPSEEK_API_KEY 没有配置/],
    ["anthropic:claude-opus-5-5", env, /ANTHROPIC_API_KEY 没有配置/],
    ["deepseek:deepseek-v4-pro", env, /只用 deepseek-flash/],
    ["deepseek:deepseek-chat", env, /只用 deepseek-flash/],
    // 线上包里没接 Claude：配了 key 也走不通。
    ["anthropic:claude-opus-5-5", { ...env, ANTHROPIC_API_KEY: "sk-ant-test" } as Env, /线上用不了/],
  ] as const;
  for (const [spec, environment, message] of cases) {
    await assert.rejects(collect(spec, { messages: [] }, environment), (error) => error instanceof ModelUnavailableError && message.test(error.message), spec);
  }
  assert.equal(sent.length, 0);
});

test("请求：发到 /chat/completions，模型名去掉服务商前缀，开流式和用量；native 去掉，reasoning_content 和图片照带，传进来的消息不改", async () => {
  const sent = stubFetch(() => sse(DONE));
  const assistant: ChatMessage = { role: "assistant", content: null, tool_calls: [REMINDER_CALL], reasoning_content: "记个提醒。", native: [{ type: "text", text: "Claude 的原始内容" }] };
  const messages: ChatMessage[] = [
    { role: "system", content: "你是 Sofy。" },
    { role: "user", content: [{ type: "text", text: "明晚提醒我给妈打电话" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } }] },
    assistant,
    { role: "tool", tool_call_id: REMINDER_CALL.id, content: "好了" },
  ];
  const signal = new AbortController().signal;
  await collect(MODEL, { messages, tools: [REMINDER_TOOL], signal });
  const request = sent[0]!;
  assert.equal(request.url, "https://api.deepseek.com/chat/completions");
  assert.equal(request.method, "POST");
  assert.equal(request.headers.authorization, "Bearer sk-test");
  assert.equal(request.headers["content-type"], "application/json");
  // fetch 拿到的是这一回自己的 signal（响应头超时也从它断开），没取消时它也没取消。
  assert.ok(request.signal instanceof AbortSignal);
  assert.equal(request.signal.aborted, false);
  assert.deepEqual(request.body, {
    model: "deepseek-flash",
    messages: [messages[0], messages[1], { role: "assistant", content: null, tool_calls: [REMINDER_CALL], reasoning_content: "记个提醒。" }, messages[3]],
    tools: [REMINDER_TOOL],
    stream: true,
    stream_options: { include_usage: true },
  });
  assert.ok("native" in assistant, "换 Claude 时还要用");

  await collect(MODEL, { messages: [{ role: "user", content: "在吗" }] });
  assert.ok(!("tools" in sent[1]!.body), "不给 tools 就是这一轮不许调工具");
});

test("思考参数：noThinking 关掉（压过 adaptiveThinking），adaptiveThinking 交给模型，effort 只在没关时带；不支持的服务商什么都不加", async () => {
  const sent = stubFetch(() => sse(DONE));
  const cases: [string, Partial<ChatRequest>, Record<string, unknown>][] = [
    [MODEL, { noThinking: true, effort: "low" }, { thinking: { type: "disabled" } }],
    [MODEL, { noThinking: true, adaptiveThinking: true, effort: "low" }, { thinking: { type: "disabled" } }],
    [MODEL, { adaptiveThinking: true, effort: "low" }, { thinking: { type: "adaptive" }, reasoning_effort: "low" }],
    [MODEL, { effort: "high" }, { reasoning_effort: "high" }],
    [MODEL, {}, {}],
    ["local:qwen3:8b", { noThinking: true, effort: "high" }, {}],
    ["local:qwen3:8b", { adaptiveThinking: true, effort: "high" }, {}],
  ];
  for (const [spec, options, expected] of cases) {
    await collect(spec, { messages: [], ...options });
    const thinking = Object.fromEntries(Object.entries(sent.at(-1)!.body).filter(([key]) => key === "thinking" || key === "reasoning_effort"));
    assert.deepEqual(thinking, expected, `${spec} ${JSON.stringify(options)}`);
  }
});

test("本机模型：不带密钥；只按第一个冒号切，qwen3:8b 整个是模型名；地址可以用 LOCAL_LLM_BASE_URL 改", async () => {
  const sent = stubFetch(() => sse(DONE));
  await collect("local:qwen3:8b", { messages: [] }, {} as Env);
  assert.equal(sent[0]!.url, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(sent[0]!.body.model, "qwen3:8b");
  assert.ok(!("authorization" in sent[0]!.headers));

  await collect("local:qwen3:8b", { messages: [] }, { LOCAL_LLM_BASE_URL: "http://127.0.0.1:1234/v1" } as Env);
  assert.equal(sent[1]!.url, "http://127.0.0.1:1234/v1/chat/completions");
});

test("requestToolCall：交回指定工具的参数原文，同一轮别的工具不管", async () => {
  stubFetch(() =>
    sse(
      delta({ content: "我看看。" }),
      delta({ tool_calls: [{ index: 0, id: "call_a", type: "function", function: { name: "think", arguments: '{"effort":"low"}' } }] }),
      delta({ tool_calls: [{ index: 1, id: "call_b", type: "function", function: { name: "submit_world", arguments: '{"title":"雾' } }] }),
      delta({ tool_calls: [{ index: 1, function: { arguments: '港"}' } }] }),
      DONE,
    ),
  );
  assert.equal(await requestToolCall(MODEL, env, { messages: [], tools: [WORLD_TOOL] }, "submit_world"), '{"title":"雾港"}');
});

test("requestToolCall：模型没调这个工具，报 status 200 的 ModelRequestError（调用方靠它重试），带上它说的话", async () => {
  stubFetch(() => sse(delta({ content: "这个世界我还没想好" }), delta({ content: "，先聊聊？" }), DONE));
  await assert.rejects(
    requestToolCall(MODEL, env, { messages: [], tools: [WORLD_TOOL] }, "submit_world"),
    (error) => error instanceof ModelRequestError && error.status === 200 && error.message.includes("模型没有调用 submit_world") && !error.message.includes("这个世界") && error.said === "这个世界我还没想好，先聊聊？",
  );
});

/** 早报的样子：DeepSeek 把 make_card 用 DSML 标记写进了正文。 */
const DSML_TEXT = [
  "<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name=\"set_reminder\">\n",
  "<｜｜DSML｜｜ parameter name=\"text\" string=\"true\">给妈\n打电话</｜｜DSML｜｜ parameter>\n",
  "<｜｜DSML｜｜ parameter name=\"at\" string=\"true\">2026-10-28T19:00</｜｜DSML｜｜ parameter>\n",
  "<｜｜DSML｜｜ parameter name=\"links\" string=\"false\">[\"https://a.example\"]</｜｜DSML｜｜ parameter>\n",
  "</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>",
].join("");
const DSML_CALL: ToolCall = { id: "dsml_0", type: "function", function: { name: "set_reminder", arguments: JSON.stringify({ text: "给妈\n打电话", at: "2026-10-28T19:00", links: ["https://a.example"] }) } };

test("工具调用写进了正文（DSML 标记）：标记前的字照常交出，标记那段不当字发，转成正常的工具调用", async () => {
  // 每次切成几个字一段，标记会被切在任意位置。
  for (const size of [1, 3, 7, 1000]) {
    const pieces = ["好，排一张卡。", DSML_TEXT].join("").match(new RegExp(`[\\s\\S]{1,${size}}`, "g"))!;
    stubFetch(() => sse(...pieces.map((content) => delta({ content })), DONE));
    const events = await collect(MODEL, { messages: [], tools: [REMINDER_TOOL] });
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
    assert.equal(text, "好，排一张卡。", `每段 ${size} 个字`);
    assert.deepEqual(events.at(-1), { type: "end", toolCalls: [DSML_CALL], reasoning: "" }, `每段 ${size} 个字`);
  }
});

test("DSML 调用后面还有话：照常交出；正常的 tool_calls 和写进正文的并存时都收下", async () => {
  stubFetch(() => sse(delta({ tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "set_reminder", arguments: "{}" } }] }), delta({ content: `${DSML_TEXT}\n\n卡排好了。` }), DONE));
  const events = await collect(MODEL, { messages: [], tools: [REMINDER_TOOL] });
  assert.deepEqual(events, [
    { type: "text", text: "卡排好了。" },
    { type: "end", toolCalls: [{ id: "call_1", type: "function", function: { name: "set_reminder", arguments: "{}" } }, { ...DSML_CALL, id: "dsml_1" }], reasoning: "" },
  ]);
});

test("DSML 写到一半、或者这一轮没给工具：报 ModelRequestError(200) 让调用方重试，标记一个字也不交出去", async () => {
  for (const [content, tools] of [[DSML_TEXT.slice(0, 120), [REMINDER_TOOL]], [DSML_TEXT, undefined]] as const) {
    stubFetch(() => sse(delta({ content: `先说一句。${content}` }), DONE));
    const events: StreamEvent[] = [];
    await assert.rejects(
      (async () => {
        for await (const event of streamChat(MODEL, env, { messages: [], ...(tools ? { tools: [...tools] } : {}) })) events.push(event);
      })(),
      (error: unknown) => error instanceof ModelRequestError && error.status === 200,
    );
    assert.deepEqual(events, [{ type: "text", text: "先说一句。" }]);
  }
});

test("正文里普通的「<」不受影响：结尾的「<」先留着，流结束时照常交出", async () => {
  stubFetch(() => sse(delta({ content: "a<b，3 <" }), delta({ content: " 5" }), delta({ content: "，最后 <" }), DONE));
  const events = await collect(MODEL, { messages: [] });
  assert.equal(events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join(""), "a<b，3 < 5，最后 <");
  assert.deepEqual(events.at(-1), { type: "end", toolCalls: [], reasoning: "" });
});

// MARK: 连服务商的限时和重来（transport）

const OK_ROUND = () => sse(delta({ content: "好" }), data({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: USAGE }), DONE);

test("重来：忙（429、5xx）和连不上的那几回之后成了，照常交出这一轮，用户看不出来", async () => {
  for (const failure of [() => new Response("busy", { status: 503 }), () => new Response("", { status: 429 }), () => Promise.reject(new TypeError("Network connection lost."))]) {
    let calls = 0;
    globalThis.fetch = (async () => (++calls === 1 ? failure() : OK_ROUND())) as typeof fetch;
    const events = await collect(MODEL, { messages: [] });
    assert.equal(calls, 2);
    assert.deepEqual(events[0], { type: "text", text: "好" });
    assert.equal(events.at(-1)?.type, "end");
  }
});

test("重来：请求错了（400、422）不重来，直接报", async () => {
  for (const status of [400, 422]) {
    const sent = stubFetch(() => new Response("bad", { status }));
    await assert.rejects(collect(MODEL, { messages: [] }), (error) => error instanceof ModelRequestError && error.status === status);
    assert.equal(sent.length, 1);
  }
});

test("重来：连不上的错重来几回还不行，报 ModelRequestError(0)，带上原因", async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new TypeError("Network connection lost.");
  }) as typeof fetch;
  await assert.rejects(collect(MODEL, { messages: [] }), (error) => error instanceof ModelRequestError && error.status === 0 && error.message.includes("Network connection lost."));
  assert.equal(calls, transport.attempts);
});

test("Retry-After：说了等几秒至少等那么久，要等太久（超过 maxRetryAfterMs）就不等了", () => {
  transport.backoffMs = [400, 1200];
  assert.equal(retryDelay(1, null, 0), 400);
  assert.equal(retryDelay(2, null, 1), 1200 * 1.3);
  assert.equal(retryDelay(5, null, 0), 1200);
  assert.equal(retryDelay(1, "2", 0), 2000);
  assert.equal(retryDelay(1, "0", 0), 400);
  assert.equal(retryDelay(1, "30", 0), undefined);
  assert.equal(retryDelay(1, "不是数", 0), 400);
  assert.equal(retryDelay(1, new Date(Date.now() + 60_000).toUTCString(), 0), undefined);
});

test("Retry-After 太长：一回都不重来，报 429", async () => {
  const sent = stubFetch(() => new Response("slow down", { status: 429, headers: { "retry-after": "120" } }));
  await assert.rejects(collect(MODEL, { messages: [] }), (error) => error instanceof ModelRequestError && error.status === 429);
  assert.equal(sent.length, 1);
});

test("重来的窗口过了就不再重来：他在等回话", async () => {
  transport.retryWindowMs = 0;
  const sent = stubFetch(() => new Response("busy", { status: 502 }));
  await assert.rejects(collect(MODEL, { messages: [] }), (error) => error instanceof ModelRequestError && error.status === 502);
  assert.equal(sent.length, 1);
});

test("响应头一直不来：这一回按 504 放弃，重来还不来就报 504", async () => {
  transport.headersMs = 20;
  let calls = 0;
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
  }) as typeof fetch;
  await assert.rejects(collect(MODEL, { messages: [] }), (error) => error instanceof ModelRequestError && error.status === 504 && error.message.includes("没有回应"));
  assert.equal(calls, transport.attempts);
});

test("服务商排队只发 keep-alive：超过 firstDataMs 还没有 data 行，按 504 报，连接断开", async () => {
  transport.firstDataMs = 30;
  let cancelled = false;
  globalThis.fetch = (async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, 5));
          controller.enqueue(encoder.encode(": keep-alive\n\n"));
        },
        cancel() {
          cancelled = true;
        },
      }),
    )) as typeof fetch;
  await assert.rejects(collect(MODEL, { messages: [] }), (error) => error instanceof ModelRequestError && error.status === 504 && error.message.includes("还没开始生成"));
  assert.equal(cancelled, true);
});

test("生成到一半停住：两个 data 行之间超过 stallMs，按 504 报，之前的字已经交出去，不出 end", async () => {
  transport.stallMs = 20;
  let cancelled = false;
  let sentFirst = false;
  globalThis.fetch = (async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          if (!sentFirst) {
            sentFirst = true;
            controller.enqueue(encoder.encode(delta({ content: "好" })));
          }
          return new Promise(() => {});
        },
        cancel() {
          cancelled = true;
        },
      }),
    )) as typeof fetch;
  const events: StreamEvent[] = [];
  await assert.rejects(
    async () => {
      for await (const event of streamChat(MODEL, env, { messages: [] })) events.push(event);
    },
    (error) => error instanceof ModelRequestError && error.status === 504 && error.message.includes("停了"),
  );
  assert.deepEqual(events, [{ type: "text", text: "好" }]);
  assert.equal(cancelled, true);
});

test("等着重来时他点了停止：不再发下一回，取消的原因原样抛出", async () => {
  transport.backoffMs = [10_000];
  const controller = new AbortController();
  const reason = new DOMException("stopped", "AbortError");
  const sent = stubFetch(() => {
    setTimeout(() => controller.abort(reason), 5);
    return new Response("busy", { status: 503 });
  });
  await assert.rejects(collect(MODEL, { messages: [], signal: controller.signal }), (error) => error === reason);
  assert.equal(sent.length, 1);
});

test("一开始就取消了的：请求不发出去", async () => {
  const controller = new AbortController();
  controller.abort(new DOMException("stopped", "AbortError"));
  const sent = stubFetch(() => OK_ROUND());
  await assert.rejects(collect(MODEL, { messages: [], signal: controller.signal }), { name: "AbortError" });
  assert.equal(sent.length, 0);
});

test("meter.failed：重试完还是失败、模型没调要的工具时报一声，成功的、调用方自己取消的不报；报的时候出错不盖住原来的错", async () => {
  const failures: Error[] = [];
  const meter: Meter = Object.assign(() => {}, { failed: (error: Error) => failures.push(error) });
  stubFetch(() => new Response("Service Unavailable", { status: 503 }));
  await assert.rejects(collect(MODEL, { messages: [], meter }), ModelRequestError);
  assert.equal(failures.length, 1);
  assert.ok(failures[0] instanceof ModelRequestError && failures[0].status === 503);

  stubFetch(() => sse(delta({ content: "这个世界我还没想好" }), DONE));
  await assert.rejects(requestToolCall(MODEL, env, { messages: [], tools: [WORLD_TOOL], meter }, "submit_world"), ModelRequestError);
  assert.equal(failures.length, 2);

  stubFetch(() => sse(ROUND));
  await collect(MODEL, { messages: [], meter });
  assert.equal(failures.length, 2);

  const throwing: Meter = Object.assign(() => {}, {
    failed: () => {
      throw new Error("记账挂了");
    },
  });
  stubFetch(() => new Response("Service Unavailable", { status: 503 }));
  await assert.rejects(collect(MODEL, { messages: [], meter: throwing }), (error) => error instanceof ModelRequestError && error.status === 503);
});

test("meter.failed：调用方自己取消的不报，哪怕取消的原因就是一个 ModelRequestError", async () => {
  const failures: Error[] = [];
  const meter: Meter = Object.assign(() => {}, { failed: (error: Error) => failures.push(error) });
  const controller = new AbortController();
  stubFetch(() => {
    controller.abort(new ModelRequestError(504, "调用方的限时到了"));
    return new Response("Service Unavailable", { status: 503 });
  });
  await assert.rejects(collect(MODEL, { messages: [], meter, signal: controller.signal }));
  assert.equal(failures.length, 0);
});
