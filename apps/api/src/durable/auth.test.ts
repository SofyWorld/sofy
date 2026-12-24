import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { registerHooks } from "node:module";
import { durableStorage } from "../platform/testing.ts";
import { mock, test } from "node:test";
import { base64url, decodeJwt, decodeProtectedHeader, exportJWK, generateKeyPair, SignJWT, UnsecuredJWT, type JWTPayload } from "jose";
import {
  CODE_TTL_MS,
  DAILY_SENDS_PER_ADDRESS,
  FIXED_SECRET_FAILURES_PER_DAY,
  FIXED_SECRET_FAILURES_PER_IP_HOUR,
  hashCode,
  HOURLY_SENDS_PER_IP,
  MAX_ATTEMPTS,
  RESEND_INTERVAL_MS,
} from "../domains/accounts/one-time-code.ts";

// auth.ts、accounts.ts 是给 wrangler 打包的：相对导入不带扩展名，还要 Workers 才有的 cloudflare:workers。
// Node 里加载前补上扩展名，DurableObject 换成只存 ctx 的空壳；erase.ts 会拖进整个 SofyAgent，换成只记一笔的替身；
// token 的版本号本来存在各人的 SofyAgent 里（token-epoch.ts），换成存在 env.epochs 里。
const stub = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") {
      return { url: stub("export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }"), shortCircuit: true };
    }
    if (specifier.replace(/\.ts$/, "") === "./erase" && context.parentURL?.endsWith("/auth.ts")) {
      return { url: stub("export async function eraseUserData(env, userId) { env.erasedUsers.push(userId); }"), shortCircuit: true };
    }
    if (specifier.replace(/\.ts$/, "") === "./token-epoch" && context.parentURL?.endsWith("/auth.ts")) {
      return {
        url: stub(
          "export async function currentEpoch(env, userId) { return env.epochs.get(userId) ?? 0; }\n" +
            "export async function bumpEpoch(env, userId) { const next = (env.epochs.get(userId) ?? 0) + 1; env.epochs.set(userId, next); return next; }",
        ),
        shortCircuit: true,
      };
    }
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && !context.parentURL?.includes("/node_modules/")) return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});
const { Accounts } = await import("./accounts.ts");
const {
  AuthConfigError,
  confirmNewAccount,
  deleteAccount,
  issueAnonymousToken,
  REVIEW_EMAIL,
  sendSignInCode,
  sharedAccountIds,
  SignInError,
  signInTestAccount,
  signInWithApple,
  signInWithCode,
  signInWithGoogle,
  issueTicket,
  renewToken,
  signOutEverywhere,
  testAccountToken,
  tokenForPairedDevice,
  verifyTicket,
  verifyToken,
} = await import("./auth.ts");
const { t: msg } = await import("../platform/messages.ts");

// Workers 的 crypto.subtle 比标准多一个 timingSafeEqual（secrets.ts 用），Node 没有，拿 node:crypto 的同名函数补上。
crypto.subtle.timingSafeEqual = (a, b) => timingSafeEqual(bytes(a), bytes(b));

function bytes(data: ArrayBuffer | ArrayBufferView): Uint8Array {
  return ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
}

// 苹果、谷歌的公钥地址交回测试里生成的一把钥匙；别的地址一律报错，测试不联网。
const published = await generateKeyPair("RS256");
const impostor = await generateKeyPair("RS256");
const KEY_ID = "fake-key-1";
const keySet = { keys: [{ ...(await exportJWK(published.publicKey)), kid: KEY_ID, alg: "RS256", use: "sig" }] };
const KEY_SET_URLS = ["https://appleid.apple.com/auth/keys", "https://www.googleapis.com/oauth2/v3/certs"];
mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
  const url = input instanceof Request ? input.url : String(input);
  if (KEY_SET_URLS.includes(url)) return Response.json(keySet);
  throw new Error(`测试里不联网：${url}`);
});

const SECRET = "fake-auth-secret-for-tests-only-0001";
const OTHER_SECRET = "another-fake-secret-for-tests-0002";
const PASSPHRASE = "fake test passphrase 42";
const REVIEW_CODE = "246810";
const GOOGLE_CLIENT_ID = "fake-ios-client.apps.googleusercontent.com";
const GOOGLE_WEB_CLIENT_ID = "fake-web-client.apps.googleusercontent.com";
const APPLE_SERVICES_ID = "com.example.sofy.web";
const IP = "203.0.113.7";
const T0 = Date.parse("2026-10-27T08:00:00Z");
const DAY = 86_400_000;

type Vars = Partial<Pick<Env, "AUTH_SECRET" | "TEST_LOGIN_CODE" | "REVIEW_LOGIN_CODE" | "GOOGLE_CLIENT_ID" | "GOOGLE_WEB_CLIENT_ID" | "APPLE_SERVICES_ID" | "ALIYUN_ACCESS_KEY_ID" | "ALIYUN_ACCESS_KEY_SECRET" | "ALIYUN_SMS_SIGN_NAME" | "ALIYUN_SMS_TEMPLATE_CODE">>;
type Mail = { to: string; subject: string; text: string; html: string };
type Backend = ReturnType<typeof backend>;

/** 一套假的后端：账号目录是真的 Accounts（数据在内存 SQLite 里），钱包、发信、清数据只记下调用。 */
function backend(vars: Vars = {}) {
  const storage = durableStorage();
  const sql = storage.sql;
  const directory = new Accounts({ storage } as unknown as DurableObjectState, {} as Env);
  const exempt = new Map<string, boolean>();
  const erasedWallets: string[] = [];
  const erasedUsers: string[] = [];
  const outbox = { sent: [] as Mail[], down: false };
  const env = {
    AUTH_SECRET: SECRET,
    ...vars,
    Accounts: { idFromName: (name: string) => name, get: () => directory },
    Wallet: {
      idFromName: (userId: string) => userId,
      get: (userId: string) => ({ setExempt: async (value: boolean) => void exempt.set(userId, value), erase: async () => void erasedWallets.push(userId) }),
    },
    EMAIL: {
      send: async (mail: Mail) => {
        if (outbox.down) throw new Error("邮件服务挂了");
        outbox.sent.push(mail);
      },
    },
    erasedUsers,
    epochs: new Map<string, number>(),
  } as unknown as Env;
  return { env, directory, sql, exempt, erasedWallets, erasedUsers, outbox, epochs: (env as unknown as { epochs: Map<string, number> }).epochs };
}

/** 给这个邮箱发码，从发出去的信里取出验证码。 */
async function mailedCode(b: Backend, address: string, ip: string | null = IP): Promise<string> {
  await sendSignInCode(b.env, "email", address, ip);
  const code = /^(\d{6}) /.exec(b.outbox.sent.at(-1)?.subject ?? "")?.[1];
  assert.ok(code, "信里没有验证码");
  return code;
}

/** 登录不成要抛 SignInError，message 是直接给用户看的那句话。 */
async function refused(attempt: Promise<unknown>, message: string): Promise<void> {
  await assert.rejects(attempt, (error) => {
    assert.ok(error instanceof SignInError, `不是 SignInError：${String(error)}`);
    assert.equal(error.message, message);
    return true;
  });
}

const outcome = ({ userId, switched, returning }: { userId: string; switched: boolean; returning: boolean }) => ({ userId, switched, returning });
const hmac = (claims: JWTPayload, secret = SECRET) => new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).sign(new TextEncoder().encode(secret));

/** 苹果、谷歌发的 id token，默认用公钥地址上那把钥匙签。 */
function idToken(claims: { iss: string; aud: string; sub?: string; exp?: number; nonce?: string }, key = published.privateKey): Promise<string> {
  const jwt = new SignJWT(claims.nonce ? { nonce: claims.nonce } : {}).setProtectedHeader({ alg: "RS256", kid: KEY_ID }).setIssuer(claims.iss).setAudience(claims.aud).setIssuedAt().setExpirationTime(claims.exp ?? "10m");
  if (claims.sub) jwt.setSubject(claims.sub);
  return jwt.sign(key);
}

test("匿名 token：HS256 签名，带着新的用户 id 和来历，一年有效", async () => {
  const { env } = backend();
  const { userId, token } = await issueAnonymousToken(env);
  // routes/admin.ts 的 /admin 和 SPEND_ALERT_USER 都按这个格式认账号 id（routes/http.ts 的 ACCOUNT_ID）。
  assert.match(userId, /^[0-9a-f-]{36}$/);
  assert.equal(await verifyToken(env, token), userId);
  assert.deepEqual(decodeProtectedHeader(token), { alg: "HS256" });
  const claims = decodeJwt(token);
  assert.equal(claims.sub, userId);
  assert.equal(claims.kind, "anonymous");
  assert.equal(claims.iss, "sofy-api");
  assert.equal(claims.aud, "sofy-app");
  assert.equal(claims.exp! - claims.iat!, 365 * 86_400);
  assert.notEqual((await issueAnonymousToken(env)).userId, userId);
});

test("手机里存着的 token 照样认：iss、aud、算法一改，所有人都会掉线，匿名号的数据也就找不回来了", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const { env } = backend();
  const userId = "00000001-0000-4000-8000-000000000001";
  const issuedAt = Math.floor(T0 / 1000) - 30 * 86_400;
  const token = await new SignJWT({ kind: "anonymous" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer("sofy-api")
    .setAudience("sofy-app")
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 365 * 86_400)
    .sign(new TextEncoder().encode(SECRET));
  assert.equal(await verifyToken(env, token), userId);
});

test("token 过了 364 天还认，满一年就不认了", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const { env } = backend();
  const { userId, token } = await issueAnonymousToken(env);
  t.mock.timers.setTime(T0 + 364 * DAY);
  assert.equal(await verifyToken(env, token), userId);
  t.mock.timers.setTime(T0 + 365 * DAY + 60_000);
  assert.equal(await verifyToken(env, token), null);
});

test("续期：换出来的 token 是同一个号、同样的来历，从现在起再管一年；旧的照样能用；不对的 token 换不出来", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const { env } = backend();
  const { userId, token } = await issueAnonymousToken(env);
  t.mock.timers.setTime(T0 + 300 * DAY);
  const renewed = await renewToken(env, token);
  assert.equal(renewed?.userId, userId);
  const claims = decodeJwt(renewed!.token);
  assert.equal(claims.kind, "anonymous");
  assert.equal(claims.iat, Math.floor((T0 + 300 * DAY) / 1000));
  assert.equal(claims.exp! - claims.iat!, 365 * 86_400);
  assert.equal(await verifyToken(env, token), userId);
  t.mock.timers.setTime(T0 + 400 * DAY);
  assert.equal(await verifyToken(env, token), null);
  assert.equal(await verifyToken(env, renewed!.token), userId);
  assert.equal(await renewToken(env, token), null);
  assert.equal(await renewToken(env, "not-a-token"), null);
});

test("改过的、伪造的、别的密钥签的、格式不对的 token 一律不认，也不抛错", async () => {
  const { env } = backend();
  const { token } = await issueAnonymousToken(env);
  const [header, payload, signature] = token.split(".") as [string, string, string];
  const claims = decodeJwt(token);
  const forged = [
    // 用户 id 换成别人的，签名照抄。
    `${header}.${base64url.encode(JSON.stringify({ ...claims, sub: crypto.randomUUID() }))}.${signature}`,
    // 签名中间改一个字（最后一个字可能只差填充位，改了等于没改）。
    `${header}.${payload}.${signature.slice(0, 10)}${signature[10] === "A" ? "B" : "A"}${signature.slice(11)}`,
    // 去掉签名，或者声明不签名。
    `${header}.${payload}.`,
    new UnsecuredJWT(claims).encode(),
    // 内容一样，换一把密钥签。
    await hmac(claims, OTHER_SECRET),
    // 密钥对，但不是我们签给 App 的。
    await hmac({ ...claims, iss: "someone-else" }),
    await hmac({ ...claims, aud: "another-app" }),
    // 密钥对，没有用户 id。
    await hmac({ ...claims, sub: undefined }),
    "",
    "token",
    "a.b.c",
    `${token}.${payload}.${signature}`,
  ];
  for (const candidate of forged) assert.equal(await verifyToken(env, candidate), null, candidate);
  // AUTH_SECRET 换了，以前发出去的 token 全部作废。
  assert.equal(await verifyToken(backend({ AUTH_SECRET: OTHER_SECRET }).env, token), null);
});

test("AUTH_SECRET 没配、是空的或者短于 32 个字符：发和验 token 都报配置错误，不当成没登录", async () => {
  const { token } = await issueAnonymousToken(backend().env);
  for (const secret of [undefined, "", "x".repeat(31)]) {
    const b = backend({ AUTH_SECRET: secret, TEST_LOGIN_CODE: PASSPHRASE });
    await assert.rejects(issueAnonymousToken(b.env), AuthConfigError);
    await assert.rejects(verifyToken(b.env, token), AuthConfigError);
    await assert.rejects(verifyToken(b.env, "garbage"), AuthConfigError);
    await assert.rejects(signInTestAccount(b.env, PASSPHRASE), AuthConfigError);
    // 带着这台设备的 token 登录：报配置错误（index.ts 回 500），不会把邮箱接到一个随手开的新号上。
    const code = await mailedCode(b, "alex@example.com");
    await assert.rejects(signInWithCode(b.env, "email", "alex@example.com", code, token), AuthConfigError);
    assert.equal(await b.directory.lookup("email:alex@example.com"), null);
  }
  const { env } = backend({ AUTH_SECRET: "x".repeat(32) });
  const issued = await issueAnonymousToken(env);
  assert.equal(await verifyToken(env, issued.token), issued.userId);
});

test("测试号：没配暗号谁也进不去", async () => {
  for (const configured of [undefined, ""]) {
    const b = backend({ TEST_LOGIN_CODE: configured });
    for (const code of ["", "  ", "undefined", PASSPHRASE]) assert.equal(await signInTestAccount(b.env, code), null, code);
    assert.equal(await b.directory.lookup("test:main"), null);
    assert.equal(b.exempt.size, 0);
  }
});

test("测试号：暗号对了都登进同一个号、不限量；差一个字、大小写不对都不行", async () => {
  const b = backend({ TEST_LOGIN_CODE: PASSPHRASE });
  for (const code of ["", "fake test passphrase", "Fake Test Passphrase 42", `${PASSPHRASE}!`, "fake test  passphrase 42"]) {
    assert.equal(await signInTestAccount(b.env, code), null, code);
  }
  assert.equal(await b.directory.lookup("test:main"), null);

  // 前后的空白和换行不算。
  const signedIn = await signInTestAccount(b.env, ` ${PASSPHRASE}\n`);
  assert.ok(signedIn);
  assert.equal(await verifyToken(b.env, signedIn.token), signedIn.userId);
  assert.equal(decodeJwt(signedIn.token).kind, "test");
  assert.equal(await b.directory.lookup("test:main"), signedIn.userId);
  assert.equal(b.exempt.get(signedIn.userId), true);
  assert.equal((await signInTestAccount(b.env, PASSPHRASE))?.userId, signedIn.userId);

  // 开发者经 /admin/test-token 拿到的也是这个号，第一次就用这条路建号也不限量。
  const fresh = backend({ TEST_LOGIN_CODE: PASSPHRASE });
  const first = await testAccountToken(fresh.env);
  assert.equal(fresh.exempt.get(first.userId), true);
  const admin = await testAccountToken(b.env);
  assert.equal(admin.userId, signedIn.userId);
  assert.equal(await verifyToken(b.env, admin.token), signedIn.userId);
  assert.equal(decodeJwt(admin.token).kind, "test");
});

test("审核号：固定验证码只认 review@example.com，不发信，登进去不限量", async () => {
  const b = backend({ REVIEW_LOGIN_CODE: REVIEW_CODE });
  assert.equal(REVIEW_EMAIL, "review@example.com");
  await sendSignInCode(b.env, "email", " Review@Example.com ", IP);
  assert.equal(b.outbox.sent.length, 0);
  assert.deepEqual(b.sql.exec("SELECT identity FROM codes").toArray(), []);

  await refused(signInWithCode(b.env, "email", REVIEW_EMAIL, "135791", null), "验证码不对");
  assert.deepEqual(await sharedAccountIds(b.env), []);
  const signedIn = await signInWithCode(b.env, "email", "REVIEW@example.com", ` ${REVIEW_CODE} `, null);
  assert.equal(await b.directory.lookup(`email:${REVIEW_EMAIL}`), signedIn.userId);
  // 测试号、审核号（管理口照样能看它们的内容）：建过的才算。
  assert.deepEqual(await sharedAccountIds(b.env), [signedIn.userId]);
  const tester = await testAccountToken(b.env);
  assert.deepEqual(await sharedAccountIds(b.env), [tester.userId, signedIn.userId]);
  assert.equal(await verifyToken(b.env, signedIn.token), signedIn.userId);
  assert.equal(decodeJwt(signedIn.token).kind, "email");
  assert.equal(b.exempt.get(signedIn.userId), true);

  // 这个码开不了别的邮箱和手机号。
  await refused(signInWithCode(b.env, "email", "someone@example.com", REVIEW_CODE, null), "验证码过期了，重新获取一个");
  await refused(signInWithCode(b.env, "phone", "13800138000", REVIEW_CODE, null), "验证码过期了，重新获取一个");
});

test("审核号的固定验证码限错的次数：一个 IP 一小时错满 10 次、所有人一天错满 200 次就不让试了，码对也不行；到点又能试", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const b = backend({ REVIEW_LOGIN_CODE: REVIEW_CODE });
  const tryCode = (code: string, ip: string | null) => signInWithCode(b.env, "email", REVIEW_EMAIL, code, null, ip);
  for (let attempt = 0; attempt < FIXED_SECRET_FAILURES_PER_IP_HOUR; attempt++) await refused(tryCode("135791", IP), "验证码不对");
  await refused(tryCode(REVIEW_CODE, IP), "试错太多了，过一会儿再试");
  // 别的 IP 照常；这个 IP 过一小时也能再试，登进去的还是审核号。
  const review = await tryCode(REVIEW_CODE, "198.51.100.7");
  t.mock.timers.setTime(T0 + 3_600_000 + 1_000);
  assert.equal((await tryCode(REVIEW_CODE, IP)).userId, review.userId);

  // 换着 IP 撞：所有人加起来一天错满 200 次，谁来、拿不到 IP 也一样不让试，最早那几次满 24 小时才松开。
  for (let attempt = FIXED_SECRET_FAILURES_PER_IP_HOUR; attempt < FIXED_SECRET_FAILURES_PER_DAY; attempt++) {
    await refused(tryCode("135791", `10.0.${attempt >> 8}.${attempt & 255}`), "验证码不对");
  }
  await refused(tryCode(REVIEW_CODE, "198.51.100.8"), "试错太多了，过一会儿再试");
  await refused(tryCode(REVIEW_CODE, null), "试错太多了，过一会儿再试");
  t.mock.timers.setTime(T0 + DAY + 1_000);
  assert.equal((await tryCode(REVIEW_CODE, "198.51.100.8")).userId, review.userId);
});

test("测试号暗号也限错的次数，和审核号的码各算各的", async () => {
  const b = backend({ TEST_LOGIN_CODE: PASSPHRASE, REVIEW_LOGIN_CODE: REVIEW_CODE });
  for (let attempt = 0; attempt < FIXED_SECRET_FAILURES_PER_IP_HOUR; attempt++) assert.equal(await signInTestAccount(b.env, "fake guess", IP), null);
  await refused(signInTestAccount(b.env, PASSPHRASE, IP), "试错太多了，过一会儿再试");
  assert.ok(await signInTestAccount(b.env, PASSPHRASE, "198.51.100.7"));
  assert.ok(await signInWithCode(b.env, "email", REVIEW_EMAIL, REVIEW_CODE, null, IP));
});

test("存着的暗号、固定验证码末尾多了换行也认", async () => {
  const b = backend({ TEST_LOGIN_CODE: `${PASSPHRASE}\n`, REVIEW_LOGIN_CODE: `${REVIEW_CODE}\n` });
  assert.ok(await signInTestAccount(b.env, PASSPHRASE));
  assert.ok(await signInWithCode(b.env, "email", REVIEW_EMAIL, REVIEW_CODE, null));
});

test("在测试号、审核号上登录自己的账号：开一个新号，不接到共用号上", async () => {
  const b = backend({ TEST_LOGIN_CODE: PASSPHRASE, REVIEW_LOGIN_CODE: REVIEW_CODE });
  const apple = { iss: "https://appleid.apple.com", aud: "com.example.sofy" };
  const testAccount = await signInTestAccount(b.env, PASSPHRASE);
  assert.ok(testAccount);
  const mine = await signInWithApple(b.env, await idToken({ ...apple, sub: "000123.fakeapple.0003" }), testAccount.token);
  assert.notEqual(mine.userId, testAccount.userId);
  assert.deepEqual(outcome(mine), { userId: mine.userId, switched: true, returning: false });
  assert.equal(await b.directory.lookup("apple:000123.fakeapple.0003"), mine.userId);

  const review = await signInWithCode(b.env, "email", REVIEW_EMAIL, REVIEW_CODE, null);
  const reviewer = await signInWithCode(b.env, "email", "reviewer@example.com", await mailedCode(b, "reviewer@example.com"), review.token);
  assert.notEqual(reviewer.userId, review.userId);
  assert.equal(reviewer.switched, true);
  assert.equal(await b.directory.lookup("email:reviewer@example.com"), reviewer.userId);

  // 以前登过的账号，在共用号上登录照常回到原来的号。
  assert.deepEqual(outcome(await signInWithApple(b.env, await idToken({ ...apple, sub: "000123.fakeapple.0003" }), review.token)), {
    userId: mine.userId,
    switched: true,
    returning: true,
  });
});

test("审核号：没配固定验证码时 review@example.com 就是普通邮箱", async () => {
  const b = backend();
  const code = await mailedCode(b, REVIEW_EMAIL);
  assert.equal(b.outbox.sent[0]!.to, REVIEW_EMAIL);
  const signedIn = await signInWithCode(b.env, "email", REVIEW_EMAIL, code, null);
  assert.equal(b.exempt.has(signedIn.userId), false);
});

test("邮箱验证码登录：信发到统一成小写的地址，库里只存哈希，码用一次就作废", async () => {
  const b = backend();
  const code = await mailedCode(b, " Alex@Example.COM ");
  const mail = b.outbox.sent[0]!;
  assert.equal(mail.to, "alex@example.com");
  assert.ok(mail.text.includes(code) && mail.html.includes(code));
  assert.ok(mail.text.includes(`${CODE_TTL_MS / 60_000} 分钟内有效`));
  assert.deepEqual(
    b.sql.exec("SELECT identity, code_hash FROM codes").toArray().map((row) => ({ ...row })),
    [{ identity: "email:alex@example.com", code_hash: await hashCode("email:alex@example.com", code) }],
  );

  const signedIn = await signInWithCode(b.env, "email", "ALEX@example.com", ` ${code} `, null);
  assert.deepEqual(outcome(signedIn), { userId: signedIn.userId, switched: false, returning: false });
  assert.equal(await verifyToken(b.env, signedIn.token), signedIn.userId);
  assert.equal(decodeJwt(signedIn.token).kind, "email");
  assert.equal(await b.directory.lookup("email:alex@example.com"), signedIn.userId);
  await refused(signInWithCode(b.env, "email", "alex@example.com", code, null), "验证码过期了，重新获取一个");
});

test("手机号验证码登录：+86、空格、横线都认成同一个号", async () => {
  const b = backend();
  const issued = await b.directory.issueCode("phone:+8613800138000", IP);
  assert.ok(issued.ok);
  const signedIn = await signInWithCode(b.env, "phone", "+86 138-0013-8000", issued.code, null);
  assert.equal(await b.directory.lookup("phone:+8613800138000"), signedIn.userId);
  assert.equal(decodeJwt(signedIn.token).kind, "phone");
});

test("只认最近一次发给这个地址的码：别的地址的码、重发前的旧码都不行", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const draws = [111_111, 222_222, 333_333];
  t.mock.method(crypto, "getRandomValues", (array: Uint32Array) => {
    array[0] = draws.shift()!;
    return array;
  });
  const b = backend();
  assert.equal(await mailedCode(b, "a@example.com"), "111111");
  assert.equal(await mailedCode(b, "b@example.com"), "222222");
  await refused(signInWithCode(b.env, "email", "b@example.com", "111111", null), "验证码不对");
  t.mock.timers.setTime(T0 + RESEND_INTERVAL_MS);
  assert.equal(await mailedCode(b, "a@example.com"), "333333");
  await refused(signInWithCode(b.env, "email", "a@example.com", "111111", null), "验证码不对");
  assert.ok(await signInWithCode(b.env, "email", "a@example.com", "333333", null));
  assert.ok(await signInWithCode(b.env, "email", "b@example.com", "222222", null));
});

test("第一次用邮箱登录接上这台设备的匿名号，数据不丢；换台设备再登，回到原来的号", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const b = backend();
  const phoneA = await issueAnonymousToken(b.env);
  const first = await signInWithCode(b.env, "email", "alex@example.com", await mailedCode(b, "alex@example.com"), phoneA.token);
  assert.deepEqual(outcome(first), { userId: phoneA.userId, switched: false, returning: false });
  assert.equal(await verifyToken(b.env, first.token), phoneA.userId);

  t.mock.timers.setTime(T0 + RESEND_INTERVAL_MS);
  const phoneB = await issueAnonymousToken(b.env);
  const second = await signInWithCode(b.env, "email", "alex@example.com", await mailedCode(b, "alex@example.com"), phoneB.token);
  assert.deepEqual(outcome(second), { userId: phoneA.userId, switched: true, returning: true });

  // 带的 token 不认，就当没带：第一次来的邮箱开一个新号。
  const fresh = await signInWithCode(b.env, "email", "new@example.com", await mailedCode(b, "new@example.com"), "not-a-token");
  assert.equal(fresh.switched, false);
  assert.equal(fresh.returning, false);
  assert.ok(![phoneA.userId, phoneB.userId].includes(fresh.userId));
});

test("验证码错满 5 次作废，重发后从头算；过了 10 分钟也作废", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const b = backend();
  const code = await mailedCode(b, "alex@example.com");
  const wrong = code === "000000" ? "000001" : "000000";
  for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) await refused(signInWithCode(b.env, "email", "alex@example.com", wrong, null), "验证码不对");
  await refused(signInWithCode(b.env, "email", "alex@example.com", wrong, null), "验证码过期了，重新获取一个");
  await refused(signInWithCode(b.env, "email", "alex@example.com", code, null), "验证码过期了，重新获取一个");

  t.mock.timers.setTime(T0 + RESEND_INTERVAL_MS);
  const resent = await mailedCode(b, "alex@example.com");
  const wrongAgain = resent === "000000" ? "000001" : "000000";
  for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt++) await refused(signInWithCode(b.env, "email", "alex@example.com", wrongAgain, null), "验证码不对");
  assert.ok(await signInWithCode(b.env, "email", "alex@example.com", resent, null));

  const sentAt = T0 + 2 * RESEND_INTERVAL_MS;
  t.mock.timers.setTime(sentAt);
  const early = await mailedCode(b, "early@example.com");
  const late = await mailedCode(b, "late@example.com");
  t.mock.timers.setTime(sentAt + CODE_TTL_MS - 1_000);
  assert.ok(await signInWithCode(b.env, "email", "early@example.com", early, null));
  t.mock.timers.setTime(sentAt + CODE_TTL_MS + 1_000);
  await refused(signInWithCode(b.env, "email", "late@example.com", late, null), "验证码过期了，重新获取一个");
});

test("重发至少隔一分钟；一个地址一天最多发 10 次，一个 IP 一小时最多发 20 次", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const b = backend();
  const at = (ms: number) => t.mock.timers.setTime(T0 + ms);
  const send = (address: string, ip: string | null = IP) => sendSignInCode(b.env, "email", address, ip);

  await send("alex@example.com");
  await refused(send("alex@example.com"), "60 秒后可以重发");
  at(RESEND_INTERVAL_MS - 500);
  await refused(send("alex@example.com"), "1 秒后可以重发");
  for (let sent = 1; sent < DAILY_SENDS_PER_ADDRESS; sent++) {
    at(sent * RESEND_INTERVAL_MS);
    await send("alex@example.com", null);
  }
  at(DAILY_SENDS_PER_ADDRESS * RESEND_INTERVAL_MS);
  await refused(send("alex@example.com", null), "验证码发得太多了，过一会儿再试");
  // 按最近 24 小时算：第一封满 24 小时，就又能发一封。
  at(DAY + 1_000);
  await send("alex@example.com", null);

  const bomber = "198.51.100.23";
  for (let index = 0; index < HOURLY_SENDS_PER_IP; index++) await send(`target${index}@example.com`, bomber);
  await refused(send("one-more@example.com", bomber), "验证码发得太多了，过一会儿再试");
  await send("one-more@example.com", "198.51.100.24");
  at(DAY + 1_000 + 3_600_000 + 1_000);
  await send("another@example.com", bomber);
});

test("验证码发不出去：码作废、这次不算，可以马上重发；短信没开通、连不上各有说法", async (t) => {
  t.mock.method(console, "error", () => {});
  const b = backend();
  b.outbox.down = true;
  await refused(sendSignInCode(b.env, "email", "alex@example.com", IP), "邮件没发出去，等会儿再试");
  assert.deepEqual(b.sql.exec("SELECT identity FROM codes").toArray(), []);
  b.outbox.down = false;
  const code = await mailedCode(b, "alex@example.com");
  assert.ok(await signInWithCode(b.env, "email", "alex@example.com", code, null));

  for (let attempt = 0; attempt < 2; attempt++) await refused(sendSignInCode(b.env, "phone", "13800138000", IP), "手机号登录还没开通");
  assert.deepEqual(b.sql.exec("SELECT identity FROM codes").toArray(), []);

  // 短信配好了但连不上阿里云（测试里的 fetch 一律报错）。
  const sms = backend({ ALIYUN_ACCESS_KEY_ID: "fake-key-id", ALIYUN_ACCESS_KEY_SECRET: "fake-key-secret", ALIYUN_SMS_SIGN_NAME: "fake-sign", ALIYUN_SMS_TEMPLATE_CODE: "fake-template" });
  for (let attempt = 0; attempt < 2; attempt++) await refused(sendSignInCode(sms.env, "phone", "13800138000", IP), "短信没发出去，等会儿再试");
  assert.deepEqual(sms.sql.exec("SELECT identity FROM codes").toArray(), []);
});

test("验证码邮件和登录不成的说法按他界面的语言（App 请求头里的），没给照旧是中文", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const minutes = CODE_TTL_MS / 60_000;
  const b = backend();
  await mailedCode(b, "zh@example.com");
  const chinese = b.outbox.sent.at(-1)!;
  assert.match(chinese.html, /<html lang="zh-Hans">/);
  assert.ok(chinese.text.includes(`${minutes} 分钟内有效。`) && chinese.html.includes("不是你本人在登录的话，不用管这封邮件。"));

  for (const lang of ["en", "ja", "ko", "es", "zh-Hant"] as const) {
    await sendSignInCode(b.env, "email", `${lang}@example.com`, IP, lang);
    const mail = b.outbox.sent.at(-1)!;
    const code = /\d{6}/.exec(mail.subject)?.[0];
    assert.ok(code, mail.subject);
    assert.equal(mail.subject, msg(lang, "email.codeSubject", { code }), lang);
    assert.match(mail.html, new RegExp(`<html lang="${lang}">`), lang);
    for (const part of [code, msg(lang, "email.codeValid", { minutes }), msg(lang, "email.codeIgnore")]) {
      assert.ok(mail.text.includes(part) && mail.html.includes(part), `${lang}：信里没有「${part}」`);
    }
    assert.ok(!/验证码|登录|分钟/.test(mail.subject + mail.text + mail.html), `${lang}：信里还有中文原文`);
    await assert.rejects(sendSignInCode(b.env, "email", `${lang}@example.com`, IP, lang), (error) => {
      assert.ok(error instanceof SignInError);
      assert.equal(error.message, "60 秒后可以重发");
      assert.equal(error.forPerson(lang), msg(lang, "signIn.resendIn", { count: 60 }));
      return true;
    });
  }
  assert.ok(b.outbox.sent.at(-5)!.text.includes(`${minutes} minutes`), "英文要按单复数写");
  assert.match(msg("en", "signIn.resendIn", { count: 1 }), /1 second$/);
});

test("邮箱、手机号格式不对直接拒绝，不发码", async () => {
  const b = backend();
  await refused(sendSignInCode(b.env, "email", "not-an-email", IP), "邮箱地址好像不对");
  await refused(sendSignInCode(b.env, "phone", "+1 415 555 0100", IP), "手机号好像不对，只支持中国大陆的号码");
  await refused(signInWithCode(b.env, "email", "owner@example", "123456", null), "邮箱地址好像不对");
  await refused(signInWithCode(b.env, "phone", "12345", "123456", null), "手机号好像不对，只支持中国大陆的号码");
  assert.equal(b.outbox.sent.length, 0);
});

test("苹果登录：只认苹果签的、发给 Sofy 的 identity token", async () => {
  const { env, directory } = backend();
  const apple = { iss: "https://appleid.apple.com", aud: "com.example.sofy" };
  const phoneA = await issueAnonymousToken(env);
  const first = await signInWithApple(env, await idToken({ ...apple, sub: "000123.fakeapple.0001" }), phoneA.token);
  assert.deepEqual(outcome(first), { userId: phoneA.userId, switched: false, returning: false });
  assert.equal(decodeJwt(first.token).kind, "apple");
  assert.equal(await directory.lookup("apple:000123.fakeapple.0001"), phoneA.userId);
  const phoneB = await issueAnonymousToken(env);
  const second = await signInWithApple(env, await idToken({ ...apple, sub: "000123.fakeapple.0001" }), phoneB.token);
  assert.deepEqual(outcome(second), { userId: phoneA.userId, switched: true, returning: true });

  const rejected = [
    await idToken({ ...apple, aud: "com.example.other-app", sub: "000123.fakeapple.0002" }),
    await idToken({ ...apple, iss: "https://accounts.google.com", sub: "000123.fakeapple.0002" }),
    await idToken({ ...apple, sub: "000123.fakeapple.0002" }, impostor.privateKey),
    await idToken({ ...apple, sub: "000123.fakeapple.0002", exp: Math.floor(Date.now() / 1000) - 60 }),
    await hmac({ ...apple, sub: "000123.fakeapple.0002" }),
    "not-a-token",
  ];
  for (const token of rejected) await refused(signInWithApple(env, token, null), "苹果登录没通过校验");
  await refused(signInWithApple(env, await idToken(apple), null), "苹果账号信息不全");
  assert.equal(await directory.lookup("apple:000123.fakeapple.0002"), null);
});

test("谷歌登录：没配客户端 ID 就当没开通；只认发给这个客户端的令牌，两种 iss 写法都认", async () => {
  const google = { iss: "https://accounts.google.com", aud: GOOGLE_CLIENT_ID };
  await refused(signInWithGoogle(backend().env, await idToken({ ...google, sub: "100000000000000000001" }), null), "谷歌登录还没开通");

  const { env, directory } = backend({ GOOGLE_CLIENT_ID });
  const first = await signInWithGoogle(env, await idToken({ ...google, sub: "100000000000000000001" }), null);
  assert.equal(first.returning, false);
  assert.equal(decodeJwt(first.token).kind, "google");
  assert.equal(await directory.lookup("google:100000000000000000001"), first.userId);
  const again = await signInWithGoogle(env, await idToken({ ...google, iss: "accounts.google.com", sub: "100000000000000000001" }), null);
  assert.deepEqual(outcome(again), { userId: first.userId, switched: false, returning: true });

  await refused(signInWithGoogle(env, await idToken({ ...google, aud: "someone-elses-client.apps.googleusercontent.com", sub: "100000000000000000002" }), null), "谷歌登录没通过校验");
  await refused(signInWithGoogle(env, await idToken({ ...google, iss: "https://appleid.apple.com", sub: "100000000000000000002" }), null), "谷歌登录没通过校验");
  await refused(signInWithGoogle(env, await idToken({ ...google, sub: "100000000000000000002" }, impostor.privateKey), null), "谷歌登录没通过校验");
  await refused(signInWithGoogle(env, await idToken(google), null), "谷歌账号信息不全");
});

test("网页登录：认发给网页客户端的苹果、谷歌令牌，但要带着发起登录时的 nonce；App 的令牌照旧不要 nonce", async () => {
  const { env, directory } = backend({ GOOGLE_WEB_CLIENT_ID, APPLE_SERVICES_ID });
  const google = { iss: "https://accounts.google.com", aud: GOOGLE_WEB_CLIENT_ID, sub: "100000000000000000009", nonce: "n-google-1" };
  await refused(signInWithGoogle(env, await idToken(google), null, "create"), "谷歌登录没通过校验");
  await refused(signInWithGoogle(env, await idToken(google), null, "create", "n-someone-else"), "谷歌登录没通过校验");
  const viaGoogle = signedIn(await signInWithGoogle(env, await idToken(google), null, "create", "n-google-1"));
  assert.equal(await directory.lookup("google:100000000000000000009"), viaGoogle.userId);

  const apple = { iss: "https://appleid.apple.com", aud: APPLE_SERVICES_ID, sub: "000123.fakeapple.0009", nonce: "n-apple-1" };
  await refused(signInWithApple(env, await idToken(apple), null, "create"), "苹果登录没通过校验");
  const viaApple = signedIn(await signInWithApple(env, await idToken(apple), null, "create", "n-apple-1"));
  assert.equal(await directory.lookup("apple:000123.fakeapple.0009"), viaApple.userId);

  // App 发来的（aud 是 bundle id）不带 nonce 也照常登。
  const fromApp = await signInWithApple(env, await idToken({ iss: "https://appleid.apple.com", aud: "com.example.sofy", sub: "000123.fakeapple.0010" }), null);
  assert.equal(fromApp.returning, false);
  // 只配了网页客户端也算谷歌登录开着；发给别的客户端的照旧不认。
  await refused(signInWithGoogle(env, await idToken({ ...google, aud: GOOGLE_CLIENT_ID }), null, "create", "n-google-1"), "谷歌登录没通过校验");
});

/** 带 ifNew: "ask" 登录，这次该直接登进去（没回 pending）。 */
function signedIn<T extends object>(result: T): Exclude<T, { new: true }> {
  assert.ok(!("new" in result), "不该先问");
  return result as Exclude<T, { new: true }>;
}

test("网页版、安卓、电脑版用没见过的身份登录先问一句：不开号，回 pending；他确认了才开", async () => {
  const b = backend({ GOOGLE_CLIENT_ID, TEST_LOGIN_CODE: PASSPHRASE });
  const apple = { iss: "https://appleid.apple.com", aud: "com.example.sofy" };
  const asked = await signInWithApple(b.env, await idToken({ ...apple, sub: "000123.fakeapple.0005" }), null, "ask");
  assert.ok("new" in asked && asked.new);
  assert.equal(await b.directory.lookup("apple:000123.fakeapple.0005"), null);
  // pending 当不了登录 token，也当不了入场券。
  assert.equal(await verifyToken(b.env, asked.pending), null);
  assert.equal(await verifyTicket(b.env, asked.pending), null);

  const confirmed = await confirmNewAccount(b.env, asked.pending);
  assert.deepEqual(outcome(confirmed), { userId: confirmed.userId, switched: false, returning: false });
  assert.equal(decodeJwt(confirmed.token).kind, "apple");
  assert.equal(await b.directory.lookup("apple:000123.fakeapple.0005"), confirmed.userId);
  // 来过的照常登录，不再问。
  assert.deepEqual(outcome(signedIn(await signInWithApple(b.env, await idToken({ ...apple, sub: "000123.fakeapple.0005" }), null, "ask"))), {
    userId: confirmed.userId,
    switched: false,
    returning: true,
  });

  // 这台设备已经登着一个号：没见过的身份接上去，数据不丢，不用问。共用的测试号上不接，照样问。
  const phone = await issueAnonymousToken(b.env);
  const linked = await signInWithGoogle(b.env, await idToken({ iss: "https://accounts.google.com", aud: GOOGLE_CLIENT_ID, sub: "100000000000000000005" }), phone.token, "ask");
  assert.deepEqual(outcome(signedIn(linked)), { userId: phone.userId, switched: false, returning: false });
  const tester = await signInTestAccount(b.env, PASSPHRASE);
  const onShared = await signInWithGoogle(b.env, await idToken({ iss: "https://accounts.google.com", aud: GOOGLE_CLIENT_ID, sub: "100000000000000000006" }), tester!.token, "ask");
  assert.ok("new" in onShared);

  // 邮箱：码用掉了也不怕，确认时拿 pending 就够；来历是 email。
  const byMail = await signInWithCode(b.env, "email", "new@example.com", await mailedCode(b, "new@example.com"), null, IP, "ask");
  assert.ok("new" in byMail);
  assert.equal(decodeJwt((await confirmNewAccount(b.env, byMail.pending)).token).kind, "email");
});

test("确认开号的 pending 十分钟内有效；改过的、别的密钥签的、登录 token 都不认；审核号不问", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const b = backend({ REVIEW_LOGIN_CODE: REVIEW_CODE });
  const asked = await signInWithCode(b.env, "email", "late@example.com", await mailedCode(b, "late@example.com"), null, IP, "ask");
  assert.ok("new" in asked);
  const claims = decodeJwt(asked.pending);
  const { token } = await issueAnonymousToken(b.env);
  for (const forged of [token, await hmac(claims, OTHER_SECRET), await hmac({ ...claims, sub: "email:someone@example.com", kind: "test" }), "not-a-token"]) {
    await refused(confirmNewAccount(b.env, forged), "隔得太久了，重新登录一次");
  }
  t.mock.timers.setTime(T0 + 10 * 60_000 + 1000);
  await refused(confirmNewAccount(b.env, asked.pending), "隔得太久了，重新登录一次");
  assert.equal(await b.directory.lookup("email:late@example.com"), null);

  const review = signedIn(await signInWithCode(b.env, "email", REVIEW_EMAIL, REVIEW_CODE, null, IP, "ask"));
  assert.equal(b.exempt.get(review.userId), true);
});

test("删号：解绑所有登录方式，清数据、清钱包；同一个邮箱再来是个新号", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const b = backend();
  const first = await signInWithCode(b.env, "email", "alex@example.com", await mailedCode(b, "alex@example.com"), null);
  await deleteAccount(b.env, first.userId);
  assert.equal(await b.directory.lookup("email:alex@example.com"), null);
  assert.deepEqual(b.erasedUsers, [first.userId]);
  assert.deepEqual(b.erasedWallets, [first.userId]);

  t.mock.timers.setTime(T0 + RESEND_INTERVAL_MS);
  const again = await signInWithCode(b.env, "email", "alex@example.com", await mailedCode(b, "alex@example.com"), null);
  assert.notEqual(again.userId, first.userId);
  assert.equal(again.returning, false);
});

test("WebSocket 入场券：一分钟内能连，过了就不认；入场券当不了登录 token，登录 token 也当不了入场券", async (t) => {
  const { env } = backend();
  const { userId, token } = await issueAnonymousToken(env);
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const { ticket, expiresIn } = await issueTicket(env, userId);
  assert.equal(expiresIn, 60);
  assert.equal(await verifyTicket(env, ticket), userId);
  assert.equal(await verifyToken(env, ticket), null);
  assert.equal(await verifyTicket(env, token), null);
  assert.equal(await verifyTicket(env, await hmac({ sub: userId, iss: "sofy-api", aud: "sofy-connect", exp: Math.floor(T0 / 1000) + 60 }, OTHER_SECRET)), null);
  t.mock.timers.tick(61_000);
  assert.equal(await verifyTicket(env, ticket), null);
});

test("扫码登录：电脑拿到的 token 登进手机那个号，来历照抄手机的；手机的 token 不对就不给", async () => {
  const b = backend({ TEST_LOGIN_CODE: PASSPHRASE });
  const phone = await issueAnonymousToken(b.env);
  const paired = await tokenForPairedDevice(b.env, phone.token);
  assert.equal(paired?.userId, phone.userId);
  assert.equal(await verifyToken(b.env, paired!.token), phone.userId);
  assert.equal(decodeJwt(paired!.token).kind, "anonymous");

  const tester = await signInTestAccount(b.env, PASSPHRASE);
  assert.equal(decodeJwt((await tokenForPairedDevice(b.env, tester!.token))!.token).kind, "test");
  assert.equal(await tokenForPairedDevice(b.env, "not-a-token"), null);
});

test("退出所有设备：之前发出的 token、续出来的、入场券都作废；交回的新 token 能用，带着新的版本号", async () => {
  const b = backend();
  const phone = await issueAnonymousToken(b.env);
  const laptop = await tokenForPairedDevice(b.env, phone.token);
  const { ticket } = await issueTicket(b.env, phone.userId);
  assert.equal(decodeJwt(phone.token).ep, undefined, "版本号是 0 时不写进 token，和以前发的一样");

  const fresh = await signOutEverywhere(b.env, phone.token);
  assert.equal(fresh?.userId, phone.userId);
  assert.equal(decodeJwt(fresh!.token).ep, 1);
  assert.equal(b.epochs.get(phone.userId), 1);
  assert.equal(await verifyToken(b.env, phone.token), null);
  assert.equal(await verifyToken(b.env, laptop!.token), null);
  assert.equal(await verifyTicket(b.env, ticket), null);
  assert.equal(await renewToken(b.env, phone.token), null, "作废的 token 续不出新的");
  assert.equal(await tokenForPairedDevice(b.env, laptop!.token), null, "作废的 token 替别的设备要不到 token");
  assert.equal(await signOutEverywhere(b.env, laptop!.token), null);
  assert.equal(await verifyToken(b.env, fresh!.token), phone.userId);

  // 新 token 续出来、换的入场券都带着现在的版本号。
  const renewed = await renewToken(b.env, fresh!.token);
  assert.equal(decodeJwt(renewed!.token).ep, 1);
  assert.equal(await verifyTicket(b.env, (await issueTicket(b.env, phone.userId)).ticket), phone.userId);
  // 别人的号不受影响。
  const other = await issueAnonymousToken(b.env);
  assert.equal(await verifyToken(b.env, other.token), other.userId);
});

test("退出过所有设备的号再登录：拿到的 token 带着现在的版本号；作废的 token 不能拿来接号", async () => {
  const b = backend({ TEST_LOGIN_CODE: PASSPHRASE });
  const anon = await issueAnonymousToken(b.env);
  await signOutEverywhere(b.env, anon.token);
  // 作废的 token 带着去登录邮箱：当成这台设备没登着号，开一个新号，不接到旧号上。
  const signedIn = await signInWithCode(b.env, "email", "alex@example.com", await mailedCode(b, "alex@example.com"), anon.token);
  assert.notEqual(signedIn.userId, anon.userId);

  const tester = await signInTestAccount(b.env, PASSPHRASE);
  await signOutEverywhere(b.env, tester!.token);
  const again = await signInTestAccount(b.env, PASSPHRASE);
  assert.equal(decodeJwt(again!.token).ep, 1);
  assert.equal(await verifyToken(b.env, again!.token), again!.userId);
  assert.equal(await verifyToken(b.env, tester!.token), null);
  assert.equal(decodeJwt((await testAccountToken(b.env)).token).ep, 1);
});

test("删号以后，别的设备上留着的旧 token 不再认", async () => {
  const b = backend();
  const first = await signInWithCode(b.env, "email", "alex@example.com", await mailedCode(b, "alex@example.com"), null);
  await deleteAccount(b.env, first.userId);
  assert.equal(await verifyToken(b.env, first.token), null);
  assert.equal(await renewToken(b.env, first.token), null);
});
