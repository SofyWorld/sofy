import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Card } from "../shelf.ts";
import { parseFace } from "./info.ts";
import { composeCard } from "./compose.ts";
import { balanceEnvelopes, fallbackEnvelope, FORMS, unitAfter, type CardEnvelope } from "./envelope.ts";
import { FORM_BACKGROUNDS } from "./form-backgrounds.ts";
import type { TrackedMetricView } from "@sofy/protocol";
import { ruleLayout, type LongFacts } from "./compose-long.ts";
import { guessObject, objectFor } from "./layout.ts";
import { longEnvelope } from "./long-envelope.ts";

type Field = { key: string; type: string; required?: boolean; max?: number; min?: number; values?: string[]; item?: unknown };
type Form = { id: string; title: { allowed: string[] }; fields: Field[]; corner: { allowed: string[]; sticker: boolean }; style: { background: string[]; default: { background: string } }; label?: { max?: number } };
const forms = new Map((JSON.parse(readFileSync(`${import.meta.dirname}/../../../../../../packages/client/src/things/form-specs.json`, "utf8")) as Form[]).map((form) => [form.id, form]));

/** 信封照 forms.json 核一遍：样子存在、底色和标题样式在允许的里面、必填字段都在、字数不超、角落允许。 */
function assertValid(envelope: CardEnvelope) {
  const form = forms.get(envelope.form);
  assert.ok(form, `forms.json 里没有 ${envelope.form}`);
  assert.ok(form.style.background.includes(envelope.background), `${envelope.form} 不收 ${envelope.background} 底`);
  assert.ok(form.title.allowed.includes(envelope.title.style), `${envelope.form} 不收 ${envelope.title.style} 标题`);
  assert.ok(form.corner.allowed.includes(envelope.corner.type), `${envelope.form} 角落不收 ${envelope.corner.type}`);
  assert.ok(envelope.title.text.trim(), `${envelope.form} 没有左上角大标题`);
  if (envelope.label) assert.ok([...envelope.label].length <= (form.label?.max ?? 13));
  for (const field of form.fields) {
    const value = envelope.data[field.key];
    if (field.required) assert.ok(value !== undefined, `${envelope.form} 缺 ${field.key}`);
    if (value === undefined) continue;
    if (field.max && typeof value === "string") assert.ok([...value].length <= field.max, `${envelope.form}.${field.key} 超过 ${field.max} 字`);
    if (field.type === "list") {
      assert.ok(Array.isArray(value));
      if (field.min) assert.ok(value.length >= field.min);
      if (field.max) assert.ok(value.length <= field.max);
    }
    if (field.values) assert.ok(field.values.includes(value as string));
  }
}

test("FORMS 里每种样子的底色都是 forms.json 收的，默认底、能不能贴物件和它一样", () => {
  for (const [id, rule] of Object.entries(FORMS)) {
    const form = forms.get(id)!;
    for (const background of rule.backgrounds) assert.ok(form.style.background.includes(background), `${id} 不收 ${background} 底`);
    assert.equal(rule.defaultBackground, form.style.default.background, id);
    assert.equal(rule.sticker, form.corner.sticker, id);
  }
});

const base = { title: "明早降温", detail: "出门加件外套" } as Pick<Card, "title" | "detail" | "object">;
const info = (fields: Record<string, unknown>) => ({ job: "know" as const, kind: "life", headline: base.title, ...fields });

test("兜底：按内容挑字样子，四色按用途，没有合适的样子就不出信封", () => {
  // 纯文字的步骤并进了带图的 3.3.2：没有每一步的图就不出信封，交给积木画。
  assert.equal(fallbackEnvelope(info({ job: "do", headline: "退税三步", items: { ordered: true, list: [{ label: "填表" }, { label: "盖章" }, { label: "机场取钱" }] } }), base, true), undefined);
  const number = fallbackEnvelope(info({ job: "track", headline: "比上周多九百", number: { value: "8200", label: "今天走了" } }), base, false)!;
  assert.equal(number.form, "2.1.2");
  assert.equal(number.background, "white");
  assertValid(number);
  // 光一个数、没说是什么的不当主角。
  assert.equal(fallbackEnvelope(info({ headline: "一句很长很长很长的结论放不进大字", number: { value: "8" } }), base, false), undefined);
  const red = fallbackEnvelope(info({ job: "do" }), { ...base, object: { name: "umbrella" } } as typeof base, true)!;
  assert.equal(red.form, "2.1.1");
  assert.equal(red.background, "red");
  assertValid(red);
  // 两方有自己的积木。
  assert.equal(fallbackEnvelope(info({ sides: { a: { name: "RED" }, b: { name: "SKY" } } }), base, false), undefined);
});

test("form-backgrounds.ts 和 forms.json 的底一样", () => {
  for (const [id, form] of forms) if (/^\d/.test(id)) assert.deepEqual([...(FORM_BACKGROUNDS[id] ?? [])], form.style.background, id);
});

test("整屏配色：红只留一张，同色不挨着，卡够多时黑白蓝都有", () => {
  const out = balanceEnvelopes([{ form: "2.1.1", background: "red" }, { form: "2.1.2", background: "red" }, undefined]);
  assert.equal(out[0]!.background, "red");
  assert.notEqual(out[1]!.background, "red");
  const page = balanceEnvelopes(Array.from({ length: 8 }, () => ({ form: "2.2.1", background: "blue" })));
  for (let index = 1; index < page.length; index += 1) assert.notEqual(page[index]!.background, page[index - 1]!.background, `第 ${index} 张和前一张同色`);
  const used = new Set(page.map((layout) => layout.background));
  for (const colour of ["white", "black", "blue"]) assert.ok(used.has(colour), `缺 ${colour}`);
  for (const layout of page) assert.ok(FORM_BACKGROUNDS["2.2.1"]!.includes(layout.background as never));
  // 两列排：前两张是同一列的上一张，也不能同色。
  const columns = balanceEnvelopes([{ form: "2.2.1", background: "blue" }, { form: "2.2.1", background: "white" }, { form: "2.2.1", background: "blue" }, { form: "2.2.1", background: "black" }]);
  for (let index = 2; index < columns.length; index += 1) assert.notEqual(columns[index]!.background, columns[index - 2]!.background, `第 ${index} 张和同一列上一张同色`);
  for (let index = 1; index < columns.length; index += 1) assert.notEqual(columns[index]!.background, columns[index - 1]!.background, `第 ${index} 张和旁边同色`);
  // 照片底不动。
  assert.equal(balanceEnvelopes([{ form: "3.1.1", background: "photo" }, { form: "3.1.1", background: "photo" }])[1]!.background, "photo");
});

test("写卡排卡面时：套好的模板照它画，没套好按字出兜底样子；积木照样排（老版本 App 用）", () => {
  const face = parseFace({ job: "know", kind: "life", face: { context: "今晚" }, finds: [{ find: "place", q: "外滩 上海", name: "外滩" }] })!;
  const card = { type: "card", key: "bund", title: "外滩今晚有灯光秀", face: { ...face, assets: [{ key: "place|外滩", name: "外滩", type: "place", kind: "photo", src: "media/b", ratio: 1.5, found: true }] } } as unknown as Card;
  const waiting = composeCard(card, "Asia/Shanghai")!;
  assert.equal(waiting.form, "2.1.1", "取到的图不再在这里挑样子，等模板");
  assert.ok(waiting.blocks.length > 0);
  assertValid(waiting as unknown as CardEnvelope);
  const template = { form: "3.1.1", background: "photo", title: { style: "big", text: "外滩今晚有灯光秀" }, corner: { type: "none" }, data: { image: "media/s-bund" }, fetchedAt: "", validUntil: "", rank: 0, media: [] };
  const templated = composeCard({ ...card, face: { ...card.face, template } } as Card, "Asia/Shanghai")!;
  assert.equal(templated.form, "3.1.1");
  assert.deepEqual(templated.data, { image: "media/s-bund" });
});

const days = (values: number[], last = "2026-11-03") => values.map((value, index) => ({ day: new Date(Date.parse(`${last}T12:00:00Z`) - (values.length - 1 - index) * 86_400_000).toISOString().slice(0, 10), value }));
const longFacts: LongFacts = { today: "2026-11-03", hour: 18.5, hours: [{ hour: 8, value: 900 }, { hour: 12, value: 400 }, { hour: 18, value: 1100 }], usualHours: [{ hour: 8, value: 800 }] };

test("长期的健康数据按数据形状出图表样子，字段照 forms.json", () => {
  const steps: TrackedMetricView = { id: "steps", title: "步数", unit: "steps", kind: "total", tone: "sport", latest: 2400, latestDay: "2026-11-03", usual: 6400, days: days([6100, 6500, 6300, 6800, 6200, 6400, 2400]), alert: null, status: "normal" };
  const spark = longEnvelope(steps, ruleLayout(steps, longFacts), longFacts)!;
  assert.equal(spark.form, "1.1.1");
  assert.equal((spark.data.series as number[]).at(-1), 2400);
  assertValid(spark);

  const sleep: TrackedMetricView = { id: "sleep", title: "睡眠", unit: "minutes", kind: "session", tone: "rest", latest: 378, latestDay: "2026-11-03", usual: 428, days: days([430, 445, 420, 410, 440, 428, 378]), alert: null, status: "normal", band: { low: 410, high: 440 } };
  const line = longEnvelope(sleep, ruleLayout(sleep, { today: "2026-11-03", hour: 9 }), { today: "2026-11-03", hour: 9 })!;
  assert.equal(line.form, "1.3.1");
  assert.equal(line.data.unit, "小时");
  assertValid(line);

  const reading: TrackedMetricView = { id: "c_read", title: "读书", unit: "custom", unitLabel: "页", kind: "activity", tone: "study", latest: 30, latestDay: "2026-11-03", usual: null, days: days([20, 0, 30, 25, 0, 30, 30]), alert: null, status: "normal", streak: 2 };
  const checkin = longEnvelope(reading, ruleLayout(reading, { today: "2026-11-03", hour: 21 }), { today: "2026-11-03", hour: 21 });
  if (checkin) {
    assert.equal(checkin.form, "1.7.3");
    assertValid(checkin);
  }

  const money: TrackedMetricView = { id: "c_spend", title: "花销", unit: "custom", unitLabel: "元", kind: "total", tone: "life", latest: 120, latestDay: "2026-11-03", usual: 90, days: days([80, 95, 120]), alert: null, status: "normal", parts: [{ label: "吃饭", value: 70 }, { label: "交通", value: 30 }, { label: "其他", value: 20 }] };
  const donut = longEnvelope(money, ruleLayout(money, { today: "2026-11-03", hour: 21 }), { today: "2026-11-03", hour: 21 })!;
  assert.equal(donut.form, "1.5.1");
  assert.equal((donut.data.segments as { share: number }[]).reduce((sum, part) => sum + part.share, 0), 100);
  assertValid(donut);
});

test("长期里存钱的进度按钱写（不写 12,000.0），打卡格按名字贴一件黏土物件", () => {
  const saving: TrackedMetricView = { id: "c_save", title: "存钱", unit: "custom", unitLabel: "元", kind: "total", tone: "life", latest: 12000, latestDay: "2026-11-03", usual: null, better: "up", days: days([300, 0, 500, 200, 0, 400, 500]), alert: null, status: "normal", target: { value: 30000, per: "once", by: "2026-12-31", current: 12000, share: 0.4 } } as TrackedMetricView;
  const progress = longEnvelope(saving, ruleLayout(saving, { today: "2026-11-03", hour: 21 }), { today: "2026-11-03", hour: 21 })!;
  assert.equal(progress.form, "1.1.3");
  {
    assert.equal(progress.data.format, "money");
    assert.equal(progress.data.current, 12000);
    assert.equal(progress.data.unit, undefined);
    assertValid(progress);
  }
  const reading: TrackedMetricView = { id: "c_read", title: "读书", unit: "custom", unitLabel: "页", kind: "activity", tone: "study", latest: 30, latestDay: "2026-11-03", usual: null, days: days([20, 30, 30, 25, 30, 30, 30]), alert: null, status: "normal", streak: 7 };
  const checkin = longEnvelope(reading, ruleLayout(reading, { today: "2026-11-03", hour: 21 }), { today: "2026-11-03", hour: 21 })!;
  assert.equal(checkin.form, "1.7.3");
  {
    assert.deepEqual(checkin.corner, { type: "sticker", object: "book" });
    assertValid(checkin);
  }
});

test("兜底的关卡：截半句会丢内容就不截，数条目的小数不当主角，长结论留前半句做大字", () => {
  // 混元：有一句原话和几条事实，不截成「混元 Hy4」四个字的大字卡。
  assert.equal(fallbackEnvelope(info({ headline: "混元 Hy4：记得你上周在做什么", quote: "长期个人助理与普通 AI 助手的分界线", facts: [{ v: "2026-11-04", label: "Hy4 正式版发布" }] }), base, false), undefined);
  // 「文中变化条数 8」：一位数不当主角。
  assert.notEqual(fallbackEnvelope(info({ headline: "模型和工具链一起升级", number: { value: "8", label: "文中变化条数" } }), base, false)?.form, "2.1.2");
  const words = fallbackEnvelope(info({ headline: "越测越睡不好：手表睡眠分期别太当真" }), base, false)!;
  assert.equal(words.form, "2.1.1");
  assert.equal(words.title.text, "越测越睡不好");
  assert.equal(words.label, "手表睡眠分期别太当真");
  assertValid(words);
});

test("长期里哪种图都画不了的数（才记一天、一个名目）：一个大数，眉上写明哪天、单位跟在数后面，不贴物件", () => {
  const spend: TrackedMetricView = { id: "c_spend", title: "记账", unit: "custom", unitLabel: "元", kind: "total", tone: "life", latest: 38.5, latestDay: "2026-11-03", usual: null, days: days([38.5]), alert: null, status: "normal" };
  const facts = { today: "2026-11-03", hour: 21 };
  const today = longEnvelope(spend, ruleLayout(spend, facts), facts)!;
  assert.equal(today.form, "2.1.2");
  assert.deepEqual(today.title, { style: "big", lead: "今天记账", text: "38.5", unit: "元" });
  assert.deepEqual(today.corner, { type: "none" });
  assertValid(today);
  const older = longEnvelope({ ...spend, latestDay: "2026-11-01", days: days([38.5], "2026-11-01") }, ruleLayout(spend, facts), facts)!;
  assert.equal(older.title.lead, "11月1日记账");
});

test("长期里一天一个总数、这周记了两天：两天并排，每根柱都是一天的总数（不把合计和单天放一起）", () => {
  const spend: TrackedMetricView = { id: "c_spend", title: "记账", unit: "custom", unitLabel: "元", kind: "total", tone: "life", latest: 38.5, latestDay: "2026-11-03", usual: null, days: days([51, 38.5]), alert: null, status: "normal" };
  const facts = { today: "2026-11-03", hour: 21 };
  const two = longEnvelope(spend, ruleLayout(spend, facts), facts)!;
  assert.equal(two.form, "1.2.1");
  assert.equal(two.title.text, "这两天\n记账");
  assert.deepEqual(two.data.items, [{ label: "昨天", value: 51 }, { label: "今天", value: 38.5 }]);
  assertValid(two);
});

test("今天还在累加、一天才刚开始（凌晨）：看过完的几天每天多少，大数是昨天的", () => {
  const energy: TrackedMetricView = { id: "activeEnergy", title: "活动消耗", unit: "kcal", kind: "total", tone: "sport", latest: 42, latestDay: "2026-11-03", usual: 420, days: days([400, 380, 450, 410, 390, 430, 405, 42]), alert: null, status: "normal" };
  const facts: LongFacts = { today: "2026-11-03", hour: 1.2, hours: [{ hour: 0, value: 30 }, { hour: 1, value: 12 }], usualHours: [{ hour: 0, value: 40 }, { hour: 1, value: 44 }] };
  const card = longEnvelope(energy, ruleLayout(energy, facts), facts)!;
  assert.equal(card.form, "1.3.1");
  assert.equal(card.title.lead, "昨天活动消耗");
  assert.equal(card.data.value, 405);
  assert.equal(card.data.seriesEnd, "2026-11-02");
  assertValid(card);
});

test("兜底的大数带上卡上写着的单位；写着钱数的卡配理财的物件，不按花在哪（吃饭）配", () => {
  assert.equal(unitAfter("38.5", "今天吃饭 16.9 元，买东西 38.5 元"), "元");
  assert.equal(unitAfter("38.5", "花了¥38.5"), "元");
  assert.equal(unitAfter("8200", "走了 8200 步"), "步");
  assert.equal(unitAfter("36", "买东西 38.5 元"), undefined, "36 不是 38.5");
  assert.equal(guessObject("今天的单子 吃饭 16.9 元、买东西 20.6 元"), "coins");
  assert.equal(guessObject("周五约饭"), "ramen");
});

test("套过模板没套成的卡：写卡时取来的图不交给 App 铺底，卡面每次一样", () => {
  const face = parseFace({ job: "know", kind: "rest", face: { context: "昨晚" }, finds: [{ find: "product", q: "Garmin watch", name: "Garmin" }] })!;
  const assets = [{ key: "product|Garmin", name: "Garmin", type: "product", kind: "photo", src: "media/g", ratio: 1.5, found: true }];
  const card = { type: "card", key: "sleep", title: "手表说的深睡", face: { ...face, assets } } as unknown as Card;
  assert.ok((composeCard(card, "Asia/Shanghai")!.assets as unknown[] | undefined)?.length, "还没套的照旧带着");
  const judged = composeCard({ ...card, face: { ...card.face, templateTrail: { tried: ["2.2.1:no_image"] } } } as Card, "Asia/Shanghai")!;
  assert.equal(judged.assets, undefined);
  assert.ok(!JSON.stringify(judged.blocks).includes("media/g"));
});

test("写着钱数的卡：写卡时配的不是理财那几件（一碗面）就按字重猜；没写钱数的照原来那件", () => {
  assert.equal(objectFor("ramen", "今天的单子 38.5 元"), "coins");
  assert.equal(objectFor("wallet", "今天的单子 38.5 元"), "wallet");
  assert.equal(objectFor("ramen", "周五约饭"), "ramen");
  assert.equal(objectFor("heart", "昨晚深睡 1 小时 20 分，比平常少"), "moon", "配的那件在字里没着落、字里讲的是睡");
  assert.equal(objectFor("heart", "体检前一晚早点睡"), "heart", "字里有体检，照留");
  assert.equal(objectFor("cat", "昨晚深睡 1 小时 20 分"), "cat", "认不出词的物件照留");
});
