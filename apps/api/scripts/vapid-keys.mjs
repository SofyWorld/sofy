#!/usr/bin/env node
// 生成浏览器推送（Web Push）用的 VAPID 钥匙对（见 src/platform/webpush.ts）。
//   node scripts/vapid-keys.mjs        只打印出来
//   node scripts/vapid-keys.mjs --put  直接用 wrangler 存成线上的 secret（VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY）
// 换钥匙以后，浏览器以前的订阅都作废，网页版下次打开时会重新订阅。
import { spawnSync } from "node:child_process";
import { webcrypto } from "node:crypto";

const pair = await webcrypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const publicKey = Buffer.from(await webcrypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url");
const privateKey = (await webcrypto.subtle.exportKey("jwk", pair.privateKey)).d;

if (!process.argv.includes("--put")) {
  console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
  console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
  process.exit(0);
}
for (const [name, value] of [["VAPID_PUBLIC_KEY", publicKey], ["VAPID_PRIVATE_KEY", privateKey]]) {
  const result = spawnSync("npx", ["wrangler", "secret", "put", name], { input: value, stdio: ["pipe", "inherit", "inherit"] });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log("存好了。公钥会从 GET /push/vapid 给网页版。");
