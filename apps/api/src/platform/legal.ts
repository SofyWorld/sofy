import { intlLocale, langFromLocale, type Lang } from "@sofy/i18n/lang";
import { t, type MessageId } from "./messages.ts";

/**
 * example.com 上的几页（上架要求）：隐私政策、使用条款、支持。App 里、App Store Connect 里都链到这里。
 * 同一个 Worker 直接出静态网页，不另外建站。改了隐私政策里"交给谁、交什么"，记得同时改 App 的同意页（ConsentPage.version）。
 * 字在字表里（legal.*），六种语言：按浏览器的语言出；地址带 ?lang=ja 这种的照它，
 * App Store Connect 里每种语言填带 ?lang= 的链接，审核员看到的就是那种语言。
 */

/** 隐私政策最近一次改动的日子。 */
const UPDATED = new Date(Date.UTC(2026, 10, 5));
const CONTACT = "hello@example.com";
const EULA = "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/";

/** 正文无衬线、标题衬线。中日韩各用自己的字体（同一个汉字简繁日的字形不一样），行距比拉丁文宽一点。 */
const TYPE: Record<Lang, { sans: string; serif: string; leading: number }> = {
  "zh-Hans": { sans: `"PingFang SC","Hiragino Sans GB"`, serif: `"Songti SC","Noto Serif SC"`, leading: 1.8 },
  "zh-Hant": { sans: `"PingFang TC"`, serif: `"Songti TC","Noto Serif TC"`, leading: 1.8 },
  ja: { sans: `"Hiragino Sans","Hiragino Kaku Gothic ProN"`, serif: `"Hiragino Mincho ProN","Noto Serif JP"`, leading: 1.8 },
  ko: { sans: `"Apple SD Gothic Neo"`, serif: `"AppleMyungjo","Noto Serif KR"`, leading: 1.8 },
  en: { sans: `"Helvetica Neue"`, serif: `ui-serif,"New York",Georgia`, leading: 1.65 },
  es: { sans: `"Helvetica Neue"`, serif: `ui-serif,"New York",Georgia`, leading: 1.65 },
};

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
}

type Tags = Record<string, string>;

/**
 * 字表里的一句写成 HTML：字先转义，再把记号换成标签（{b}…{bEnd} 加粗、{link}…{linkEnd} 链接、{email} 邮箱）。
 * tags 里的值原样放进去，只放这里自己写的标签。
 */
function html(lang: Lang, id: MessageId, tags: Tags = {}): string {
  const marks = Object.entries(tags).map(([key, tag], index) => ({ key, tag, mark: `\u0000${index}\u0000` }));
  let out = escapeHtml(t(lang, id, Object.fromEntries(marks.map(({ key, mark }) => [key, mark]))));
  for (const { tag, mark } of marks) out = out.replaceAll(mark, tag);
  return out;
}

const BOLD: Tags = { b: "<b>", bEnd: "</b>" };

/** query 是页里链接后面带的（?lang=ja），没指定语言时是空的。 */
function page(lang: Lang, query: string, title: string, body: string): string {
  const type = TYPE[lang];
  return `<!doctype html>
<html lang="${intlLocale(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
:root{--bg:#fbfbfa;--fg:#141413;--mute:#73726d;--line:#e6e5e1;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#121211;--fg:#ecebe7;--mute:#9a9893;--line:#2c2b29}}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/${type.leading} -apple-system,BlinkMacSystemFont,${type.sans},sans-serif${lang === "ko" ? ";word-break:keep-all" : ""}}
main{max-width:680px;margin:0 auto;padding:48px 20px 80px}
.brand{font-family:${type.serif},serif;font-size:22px;margin:0 0 32px}
.brand a{color:inherit;text-decoration:none}
h1{font-family:${type.serif},serif;font-size:30px;line-height:1.35;margin:0 0 8px}
h2{font-size:18px;margin:36px 0 8px}
p,li{margin:0 0 10px}
ul{padding-left:20px}
.meta{color:var(--mute);font-size:14px;margin-bottom:28px}
footer{border-top:1px solid var(--line);margin-top:48px;padding-top:20px;color:var(--mute);font-size:14px;display:flex;gap:20px;flex-wrap:wrap}
a{color:inherit}
</style></head><body><main>
<p class="brand"><a href="/${query}">Sofy</a></p>
${body}
<footer><a href="/privacy${query}">${html(lang, "legal.privacy")}</a><a href="/terms${query}">${html(lang, "legal.terms")}</a><a href="/support${query}">${html(lang, "legal.support")}</a></footer>
</main></body></html>`;
}

function updated(lang: Lang): string {
  const date = new Intl.DateTimeFormat(intlLocale(lang), { dateStyle: "long", timeZone: "UTC" }).format(UPDATED);
  return `<p class="meta">${html(lang, "legal.updated", { date: escapeHtml(date) })}</p>`;
}

function contact(lang: Lang): string {
  return `<h2>${html(lang, "legal.contactTitle")}</h2>
<p>${CONTACT}</p>`;
}

function privacy(lang: Lang, query: string): string {
  const say = (id: MessageId, tags?: Tags) => html(lang, id, tags);
  return page(
    lang,
    query,
    say("legal.privacy.pageTitle"),
    `<h1>${say("legal.privacy")}</h1>
${updated(lang)}
<p>${say("legal.privacy.intro")}</p>

<h2>${say("legal.privacy.collectTitle")}</h2>
<ul>
<li>${say("legal.privacy.collect.account", BOLD)}</li>
<li>${say("legal.privacy.collect.chats", BOLD)}</li>
<li>${say("legal.privacy.collect.phoneData", BOLD)}</li>
<li>${say("legal.privacy.collect.files", BOLD)}</li>
<li>${say("legal.privacy.collect.diagnostics", BOLD)}</li>
</ul>
<p>${say("legal.privacy.voice")}</p>

<h2>${say("legal.privacy.useTitle")}</h2>
<p>${say("legal.privacy.use")}</p>

<h2>${say("legal.privacy.sharedTitle")}</h2>
<ul>
<li>${say("legal.privacy.shared.deepseek", BOLD)}</li>
<li>${say("legal.privacy.shared.cloudflare", BOLD)}</li>
<li>${say("legal.privacy.shared.apple", BOLD)}</li>
<li>${say("legal.privacy.shared.google", BOLD)}</li>
<li>${say("legal.privacy.shared.weather", BOLD)}</li>
</ul>
<p>${say("legal.privacy.sharedNote")}</p>

<h2>${say("legal.privacy.healthTitle")}</h2>
<p>${say("legal.privacy.health")}</p>

<h2>${say("legal.privacy.accessTitle")}</h2>
<p>${say("legal.privacy.access")}</p>

<h2>${say("legal.privacy.retentionTitle")}</h2>
<ul>
<li>${say("legal.privacy.retention.account")}</li>
<li>${say("legal.privacy.retention.erase")}</li>
<li>${say("legal.privacy.retention.delete")}</li>
<li>${say("legal.privacy.retention.email", { email: CONTACT })}</li>
</ul>

<h2>${say("legal.privacy.minorsTitle")}</h2>
<p>${say("legal.privacy.minors")}</p>

<h2>${say("legal.privacy.changesTitle")}</h2>
<p>${say("legal.privacy.changes")}</p>

${contact(lang)}`,
  );
}

function terms(lang: Lang, query: string): string {
  const say = (id: MessageId, tags?: Tags) => html(lang, id, tags);
  return page(
    lang,
    query,
    say("legal.terms.pageTitle"),
    `<h1>${say("legal.terms")}</h1>
${updated(lang)}
<p>${say("legal.terms.intro", { link: `<a href="${EULA}">`, linkEnd: "</a>" })}</p>

<h2>${say("legal.terms.whatTitle")}</h2>
<p>${say("legal.terms.what")}</p>

<h2>${say("legal.terms.mistakesTitle")}</h2>
<p>${say("legal.terms.mistakes")}</p>

<h2>${say("legal.terms.useTitle")}</h2>
<ul>
<li>${say("legal.terms.use.rules")}</li>
<li>${say("legal.terms.use.content")}</li>
<li>${say("legal.terms.use.report")}</li>
</ul>

<h2>${say("legal.terms.billingTitle")}</h2>
<ul>
<li>${say("legal.terms.billing.trial")}</li>
<li>${say("legal.terms.billing.plus")}</li>
<li>${say("legal.terms.billing.allowance")}</li>
<li>${say("legal.terms.billing.packs")}</li>
<li>${say("legal.terms.billing.refunds")}</li>
</ul>

<h2>${say("legal.terms.endTitle")}</h2>
<p>${say("legal.terms.end")}</p>

<h2>${say("legal.terms.liabilityTitle")}</h2>
<p>${say("legal.terms.liability")}</p>

${contact(lang)}`,
  );
}

function support(lang: Lang, query: string): string {
  const say = (id: MessageId, tags?: Tags) => html(lang, id, tags);
  return page(
    lang,
    query,
    say("legal.support.pageTitle"),
    `<h1>${say("legal.support.title")}</h1>
<p>${say("legal.support.contact", { email: `<b>${CONTACT}</b>` })}</p>

<h2>${say("legal.support.deleteTitle")}</h2>
<p>${say("legal.support.delete")}</p>

<h2>${say("legal.support.cancelTitle")}</h2>
<p>${say("legal.support.cancel")}</p>

<h2>${say("legal.support.reportTitle")}</h2>
<p>${say("legal.support.report")}</p>

<h2>${say("legal.support.privacyTitle")}</h2>
<p>${say("legal.support.privacy", { link: `<a href="/privacy${query}">`, linkEnd: "</a>" })}</p>`,
  );
}

function home(lang: Lang, query: string): string {
  return page(
    lang,
    query,
    "Sofy",
    `<h1>Sofy</h1>
<p>${html(lang, "legal.home.tagline")}</p>`,
  );
}

const PAGES: Record<string, (lang: Lang, query: string) => string> = { "/": home, "/privacy": privacy, "/terms": terms, "/support": support };

/**
 * example.com 上的网页：是这几页之一就返回，否则 null。api.example.com 的根路径不出首页。
 * lang 是浏览器的语言（请求头 Accept-Language）；地址里给了 ?lang= 就照它，页里的链接也带上，点过去还是这种语言。
 */
export function legalPage(url: URL, lang: Lang): Response | null {
  if (url.pathname === "/" && url.hostname.startsWith("api.")) return null;
  const render = PAGES[url.pathname.replace(/\/$/, "") || "/"];
  if (!render) return null;
  const asked = url.searchParams.get("lang");
  const shown = asked ? langFromLocale(asked) : lang;
  return new Response(render(shown, asked ? `?lang=${shown}` : ""), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=600", vary: "Accept-Language" },
  });
}
