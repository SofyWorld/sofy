import assert from "node:assert/strict";
import { test } from "node:test";
import { connectedPage, mcpResultText } from "./account-connectors.ts";

test("登录完的那一页跳回 App，失败的原因不带标签", async () => {
  const ok = await connectedPage("notion", true).text();
  assert.match(ok, /sofy:\/\/connected\?connector=notion&ok=1/);
  const failed = connectedPage("notion", false, "<script>bad</script>");
  assert.equal(failed.status, 400);
  assert.doesNotMatch(await failed.text(), /<script>bad/);
});

test("MCP 结果只取文字，出错的标出来", () => {
  assert.equal(mcpResultText({ content: [{ type: "text", text: "页面一" }, { type: "image" }] }), "页面一\n[image]");
  assert.equal(mcpResultText({ content: [{ type: "text", text: "没权限" }], isError: true }), "对方报错：没权限");
  assert.equal(mcpResultText({}), "（对方没回内容）");
});
