// 拿后端真的排版排一遍写成 today-cards.json。
// App 的 TodayCardsTests 一张一条断言：该用哪种样子，不能出现裸数当主角、下半截空、竖排、省略号；一屏颜色混排、图留着、没按钮的有物件。
// 截图（-demoComposed）也用这份。排版改了重跑：
//
//   node packages/protocol/samples/compose/today-cards.mjs
//
// 图用演示里能取到的维基图（后端 /media/ 代理）；电路图那张是一张示意图（diagram），要完整显示。
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { arrange } from "../../../../apps/api/src/domains/shelf/cards/arrange.ts";
import { balanceEnvelopes, cardEnvelope } from "../../../../apps/api/src/domains/shelf/cards/envelope.ts";

const asset = (key, name, src, ratio = 1.5) => ({ key, name, kind: "photo", src, ratio });
const PAGE = "media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn";
const CIRCUIT = "media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzMvM2QvNTU1X0FzdGFibGVfRGlhZ3JhbS5zdmcvOTYwcHgtNTU1X0FzdGFibGVfRGlhZ3JhbS5zdmcucG5n";
const PRODUCT = "media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw";

// expect：样子编号（或 plain 兜底版、photo 照片铺满）；ground：底色或照片；object：没按钮时角上要有物件。
const cases = [
  ["memory-tools", { job: "know", kind: "study", headline: "一份记忆喂 8 个工具", number: { value: "8" }, date: { day: "11月7日" }, object: "folder" },
    { hubOnly: true }, { expect: "plain", object: true }],
  ["topics", { job: "decide", kind: "study", headline: "五个片段，砍到两个", note: "先录最有话说的两个", items: { ordered: false, list: [{ label: "AI 记忆怎么做" }, { label: "生图模型新版本" }] }, object: "pencil" },
    {}, { expect: "2.2.1" }],
  ["record-ten", { job: "do", kind: "study", headline: "录第一期读书会", time: "10:00", action: "提前十分钟试麦", object: "clock" },
    { eventHour: 23 }, { expect: "time", ground: "cadmium" }],
  ["sleep", { job: "keep", kind: "rest", headline: "越测越睡不好", object: "moon" },
    { hubOnly: true }, { expect: "2.1.1", object: true }],
  ["four-steps", { job: "do", kind: "study", headline: "第一期今晚录完：4 步照走", items: { ordered: true, list: [{ label: "过一遍提纲" }, { label: "录开场" }, { label: "录正片" }, { label: "导出发群" }] }, object: "headphones" },
    {}, { expect: "2.3.1", object: true }],
  ["sensetime", { job: "know", kind: "study", headline: "商汤新模型把跨会话记忆做进底层", note: "办公对话的记忆能带到下一次" },
    { hubOnly: true, images: [asset("page|商汤", "商汤新模型", PAGE, 1.78)] }, { expect: "photo" }],
  ["circuit", { job: "keep", kind: "study", headline: "电路图", note: "三极管放大那一级" },
    { images: [asset("diagram|电路图", "电路图", CIRCUIT, 1.1)] }, { expect: "photo", whole: true }],
  ["gpt-image", { job: "know", kind: "study", headline: "GPT-Image-2.6 上线", number: { value: "2.6" }, facts: [{ label: "出图", v: "更快" }], object: "camera" },
    { hubOnly: true, images: [asset("product|GPT-Image", "GPT-Image", PRODUCT, 1.5)] }, { expect: "photo" }],
  // 没取到图时排成「前后」两句话：名字长、值是句子，原来名字被挤成一列竖字、值截成省略号。
  ["sensetime-words", { job: "know", kind: "study", headline: "商汤新模型把跨会话记忆做进底层", change: { what: "办公对话的记忆", was: "关掉对话框，交代过的业务", now: "下次打开还记得" } },
    { hubOnly: true }, { expect: "any" }],
  ["gpt-image-words", { job: "know", kind: "study", headline: "GPT-Image-2.6 上线", change: { what: "出图", was: "每秒数 1 张时代", now: "缩短 50%" } },
    { hubOnly: true }, { expect: "any" }],
];

// 和线上 composeCard 一样：积木照排（老 App 用），再并上样子信封（先定样子再找素材，envelope.ts），一屏红只留一张。
const envelopes = balanceEnvelopes(cases.map(([, info, extra]) => {
  const found = (extra.images ?? []).map((image) => ({ name: image.name, type: image.key.split("|")[0], kind: image.kind, src: image.src }));
  return cardEnvelope(info, { title: info.headline, object: info.object ? { name: info.object } : undefined }, found, extra.eventHour !== undefined);
}));
const frames = cases.map(([name, info, extra, expect], index) => {
  const images = extra.images ?? [];
  const layout = { ...arrange(info, { images, timed: extra.eventHour !== undefined }), ...(envelopes[index] ?? {}) };
  return {
    name,
    title: info.headline,
    ...(extra.hubOnly ? { hubOnly: true } : {}),
    ...(extra.eventHour !== undefined ? { eventHour: extra.eventHour } : {}),
    compose: images.length ? { ...layout, assets: images } : layout,
    expect,
  };
});
writeFileSync(fileURLToPath(new URL("./today-cards.json", import.meta.url)), `${JSON.stringify(frames, null, 2)}\n`);
console.log(frames.map((frame) => `${frame.name}: ${frame.compose.paper} ${frame.compose.blocks.map((block) => block.type).join(",")} ${(frame.compose.stickers ?? []).map((s) => s.type).join(",")}`).join("\n"));
