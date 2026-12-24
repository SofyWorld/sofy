import { log } from "./log.ts";
/**
 * Sofy 的声音。
 * App 不直接拿密钥：带自己的登录 token 来 /tts，这里转发过去（千问边出边传，微软整段收齐再回，见 speak）。
 * 地址是 TTS_URL（wrangler.jsonc 的 vars），密钥是 TTS_API_KEY（wrangler secret）。
 */

/** Sofy 的音色：晓晓的 DragonHD 版， */
const SOFY_VOICE = "zh-CN-Xiaoxiao:DragonHDFlashLatestNeural";
/**
 * 同一个晓晓的普通版。微软按发起请求的机房分配服务区，
 * 大陆用户走到的境外机房分到的区没有 DragonHD 音色，普通版哪个区都有，所以 HD 失败就换它。
 */
const FALLBACK_VOICE = "zh-CN-XiaoxiaoNeural";
/** 一次最多念多少字，防止被拿去批量念长文。 */
const MAX_CHARS = 600;

export class TtsUnavailableError extends Error {}

/**
 * 中国大陆的用户走阿里千问语音：微软那边在大陆网络下不稳。
 * 选千问 3.1 flash 是因为它是阿里语音合成里最便宜的（按 token 算，约 0.35 元/万字），比豆包便宜得多。
 * 密钥 QWEN_TTS_API_KEY 和地址 QWEN_TTS_BASE_URL 都是 wrangler secret，没配就还走微软；千问失败也退回微软，至少有声音。
 */
const QWEN_MODEL = "qwen-audio-3.1-tts-flash";
/** 谢舒柔：温柔、自然、知性的女声。 */
const QWEN_VOICE = "xieshurou_v3.1";
/** 千问能听一句话的语气描述。 */
const QWEN_INSTRUCTION = "像老朋友一样，轻松自然地聊天，语气温暖，带一点关心。";

/** 比这还小的"音频"多半是空的或报错页，要再要一次。 */
const MIN_AUDIO_BYTES = 1024;

/**
 * 千问那条（大陆）边出声音边往回传：原来整句做完才回，手机再整段下完才念，
 * 一句 10 个字服务器那边就要 2.4 秒。现在千问吐出第一段声音就开始往回传，App 边收边播。
 * 第一段声音到之前出错还能退回微软；开始传了以后出错，这段就到此为止。
 * 微软那条（境外）还是整段要完再回：原来边生成边往回流，服务器这边看到的都是 200，但大陆网络下可能没声音；
 * 整段收齐能确认真拿到了声音，空的或失败就换普通音色再要一次，失败也能在日志里看到。
 */
export async function speak(env: Env, text: string, country: string | undefined): Promise<Response> {
  const input = text.replace(/\*\*/g, "").trim().slice(0, MAX_CHARS);
  let lastProblem = "";
  if ((env.TTS_COUNTRY_OVERRIDE ?? country) === "CN" && env.QWEN_TTS_API_KEY && env.QWEN_TTS_BASE_URL) {
    try {
      return await streamFromQwen(env.QWEN_TTS_BASE_URL, env.QWEN_TTS_API_KEY, input);
    } catch (error) {
      lastProblem = error instanceof Error ? error.message : String(error);
      log.error("tts.failed", { provider: "qwen", reason: lastProblem });
    }
  }
  if (!env.TTS_URL || !env.TTS_API_KEY) throw new TtsUnavailableError(`TTS 没有配置 ${lastProblem}`);
  for (const voice of [SOFY_VOICE, FALLBACK_VOICE]) {
    try {
      const upstream = await fetch(new URL("/v1/audio/speech", env.TTS_URL), {
        method: "POST",
        headers: { authorization: `Bearer ${env.TTS_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: "tts-1-hd",
          input,
          voice,
          speed: 1.0,
          stream: false,
          cleaning_options: { remove_markdown: true, remove_emoji: true, remove_urls: true, remove_line_breaks: false },
        }),
      });
      if (!upstream.ok) {
        lastProblem = `status ${upstream.status} ${(await upstream.text().catch(() => "")).slice(0, 200)}`;
      } else {
        const audio = await upstream.arrayBuffer();
        if (audio.byteLength >= MIN_AUDIO_BYTES) {
          log.info("tts.ok", { provider: "azure", bytes: audio.byteLength, chars: input.length, voice });
          return mp3Response(audio, upstream.headers.get("content-type") ?? "audio/mpeg");
        }
        lastProblem = `only ${audio.byteLength}B`;
      }
    } catch (error) {
      lastProblem = error instanceof Error ? error.message : String(error);
    }
    log.error("tts.failed", { provider: "azure", voice, reason: lastProblem });
  }
  throw new TtsUnavailableError(`TTS 出错 ${lastProblem}`);
}

function mp3Response(audio: ArrayBuffer | Uint8Array, contentType: string): Response {
  return new Response(audio, { headers: { "content-type": contentType, "content-length": String(audio.byteLength), "cache-control": "no-store" } });
}

/**
 * 千问用 SSE 一段一段回：事件之间空一行，每个事件的 data 可能占好几行，拼起来是一个 JSON，音频是 base64 放在 output.audio.data 里。
 * 出错时 JSON 里有 code。各段 mp3 首尾相接就是完整的一段。
 * 等到第一段声音才返回 Response（之前出错就抛出去，由 speak 退回微软），之后的边收边往下传。
 */
async function streamFromQwen(baseUrl: string, apiKey: string, input: string): Promise<Response> {
  const startedAt = Date.now();
  const upstream = await fetch(`${baseUrl.replace(/\/$/, "")}/services/audio/tts/SpeechSynthesizer`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "x-dashscope-sse": "enable", "content-type": "application/json" },
    body: JSON.stringify({
      model: QWEN_MODEL,
      input: { text: input, voice: QWEN_VOICE, instruction: QWEN_INSTRUCTION },
      // 试过 16k：mp3 并没变小（70 字还是 240KB），音质明显变差，所以还是 24k。
      parameters: { format: "mp3", sample_rate: 24000 },
    }),
  });
  if (!upstream.ok || !upstream.body) throw new Error(`status ${upstream.status} ${(await upstream.text().catch(() => "")).slice(0, 200)}`);
  const audioChunks = qwenAudioChunks(upstream.body);
  const first = await audioChunks.next();
  if (first.done) throw new Error("no audio");
  const firstAudioMs = Date.now() - startedAt;
  let size = first.value.byteLength;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(first.value);
    },
    async pull(controller) {
      try {
        const next = await audioChunks.next();
        if (next.done) {
          log.info("tts.ok", { provider: "qwen", bytes: size, chars: input.length, voice: QWEN_VOICE, firstAudioMs, ms: Date.now() - startedAt });
          controller.close();
          return;
        }
        size += next.value.byteLength;
        controller.enqueue(next.value);
      } catch (error) {
        log.error("tts.stream_broke", { provider: "qwen", bytes: size }, error);
        controller.close();
      }
    },
    async cancel() {
      await audioChunks.return(undefined);
    },
  });
  return new Response(stream, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
}

/** 把千问的 SSE 拆成一段段 mp3 字节。 */
async function* qwenAudioChunks(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array, void, undefined> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (value) pending += value.replace(/\r\n/g, "\n");
      let boundary: number;
      while ((boundary = pending.indexOf("\n\n")) >= 0 || (done && pending.trim())) {
        const block = boundary >= 0 ? pending.slice(0, boundary) : pending;
        pending = boundary >= 0 ? pending.slice(boundary + 2) : "";
        const audio = qwenEventAudio(block);
        if (audio) yield audio;
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
    await body.cancel().catch(() => {});
  }
}

function qwenEventAudio(block: string): Uint8Array | null {
  const data = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5))
    .join("\n");
  if (!data.trim()) return null;
  const event = JSON.parse(data) as { code?: string; message?: string; output?: { audio?: { data?: string } } };
  if (event.code) throw new Error(`${event.code} ${event.message ?? ""}`);
  const audio = event.output?.audio?.data;
  return audio ? Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)) : null;
}
