/**
 * DeepSeek 偶尔不走 tool_calls，而是用它自己的 DSML 标记把工具调用写进正文（、两期早报把
 * `<｜｜DSML｜｜ invoke name="make_card">…` 原样发给了他）。见到标记就不再当字交出去，结束时按工具调用解析。
 * 竖线是全角的，个数和空格不固定。
 */
export const DSML_MARKER = /<｜+\s*DSML\s*｜+/;
const DSML_INVOKE = /<｜+\s*DSML\s*｜+\s*invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/｜+\s*DSML\s*｜+\s*invoke\s*>/g;
const DSML_PARAMETER = /<｜+\s*DSML\s*｜+\s*parameter\s+name="([^"]+)"(?:\s+string="(true|false)")?\s*>([\s\S]*?)<\/｜+\s*DSML\s*｜+\s*parameter\s*>/g;
const DSML_CALLS_END = /<\/｜+\s*DSML\s*｜+\s*(?:function_)?calls\s*>/g;

/** text 结尾有几个字可能是 DSML 标记的开头（「<」「<｜｜DS」这种），没有就是 0。 */
export function dsmlPrefixLength(text: string): number {
  const start = text.lastIndexOf("<");
  if (start < 0 || text.length - start > 16) return 0;
  const tail = text.slice(start).replace(/\s+/g, "").replace(/｜+/g, "｜");
  return "<｜DSML｜".startsWith(tail) ? text.length - start : 0;
}

/** 解析写进正文的工具调用。string="false" 的参数是 JSON，其余是原文；after 是整段调用后面还有的字。 */
export function parseDsmlCalls(text: string): { calls: { name: string; arguments: string }[]; after: string } {
  const calls = [...text.matchAll(DSML_INVOKE)].map(([, name, body]) => {
    const input: Record<string, unknown> = {};
    for (const [, key, isString, raw] of body!.matchAll(DSML_PARAMETER)) {
      if (isString === "false") {
        try {
          input[key!] = JSON.parse(raw!);
          continue;
        } catch {
          // 不是合法 JSON：当原文收下，交给工具自己的校验。
        }
      }
      input[key!] = raw;
    }
    return { name: name!, arguments: JSON.stringify(input) };
  });
  const ends = [...text.matchAll(DSML_CALLS_END)];
  const last = ends.at(-1);
  const after = last ? text.slice(last.index + last[0].length).trim() : "";
  return { calls, after };
}
