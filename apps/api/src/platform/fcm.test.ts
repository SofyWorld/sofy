import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeJwt, decodeProtectedHeader, exportPKCS8, generateKeyPair, importSPKI, exportSPKI, jwtVerify } from "jose";
import { forgetFcmAccess, sendFcm } from "./fcm.ts";

const keys = await generateKeyPair("RS256", { extractable: true });
const account = {
  type: "service_account",
  project_id: "sofy-test",
  client_email: "push@sofy-test.iam.gserviceaccount.com",
  private_key: await exportPKCS8(keys.privateKey),
  token_uri: "https://oauth2.googleapis.com/token",
};
const env = { FCM_SERVICE_ACCOUNT: JSON.stringify(account) } as unknown as Env;
const TOKEN = "fcm-registration-token:APA91b";

function fakeGoogle(t: import("node:test").TestContext, send: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url === account.token_uri) return Response.json({ access_token: `access-${calls.length}`, expires_in: 3599 });
    return send();
  });
  return calls;
}

test("拿服务账号换访问令牌再发：令牌是服务账号签的、只要发推送的权限；内容是标题、正文和 open，安卓高优先级", async (t) => {
  forgetFcmAccess();
  const calls = fakeGoogle(t, () => Response.json({ name: "projects/sofy-test/messages/1" }));
  assert.equal(await sendFcm(env, TOKEN, { title: "Sofy", body: "今天的近期好了" }, { open: "now" }), "sent");

  const [exchange, send] = calls;
  const assertion = new URLSearchParams(String(exchange!.init.body)).get("assertion")!;
  assert.equal(decodeProtectedHeader(assertion).alg, "RS256");
  const verified = await jwtVerify(assertion, await importSPKI(await exportSPKI(keys.publicKey), "RS256"));
  assert.equal(verified.payload.iss, account.client_email);
  assert.equal(verified.payload.aud, account.token_uri);
  assert.equal(verified.payload.scope, "https://www.googleapis.com/auth/firebase.messaging");
  assert.equal(decodeJwt(assertion).exp! - decodeJwt(assertion).iat!, 3600);

  assert.equal(send!.url, "https://fcm.googleapis.com/v1/projects/sofy-test/messages:send");
  assert.equal((send!.init.headers as Record<string, string>).authorization, "Bearer access-1");
  assert.deepEqual(JSON.parse(String(send!.init.body)), {
    message: { token: TOKEN, notification: { title: "Sofy", body: "今天的近期好了" }, data: { open: "now" }, android: { priority: "HIGH", notification: { channel_id: "sofy" } } },
  });

  // 访问令牌留着复用，不每次都去换。
  await sendFcm(env, TOKEN, { title: "Sofy", body: "再一条" });
  assert.equal(calls.filter((call) => call.url === account.token_uri).length, 1);
});

test("token 没注册了算没了（去掉这台）；别的错算没发成；没配服务账号不发", async (t) => {
  forgetFcmAccess();
  t.mock.method(console, "error", () => {});
  let reply = () => Response.json({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 });
  fakeGoogle(t, () => reply());
  assert.equal(await sendFcm(env, TOKEN, { title: "Sofy", body: "x" }), "gone");
  reply = () => Response.json({ error: { status: "INVALID_ARGUMENT", message: "The registration token is not a valid FCM registration token" } }, { status: 400 });
  assert.equal(await sendFcm(env, TOKEN, { title: "Sofy", body: "x" }), "gone");
  reply = () => Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 });
  assert.equal(await sendFcm(env, TOKEN, { title: "Sofy", body: "x" }), "failed");
  assert.equal(await sendFcm({} as Env, TOKEN, { title: "Sofy", body: "x" }), "failed");
  assert.equal(await sendFcm({ FCM_SERVICE_ACCOUNT: "不是 JSON" } as unknown as Env, TOKEN, { title: "Sofy", body: "x" }), "failed");
});
