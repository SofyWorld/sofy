import assert from "node:assert/strict";
import { test } from "node:test";
import { CONSENT_VERSION } from "@sofy/protocol";
import { Account, RENEW_AFTER_MS } from "./account.ts";
import { CredentialStore, MemoryStorage } from "./session.ts";

const SERVER = "https://api.example.com";

/** 一张 token：只有中间那段 JSON 有用。 */
function token(claims: Record<string, unknown>): string {
  return `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
}

test("没登录先登录；登上了没同意过先同意；同意过进对话页", () => {
  const storage = new MemoryStorage();
  const account = new Account(new CredentialStore(storage), storage, SERVER);
  assert.equal(account.stage, "signIn");
  account.signIn({ token: token({ sub: "u1" }), userId: "u1" });
  assert.equal(account.stage, "consent");
  account.agreed();
  assert.equal(account.stage, "home");
  // 重新打开网页：凭证和同意都还在。
  assert.equal(new Account(new CredentialStore(storage), storage, SERVER).stage, "home");
});

test("同意是跟着账号和说明的版本走的：换号、说明换了版本都要再问", () => {
  const storage = new MemoryStorage();
  const account = new Account(new CredentialStore(storage), storage, SERVER);
  account.signIn({ token: token({ sub: "u1" }), userId: "u1" });
  account.agreed();
  account.signOut();
  assert.equal(account.stage, "signIn");
  account.signIn({ token: token({ sub: "u1" }), userId: "u1" });
  assert.equal(account.stage, "consent", "退出登录时扔掉了这台上同意过的记录");
  storage.setItem("sofy.consent.u1", "2026-01-01");
  assert.equal(account.stage, "consent");
  storage.setItem("sofy.consent.u1", CONSENT_VERSION);
  assert.equal(account.stage, "home");
});

test("登录就算同意：直接进对话页，后端没收到的那一版记着待补，送到了或者退出登录就清掉", () => {
  const storage = new MemoryStorage();
  const account = new Account(new CredentialStore(storage), storage, SERVER);
  account.signIn({ token: token({ sub: "u1" }), userId: "u1" });
  account.agreedBySigningIn();
  assert.equal(account.stage, "home");
  assert.equal(account.unsentConsent, CONSENT_VERSION);
  // 下次打开网页还记着要补。
  assert.equal(new Account(new CredentialStore(storage), storage, SERVER).unsentConsent, CONSENT_VERSION);
  account.consentSent();
  assert.equal(account.unsentConsent, null);
  account.agreedBySigningIn();
  account.signOut();
  account.signIn({ token: token({ sub: "u1" }), userId: "u1" });
  assert.equal(account.unsentConsent, null);
});

test("过期的 token 当没登录", () => {
  const storage = new MemoryStorage();
  new CredentialStore(storage).write(SERVER, { token: token({ sub: "u1", exp: 1_000 }), userId: "u1" });
  const account = new Account(new CredentialStore(storage), storage, SERVER, () => 2_000_000);
  assert.equal(account.stage, "signIn");
  assert.equal(new CredentialStore(storage).read(SERVER), null);
});

test("续期：token 发出满一周才换；换来的是同一个号才换上，同意过的记录还在；中途退出了或换了号的不换", () => {
  const storage = new MemoryStorage();
  const issued = 1_800_000_000_000;
  let now = issued;
  const account = new Account(new CredentialStore(storage), storage, SERVER, () => now);
  assert.equal(account.needsRenewal, false, "没登录不换");
  account.signIn({ token: token({ sub: "u1", iat: issued / 1000 }), userId: "u1" });
  account.agreed();
  assert.equal(account.needsRenewal, false);
  now = issued + RENEW_AFTER_MS;
  assert.equal(account.needsRenewal, true);
  const fresh = token({ sub: "u1", iat: now / 1000 });
  account.renewed({ token: fresh, userId: "u1" });
  assert.equal(account.token, fresh);
  assert.equal(account.stage, "home");
  assert.equal(account.needsRenewal, false);
  assert.equal(new Account(new CredentialStore(storage), storage, SERVER, () => now).token, fresh, "存下来了");
  account.renewed({ token: token({ sub: "u2" }), userId: "u2" });
  assert.equal(account.token, fresh, "别的号的不换上");
  account.signOut();
  account.renewed({ token: fresh, userId: "u1" });
  assert.equal(account.token, null, "退出以后回来的不换上");
  account.signIn({ token: token({ sub: "u3" }), userId: "u3" });
  assert.equal(account.needsRenewal, false, "看不出发出时间的不换");
});
