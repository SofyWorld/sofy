import assert from "node:assert/strict";
import { test } from "node:test";
import { authorizeURL, handoffIn, parseOAuthReturn, type Pending } from "./oauth-flow.ts";

const pending: Pending = { provider: "google", state: "s-1", nonce: "n-1", handoff: null, popup: false };

test("授权地址：苹果不要名字邮箱、结果放在 # 后面；谷歌只要 id token；都带 state 和 nonce", () => {
  const apple = new URL(authorizeURL("apple", "com.example.sofy.web", "https://app.example.com/signin/return", pending));
  assert.equal(apple.origin + apple.pathname, "https://appleid.apple.com/auth/authorize");
  assert.equal(apple.searchParams.get("response_mode"), "fragment");
  assert.equal(apple.searchParams.get("scope"), null);
  assert.equal(apple.searchParams.get("nonce"), "n-1");
  const google = new URL(authorizeURL("google", "web.apps.googleusercontent.com", "https://app.example.com/signin/return", pending));
  assert.equal(google.searchParams.get("response_type"), "id_token");
  assert.equal(google.searchParams.get("state"), "s-1");
  assert.equal(google.searchParams.get("redirect_uri"), "https://app.example.com/signin/return");
});

test("回来的结果：state 对得上才认，取消和出错分开说，令牌交回发起时的 nonce 和那台设备的码", () => {
  const handoff = { ...pending, handoff: "ABC234" };
  assert.deepEqual(parseOAuthReturn(new URLSearchParams("state=s-1&id_token=jwt"), handoff), { kind: "token", provider: "google", idToken: "jwt", nonce: "n-1", handoff: "ABC234" });
  assert.equal(parseOAuthReturn(new URLSearchParams("state=forged&id_token=jwt"), pending).kind, "failed");
  assert.equal(parseOAuthReturn(new URLSearchParams("state=s-1&id_token=jwt"), null).kind, "failed");
  assert.equal(parseOAuthReturn(new URLSearchParams("state=s-1&error=access_denied"), pending).kind, "cancelled");
  assert.equal(parseOAuthReturn(new URLSearchParams("state=s-1&error=user_cancelled_authorize"), pending).kind, "cancelled");
  assert.equal(parseOAuthReturn(new URLSearchParams("state=s-1&error=invalid_request"), pending).kind, "failed");
  assert.equal(parseOAuthReturn(new URLSearchParams("state=s-1"), pending).kind, "failed");
});

test("安卓、Windows 版打开的地址：认出哪一家和码，别的地址不认", () => {
  assert.deepEqual(handoffIn({ pathname: "/signin/apple", search: "?handoff=abc-234" }), { provider: "apple", handoff: "ABC234" });
  assert.equal(handoffIn({ pathname: "/signin/apple", search: "" }), null);
  assert.equal(handoffIn({ pathname: "/signin/facebook", search: "?handoff=ABC234" }), null);
  assert.equal(handoffIn({ pathname: "/signin/return", search: "?handoff=ABC234" }), null);
});
