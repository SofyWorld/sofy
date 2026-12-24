/**
 * 翻译用的模型。默认 Claude Opus 5.5，
 * 走 Anthropic API（apps/api/.dev.vars 里ANTHROPIC_API_KEY）。
 * `--model flash` 换回 DeepSeek flash（不用 v4-pro）。
 * key 依次从环境变量、apps/api/.dev.vars 里找。DeepSeek 在云端会话里代理会替换 key，没有就填个占位的；
 * Claude 只认自己配的 API key，不借会话的代理和 Claude 订阅的身份。
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const MODEL = "deepseek-flash";
export const CLAUDE_MODEL = "claude-opus-5-5";

export interface Usage {
  prompt: number;
  cached: number;
  completion: number;
}

export interface JsonModel {
  /** 一问一答，要回一个 JSON 对象。 */
  json(system: string, user: string): Promise<unknown>;
}

/** .dev.vars 不进 git，没有就去环境变量找。 */
function devVarsPaths(repoRoot: string): string[] {
  const paths = [join(repoRoot, "apps/api/.dev.vars")];
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (common) paths.push(join(dirname(common), "apps/api/.dev.vars"));
  } catch {
    // 不在 git 里：只看这一份。
  }
  return [...new Set(paths)];
}

/** 环境变量或 .dev.vars 里的一项。 */
function readVar(repoRoot: string, name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  for (const devVars of devVarsPaths(repoRoot)) {
    if (!existsSync(devVars)) continue;
    const line = readFileSync(devVars, "utf8").split("\n").find((entry) => entry.startsWith(`${name}=`));
    const value = line?.slice(name.length + 1).trim().replace(/^["']|["']$/g, "");
    if (value) return value;
  }
  return undefined;
}

export function resolveApiKey(repoRoot: string): string {
  const key = readVar(repoRoot, "DEEPSEEK_API_KEY");
  if (key) return key;
  // 云端会话：出站走代理，代理把 key 换成真的。
  if (process.env.HTTPS_PROXY) return "sk-proxy";
  throw new Error("找不到 DeepSeek 的 key：设 DEEPSEEK_API_KEY，或者在 apps/api/.dev.vars 里配好");
}

export function resolveClaudeAuth(repoRoot: string): { apiKey: string; workspaceId?: string } {
  const apiKey = readVar(repoRoot, "ANTHROPIC_API_KEY");
  if (!apiKey) throw new Error("找不到 Anthropic 的 key：设 ANTHROPIC_API_KEY，或者在 apps/api/.dev.vars 里配好");
  const workspaceId = readVar(repoRoot, "ANTHROPIC_WORKSPACE_ID");
  return workspaceId ? { apiKey, workspaceId } : { apiKey };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function deepseek(options: { apiKey: string; onUsage?: (usage: Usage) => void; effort?: "low" | "medium" | "high" }): JsonModel {
  return {
    async json(system, user) {
      for (let attempt = 1; ; attempt++) {
        let response: Response;
        try {
          response = await fetch("https://api.deepseek.com/chat/completions", {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${options.apiKey}` },
            body: JSON.stringify({
              model: MODEL,
              messages: [
                { role: "system", content: system },
                { role: "user", content: user },
              ],
              response_format: { type: "json_object" },
              reasoning_effort: options.effort ?? "medium",
              stream: false,
            }),
          });
        } catch (error) {
          if (attempt < 4) {
            await sleep(2000 * 2 ** (attempt - 1));
            continue;
          }
          throw new Error(`连不上 DeepSeek：${(error as Error).message}`);
        }
        if (!response.ok) {
          const detail = await response.text();
          if (attempt < 4 && (response.status === 429 || response.status >= 500)) {
            await sleep(2000 * 2 ** (attempt - 1));
            continue;
          }
          if (response.status === 401) throw new Error("DeepSeek 不认这个 key（401）：设 DEEPSEEK_API_KEY，或者在 apps/api/.dev.vars 里配好");
          throw new Error(`DeepSeek ${response.status}：${detail.slice(0, 300)}`);
        }
        const data = (await response.json()) as { choices?: { message?: { content?: string } }[]; usage?: Record<string, number> };
        const usage = data.usage ?? {};
        options.onUsage?.({ prompt: usage.prompt_tokens ?? 0, cached: usage.prompt_cache_hit_tokens ?? 0, completion: usage.completion_tokens ?? 0 });
        const content = data.choices?.[0]?.message?.content ?? "";
        try {
          return JSON.parse(content) as unknown;
        } catch {
          // 偶尔交回坏掉的 JSON：再要一次。
          if (attempt < 3) continue;
          throw new Error(`DeepSeek 交回的不是 JSON：${content.slice(0, 200)}`);
        }
      }
    },
  };
}

/** 从回话里取出那个 JSON 对象：Claude 偶尔在前后加一句话或包一层 ```json。 */
function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new SyntaxError("没有 JSON 对象");
  return JSON.parse(text.slice(start, end + 1));
}

export function claude(options: { apiKey: string; workspaceId?: string; onUsage?: (usage: Usage) => void }): JsonModel {
  return {
    async json(system, user) {
      for (let attempt = 1; ; attempt++) {
        let response: Response;
        try {
          response = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-api-key": options.apiKey,
              "anthropic-version": "2023-06-01",
              ...(options.workspaceId ? { "anthropic-workspace-id": options.workspaceId } : {}),
            },
            body: JSON.stringify({
              model: CLAUDE_MODEL,
              max_tokens: 16000,
              // 同一种语言每批的说明一样，放缓存里。
              system: [{ type: "text", text: `${system}\n\n只回一个 JSON 对象，前后不要别的字。`, cache_control: { type: "ephemeral" } }],
              messages: [{ role: "user", content: user }],
            }),
          });
        } catch (error) {
          if (attempt < 4) {
            await sleep(2000 * 2 ** (attempt - 1));
            continue;
          }
          throw new Error(`连不上 Anthropic：${(error as Error).message}`);
        }
        if (!response.ok) {
          const detail = await response.text();
          if (attempt < 5 && (response.status === 429 || response.status === 529 || response.status >= 500)) {
            await sleep(4000 * 2 ** (attempt - 1));
            continue;
          }
          if (response.status === 401) throw new Error("Anthropic 不认这个 key（401）：设 ANTHROPIC_API_KEY，或者在 apps/api/.dev.vars 里配好");
          throw new Error(`Anthropic ${response.status}：${detail.slice(0, 300)}`);
        }
        const data = (await response.json()) as { content?: { type: string; text?: string }[]; usage?: Record<string, number> };
        const usage = data.usage ?? {};
        const cached = usage.cache_read_input_tokens ?? 0;
        // 写缓存那次按原价算，估价偏保守一点没关系。
        options.onUsage?.({ prompt: (usage.input_tokens ?? 0) + cached + (usage.cache_creation_input_tokens ?? 0), cached, completion: usage.output_tokens ?? 0 });
        const text = (data.content ?? []).filter((block) => block.type === "text").map((block) => block.text ?? "").join("");
        try {
          return extractJson(text);
        } catch {
          if (attempt < 3) continue;
          throw new Error(`Claude 交回的不是 JSON：${text.slice(0, 200)}`);
        }
      }
    },
  };
}
