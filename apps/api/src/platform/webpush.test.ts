import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeJwt, decodeProtectedHeader, importJWK, jwtVerify } from "jose";
import { base64urlDecode, base64urlEncode, encryptPayload, isPushEndpoint, sendWebPush, validPushKeys, vapidAuthorization } from "./webpush.ts";

// RFC 8291 附录 A 的那一组：同样的钥匙、盐和内容，加密出来的正文要一字不差。
const RFC = {
  plaintext: "V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24",
  serverPublicKey: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  serverPrivateKey: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  userPublicKey: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  userPrivateKey: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const subscription = { token: "https://fcm.googleapis.com/fcm/send/abc123", keys: { p256dh: RFC.userPublicKey, auth: RFC.auth } };

/** 浏览器那一边：用自己的私钥解开（RFC 8291 反过来走一遍），测随机加密的结果解得开。 */
async function decrypt(body: Uint8Array): Promise<string> {
  const salt = body.slice(0, 16);
  const idLength = body[20]!;
  const serverPublicKey = body.slice(21, 21 + idLength);
  const sealed = body.slice(21 + idLength);
  const userPublicKey = base64urlDecode(RFC.userPublicKey);
  const jwk = { kty: "EC", crv: "P-256", d: RFC.userPrivateKey, x: base64urlEncode(userPublicKey.slice(1, 33)), y: base64urlEncode(userPublicKey.slice(33)) };
  const userPrivate = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const serverKey = await crypto.subtle.importKey("raw", serverPublicKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: serverKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, userPrivate, 256));
  const derive = async (saltBytes: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) =>
    new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: saltBytes, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), bytes * 8));
  const enc = (value: string) => new TextEncoder().encode(value);
  const ikm = await derive(base64urlDecode(RFC.auth), shared, new Uint8Array([...enc("WebPush: info\0"), ...userPublicKey, ...serverPublicKey]), 32);
  const key = await crypto.subtle.importKey("raw", await derive(salt, ikm, enc("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: await derive(salt, ikm, enc("Content-Encoding: nonce\0"), 12) }, key, sealed));
  assert.equal(plain.at(-1), 2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

test("加密和 RFC 8291 附录 A 的例子一字不差", async () => {
  const body = await encryptPayload(subscription, base64urlDecode(RFC.plaintext), {
    salt: base64urlDecode(RFC.salt),
    serverPrivateKey: base64urlDecode(RFC.serverPrivateKey),
    serverPublicKey: base64urlDecode(RFC.serverPublicKey),
  });
  assert.equal(base64urlEncode(body), RFC.body);
});

test("每次随机的钥匙和盐：浏览器用自己的私钥解得开，两次加密的结果不一样", async () => {
  const message = JSON.stringify({ title: "Sofy", body: "今天的近期好了", open: "now" });
  const first = await encryptPayload(subscription, new TextEncoder().encode(message));
  const second = await encryptPayload(subscription, new TextEncoder().encode(message));
  assert.equal(await decrypt(first), message);
  assert.notEqual(base64urlEncode(first), base64urlEncode(second));
});

test("只往浏览器厂商的推送服务发；订阅的钥匙长度不对不收", () => {
  for (const endpoint of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QGuQyavXutnMfL",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ]) {
    assert.ok(isPushEndpoint(endpoint), endpoint);
  }
  for (const endpoint of ["http://fcm.googleapis.com/fcm/send/abc", "https://evil.example/fcm.googleapis.com", "https://fcm.googleapis.com.evil.example/x", "https://127.0.0.1/", "不是地址"]) {
    assert.ok(!isPushEndpoint(endpoint), endpoint);
  }
  assert.ok(validPushKeys({ p256dh: RFC.userPublicKey, auth: RFC.auth }));
  assert.ok(!validPushKeys({ p256dh: RFC.auth, auth: RFC.auth }));
  assert.ok(!validPushKeys({ p256dh: RFC.userPublicKey, auth: RFC.userPublicKey }));
  assert.ok(!validPushKeys({ p256dh: "%%%", auth: RFC.auth }));
});

test("VAPID：ES256 签给推送服务那个源，12 小时有效，带着我们的公钥", async () => {
  const now = new Date("2026-10-28T06:00:00Z");
  const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", RFC.serverPublicKey, RFC.serverPrivateKey, now);
  const [, jwt, key] = /^vapid t=([^,]+), k=(.+)$/.exec(header) ?? [];
  assert.equal(key, RFC.serverPublicKey);
  assert.equal(decodeProtectedHeader(jwt!).alg, "ES256");
  const claims = decodeJwt(jwt!);
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.equal(claims.exp, now.getTime() / 1000 + 12 * 3600);
  assert.equal(claims.sub, "mailto:hello@example.com");
  const publicKey = base64urlDecode(RFC.serverPublicKey);
  const verifier = await importJWK({ kty: "EC", crv: "P-256", x: base64urlEncode(publicKey.slice(1, 33)), y: base64urlEncode(publicKey.slice(33)) }, "ES256");
  await jwtVerify(jwt!, verifier, { currentDate: now });
});

test("发出去：201 算送到，404、410 算订阅没了，别的算没发成；没配密钥、地址不是推送服务就不发", async (t) => {
  const env = { VAPID_PUBLIC_KEY: RFC.serverPublicKey, VAPID_PRIVATE_KEY: RFC.serverPrivateKey } as unknown as Env;
  t.mock.method(console, "error", () => {});
  let status = 201;
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    requests.push(new Request(input, init));
    return new Response(null, { status });
  });
  assert.equal(await sendWebPush(env, subscription, { title: "Sofy", body: "你好" }), "sent");
  const sent = requests[0]!;
  assert.equal(sent.url, subscription.token);
  assert.equal(sent.headers.get("content-encoding"), "aes128gcm");
  assert.equal(sent.headers.get("ttl"), "86400");
  assert.match(sent.headers.get("authorization") ?? "", /^vapid t=/);
  assert.equal(await decrypt(new Uint8Array(await sent.arrayBuffer())), JSON.stringify({ title: "Sofy", body: "你好" }));

  for (const [code, outcome] of [[404, "gone"], [410, "gone"], [429, "failed"], [500, "failed"]] as const) {
    status = code;
    assert.equal(await sendWebPush(env, subscription, { title: "Sofy", body: "你好" }), outcome, String(code));
  }
  const count = requests.length;
  assert.equal(await sendWebPush({} as Env, subscription, { title: "Sofy", body: "你好" }), "failed");
  assert.equal(await sendWebPush(env, { ...subscription, token: "https://evil.example/x" }, { title: "Sofy", body: "你好" }), "failed");
  assert.equal(requests.length, count);
});
