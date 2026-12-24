import type { ToolDefinition } from "../../platform/llm.ts";
import { defineTool, functionTool, type Tool } from "../tools/kit.ts";

/**
 * 要登录别家账号的插件。只接有官方远程 MCP、支持动态注册的（Notion）：
 * 交给 Agents SDK 的 MCP 客户端，登录、存令牌、续期、列工具都是它做，我们不用在对方后台建应用。
 * 工具原样交给模型，只挑几样用得上的，免得每轮的工具说明太长。
 * 要先在对方后台建应用的不接；飞书放弃了。
 *
 * 回调地址：{PUBLIC_API_ORIGIN}/connectors/callback/<他的 id>，SDK 按 state 认出是哪一个、换好令牌。
 * 登录完回到 sofy://connected?connector=<id>&ok=1|0，App 的登录窗口认这个地址收起。
 */

export interface McpAccount {
  url: string;
  /** 只把名字对得上的工具交给模型。 */
  tools: RegExp;
}

export const ACCOUNTS: Record<string, McpAccount> = {
  // Notion 的官方远程 MCP（Streamable HTTP，支持动态注册）。只要读写页面用的几样：搜、读、建页、改页。
  notion: { url: "https://mcp.notion.com/mcp", tools: /^notion-(search|fetch|create-pages|update-page)$/ },
};

export function publicOrigin(env: Env): string {
  return (env.PUBLIC_API_ORIGIN || "https://api.example.com").replace(/\/+$/, "");
}

/** 登录完回 App 的那一页：先试着跳回 App（登录窗口认 sofy:// 收起），跳不回（网页版）就写一句话。 */
export function connectedPage(connector: string, ok: boolean, error?: string): Response {
  const target = `sofy://connected?connector=${encodeURIComponent(connector)}&ok=${ok ? 1 : 0}`;
  const line = ok ? "连上了，回到 Sofy 就行。" : `没连上${error ? `：${error.replace(/[<>&"]/g, "")}` : ""}。回到 Sofy 再试一次。`;
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Sofy</title>
<body style="font:17px -apple-system,sans-serif;display:grid;place-items:center;height:90vh;color:#151617">${line}
<script>location.replace(${JSON.stringify(target)})</script></body>`;
  return new Response(html, { status: ok ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

// MARK: MCP 工具

/** MCP 的一个工具（SDK 的 listTools 给的那种）。 */
export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  serverId: string;
}

/** 交给模型的说明不超过这么长：Notion 的工具说明动辄几千字，每轮都带太贵。 */
const MCP_DESCRIPTION_CHARS = 700;
/** 工具结果交还给模型的上限。 */
const MCP_RESULT_CHARS = 8000;

/** 把一个 MCP 工具包成 Sofy 的工具：名字原样（Notion 的已经带 notion- 前缀），调用转给 callTool。 */
export function mcpTool(info: McpToolInfo, call: (name: string, args: Record<string, unknown>) => Promise<string>, label: string): Tool {
  const description = `【${label}】${(info.description ?? "").replace(/\s+/g, " ").slice(0, MCP_DESCRIPTION_CHARS)}`;
  const definition: ToolDefinition = functionTool(info.name, description, info.inputSchema && typeof info.inputSchema === "object" ? info.inputSchema : { type: "object", properties: {} });
  return defineTool<Record<string, unknown>>({
    name: info.name,
    runsOn: "server",
    definition: () => definition,
    parse: (args) => args,
    async run(args, { turn }) {
      const text = await call(info.name, args);
      turn.acted = true;
      return text.length > MCP_RESULT_CHARS ? `${text.slice(0, MCP_RESULT_CHARS)}…（太长，只给了前面）` : text;
    },
  });
}

/** MCP 工具结果里的文字拼起来；出错的照原话交还给模型。 */
export function mcpResultText(result: { content?: unknown; isError?: boolean }): string {
  const parts = Array.isArray(result.content) ? result.content : [];
  const text = parts
    .map((part) => (part && typeof part === "object" && "type" in part && part.type === "text" && "text" in part ? String(part.text) : part && typeof part === "object" && "type" in part ? `[${String(part.type)}]` : ""))
    .filter(Boolean)
    .join("\n");
  return result.isError ? `对方报错：${text || "没说原因"}` : text || "（对方没回内容）";
}
