// 卡面积木的样本：拿后端真的排版（apps/api/src/domains/shelf/cards/arrange.ts）把每类信息排一遍，
// 写成 arranged.json，App 的映射测试（SofyCore CardComposeTests）一类一条地喂。排版改了重跑：
//
//   node packages/protocol/samples/compose/arrange.mjs
//
// 图用演示里能取到的几张（后端 /media/ 代理的维基图）。和 samples/server 里录的真帧（shelf-2、sync-2 的 faceoff、image、object）一起用；这里不连后端、不调模型。
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { arrange } from "../../../../apps/api/src/domains/shelf/cards/arrange.ts";

const asset = (key, name, src) => ({ key, name, kind: key.split("|")[0], src, ratio: 1.5 });
const cases = [
  ["score", { job: "know", kind: "life", headline: "申花赢了", sides: { a: { name: "申花", value: "2" }, b: { name: "泰山", value: "1" }, result: true, status: "全场" } }],
  ["faceoff", { job: "do", kind: "life", headline: "今晚看球", time: "19:35", sides: { a: { name: "申花" }, b: { name: "泰山" }, mid: "19:35" } }],
  ["when", { job: "do", kind: "study", headline: "雅思口语考试", action: "带护照", time: "09:00" }, { timed: true }],
  ["map", { job: "do", kind: "life", headline: "周六去看展", place: "上海浦东美术馆" }],
  ["bars", { job: "track", kind: "move", headline: "这周跑了 18 公里", number: { value: "18", label: "公里" }, series: { kind: "bars", items: [{ label: "一", n: 3 }, { label: "二", n: 0 }, { label: "三", n: 5 }, { label: "四", n: 4 }, { label: "五", n: 6 }] } }],
  ["weather", { job: "know", kind: "life", headline: "周末降温", series: { kind: "weather", items: [{ label: "周六", n: 12, note: "小雨" }, { label: "周日", n: 9, note: "阴" }, { label: "周一", n: 14, note: "晴" }] } }],
  ["sky", { job: "know", kind: "life", headline: "明天有雨，带伞", note: "降水 80%", facts: [{ v: "18–24°C", label: "气温" }], place: "上海" }],
  ["cells", { job: "track", kind: "study", headline: "这周打卡", series: { kind: "cells", done: 4, total: 7 } }],
  ["meter", { job: "track", kind: "study", headline: "单词书背到 62%", progress: 0.62 }],
  ["steps", { job: "do", kind: "life", headline: "换护照", items: { ordered: true, list: [{ label: "网上预约" }, { label: "拍证件照" }, { label: "去窗口交材料" }] } }],
  ["list", { job: "keep", kind: "life", headline: "周末要买的", items: { ordered: false, list: [{ label: "牛奶" }, { label: "鸡蛋" }, { label: "番茄" }] } }],
  ["qr", { job: "do", kind: "life", headline: "取件码", code: { text: "8-3-2041" } }],
  ["change", { job: "know", kind: "life", headline: "机票降价了", change: { what: "上海到东京", was: "¥2,180", now: "¥1,460" } }],
  ["facts", { job: "know", kind: "life", headline: "新耳机出了", facts: [{ v: "599", label: "价格" }, { v: "6", label: "续航小时" }] }, { images: [asset("product|耳机", "耳机", "media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw")] }],
  ["image", { job: "keep", kind: "life", headline: "去年今天在外滩", note: "那天风很大" }, { images: [asset("place|外滩", "外滩", "media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn")] }],
  ["images", { job: "keep", kind: "life", headline: "这次京都拍的", note: "五天四个地方" }, { images: [asset("photo|1", "a", "media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzEvMWQvSHVhbmdzaGFuX3BpY180LmpwZy85NjBweC1IdWFuZ3NoYW5fcGljXzQuanBn"), asset("photo|2", "b", "media/aHR0cHM6Ly90aHVtYi53aWtpbWVkaWEub3JnL3dpa2lwZWRpYS9jb21tb25zL3RodW1iLzkvOTUvVG9ua290c3VfcmFtZW4uSlBHLzk2MHB4LVRvbmtvdHN1X3JhbWVuLkpQRw"), asset("photo|3", "c", "media/aHR0cHM6Ly91cGxvYWQud2lraW1lZGlhLm9yZy93aWtpcGVkaWEvY29tbW9ucy9iL2I5L0FpclBvZHNfUHJvXzNfd2l0aF9jYXNlLmpwZw")] }],
  ["quote", { job: "keep", kind: "life", headline: "那句话", quote: "慢慢来，比较快" }],
  ["display", { job: "track", kind: "life", headline: "这个月花了", number: { value: "¥4,820", label: "本月" } }],
];
const frames = cases.map(([name, info, extra = {}]) => {
  const images = extra.images ?? [];
  const layout = arrange(info, { images, timed: !!extra.timed });
  return { name, title: info.headline, compose: images.length ? { ...layout, assets: images } : layout };
});
writeFileSync(fileURLToPath(new URL("./arranged.json", import.meta.url)), `${JSON.stringify(frames, null, 2)}\n`);
console.log(frames.map((frame) => `${frame.name}: ${frame.compose.blocks.map((block) => block.type).join(",")}`).join("\n"));
