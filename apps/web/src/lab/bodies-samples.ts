import type { Choice, DraftBody, FileRef, HostView, InviteBody, JourneyBody, PageBody } from "@sofy/protocol";
import { SofyApi } from "@sofy/client/api";

/** 样张页（bodies.tsx）摆的样本：主持人、任意门、旅程、写好的一段话、方案、页面里现做的文件、Sofy 排的卡。 */

// MARK: 主持人、任意门、旅程

export const LI_BAI: HostView = { id: "li-bai", name: "李白", identity: "长安城里的诗人", costume: "li-bai", color: "#3B7F78" };
export const YAN_ZI: HostView = { id: "yan-zi", name: "晏子", identity: "齐国的相", costume: "yan-zi", color: "#8C6A3F" };
export const COACH: HostView = { id: "coach-zhou", name: "周教练", identity: "带过三届校招的面试官", costume: "default", color: "#5B4B8A" };
export const DRESSED: HostView = { id: "sofy-night", name: "Sofy", identity: "星野学院的新生", costume: "sofy", color: "#2F5D8C", outfit: { hat: "wizard", prop: "staff" } };

export const INVITES: { note: string; invite: InviteBody }[] = [
  {
    note: "好玩的世界，还没去：门开着，李白站在门里（他自己的颜色）",
    invite: {
      type: "invite",
      inviteId: "invite-1",
      title: "长安 · 宰相府的三句话",
      reason: "你说这周开会总插不上话。去长安陪李白见一回宰相，三句话之内把事说清楚。",
      host: LI_BAI,
      purpose: "fun",
      accepted: false,
    },
  },
  {
    note: "练现实里的事：主持人是这个世界的颜色",
    invite: {
      type: "invite",
      inviteId: "invite-2",
      title: "周四终面 · 先过一遍最难的三个问题",
      reason: "周教练按你投的产品岗出题，答完当场告诉你哪句可以再短一点。",
      host: COACH,
      purpose: "reality",
      accepted: false,
    },
  },
  {
    note: "去过了、停在半路：写停在哪，主按钮「接着玩」",
    invite: {
      type: "invite",
      inviteId: "invite-3",
      title: "临淄 · 晏子使楚",
      reason: "楚王想当众羞辱齐国的使者，你陪晏子走一趟。",
      host: YAN_ZI,
      purpose: "fun",
      worldId: "world-yanzi",
      accepted: true,
      status: "停在第 2 集：楚王让人从堂下押过一个齐国人，正等你开口。",
    },
  },
  {
    note: "走完了：门关上，盖一个章，按钮变成「再来一次」",
    invite: {
      type: "invite",
      inviteId: "invite-4",
      title: "长安 · 宰相府的三句话",
      reason: "你说这周开会总插不上话。",
      host: LI_BAI,
      purpose: "fun",
      worldId: "world-libai",
      accepted: true,
      status: "第 3 集走完了：宰相记下了你的三句话。",
    },
  },
  {
    note: "换了装的 Sofy：原版身体是墨色（头饰、道具网页上还没画）",
    invite: {
      type: "invite",
      inviteId: "invite-5",
      title: "星野学院 · 第一堂夜课",
      reason: "今晚的星象课只开一次，带上你那本没看完的天文书。",
      host: DRESSED,
      purpose: "fun",
      accepted: false,
    },
  },
];

export const JOURNEYS: { note: string; journey: JourneyBody }[] = [
  {
    note: "这一段走完了",
    journey: {
      type: "journey",
      worldId: "world-libai",
      worldTitle: "长安 · 宰相府的三句话",
      host: LI_BAI,
      episodeIndex: 3,
      summary: "你在宰相府里只用了三句话：先说结论，再说要他做什么，最后说不做会怎样。李白在门外等你，说这比写诗难。",
      ended: true,
      minutes: 18,
    },
  },
  {
    note: "停在半路",
    journey: {
      type: "journey",
      worldId: "world-yanzi",
      worldTitle: "临淄 · 晏子使楚",
      host: YAN_ZI,
      episodeIndex: 2,
      summary: "楚王设了三道难题，你帮晏子接住了前两道。第三道还没出，他说明天接着来。",
      ended: false,
      minutes: 12,
    },
  },
];

// MARK: 写好的一段话

export const DRAFTS: { note: string; draft: DraftBody }[] = [
  {
    note: "一条消息：标题是卡名，下面写给谁",
    draft: {
      type: "draft",
      title: "给房东的消息",
      to: "房东王姐",
      text: "王姐您好，我是 1203 的租客小林。卫生间的水龙头这两天一直滴水，晚上声音挺明显的。您看这周末方便找师傅来看一下吗？周六周日我都在家，费用按合同来就行。谢谢！",
    },
  },
  {
    note: "一封邮件：标题是邮件主题，复制时主题在最上面",
    draft: {
      type: "draft",
      title: "请假邮件",
      to: "陈经理",
      subject: "周五（10月31日）请假一天",
      text: "陈经理：\n\n我想请周五一天假，处理搬家的事。手上的季度报告周四下班前交给您，周五有急事可以直接打我电话。\n\n林晓",
    },
  },
];

// MARK: 挑一个方案带走

export const THREE: Choice[] = [
  { id: "run", title: "去奥森跑个 5 公里", detail: "14:30 南门进，跑完在湖边拉伸，一个半小时回来", emphasis: "primary" },
  { id: "read", title: "读完《置身事内》第三章", detail: "去楼下的书店坐两个小时，带上笔记本", emphasis: "secondary" },
  { id: "nap", title: "睡个午觉再说", detail: "关掉闹钟，睡到自然醒，傍晚再决定晚上做什么", emphasis: "secondary" },
];
export const TWO: Choice[] = [
  { id: "ramen", title: "楼下那家拉面", detail: "19:00 前去不用排队，人均 45", emphasis: "primary" },
  { id: "cook", title: "自己煮番茄鸡蛋面", detail: "冰箱里还有两个番茄，二十分钟", emphasis: "secondary" },
];

// MARK: 文件

export const DOCUMENT: FileRef = { id: "doc-1", name: "东京五日行程.md", kind: "markdown", size: 8912 };

export const FILES: FileRef[] = [
  { id: "pdf-1", name: "二〇二六年第三季度经营分析报告（终版）.pdf", kind: "pdf", size: 2_843_120, pages: 24 },
  { id: "md-1", name: "望京两居室看房笔记.md", kind: "markdown", size: 6204 },
  { id: "html-1", name: "租房合同条款对照.html", kind: "html", size: 18_430 },
  { id: "txt-1", name: "搬家前要做的事.txt", kind: "text", size: 1208 },
  { id: "json-1", name: "settings.json", kind: "code", size: 642 },
  { id: "csv-1", name: "十月开销.csv", kind: "csv", size: 3890 },
  { id: "rtf-1", name: "给房东的信.rtf", kind: "rtf", size: 12_400 },
  { id: "docx-1", name: "简历-林晓-2026.docx", kind: "word", size: 286_720 },
  { id: "xlsx-1", name: "装修预算.xlsx", kind: "excel", size: 48_210 },
  { id: "pptx-1", name: "周会汇报 10.27.pptx", kind: "powerpoint", size: 5_420_000, pages: 18 },
  { id: "epub-1", name: "边城.epub", kind: "epub", size: 1_032_000 },
  { id: "png-1", name: "阳台的晚霞.png", kind: "other", size: 1_240_000 },
  { id: "m4a-1", name: "10月27日 组会录音.m4a", kind: "other", size: 18_700_000 },
  { id: "gone-1", name: "旧合同扫描件.pdf", kind: "pdf", size: 912_000, pages: 3 },
];

const FENCE = "```";

export const TOKYO = [
  "# 东京五日行程",
  "",
  "按你说的节奏排的：每天一个片区，下午留出空档，下雨有备选。住在**浅草**，去哪都方便。",
  "",
  "## 第一天 · 浅草和上野",
  "",
  "- 上午到成田，坐 *Skyliner* 到上野，41 分钟",
  "- 下午逛浅草寺，傍晚去隅田川边走走",
  "  - 雷门人多，早上 8 点前去拍照最清净",
  "  - 仲见世通的人形烧可以带一盒",
  "- 晚饭在上野吃炸猪排，排队 20 分钟左右",
  "",
  "## 第二天 · 原宿和新宿",
  "",
  "1. 早上去明治神宫，从原宿站进",
  "2. 中午在表参道吃，下午逛一会儿",
  "3. 傍晚到都厅 45 楼看夜景，**免费**，不用预约",
  "",
  "> 如果下雨：把第二天和第四天对调，第四天基本都在室内。",
  "",
  "## 交通",
  "",
  "| 区间 | 怎么走 | 时间 | 费用 |",
  "| --- | --- | --- | ---: |",
  "| 成田 → 上野 | Skyliner | 41 分钟 | ¥2,580 |",
  "| 浅草 → 新宿 | 银座线转丸之内线 | 35 分钟 | ¥260 |",
  "| 新宿 → 镰仓 | 湘南新宿线，坐绿色车厢更舒服 | 1 小时 | ¥950 |",
  "",
  "西瓜卡在 iPhone 钱包里开一张就行，充值用 Apple Pay，~~不用去窗口买实体卡~~。",
  "",
  "### 出发前一天",
  "",
  "航班 `JL 020` 提前 48 小时就能网上值机，选靠窗的座位能看到富士山。",
  "",
  `${FENCE}text`,
  "订单号  TYO-2611-0419",
  "酒店    浅草，3 晚，含早",
  "退房    11:00 前",
  FENCE,
  "",
  "---",
  "",
  "有想改的直接跟我说，我再排。行前可以看看[日本国家旅游局的中文站](https://www.japan.travel/zh-cn/)。",
].join("\n");

const WANGJING = [
  "# 望京两居室看房笔记",
  "",
  "周六下午看了三套，**第二套**最合适，第三套离地铁太远。",
  "",
  "## 第二套 · 望京西园三区",
  "",
  "- 月租 7,800，押一付三，中介费一个月",
  "- 南北通透，主卧朝南，下午有太阳",
  "- 小区里有菜市场，到 14 号线阜通站步行 8 分钟",
  "",
  "要再问房东的：",
  "",
  "1. 热水器是哪年的",
  "2. 能不能把次卧的旧床搬走",
  "3. 物业费谁出",
  "",
  "> 中介说这周日之前定下来可以减 200。",
].join("\n");

const TODO_TEXT = [
  "搬家前要做的事",
  "",
  "周三之前\n联系搬家公司，要带纸箱的那种\n跟房东约退房检查的时间",
  "",
  "周五晚上\n冰箱提前一天断电除霜\n贵重的东西自己带，别放箱子里",
  "",
  "周六\n水电燃气抄表拍照\n钥匙交给房东，拿回押金收据",
].join("\n");

const SETTINGS_JSON =
  '{"voice":{"speed":1.1,"name":"Sofy","pitch":0},"theme":"auto","notifications":{"morning":"07:30","evening":"21:30","quiet":["23:00","07:00"]},"language":"zh-Hans","beta":false}';

const CONTRACT_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>租房合同条款对照</title></head>
<body>
<h1>租房合同条款对照</h1>
<p>两份合同（中介版、房东自拟版）差别最大的四条。<a href="#deposit">押金</a>那条最要紧，签之前一定问清楚。</p>
<table>
<thead><tr><th>条款</th><th>中介版</th><th>房东版</th></tr></thead>
<tbody>
<tr><td>押金</td><td>押一付三，退租 7 天内退</td><td><strong>押二付三</strong>，退租后 30 天内退</td></tr>
<tr><td>维修</td><td>非人为损坏房东负责</td><td>500 元以下租客自理</td></tr>
<tr><td>转租</td><td>经房东书面同意可以</td><td>不可以</td></tr>
<tr><td>提前退租</td><td>提前一个月说，扣一个月押金</td><td>押金全扣</td></tr>
</tbody>
</table>
<h2 id="deposit">押金</h2>
<p>房东版写的是「退租后 30 天内」，没写从哪天算。可以要求改成「交还钥匙、检查完房屋之日起 7 日内」。</p>
<blockquote>住房租赁一般都约定押金退还的期限，写清楚起算日最省事。</blockquote>
<p>参考：<a href="https://www.gov.cn/">中国政府网</a> · <a href="javascript:alert(1)">这个链接会被拿掉</a></p>
<img src="https://example.com/pixel.png" alt="">
<script>document.body.innerHTML = "脚本跑起来了，不应该";</script>
</body></html>`;

function spendingCSV(): string {
  const items: [string, string, number, string][] = [
    ["餐饮", "楼下拉面", 45, "微信"],
    ["交通", "地铁", 6, "交通卡"],
    ["日用", "洗衣液、纸巾", 89.5, "支付宝"],
    ["餐饮", "和同事吃火锅", 168, "微信"],
    ["娱乐", "电影《长安三万里》重映", 52, "微信"],
    ["交通", "打车回家（下雨）", 37.8, "支付宝"],
    ["餐饮", "咖啡", 28, "微信"],
    ["学习", "《置身事内》", 49.9, "支付宝"],
  ];
  const lines = ["日期,类别,项目,金额,支付方式,备注"];
  for (let day = 1; day <= 27; day += 1) {
    const [kind, what, amount, pay] = items[(day * 3) % items.length] ?? items[0]!;
    const note = day % 9 === 0 ? '"AA 制，回头记得收钱，转给小周、阿杰"' : "";
    lines.push(`2026-10-${String(day).padStart(2, "0")},${kind},${what},${amount.toFixed(2)},${pay},${note}`);
  }
  lines.push("2026-10-28,居住,十一月房租,7800.00,银行卡,押一付三的第二期");
  return lines.join("\n");
}

/** 一页的 PDF：字是 Helvetica，偏移量算准了，严一点的阅读器也认。 */
function onePagePDF(): Uint8Array<ArrayBuffer> {
  const text = "BT /F1 26 Tf 72 740 Td (Q3 2026 Operating Review) Tj 0 -40 Td /F1 13 Tf (Revenue grew 18% year over year; the full report has 24 pages.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

/** 阳台上看出去的晚霞：现画一张。 */
function sunsetPNG(): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 900;
  const context = canvas.getContext("2d");
  if (!context) return Promise.resolve(new Blob([], { type: "image/png" }));
  const sky = context.createLinearGradient(0, 0, 0, 900);
  sky.addColorStop(0, "#2B3A67");
  sky.addColorStop(0.5, "#C97B84");
  sky.addColorStop(0.78, "#F2A65A");
  sky.addColorStop(1, "#F7D08A");
  context.fillStyle = sky;
  context.fillRect(0, 0, 1200, 900);
  context.fillStyle = "#FFE7B3";
  context.beginPath();
  context.arc(820, 640, 70, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#1F2033";
  const towers = [80, 140, 110, 220, 160, 300, 130, 190, 250, 120, 170, 90];
  towers.forEach((height, index) => context.fillRect(index * 100, 900 - height - 120, 92, height + 120));
  context.fillStyle = "#14141F";
  context.fillRect(0, 860, 1200, 40);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? new Blob([], { type: "image/png" })), "image/png"));
}

async function fixtureBlob(id: string): Promise<Blob | null> {
  const text = (body: string, type: string) => new Blob([body], { type });
  switch (id) {
    case "doc-1":
      return text(TOKYO, "text/markdown");
    case "md-1":
      return text(WANGJING, "text/markdown");
    case "txt-1":
      return text(TODO_TEXT, "text/plain");
    case "json-1":
      return text(SETTINGS_JSON, "application/json");
    case "csv-1":
      return text(spendingCSV(), "text/csv");
    case "html-1":
      return text(CONTRACT_HTML, "text/html");
    case "pdf-1":
      return new Blob([onePagePDF()], { type: "application/octet-stream" });
    case "png-1":
      return sunsetPNG();
    case "rtf-1":
      return text("{\\rtf1\\ansi 王姐您好：\\par 卫生间的水龙头一直滴水。\\par}", "application/rtf");
    case "docx-1":
    case "xlsx-1":
    case "pptx-1":
    case "epub-1":
      return new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00])], { type: "application/octet-stream" });
    case "m4a-1":
      return new Blob([new Uint8Array(64)], { type: "audio/mp4" });
    default:
      return null;
  }
}

/** 卡片运行时：本机后端开着就用本机的，不然用线上的。 */
async function runtimeResponse(): Promise<Response> {
  for (const base of ["http://127.0.0.1:8795", "https://api.example.com"]) {
    try {
      const response = await fetch(`${base}/cards/runtime`, { cache: "no-cache" });
      if (response.ok) return response;
    } catch {
      // 这一台没开，或者不让本页的地址取：换下一台。
    }
  }
  return Response.json({ error: "runtime" }, { status: 502 });
}

const labFetch: typeof fetch = async (input) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  if (url.pathname === "/cards/runtime") return runtimeResponse();
  const file = /^\/files\/(.+)$/.exec(url.pathname)?.[1];
  if (file) {
    // 像真的从网上取：慢一点，阅读器的转圈能看见。
    await new Promise((resolve) => setTimeout(resolve, 350));
    const blob = await fixtureBlob(decodeURIComponent(file));
    return blob ? new Response(blob, { headers: { "content-type": blob.type } }) : Response.json({ error: "not found" }, { status: 404 });
  }
  return Response.json({ error: "not in lab" }, { status: 404 });
};

export const api = new SofyApi("https://api.example.com", () => "lab", labFetch);

// MARK: Sofy 排的卡

export const PAGES: { id: string; note: string; page: PageBody }[] = [
  {
    id: "page-making",
    note: "还在排：白卡里的骨架，一道浅光从左往右扫过去",
    page: { type: "page", ask: "明早去虹桥坐高铁，几点出门", status: "making", kind: "move" },
  },
  {
    id: "page-poster",
    note: "到点海报（poster），卡角贴一架飞机；底下两个按钮当作他说的话",
    page: {
      type: "page",
      ask: "明早几点出门去机场",
      status: "ready",
      kind: "move",
      spec: {
        t: "poster",
        kind: "move",
        object: "plane",
        acts: ["定好了", "晚点"],
        slots: { label: "明早", time: "6:40", what: "出门去浦东机场", say: "机场大巴 7:10 从静安寺发车，提前二十分钟到站刚好。", mark: "去" },
      },
    },
  },
  {
    id: "page-habit",
    note: "打卡（habit）：这周做了几天",
    page: {
      type: "page",
      ask: "今晚读书",
      status: "ready",
      kind: "study",
      spec: {
        t: "habit",
        kind: "study",
        acts: ["开始读", "晚 30 分钟"],
        slots: { kick: "今晚读书", time: "21:30", sub: "已经连续 4 天", mark: "读", title: "读完《置身事内》第 4 章", meta: "约 25 分钟 · 从第 96 页开始", week: [1, 1, 1, 1, 0, 0, 0], today: 4 },
      },
    },
  },
  {
    id: "page-news",
    note: "一条消息（news）：出处点了在新标签页打开原文；右键或长按卡片出「好看 / 不要这样」",
    page: {
      type: "page",
      ask: "N3 听力有什么变化",
      status: "ready",
      kind: "study",
      spec: {
        t: "news",
        kind: "study",
        object: "headphones",
        slots: {
          source: "日本国际交流基金",
          url: "https://www.jlpt.jp/",
          when: "10月20日",
          head: "N3 听力改成先看图再听",
          points: ["12 月这次考试就开始", "题量不变，每题只放一遍"],
          why: "每天的跟读照旧，周末做真题时改成先看图、只听一遍。",
        },
      },
    },
  },
];
