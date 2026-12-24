import type { Block, CardBody, FeedBody, FeedItem, HostView } from "@sofy/protocol";

/**
 * 模拟后端（mock-server.ts）摆出来的对话：每一种条目都出现一次，截图自查时一屏能看到各种样子。
 * 内容照真实用法写（备考、跑步、读书），不写「示例文字」这种占位。
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const MOCK_PROFILE = { name: "林一", sofyName: "Sofy" } as const;

/** 样张里那张照片、那两个文件：mock-server 按这些 id 出图、出文件。 */
export const SAMPLE_PHOTO = { id: "photo-cards", width: 1200, height: 900 } as const;
export const SAMPLE_PDF = { id: "file-ielts-pdf", name: "雅思口语真题 2025.pdf", kind: "pdf", size: 2_416_000, pages: 36 } as const;
export const SAMPLE_NOTES = { id: "file-notes-md", name: "口语笔记.md", kind: "markdown", size: 3_200 } as const;

const host: HostView = {
  id: "shen",
  name: "沈判官",
  identity: "大理寺评事",
  costume: "绯色官袍，腰间挂着一串铜钥匙",
  color: "#b3402e",
  outfit: { hat: "futou", prop: "lantern" },
};

/** 他说一句、Sofy 回一句，更早的对话按这几组轮着排。 */
const EXCHANGES: [string, string][] = [
  ["今天跑了 5 公里", "比上周快了 40 秒，==配速稳在 6 分以内== 了。下周可以试试 6 公里，前两公里压着跑。"],
  ["《思考，快与慢》读到第三章了", "第三章讲的是 **锚定效应**。读完想想你最近哪次买东西，是被第一个看到的价格带着走的。"],
  ["单词背到 3000 了", "照这个速度月底能到 3500。这周新词少背一点，把错过两次以上的那些再过一遍。"],
  ["晚上又睡不着", "今天最后一杯咖啡是几点？下午三点以后那杯，到晚上还剩一半的劲。"],
  ["周末想去爬山", "周六白天晴，下午三点以后有阵雨。早点出发，一点前下山。"],
  ["口语 Part 1 练完了", "Part 1 你答得很顺，就是每题都太短。多补一句为什么，分数会好看很多。"],
  ["今天没练，太累了", "那就不练。睡前花两分钟把明天的题卡看一眼就行，明早起来脑子里已经有东西了。"],
  ["想换个背单词的软件", "先别换。你现在的问题不是软件，是每天晚上十点以后才开始背，那时候记性最差。"],
];

function sofy(text: string): FeedBody {
  return { type: "sofy", blocks: blocksOf(text) };
}

function user(text: string): FeedBody {
  return { type: "user", text };
}

/** Sofy 一段回复的原文切成块：## 开头是小标题，整段都是「1. 」开头的是编号列表，别的是段落（「- 」开头的行段落里自己认）。 */
export function blocksOf(text: string): Block[] {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((chunk): Block => {
      if (chunk.startsWith("## ")) return { type: "heading", text: chunk.slice(3).trim() };
      const lines = chunk.split("\n");
      if (lines.every((line) => /^\d+\.\s/.test(line))) return { type: "numbered", items: lines.map((line) => line.replace(/^\d+\.\s+/, "")) };
      return { type: "paragraph", text: chunk };
    });
}

/** 周六（下一个），上午 8:30，上海时间。 */
function examDay(now: number): { start: string; end: string; date: string } {
  const shanghai = new Date(now + 8 * 60 * MINUTE);
  const daysAhead = (6 - shanghai.getUTCDay() + 7) % 7 || 7;
  const date = new Date(Date.UTC(shanghai.getUTCFullYear(), shanghai.getUTCMonth(), shanghai.getUTCDate() + daysAhead));
  const day = date.toISOString().slice(0, 10);
  return { start: `${day}T00:30:00.000Z`, end: `${day}T04:30:00.000Z`, date: day };
}

function examCard(now: number): CardBody {
  const exam = examDay(now);
  return {
    type: "card",
    key: "ielts-exam",
    title: "雅思考试",
    detail: "周六上午 8:30，北京语言大学考点",
    sticker: { kind: "calendar", date: exam.date },
    blocks: [
      {
        type: "facts",
        rows: [
          { label: "带上", value: "护照原件、两支 2B 铅笔" },
          { label: "签到", value: "8:00 以前" },
          { label: "口语", value: "下午，具体时间看短信" },
        ],
      },
    ],
    actions: [
      { id: "add", title: "加到日历", style: "primary", do: "calendar" },
      { id: "remind", title: "前一晚提醒我", style: "secondary", do: "reply", value: "考试前一天晚上九点提醒我检查证件" },
    ],
    shelf: "now",
    at: exam.start,
    event: { title: "雅思考试", start: exam.start, end: exam.end, allDay: false, timezone: "Asia/Shanghai", location: "北京语言大学", added: false },
  };
}

const PLAN_REPLY = `## 这周就练三件事

离周六还有 4 天，别再铺新题了，把 ==Part 2 的两分钟== 讲顺比什么都值。

- 每天早上抽一张题卡，准备 1 分钟、说 2 分钟
- 录下来听一遍，只挑一个毛病改
- 晚上把当天的题用自己的话复述给我

1. 周三：人物类
2. 周四：地点类
3. 周五：经历类，再做一遍全真模考

**最容易丢分的是说到一分半就没话了。** 准备时先写三个关键词，卡住了就顺着下一个往下讲。评分标准在 [ielts.org](https://ielts.org)，\`Fluency\` 占四分之一。`;

/**
 * 整段对话，按时间排好：更早的几天（翻上去才看到）加上今天早上这一段。seq 从 1 起。
 */
export function sampleFeed(now: number): FeedItem[] {
  const bodies: { at: number; body: FeedBody }[] = [];
  const older = now - 6 * DAY;
  let at = older;
  const push = (body: FeedBody, gap = 2 * MINUTE) => {
    at += gap;
    bodies.push({ at, body });
  };

  // 更早的几天：一问一答轮着排，中间夹着第一版的日程、计划、整理和一次故事。
  push({ type: "timestamp", text: "上周四" });
  for (let round = 0; round < 44; round++) {
    const [said, answer] = EXCHANGES[round % EXCHANGES.length]!;
    push(user(said), round % 4 === 0 ? 9 * 60 * MINUTE : 3 * MINUTE);
    push(sofy(answer), MINUTE);
    if (round === 12) {
      push({ type: "plan", title: "5 公里进阶", goal: "两周后跑进 28 分钟", steps: [{ text: "轻松跑 4 公里", when: "周二" }, { text: "间歇 400 米 × 6", when: "周四" }, { text: "长距离 7 公里", when: "周日" }] });
    }
    if (round === 20) {
      push({ type: "notes", title: "第三章划线", summary: "锚定效应", points: [{ label: "现象", text: "先看到的数字会拉着后面的判断走" }, { label: "例子", text: "标价 999 的旁边放一件 2999 的" }, { label: "对策", text: "先自己估一个数再看价签" }] });
    }
    if (round === 28) {
      push({ type: "event", title: "口语模考", start: new Date(at + 2 * DAY).toISOString(), end: new Date(at + 2 * DAY + 60 * MINUTE).toISOString(), allDay: false, timezone: "Asia/Shanghai", when: "周五 下午 3:00", location: "新东方三楼", added: true });
    }
    if (round === 36) {
      push({ type: "journey", worldId: "changan-night", worldTitle: "长安夜市", host, episodeIndex: 1, summary: "你帮沈判官在夜市里找回了丢的玉佩，顺手揪出了冒充货郎的那个人。", ended: true, minutes: 14 });
    }
  }

  // 今天早上这一段：每种条目都有。
  at = now - 52 * MINUTE;
  push(user("帮我看看这周口语怎么安排，周六就考了"), 0);
  push({ type: "note", symbol: "magnifyingglass", text: "查了雅思口语的评分标准" }, 20_000);
  push({ type: "note", symbol: "doc.text", text: "看了 ielts.org 上 Part 2 的说明" }, 20_000);
  push(sofy(PLAN_REPLY), 40_000);
  push(examCard(now), 10_000);
  push(
    {
      type: "page",
      ask: "今晚练口语",
      status: "ready",
      kind: "study",
      spec: {
        t: "habit",
        kind: "study",
        acts: ["开始练", "晚 30 分钟"],
        slots: { kick: "今晚练口语", time: "21:00", sub: "已经连续 4 天", mark: "练", title: "Part 2 经历类 3 道", meta: "约 20 分钟，录下来听一遍", week: [1, 1, 1, 1, 0, 0, 0], today: 4 },
      },
    },
    10_000,
  );
  push({ type: "user", text: "这是去年的真题，你看看哪些还会考", files: [SAMPLE_PDF] }, 3 * MINUTE);
  push(sofy("翻完了。36 页按人物、地点、物品、经历四类排的，今年换掉的大概三成，经历类变化最小，先练那一类最划算。常考的几道我整理成了一份笔记。"), MINUTE);
  push({ type: "document", file: SAMPLE_NOTES, summary: "经历类 12 道常考题，每道配了三个关键词" }, 10_000);
  push({ type: "user", text: "昨晚写的题卡", images: [SAMPLE_PHOTO] }, 4 * MINUTE);
  push({ type: "sofy", blocks: blocksOf("字很清楚。第三张卡讲 ==过去的经历==，时态全写成了现在时，说的时候记得换成过去式。"), userReaction: "❤️" });
  push({ type: "user", text: "今天背了四十个词，有点累", voiceSeconds: 6 }, 3 * MINUTE);
  push({ type: "invite", inviteId: "invite-changan", title: "长安夜市里的一桩小案子", reason: "背了一早上单词，换换脑子。沈判官那边又丢东西了，十分钟就能破。", host, purpose: "fun", accepted: false }, MINUTE);
  push(user("考完再去"), 2 * MINUTE);
  push(sofy("好，周六考完我再叫你。"));
  push({ type: "note", symbol: "bell", text: "提醒好了：周六下午 5 点，去长安夜市" }, 20_000);
  push(user("帮我给王老师写封邮件，想周四再约一次模考"), 5 * MINUTE);
  push({ type: "draft", title: "给王老师的邮件", to: "王老师", subject: "周四想再约一次口语模考", text: "王老师好，\n\n周六就要考了，想周四下午再约一次口语模考，重点练 Part 2 的经历类题目。您哪个时间方便？\n\n谢谢！\n林一" });
  push({ type: "nudge", from: "user" }, 4 * MINUTE);
  push(sofy("在呢。要不要现在就来一题？"), 30_000);
  push({ type: "choices", choices: [{ id: "practice-now", title: "现在就练一题", emphasis: "primary" }, { id: "practice-later", title: "晚上再说", emphasis: "secondary" }] }, 2_000);

  return bodies.map((entry, index) => ({ id: `mock-${index + 1}`, seq: index + 1, at: new Date(entry.at).toISOString(), body: entry.body }));
}

/** 他说了一句，Sofy 怎么回：先查一下（有的话），再一段字，有时候跟一张卡。 */
export interface MockReply {
  steps: { symbol: string; text: string }[];
  text: string;
  card?: CardBody;
}

const PRACTICE_REPLY = `好，来一题。

**题卡**：Describe a place you visited that left a strong impression on you.

准备一分钟，先写三个词：

1. 在哪、什么时候去的
2. 印象最深的一个画面
3. 为什么到现在还记得

准备好了就直接说，我听着。说完我只挑一个最值得改的地方。`;

const LONG_REPLY = Array.from({ length: 8 }, (_, index) => `## 第 ${index + 1} 段\n\n这一段用来看长回复：滚动、跳到最新、流式出字时有没有跳动。==第 ${index + 1} 处高亮==，还有 **加粗** 和 \`代码\`。`).join("\n\n");

export function replyTo(text: string): MockReply {
  if (text.includes("/long")) return { steps: [], text: LONG_REPLY };
  if (text.includes("卡")) {
    return {
      steps: [{ symbol: "magnifyingglass", text: "查了这周的天气" }],
      text: "周六白天多云，考场离你家四十分钟地铁。早上 7 点出门就够。",
      card: {
        type: "card",
        key: "exam-morning",
        title: "考试那天早上",
        sticker: { kind: "clock", time: "07:00" },
        blocks: [{ type: "times", rows: [{ time: "6:30", title: "起床", detail: "早饭吃饱，别喝太多水" }, { time: "7:00", title: "出门", detail: "4 号线，西直门换 13 号线" }, { time: "7:50", title: "到考场" }] }],
        shelf: "now",
      },
    };
  }
  if (/练|题|口语/.test(text)) return { steps: [{ symbol: "doc.text", text: "翻了你这周练过的题" }], text: PRACTICE_REPLY };
  return { steps: [], text: "收到。这件事我记下了，等你下次提起的时候接着说。" };
}

/** 照片：一张暖色的纸，上面几行字的样子。 */
export function photoSVG(width: number, height: number): string {
  const lines = Array.from({ length: 7 }, (_, index) => {
    const y = height * 0.28 + index * height * 0.075;
    const length = width * (0.42 + ((index * 37) % 23) / 100);
    return `<rect x="${width * 0.2}" y="${y}" width="${length}" height="${height * 0.018}" rx="${height * 0.009}" fill="#3b3226" opacity="0.55"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a6a4a"/><stop offset="1" stop-color="#4a3626"/></linearGradient></defs>
<rect width="${width}" height="${height}" fill="url(#g)"/>
<rect x="${width * 0.14}" y="${height * 0.14}" width="${width * 0.72}" height="${height * 0.72}" rx="${width * 0.02}" fill="#f6efe2" transform="rotate(-3 ${width / 2} ${height / 2})"/>
<g transform="rotate(-3 ${width / 2} ${height / 2})">${lines}</g>
</svg>`;
}

export const NOTES_MARKDOWN = `# 口语笔记：经历类

## 常考的题

1. Describe a time you helped someone
2. Describe a trip you would like to take again
3. Describe a time you were late for something important

## Part 2 的套路

- 先说是什么、在哪、什么时候
- 中间讲一个具体的画面
- 最后说为什么记得

## 常用的转折

| 想说 | 可以用 |
| --- | --- |
| 其实 | Actually, to be honest |
| 后来 | Later on, as it turned out |
| 总之 | All in all |
`;

/** 一页 PDF，只有一行标题。 */
export const SAMPLE_PDF_BYTES = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 56>>stream
BT /F1 24 Tf 72 760 Td (IELTS Speaking 2025) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF
`;
