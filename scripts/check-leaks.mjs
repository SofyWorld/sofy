// 拦密钥和个人信息：扫 git 里的文本文件，命中就退出 1，只报位置和种类，不打印内容。
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const RULES = [
  ["私钥", /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/]{40}/],
  ["模型服务密钥", /\bsk-(?!ant-test)[A-Za-z0-9_-]{20,}/],
  ["GitHub 令牌", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})/],
  ["云服务密钥", /\b(?:AKIA|LTAI)[A-Za-z0-9]{12,}|\bAIza[\w-]{35}/],
  ["本机路径", /\/Users\/(?!<)[A-Za-z0-9_.-]+/],
  ["私人邮箱", /[\w.+-]+@(?:gmail|outlook|hotmail|icloud|qq|163|126|privaterelay\.appleid)\.com/i],
  ["workers.dev 地址", /https?:\/\/[\w.-]+\.workers\.dev/],
];
const SKIP = /(?:pnpm-lock\.yaml|Cargo\.lock|worker-configuration\.d\.ts|scripts\/check-leaks\.mjs)$/;
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter((file) => file && !SKIP.test(file));
let found = 0;
for (const file of files) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  if (text.includes("\0")) continue;
  text.split("\n").forEach((line, index) => {
    for (const [kind, rule] of RULES) {
      if (!rule.test(line)) continue;
      found += 1;
      console.error(`${file}:${index + 1} ${kind}`);
    }
  });
}
if (found) process.exit(1);
console.log(`没发现密钥和个人信息（${files.length} 个文件）`);
