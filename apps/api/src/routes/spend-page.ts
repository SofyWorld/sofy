/**
 * DeepSeek 花费看板（/admin/spend）。一个静态页面：第一次打开填 ADMIN_TOKEN（存在这台设备的浏览器里），
 * 之后从 /admin/spend/data 拉数据画图。数据怎么来见 spend.ts 和 spend-book.ts。
 */
export const SPEND_PAGE = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>DeepSeek 花费</title>
<style>
:root {
  color-scheme: light;
  --bg: #f6f6f4; --surface: #fcfcfb; --border: #e4e3df; --grid: #ecebe7;
  --text: #0b0b0b; --text-2: #52514e; --text-3: #8a8983;
  --live: #2a78d6; --proactive: #eb6834; --search: #1baf7a; --memory: #eda100; --eval: #e87ba4; --card: #008300; --other: #6250d6;
  --gap: #b9b8b2; --warn-bg: #fff4e5; --warn-text: #8a4b00; --bad-bg: #fdecec; --bad-text: #a12a2a;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #111110; --surface: #1a1a19; --border: #2c2c2a; --grid: #262624;
    --text: #f0efec; --text-2: #c3c2b7; --text-3: #8d8c85;
    --live: #3987e5; --proactive: #d95926; --search: #199e70; --memory: #c98500; --eval: #d55181; --card: #008300; --other: #9085e9;
    --gap: #5c5b57; --warn-bg: #3a2a10; --warn-text: #f3c27a; --bad-bg: #3d1a1a; --bad-text: #f2a3a3;
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #111110; --surface: #1a1a19; --border: #2c2c2a; --grid: #262624;
  --text: #f0efec; --text-2: #c3c2b7; --text-3: #8d8c85;
  --live: #3987e5; --proactive: #d95926; --search: #199e70; --memory: #c98500; --eval: #d55181; --card: #008300; --other: #9085e9;
  --gap: #5c5b57; --warn-bg: #3a2a10; --warn-text: #f3c27a; --bad-bg: #3d1a1a; --bad-text: #f2a3a3;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.5 -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif; }
main { max-width: 1080px; margin: 0 auto; padding: 24px 16px 64px; }
header { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 20px; }
h1 { font-size: 20px; font-weight: 600; margin: 0; flex: 1; }
h2 { font-size: 14px; font-weight: 600; margin: 0 0 4px; }
.sub { color: var(--text-3); font-size: 12px; margin: 0 0 12px; }
button, select, input { font: inherit; color: var(--text); background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 6px 10px; }
button { cursor: pointer; }
button:hover { border-color: var(--text-3); }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 16px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 16px; }
.tile { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
.tile .label { color: var(--text-2); font-size: 12px; }
.tile .value { font-size: 26px; font-weight: 600; font-variant-numeric: tabular-nums; margin-top: 2px; }
.tile .note { color: var(--text-3); font-size: 12px; margin-top: 2px; }
.alert { border-radius: 10px; padding: 10px 14px; margin-bottom: 8px; }
.alert.warn { background: var(--warn-bg); color: var(--warn-text); }
.alert.bad { background: var(--bad-bg); color: var(--bad-text); }
.alert b { font-weight: 600; margin-right: 6px; }
.legend { display: flex; flex-wrap: wrap; gap: 14px; margin: 0 0 8px; font-size: 12px; color: var(--text-2); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
.chart { position: relative; }
.chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.chart text { fill: var(--text-3); font-size: 11px; }
.tip { position: absolute; pointer-events: none; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 12px; box-shadow: 0 4px 16px rgba(0,0,0,.12); white-space: nowrap; display: none; z-index: 2; }
.tip .row { display: flex; justify-content: space-between; gap: 16px; }
.tip .row i { width: 8px; height: 8px; border-radius: 2px; display: inline-block; margin-right: 6px; }
.tip .head { color: var(--text-2); margin-bottom: 4px; }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; }
.grid2 .card { margin-bottom: 0; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--grid); font-size: 13px; }
th { color: var(--text-3); font-weight: 500; font-size: 12px; white-space: nowrap; }
td.num, th.num { text-align: right; }
td .sw { width: 8px; height: 8px; border-radius: 2px; display: inline-block; margin-right: 6px; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.login { max-width: 420px; margin: 80px auto; }
.login input { width: 100%; margin: 12px 0; }
.muted { color: var(--text-3); }
.table-wrap { overflow-x: auto; }
tr.pick { cursor: pointer; }
.chat { display: flex; flex-direction: column; gap: 6px; max-height: 480px; overflow-y: auto; border: 1px solid var(--grid); border-radius: 10px; padding: 10px; }
.chat .line { display: grid; grid-template-columns: auto 3em 1fr; gap: 8px; font-size: 13px; align-items: baseline; }
.chat .line.him b { color: var(--live); }
.chat .line.system { color: var(--text-3); }
tr.pick:hover td { background: var(--grid); }
tr.pick.on td { background: var(--grid); }
.tag { display: inline-block; font-size: 11px; color: var(--text-2); border: 1px solid var(--border); border-radius: 6px; padding: 0 5px; margin-left: 6px; }
.detail-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px; margin-bottom: 8px; }
.detail-head .big { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<main id="app"><p class="muted">加载中…</p></main>
<script>
const CATS = [
  ["live", "回话", "他说话、Sofy 回他；含表情、拍照识别、世界"],
  ["proactive", "主动", "Sofy 主动开口、想待办、提醒"],
  ["search", "后台搜索", "后台替他查资料（按次计价）"],
  ["memory", "记忆整理", "记忆提取和夜间整理"],
  ["eval", "评测", "本机评测跑完报上来的"],
  ["card", "排卡", "按他要的排一张卡"],
  ["other", "其他", ""],
];
const KIND_LABELS = { reply: "回话（一轮）", card: "排卡", memory: "记忆", reaction: "表情", closer: "收尾", nudge: "提醒", scan: "拍照识别", dishes: "识菜补说明", metric_check: "记数自查", object: "黏土物件", world: "世界", plan: "认真想一件事", edition: "编日报", insight: "想兴趣", glance: "心跳看一眼", search: "后台搜索", eval: "评测", critique: "预览自查", report: "卡的报告（点开时写）", prewrite: "提前写卡的报告" };
const color = (cat) => "var(--" + cat + ")";
const yuan = (v) => v == null ? "—" : "¥" + (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const sumCats = (b) => Object.values(b).reduce((a, v) => a + (v || 0), 0);
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch {} },
};
let token = store.get("sofy-admin-token");
let days = Number(store.get("sofy-spend-days")) || 14;
const app = document.getElementById("app");

function login(message) {
  app.innerHTML = '<div class="card login"><h2>DeepSeek 花费</h2><p class="sub">填后台口令（ADMIN_TOKEN），只存在这台设备的浏览器里。</p>' +
    (message ? '<div class="alert bad">' + esc(message) + '</div>' : "") +
    '<form id="f"><input id="t" type="password" autocomplete="current-password" placeholder="ADMIN_TOKEN"><button>打开</button></form></div>';
  document.getElementById("f").onsubmit = (e) => { e.preventDefault(); token = document.getElementById("t").value.trim(); store.set("sofy-admin-token", token); load(); };
}

async function api(path, init) {
  const res = await fetch(path, { ...init, headers: { "x-admin-token": token || "", "x-admin-actor": "dashboard" } });
  if (res.status === 404) throw Object.assign(new Error("口令不对"), { auth: true });
  // 回了一句说明的（比如正式版用户的对话看不了，403）照那句显示。
  if (!res.ok) throw new Error(await res.json().then((body) => body && body.error, () => null) || "服务器回了 " + res.status);
  return res.json();
}

async function load() {
  if (!token) return login();
  try {
    render(await api("/admin/spend/data?days=" + days));
  } catch (error) {
    if (error.auth) { store.set("sofy-admin-token", null); token = null; return login("口令不对，再填一次"); }
    app.innerHTML = '<div class="alert bad">没拉到数据：' + esc(error.message) + '</div>';
  }
}

function legend(withGap) {
  return '<div class="legend">' + CATS.map(([k, l]) => '<span><i style="background:' + color(k) + '"></i>' + l + '</span>').join("") +
    (withGap ? '<span><i style="background:repeating-linear-gradient(135deg,var(--gap) 0 2px,transparent 2px 4px);border:1px solid var(--gap)"></i>没记上的（余额掉的 − 记上的）</span>' : "") + '</div>';
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/** 按大类堆起来的柱子。bars: [{ label, tick, byCategory, gap, tipHead }] */
function stackedBars(id, bars, height) {
  const W = 1000, H = height, L = 44, R = 8, T = 8, B = 24;
  const totals = bars.map((b) => sumCats(b.byCategory) + (b.gap || 0));
  const max = niceMax(Math.max(...totals, 0.001));
  const step = (W - L - R) / bars.length;
  const bw = Math.max(2, Math.min(28, step * 0.62));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  let svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="花费柱状图">';
  svg += '<defs><pattern id="hatch-' + id + '" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="transparent"/><line x1="0" y1="0" x2="0" y2="4" stroke="var(--gap)" stroke-width="2"/></pattern></defs>';
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i, yy = y(v);
    svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="var(--grid)" stroke-width="1"/>';
    svg += '<text x="' + (L - 6) + '" y="' + (yy + 4) + '" text-anchor="end">' + yuan(v).replace(".000", "") + '</text>';
  }
  bars.forEach((b, i) => {
    const cx = L + step * i + step / 2;
    let acc = 0;
    const segs = CATS.map(([k]) => [k, b.byCategory[k] || 0]).filter(([, v]) => v > 0);
    if (b.gap > 0) segs.push(["__gap", b.gap]);
    segs.forEach(([k, v], si) => {
      const y0 = y(acc), y1 = y(acc + v);
      acc += v;
      // 段与段之间留 2px 的缝；最上面一段圆角。
      const top = si === segs.length - 1;
      const h = Math.max(0, y0 - y1 - (top ? 0 : 2));
      if (h <= 0) return;
      const fill = k === "__gap" ? "url(#hatch-" + id + ")" : color(k);
      const stroke = k === "__gap" ? ' stroke="var(--gap)" stroke-width="1"' : "";
      svg += top ? '<path d="' + roundTop(cx - bw / 2, y1, bw, h, Math.min(4, bw / 2, h)) + '" fill="' + fill + '"' + stroke + '/>' : '<rect x="' + (cx - bw / 2) + '" y="' + y1 + '" width="' + bw + '" height="' + h + '" fill="' + fill + '"' + stroke + '/>';
    });
    if (b.tick) svg += '<text x="' + cx + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(b.tick) + '</text>';
    svg += '<rect class="hit" data-i="' + i + '" x="' + (L + step * i) + '" y="' + T + '" width="' + step + '" height="' + (H - T - B) + '" fill="transparent"/>';
  });
  svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '" stroke="var(--border)" stroke-width="1"/>';
  return '<div class="chart" id="' + id + '">' + svg + '</svg><div class="tip"></div></div>';
}

function roundTop(x, y, w, h, r) {
  return "M" + x + "," + (y + h) + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y + "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + "V" + (y + h) + "Z";
}

function wireTips(id, bars) {
  const root = document.getElementById(id);
  if (!root) return;
  const tip = root.querySelector(".tip");
  root.querySelectorAll(".hit").forEach((hit) => {
    hit.addEventListener("mouseenter", () => {
      const b = bars[Number(hit.dataset.i)];
      const rows = CATS.filter(([k]) => b.byCategory[k] > 0).map(([k, l]) => '<div class="row"><span><i style="background:' + color(k) + '"></i>' + l + '</span><span>' + yuan(b.byCategory[k]) + '</span></div>');
      if (b.gap > 0) rows.push('<div class="row"><span><i style="background:var(--gap)"></i>没记上的</span><span>' + yuan(b.gap) + '</span></div>');
      const total = sumCats(b.byCategory);
      tip.innerHTML = '<div class="head">' + esc(b.tipHead) + '</div>' + (rows.join("") || '<div class="muted">没有花费</div>') +
        '<div class="row" style="margin-top:4px;border-top:1px solid var(--grid);padding-top:4px"><span>记上的</span><span>' + yuan(total) + '</span></div>' +
        (b.drop != null ? '<div class="row"><span>余额掉了</span><span>' + yuan(b.drop) + '</span></div>' : "");
      tip.style.display = "block";
    });
    hit.addEventListener("mousemove", (e) => {
      const box = root.getBoundingClientRect();
      const x = e.clientX - box.left, w = tip.offsetWidth;
      tip.style.left = Math.min(Math.max(0, x + 12), box.width - w) + "px";
      tip.style.top = Math.max(0, e.clientY - box.top - tip.offsetHeight - 12) + "px";
    });
    hit.addEventListener("mouseleave", () => { tip.style.display = "none"; });
  });
}

function balanceChart(history) {
  if (history.length < 2) return '<p class="muted">余额记录还不够画线（每 10 分钟查一次）。</p>';
  const W = 1000, H = 160, L = 44, R = 8, T = 8, B = 24;
  const t0 = Date.parse(history[0].at), t1 = Date.parse(history[history.length - 1].at);
  const max = niceMax(Math.max(...history.map((p) => p.cny)));
  const x = (t) => L + (W - L - R) * ((t - t0) / Math.max(1, t1 - t0));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  let svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="余额曲线">';
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--grid)"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">¥' + v.toFixed(0) + '</text>';
  }
  const fmt = (t) => new Date(t).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  svg += '<text x="' + L + '" y="' + (H - 6) + '">' + fmt(t0) + '</text><text x="' + (W - R) + '" y="' + (H - 6) + '" text-anchor="end">' + fmt(t1) + '</text>';
  svg += '<path d="' + history.map((p, i) => (i ? "L" : "M") + x(Date.parse(p.at)).toFixed(1) + "," + y(p.cny).toFixed(1)).join("") + '" fill="none" stroke="var(--text-2)" stroke-width="2" stroke-linejoin="round"/>';
  svg += '<line class="cross" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" stroke="var(--text-3)" stroke-dasharray="3 3" style="display:none"/><circle class="dot" r="4" fill="var(--text)" stroke="var(--surface)" stroke-width="2" style="display:none"/>';
  svg += '<rect class="hitarea" x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '" fill="transparent"/>';
  return '<div class="chart" id="bal">' + svg + '</svg><div class="tip"></div></div>';
}

function wireBalance(history) {
  const root = document.getElementById("bal");
  if (!root) return;
  const svg = root.querySelector("svg"), tip = root.querySelector(".tip"), cross = root.querySelector(".cross"), dot = root.querySelector(".dot");
  const W = 1000, H = 160, L = 44, R = 8, T = 8, B = 24;
  const t0 = Date.parse(history[0].at), t1 = Date.parse(history[history.length - 1].at);
  const max = niceMax(Math.max(...history.map((p) => p.cny)));
  root.querySelector(".hitarea").addEventListener("mousemove", (e) => {
    const box = svg.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * W;
    const t = t0 + ((vx - L) / (W - L - R)) * (t1 - t0);
    let best = history[0];
    for (const p of history) if (Math.abs(Date.parse(p.at) - t) < Math.abs(Date.parse(best.at) - t)) best = p;
    const px = L + (W - L - R) * ((Date.parse(best.at) - t0) / Math.max(1, t1 - t0)), py = T + (H - T - B) * (1 - best.cny / max);
    cross.setAttribute("x1", px); cross.setAttribute("x2", px); cross.style.display = "";
    dot.setAttribute("cx", px); dot.setAttribute("cy", py); dot.style.display = "";
    tip.innerHTML = '<div class="head">' + new Date(best.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }) + '</div><div class="row"><span>余额</span><span>' + yuan(best.cny) + '</span></div>';
    tip.style.display = "block";
    const sx = (px / W) * box.width;
    tip.style.left = Math.min(Math.max(0, sx + 12), box.width - tip.offsetWidth) + "px";
    tip.style.top = "0px";
  });
  root.querySelector(".hitarea").addEventListener("mouseleave", () => { tip.style.display = "none"; cross.style.display = "none"; dot.style.display = "none"; });
}

function catCells(byCategory) {
  return CATS.filter(([k]) => byCategory[k] > 0).map(([k, l]) => '<span style="white-space:nowrap;margin-right:10px"><span class="sw" style="background:' + color(k) + '"></span>' + l + " " + yuan(byCategory[k]) + "</span>").join("");
}

function userName(u) {
  const id = /^[0-9a-f-]{36}$/.test(u.user) ? u.user.slice(0, 8) : "";
  const name = u.label || (u.user === "shared" ? "黏土物件（大家共用）" : id ? "匿名账号" : u.user || "（未知）");
  return (u.name ? "<b>" + esc(u.name) + "</b> " : "") + (u.name ? '<span class="muted">' + esc(name) + "</span>" : esc(name)) + (u.test && name !== "测试号" ? '<span class="tag">测试号</span>' : "") + (id ? ' <span class="muted mono" title="' + esc(u.user) + '">' + id + "</span>" : "");
}

function kindTable(byKind) {
  return '<div class="table-wrap"><table><thead><tr><th>种类</th><th class="num">次数</th><th class="num">缓存命中</th><th class="num">每次</th><th class="num">花费</th></tr></thead><tbody>' +
    (byKind.map((k) => '<tr><td><span class="sw" style="background:' + color(k.category) + '"></span>' + esc(KIND_LABELS[k.kind] || k.kind) + (k.kind === "reply" ? '<span class="muted">（' + (k.category === "live" ? "回他" : "主动") + "）</span>" : "") + '</td><td class="num">' + k.calls + '</td><td class="num">' + (k.prompt ? Math.round((k.cached / k.prompt) * 100) + "%" : "—") + '</td><td class="num">' + (k.calls ? yuan(k.cny / k.calls) : "—") + '</td><td class="num">' + yuan(k.cny) + "</td></tr>").join("") || '<tr><td colspan="5" class="muted">没有。</td></tr>') +
    "</tbody></table></div>";
}

const TRIGGERS = { user: "他说话", initiative: "主动开口", homecoming: "接他回来" };
const OUTCOMES = { spoke: "说了话", acted: "只做了事", repeated: "重复了", superseded: "被新消息顶掉", stopped: "被停下", failed: "出错" };
const tokens = (n) => n >= 10000 ? (n / 1000).toFixed(0) + "k" : n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n);

let openUser = null;
async function showUser(user, row) {
  const box = document.getElementById("user-detail");
  document.querySelectorAll("tr.pick").forEach((tr) => tr.classList.toggle("on", tr === row && openUser !== user));
  if (openUser === user) { openUser = null; box.innerHTML = ""; return; }
  openUser = user;
  box.innerHTML = '<p class="muted" style="margin-top:12px">加载中…</p>';
  try {
    const d = await api("/admin/spend/user?user=" + encodeURIComponent(user) + "&days=" + days);
    if (openUser !== user) return;
    const bars = d.days.map((x) => ({ byCategory: x.byCategory, tick: d.days.length <= 16 || Number(x.day.slice(8)) % 5 === 1 ? Number(x.day.slice(5, 7)) + "/" + Number(x.day.slice(8)) : "", tipHead: x.day }));
    const costly = d.costly.length
      ? '<div class="table-wrap"><table><thead><tr><th>时间</th><th>什么事</th><th>经过</th><th class="num">输入 / 命中 / 输出</th><th class="num">花费</th></tr></thead><tbody>' +
        d.costly.map((c) => {
          const what = c.kind === "reply" ? (TRIGGERS[c.detail.trigger] || "回话") + (c.detail.initiative ? "（" + esc(c.detail.initiative) + "）" : "") : KIND_LABELS[c.kind] || c.kind;
          const how = c.kind === "reply" ? c.detail.rounds + " 次调用" + (c.detail.tools && c.detail.tools.length ? "，用了 " + esc(c.detail.tools.join("、")) : "") + "，" + (OUTCOMES[c.detail.outcome] || "") : (c.ms / 1000).toFixed(1) + " 秒";
          return '<tr><td class="muted" style="white-space:nowrap">' + new Date(c.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) + "</td><td>" + what + "</td><td>" + how + '</td><td class="num" style="white-space:nowrap">' + tokens(c.detail.prompt) + " / " + tokens(c.detail.cached) + " / " + tokens(c.detail.completion) + '</td><td class="num">' + yuan(c.cny) + "</td></tr>";
        }).join("") + "</tbody></table></div>"
      : '<p class="muted">没有单次记录（这个人自己的记录只留最近 2000 条）。</p>';
    box.innerHTML = '<div style="border-top:1px solid var(--border);margin-top:12px;padding-top:16px">' +
      '<div class="detail-head"><h2 style="margin:0">' + userName({ user, label: d.label, test: d.test, name: d.name }) + '</h2><span class="big">' + yuan(d.cny) + '</span><span class="muted">近 ' + d.days.length + " 天，" + d.calls + " 次调用" + (d.calls ? "，平均每次 " + yuan(d.cny / d.calls) : "") + "</span></div>" +
      legend(false) + stackedBars("user-chart", bars, 180) +
      '<h2 style="margin-top:16px">按种类</h2>' + kindTable(d.byKind) +
      (/^[0-9a-f-]{36}$/.test(user) ? '<h2 style="margin-top:16px">对话</h2><p class="sub">点了才加载最近 30 条。</p><div id="chat-box"><button id="chat-load">看对话</button></div>' : "") +
      '<h2 style="margin-top:16px">最贵的几次</h2><p class="sub">只有用量和用了哪些工具，不带对话内容。</p>' + costly + "</div>";
    wireTips("user-chart", bars);
    const chatButton = document.getElementById("chat-load");
    if (chatButton) chatButton.onclick = () => loadChat(user);
  } catch (error) {
    box.innerHTML = '<div class="alert bad" style="margin-top:12px">没拉到：' + esc(error.message) + "</div>";
  }
}

async function loadChat(user) {
  const box = document.getElementById("chat-box");
  box.innerHTML = '<p class="muted">加载中…</p>';
  try {
    const d = await api("/admin/spend/chat?user=" + encodeURIComponent(user));
    if (openUser !== user) return;
    const who = { him: "他", sofy: "Sofy", system: "系统" };
    box.innerHTML = d.lines.length
      ? '<div class="chat">' + d.lines.map((l) => '<div class="line ' + l.who + '"><span class="muted" style="white-space:nowrap">' + new Date(l.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) + '</span><b>' + who[l.who] + "</b><span>" + esc(l.text).replace(/\\n/g, "<br>") + "</span></div>").join("") + "</div>"
      : '<p class="muted">还没有对话。</p>';
  } catch (error) {
    // 正式版用户的对话只对测试包的号开（routes/admin.ts 开头的规矩），这里照那句说，不当成出错。
    box.innerHTML = contentHiddenError(error) ? '<p class="muted">' + esc(error.message) + "（只有测试包的号能看对话）</p>" : '<div class="alert bad">没拉到：' + esc(error.message) + "</div>";
  }
}

const contentHiddenError = (error) => error && error.message === "正式版用户的内容不能看";

const secs = (ms) => ms == null ? "—" : (ms / 1000).toFixed(1) + " 秒";
const shortTime = (at) => new Date(at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 回话速度：每天首字和整轮的中位数、90 分位，画成线（见 latency-book.ts）。 */
function latencyChart(days) {
  if (!days.length) return '<p class="muted">还没有记录（这一版发布以后的回话才开始记）。</p>';
  const W = 1000, H = 200, L = 44, R = 8, T = 8, B = 24;
  const SERIES = [["firstP50", "首字 中位数", "var(--live)", ""], ["firstP90", "首字 90 分位", "var(--live)", "4 4"], ["totalP50", "整轮 中位数", "var(--proactive)", ""]];
  const max = niceMax(Math.max(...days.flatMap((d) => SERIES.map(([k]) => d[k] / 1000)), 1));
  const step = (W - L - R) / days.length;
  const x = (i) => L + step * i + step / 2;
  const y = (ms) => T + (H - T - B) * (1 - ms / 1000 / max);
  let svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="回话速度趋势">';
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v * 1000) + '" y2="' + y(v * 1000) + '" stroke="var(--grid)"/><text x="' + (L - 6) + '" y="' + (y(v * 1000) + 4) + '" text-anchor="end">' + (v % 1 ? v.toFixed(1) : v) + 's</text>';
  }
  for (const [k, , c, dash] of SERIES) {
    svg += '<path d="' + days.map((d, i) => (i ? "L" : "M") + x(i).toFixed(1) + "," + y(d[k]).toFixed(1)).join("") + '" fill="none" stroke="' + c + '" stroke-width="2" stroke-linejoin="round"' + (dash ? ' stroke-dasharray="' + dash + '"' : "") + "/>";
    if (days.length <= 31) svg += days.map((d, i) => '<circle cx="' + x(i) + '" cy="' + y(d[k]) + '" r="3" fill="' + c + '"/>').join("");
  }
  days.forEach((d, i) => {
    if (days.length <= 16 || Number(d.day.slice(8)) % 5 === 1) svg += '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle">' + Number(d.day.slice(5, 7)) + "/" + Number(d.day.slice(8)) + "</text>";
    svg += '<rect class="hit" data-i="' + i + '" x="' + (L + step * i) + '" y="' + T + '" width="' + step + '" height="' + (H - T - B) + '" fill="transparent"/>';
  });
  const legendHtml = '<div class="legend">' + SERIES.map(([, l, c, dash]) => '<span><i style="background:' + (dash ? "repeating-linear-gradient(90deg," + c + " 0 3px,transparent 3px 5px)" : c) + '"></i>' + l + "</span>").join("") + "</div>";
  return legendHtml + '<div class="chart" id="lat-chart">' + svg + '</svg><div class="tip"></div></div>';
}

function wireLatency(days) {
  const root = document.getElementById("lat-chart");
  if (!root) return;
  const tip = root.querySelector(".tip");
  root.querySelectorAll(".hit").forEach((hit) => {
    hit.addEventListener("mouseenter", () => {
      const d = days[Number(hit.dataset.i)];
      const row = (l, v) => '<div class="row"><span>' + l + "</span><span>" + v + "</span></div>";
      tip.innerHTML = '<div class="head">' + d.day + "，" + d.n + " 轮</div>" + row("首字 中位数", secs(d.firstP50)) + row("首字 90 分位", secs(d.firstP90)) + row("整轮 中位数", secs(d.totalP50)) + row("首字超 5 秒", Math.round(d.slowShare * 100) + "%") + row("平均调模型", d.rounds + " 次") + row("查了资料", Math.round(d.searchShare * 100) + "%");
      tip.style.display = "block";
    });
    hit.addEventListener("mousemove", (e) => {
      const box = root.getBoundingClientRect();
      tip.style.left = Math.min(Math.max(0, e.clientX - box.left + 12), box.width - tip.offsetWidth) + "px";
      tip.style.top = Math.max(0, e.clientY - box.top - tip.offsetHeight - 12) + "px";
    });
    hit.addEventListener("mouseleave", () => { tip.style.display = "none"; });
  });
}

function latencyCard(lat) {
  if (!lat) return "";
  const versions = lat.versions.map((v) => '<tr><td class="mono" title="' + esc(v.version) + '">' + esc(v.version.slice(0, 8)) + '</td><td class="muted" style="white-space:nowrap">' + (v.versionAt ? shortTime(v.versionAt) : "—") + '</td><td class="num">' + v.n + '</td><td class="num">' + secs(v.firstP50) + '</td><td class="num">' + secs(v.firstP90) + '</td><td class="num">' + secs(v.totalP50) + '</td><td class="num">' + Math.round(v.slowShare * 100) + '%</td><td class="num">' + v.rounds + '</td><td class="num">' + tokens(v.prompt) + '</td><td class="num">' + Math.round(v.searchShare * 100) + "%</td></tr>").join("");
  const slowest = lat.slowest.map((r) => '<tr><td class="muted" style="white-space:nowrap">' + shortTime(r.at) + "</td><td>" + esc(r.user) + '</td><td class="num">' + secs(r.firstTextMs) + '</td><td class="num">' + secs(r.totalMs) + '</td><td class="num">' + r.rounds + "</td><td>" + esc(r.tools.join("、") || "—") + '</td><td class="mono">' + esc((r.version || "").slice(0, 8)) + "</td></tr>").join("");
  return '<div class="card"><h2>回话速度</h2><p class="sub">他说话以后 Sofy 回他的那些轮（主动开口不算）。首字是第一个字到手机的时间，整轮是连工具带说完。北京时间。</p>' + latencyChart(lat.days) +
    '<h2 style="margin-top:16px">按版本</h2><p class="sub">每次发版一个版本，新的在前：哪次发版以后变慢了看这里。</p><div class="table-wrap"><table><thead><tr><th>版本</th><th>发布</th><th class="num">轮数</th><th class="num">首字中位</th><th class="num">首字 90%</th><th class="num">整轮中位</th><th class="num">首字超 5 秒</th><th class="num">调模型</th><th class="num">上下文</th><th class="num">查资料</th></tr></thead><tbody>' +
    (versions || '<tr><td colspan="10" class="muted">还没有记录。</td></tr>') + "</tbody></table></div>" +
    '<h2 style="margin-top:16px">最近两天最慢的几轮</h2><div class="table-wrap"><table><thead><tr><th>时间</th><th>账号</th><th class="num">首字</th><th class="num">整轮</th><th class="num">调模型</th><th>用了</th><th>版本</th></tr></thead><tbody>' +
    (slowest || '<tr><td colspan="7" class="muted">没有。</td></tr>') + "</tbody></table></div></div>";
}

/** 「想要」：Sofy 拼不出来的需求，按缺的本事合起来（见 wishes.ts）。 */
function wishCard(w) {
  if (!w) return "";
  const hiddenNote = (g) => (g.hidden ? '<div class="muted">另有 ' + g.hidden + " 次是正式版用户的，原话不显示</div>" : "");
  const rows = w.byMissing.map((g) => "<tr><td><b>" + esc(g.missing) + '</b></td><td class="num">' + g.users + '</td><td class="num">' + g.count + "</td><td>" + g.wants.map(esc).join("<br>") + hiddenNote(g) + "</td></tr>").join("");
  return '<div class="card"><h2>想要</h2><p class="sub">用户要的事 Sofy 用手上的本事拼不出来时记的，按缺的本事合起来，人多的在前。近 30 天。原话只列测试包账号的，正式版用户的只算进个数。</p><div class="table-wrap"><table><thead><tr><th>缺什么</th><th class="num">几个人</th><th class="num">几次</th><th>他们想要（最多列 5 条）</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="4" class="muted">还没有。</td></tr>') + "</tbody></table></div></div>";
}

/** 举报：他长按 Sofy 的回复选“举报这条”记下的（见 reports.ts），新的在前。 */
function reportCard(list) {
  if (!list) return "";
  const rows = list.map((x) => "<tr><td>" + new Date(x.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) + "</td><td>" + esc(x.user) + "</td><td><b>" + esc(x.reason) + "</b></td><td>" + esc(x.text) +
    (x.context.length ? '<div class="muted" style="margin-top:6px">' + x.context.map((l) => (l.from === "user" ? "他：" : "Sofy：") + esc(l.text)).join("<br>") + "</div>" : "") + "</td></tr>").join("");
  return '<div class="card"><h2>举报</h2><p class="sub">用户长按 Sofy 的回复举报的，最近 50 条。上架要求及时处理。</p><div class="table-wrap"><table><thead><tr><th>时间</th><th>账号</th><th>原因</th><th>那条回复和前后几句</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="4" class="muted">还没有。</td></tr>') + "</tbody></table></div></div>";
}

/** 崩溃和卡顿：iPhone 用 MetricKit 交上来的（见 diagnostics-book.ts），按签名合起来，点一行看调用栈；下面是按版本的每天指标和模型出错（见 ops-book.ts）。 */
const DIAG_KINDS = { crash: "崩溃", hang: "卡顿", cpu: "CPU 用太多", disk: "写盘太多", launch: "启动太慢" };
const EXIT_NAMES = { memoryLimit: "内存超限", memoryPressure: "内存紧张", watchdog: "看门狗", badAccess: "坏内存访问", illegalInstruction: "非法指令", cpuLimit: "CPU 超限", lockedFile: "锁着文件挂起", backgroundTimeout: "后台超时", other: "别的" };
const REASON_LABELS = { unavailable: "联系不上", network: "连不上服务商", timeout: "超时", busy: "服务商忙", balance: "余额不足", auth: "密钥不对", server: "服务商出错", bad_output: "返回的内容不对", other: "别的" };
function diagnosticsCard(d, m) {
  if (!d) return "";
  const totals = Object.keys(DIAG_KINDS).map((k) => DIAG_KINDS[k] + " " + (d.totals[k] || 0)).join("，");
  const detail = (g) => Object.entries(g.detail).map(([k, v]) => k + " " + v).join("，");
  const groups = d.groups.map((g, i) => '<tr class="diag" data-diag="' + i + '" style="cursor:pointer"><td style="white-space:nowrap">' + esc(DIAG_KINDS[g.kind] || g.kind) + "</td><td>" + esc(g.title) + '</td><td class="num">' + g.count + '</td><td class="num">' + g.users + "</td><td>" + esc(g.versions.slice(0, 3).join("、")) + "</td><td>" + esc(g.devices.slice(0, 3).join("、")) + '</td><td class="muted" style="white-space:nowrap">' + shortTime(g.firstAt) + '</td><td class="muted" style="white-space:nowrap">' + shortTime(g.lastAt) + "</td></tr>" +
    '<tr id="diag-' + i + '" hidden><td colspan="8"><div class="mono" style="white-space:pre-wrap">' + (detail(g) ? esc(detail(g)) + "<br>" : "") + (g.frames.map(esc).join("<br>") || "没有调用栈") + "</div></td></tr>").join("");
  const versions = d.versions.map((v) => '<tr><td class="mono">' + esc(v.version) + '</td><td class="num">' + v.crashes + '</td><td class="num">' + v.hangs + '</td><td class="num">' + v.users + '</td><td class="num">' + v.deviceDays + '</td><td class="num">' + secs(v.launchP50Ms) + '</td><td class="num">' + secs(v.hangs90Ms) + '</td><td class="num">' + (v.peakMemoryP50MB == null ? "—" : v.peakMemoryP50MB + " MB") + '</td><td class="num">' + v.exitsAbnormal + " / " + (v.exitsAbnormal + v.exitsNormal) + "</td><td>" + esc(Object.entries(v.exitReasons).map(([k, n]) => (EXIT_NAMES[k] || k) + " " + n).join("、") || "—") + "</td></tr>").join("");
  const errors = m ? m.byReason.map((e) => "<tr><td>" + esc(REASON_LABELS[e.reason] || e.reason) + '</td><td class="num">' + e.count + "</td></tr>").join("") : "";
  const errorKinds = m ? m.byKind.map((e) => "<tr><td>" + esc(KIND_LABELS[e.kind] || e.kind) + '</td><td class="num">' + e.count + "</td></tr>").join("") : "";
  return '<div class="card"><h2>崩溃和卡顿</h2><p class="sub">iPhone 用 MetricKit 收的，登录后交上来；同一个签名（异常加第一个 Sofy 自己的帧）合成一行，点开看调用栈。帧没有符号化，换了构建号偏移会变。近 ' + d.rangeDays + " 天：" + totals + "。新出现的崩溃会推到提醒账号上。</p>" +
    '<div class="table-wrap"><table><thead><tr><th>种类</th><th>签名</th><th class="num">次数</th><th class="num">几个号</th><th>版本</th><th>机型</th><th>第一次</th><th>最近</th></tr></thead><tbody>' +
    (groups || '<tr><td colspan="8" class="muted">还没有。</td></tr>') + "</tbody></table></div>" +
    '<h2 style="margin-top:16px">按版本</h2><p class="sub">每天的指标一台设备一天一份：启动是到第一帧的中位数，卡顿是每天卡得最久那一成的中位数，内存是峰值的中位数，异常退出是前台退出里崩溃、被系统杀掉的次数。</p><div class="table-wrap"><table><thead><tr><th>版本</th><th class="num">崩溃</th><th class="num">卡顿</th><th class="num">几个号</th><th class="num">几份指标</th><th class="num">启动</th><th class="num">卡顿 90%</th><th class="num">峰值内存</th><th class="num">异常退出 / 前台退出</th><th>异常退出原因</th></tr></thead><tbody>' +
    (versions || '<tr><td colspan="10" class="muted">还没有。</td></tr>') + "</tbody></table></div>" +
    '<h2 style="margin-top:16px">模型出错</h2><p class="sub">重试完还是失败的模型调用，近 ' + d.rangeDays + " 天一共 " + (m ? m.total : 0) + ' 次。最近一小时错误率超过一成、回话失败超过两成、首字 90 分位超过 15 秒会推提醒（一小时一次）。</p><div class="grid2"><div class="table-wrap"><table><thead><tr><th>原因</th><th class="num">次数</th></tr></thead><tbody>' +
    (errors || '<tr><td colspan="2" class="muted">没有。</td></tr>') + '</tbody></table></div><div class="table-wrap"><table><thead><tr><th>哪种调用</th><th class="num">次数</th></tr></thead><tbody>' +
    (errorKinds || '<tr><td colspan="2" class="muted">没有。</td></tr>') + "</tbody></table></div></div></div>";
}

/** 运行时开关（见 flags.ts）：开、关、回到默认。按比例放、最低 App 版本、按号单独设，用 POST /admin/flags 和 /admin/flags/override。 */
const BREAKERS = ["proactive", "edition", "cards", "models"];
function flagsCard(f) {
  if (!f) return "";
  const names = [...new Set([...f.known.map((k) => k.name), ...f.rules.map((r) => r.name)])];
  const rows = names.map((name) => {
    const known = f.known.find((k) => k.name === name);
    const rule = f.rules.find((r) => r.name === name);
    const overrides = f.overrides.filter((o) => o.name === name);
    let state = "默认";
    if (rule && rule.percent != null) state = rule.percent + "% 的号开";
    else if (rule && rule.enabled != null) state = rule.enabled ? "开" : "关";
    if (rule && rule.minApp) state += "，App 低于 " + rule.minApp + " 关";
    if (overrides.length) state += "，" + overrides.length + " 个号单独设了";
    const off = rule ? (rule.percent == null && rule.enabled === false) : known ? !known.defaultOn : true;
    return '<tr><td class="mono">' + esc(name) + (BREAKERS.includes(name) ? '<span class="tag">熔断</span>' : "") + "</td><td>" + esc(known ? known.title : (rule && rule.note) || "代码里没有，发给 App 用") + '</td><td style="' + (off ? "color:var(--bad-text)" : "") + '">' + esc(state) + "</td><td>" + (known ? (known.defaultOn ? "开" : "关") : "关") + '</td><td style="white-space:nowrap"><button data-flag="' + esc(name) + '" data-set="on">开</button> <button data-flag="' + esc(name) + '" data-set="off">关</button> <button data-flag="' + esc(name) + '" data-set="reset">回到默认</button></td></tr>';
  }).join("");
  return '<div class="card"><h2>开关</h2><p class="sub">不发版就能开关。熔断（proactive、edition、cards、models）关掉一分钟内全站生效；按比例放、最低 App 版本、按号单独设用 POST /admin/flags、/admin/flags/override。</p><div class="table-wrap"><table><thead><tr><th>开关</th><th>是什么</th><th>现在</th><th>默认</th><th></th></tr></thead><tbody>' +
    rows + "</tbody></table></div></div>";
}

/** 管理口的审计（见 audit-book.ts）：带对口令的请求，谁、从哪、调了什么、对着哪个号；十分钟内一样的并成一行。 */
function auditCard(a) {
  if (!a) return "";
  const rows = a.rows.map((row) => '<tr><td class="muted" style="white-space:nowrap">' + shortTime(row.lastAt) + (row.count > 1 ? "（" + row.count + " 次，从 " + shortTime(row.firstAt) + " 起）" : "") + '</td><td class="mono">' + esc(row.actor) + '</td><td class="mono">' + esc(row.ip) + '</td><td class="mono">' + esc(row.method + " " + row.path) + "</td><td>" + (row.target ? esc(row.name || row.target) : '<span class="muted">—</span>') + '</td><td class="num">' + row.status + "</td></tr>").join("");
  return '<div class="card"><h2>管理口记录</h2><p class="sub">带对口令的每个请求都记一笔，留一年；十分钟内同一个人调同一个地址、对着同一个号的并成一行。近 ' + a.rangeDays + " 天对着 " + a.targets + " 个号看过或改过。「谁」是请求头 x-admin-actor 自报的，没带就是 User-Agent；删掉的号显示成哈希。</p>" +
    '<div class="table-wrap"><table><thead><tr><th>时间</th><th>谁</th><th>IP</th><th>调了什么</th><th>对着哪个号</th><th class="num">状态</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="6" class="muted">还没有。</td></tr>') + "</tbody></table></div></div>";
}

function render(r) {
  const today = r.days[r.days.length - 1];
  const rangeRecorded = r.days.reduce((a, d) => a + d.recorded, 0);
  const rangeDrop = r.days.reduce((a, d) => a + (d.balanceDrop || 0), 0);
  const withDrop = r.days.filter((d) => d.balanceDrop != null);
  const todayAlerts = r.alerts.filter((a) => a.day === today.day);
  const balanceTile = r.balance
    ? '<div class="value" style="' + (r.balance.cny < r.limits.balanceCny ? "color:var(--bad-text)" : "") + '">' + yuan(r.balance.cny) + '</div><div class="note">' + (r.balance.available ? "" : "已经用不了，") + new Date(r.balance.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit" }) + " 查的，低于 " + yuan(r.limits.balanceCny) + " 提醒</div>"
    : '<div class="value">—</div><div class="note">还没查过，点右上角刷新</div>';
  // 余额是每 10 分钟查的，刚开始记或者刚查过时会比记上的少：两个取大的。
  const todayTotal = Math.max(today.balanceDrop ?? 0, today.recorded);
  const dayBars = r.days.map((d) => ({
    byCategory: d.byCategory,
    gap: d.balanceDrop != null ? Math.max(0, d.balanceDrop - d.recorded) : 0,
    drop: d.balanceDrop,
    tick: r.days.length <= 16 || Number(d.day.slice(8)) % 5 === 1 ? Number(d.day.slice(5, 7)) + "/" + Number(d.day.slice(8)) : "",
    tipHead: d.day,
  }));
  const hourBars = r.hours.map((h) => {
    const local = new Date(Date.parse(h.hour) + 8 * 3600e3);
    const hh = local.getUTCHours();
    return { byCategory: h.byCategory, tick: hh % 6 === 0 ? (hh === 0 ? (local.getUTCMonth() + 1) + "/" + local.getUTCDate() : hh + ":00") : "", tipHead: (local.getUTCMonth() + 1) + "/" + local.getUTCDate() + " " + hh + ":00–" + (hh + 1) + ":00" };
  });

  app.innerHTML =
    '<header><h1>DeepSeek 花费</h1>' +
    '<select id="days">' + [7, 14, 30, 90].map((n) => '<option value="' + n + '"' + (n === r.rangeDays ? " selected" : "") + ">近 " + n + " 天</option>").join("") + "</select>" +
    '<button id="refresh">刷新余额</button><button id="logout" title="清掉这台设备上存的口令">退出</button></header>' +
    todayAlerts.map((a) => '<div class="alert ' + (a.key === "balance" || a.key === "unavailable" ? "bad" : "warn") + '"><b>⚠︎ 提醒</b>' + esc(a.message) + "</div>").join("") +
    '<div class="tiles">' +
    '<div class="tile"><div class="label">余额</div>' + balanceTile + "</div>" +
    '<div class="tile"><div class="label">今天花了</div><div class="value">' + yuan(todayTotal) + '</div><div class="note">' + (today.balanceDrop != null ? "余额掉了 " + yuan(today.balanceDrop) + "，记上的 " + yuan(today.recorded) : "按记上的算") + "，超过 " + yuan(r.limits.dailyCny) + " 提醒</div></div>" +
    '<div class="tile"><div class="label">近 ' + r.rangeDays + ' 天</div><div class="value">' + yuan(Math.max(rangeRecorded, rangeDrop)) + '</div><div class="note">记上的 ' + yuan(rangeRecorded) + (withDrop.length ? "，余额掉了 " + yuan(rangeDrop) : "") + "</div></div>" +
    '<div class="tile"><div class="label">今天按类</div><div class="note" style="font-size:13px;color:var(--text-2);margin-top:6px">' + (catCells(today.byCategory) || "还没花") + "</div></div>" +
    "</div>" +
    flagsCard(r.flags) +
    '<div class="card"><h2>按账号</h2><p class="sub">不含评测。点一行看这个账号每天的走势和最贵的几次。</p><div class="table-wrap"><table><thead><tr><th>账号</th><th class="num">今天</th><th class="num">近 7 天</th><th class="num">近 ' + r.rangeDays + ' 天</th><th class="num">次数</th><th class="num">每次</th><th>花在哪</th></tr></thead><tbody>' +
    (r.byUser.map((u) => '<tr class="pick" data-user="' + esc(u.user) + '"><td>' + userName(u) + '</td><td class="num">' + yuan(u.today) + '</td><td class="num">' + yuan(u.week) + '</td><td class="num">' + yuan(u.cny) + '</td><td class="num">' + u.calls + '</td><td class="num">' + (u.calls ? yuan(u.cny / u.calls) : "—") + "</td><td>" + catCells(u.byCategory) + "</td></tr>").join("") || '<tr><td colspan="7" class="muted">还没有记录。</td></tr>') +
    '</tbody></table></div><div id="user-detail"></div></div>' +
    latencyCard(r.latency) +
    diagnosticsCard(r.diagnostics, r.modelErrors) +
    reportCard(r.reports) +
    wishCard(r.wishes) +
    auditCard(r.audit) +
    '<div class="card"><h2>评测</h2><p class="sub">本机评测每跑完一次报上来的，按名字合并。</p><div class="table-wrap"><table><thead><tr><th>评测</th><th class="num">今天</th><th class="num">近 7 天</th><th class="num">近 ' + r.rangeDays + ' 天</th><th class="num">次数</th></tr></thead><tbody>' +
    (r.evals.length ? '<tr><td><b>合计</b></td><td class="num"><b>' + yuan(r.evals.reduce((a, e) => a + e.today, 0)) + '</b></td><td class="num"><b>' + yuan(r.evals.reduce((a, e) => a + e.week, 0)) + '</b></td><td class="num"><b>' + yuan(r.evals.reduce((a, e) => a + e.cny, 0)) + '</b></td><td class="num"><b>' + r.evals.reduce((a, e) => a + e.calls, 0) + "</b></td></tr>" : "") +
    (r.evals.map((e) => "<tr><td>" + esc(e.label) + '</td><td class="num">' + yuan(e.today) + '</td><td class="num">' + yuan(e.week) + '</td><td class="num">' + yuan(e.cny) + '</td><td class="num">' + e.calls + "</td></tr>").join("") || '<tr><td colspan="5" class="muted">没有评测记录。</td></tr>') +
    "</tbody></table></div></div>" +
    '<div class="card"><h2>每天花了多少</h2><p class="sub">北京时间。柱子是每次调用记上的，斜线是余额实际多掉的（没记上的，比如评测没报上来、别处在用这个 key）。</p>' + legend(true) + stackedBars("days-chart", dayBars, 240) + "</div>" +
    '<div class="card"><h2>最近 48 小时</h2><p class="sub">每小时记上的。</p>' + legend(false) + stackedBars("hours-chart", hourBars, 180) + "</div>" +
    '<div class="card"><h2>余额</h2><p class="sub">每 10 分钟查一次 DeepSeek 余额。往上跳是充值。</p>' + balanceChart(r.balanceHistory) + "</div>" +
    '<div class="card"><h2>按种类</h2><p class="sub">近 ' + r.rangeDays + ' 天</p>' + kindTable(r.byKind) + "</div>" +
    '<div class="card"><h2>按模型</h2><div class="table-wrap"><table><thead><tr><th>模型</th><th class="num">次数</th><th class="num">花费</th></tr></thead><tbody>' +
    r.byModel.map((m) => '<tr><td class="mono">' + esc(m.model) + '</td><td class="num">' + m.calls + '</td><td class="num">' + yuan(m.cny) + "</td></tr>").join("") +
    "</tbody></table></div></div>" +
    '<div class="card"><h2>最近的提醒</h2>' + (r.alerts.length ? '<table><tbody>' + r.alerts.map((a) => "<tr><td class=\\"muted\\" style=\\"white-space:nowrap\\">" + new Date(a.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) + "</td><td>" + esc(a.message) + "</td></tr>").join("") + "</tbody></table>" : '<p class="muted">没有。</p>') + "</div>" +
    '<p class="muted" style="font-size:12px">价格按 DeepSeek 高峰价估，实际只会更便宜。' + new Date(r.now).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" }) + " 更新</p>";

  document.querySelectorAll("tr.pick").forEach((tr) => { tr.onclick = () => showUser(tr.dataset.user, tr); });
  if (openUser) { const again = openUser; openUser = null; const tr = [...document.querySelectorAll("tr.pick")].find((x) => x.dataset.user === again); if (tr) showUser(again, tr); }
  if (r.latency) wireLatency(r.latency.days);
  document.querySelectorAll("button[data-flag]").forEach((button) => {
    button.onclick = async () => {
      const name = button.dataset.flag;
      const set = button.dataset.set;
      if (set === "off" && BREAKERS.includes(name) && !confirm("关掉 " + name + "？一分钟内全站生效。")) return;
      button.disabled = true;
      try {
        await api("/admin/flags", { method: "POST", body: JSON.stringify(set === "reset" ? { name, reset: true } : { name, enabled: set === "on", percent: null }) });
      } catch (error) {
        alert("没改成：" + error.message);
      }
      load();
    };
  });
  document.querySelectorAll("tr.diag").forEach((tr) => { tr.onclick = () => { const row = document.getElementById("diag-" + tr.dataset.diag); if (row) row.hidden = !row.hidden; }; });
  wireTips("days-chart", dayBars);
  wireTips("hours-chart", hourBars);
  if (r.balanceHistory.length >= 2) wireBalance(r.balanceHistory);
  document.getElementById("days").onchange = (e) => { days = Number(e.target.value); store.set("sofy-spend-days", String(days)); load(); };
  document.getElementById("refresh").onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = "在查…";
    try { await api("/admin/spend/tick", { method: "POST" }); } catch {}
    load();
  };
  document.getElementById("logout").onclick = () => { store.set("sofy-admin-token", null); token = null; login(); };
}

load();
setInterval(() => { if (token && document.visibilityState === "visible") load(); }, 5 * 60 * 1000);
</script>
</body>
</html>`;
