/**
 * 卡片样张（照 iPhone 的 CardLab）：每种内容块、每种贴纸、每种按钮、事卡的每种卡面、每种图，书、目标，第一版的日程、计划、整理。
 * 时间都按「现在」往后算（今晚、明早、后天），截图哪天跑都对得上。只给样张页和自查用，不进正式界面。
 */
import { at, hoursAgo, type CardFixtures } from "./fixtures-kit.ts";
import { chatCards } from "./fixtures-chat.ts";
import { bookCards, eventCards } from "./fixtures-events.ts";
import { actionCards, detailCards, legacyCards, tileCards } from "./fixtures-more.ts";

export type { CardFixture, CardFixtures, ChartFixture } from "./fixtures-kit.ts";

export function cardFixtures(now: Date = new Date()): CardFixtures {
  const iso = (date: Date) => date.toISOString();
  const { weather, contract, worlds, hangzhou, packing, plan, passport, flat, sleepBars, coffee, quote, checkup, coriander, photos, badge } = chatCards();
  const { reading, dentist, interview, birthday, run, sleep, parcel, flight, creditCard, meetingDay, meeting } = eventCards(now);
  const { books, shelf, goal, thesis, driving, exam, piano, weekly } = bookCards();
  const { rent, speaking, hotel, rebook } = actionCards();
  const { parcelTile, meetingTile, sleepTile, ieltsTile, vaccineTile } = tileCards(meetingDay);
  const { pantry } = detailCards();
  const { signing, interviewWeek, flatNotes, tripNotes } = legacyCards(now);

  return {
    chat: [
      { id: "weather", note: "只有标题和一行灰字（便签贴纸）", card: weather },
      { id: "contract", note: "一段话超过 80 字：卡面四行，点「展开」（文件贴纸）", card: contract },
      { id: "worlds", note: "时间行四行都在卡面上：不能点", card: worlds },
      { id: "hangzhou", note: "时间行六行：卡面四行，还有 2 件", card: hangzhou },
      { id: "packing", note: "清单七条：卡面四条，全部 7 条（清单贴纸）", card: packing },
      { id: "plan", note: "步骤：做完的收成一行，主角是现在这一步", card: plan },
      { id: "passport", note: "步骤七步：卡面露四步，还有几步", card: passport },
      { id: "flat", note: "事实六条：卡面五条，底下补一行「展开」", card: flat },
      { id: "sleep-bars", note: "全是数的事实画成柱子；关键数字对上的那根是主角", card: sleepBars },
      { id: "coffee", note: "关键数字加一段话", card: coffee },
      { id: "quote", note: "原话加清单", card: quote },
      { id: "checkup", note: "第一版的 times 块，当时间行画", card: checkup },
      { id: "coriander", note: "只有标题", card: coriander },
      { id: "photos", note: "照片贴纸（贴纸不画，和 iPhone 一样）", card: photos },
      { id: "badge", note: "徽章贴纸，加两条事实", card: badge },
    ],
    events: [
      { id: "reading", note: "本机提醒：按住「读完了」完成，连续 6 天会滚到 7", card: reading },
      { id: "sleep", note: "钟贴纸：大字照写 23:00；按住打卡", card: sleep },
      { id: "run", note: "运动色，没有按钮", card: run },
      { id: "interview", note: "日程：加进日历；地点和备注接在下面一块", card: interview },
      { id: "birthday", note: "全天的日程：大字写几号；已经加进日历", card: birthday },
      { id: "flight", note: "日程下面接三行时间行；复制航班号", card: flight },
      { id: "parcel", note: "取件码：大字写号码；按住「取到了」，旁边复制", card: parcel },
      { id: "dentist", note: "认不出物件：放水印字；说明和清单接在下面", card: dentist },
      { id: "credit-card", note: "认不出物件的生活色：水印", card: creditCard },
      { id: "meeting", note: "日历贴纸：全天的样子，认不出物件放水印", card: meeting },
    ],
    books: [
      { id: "books", note: "两本书，带封面（后端没开时是书皮色块）", card: books },
      { id: "shelf", note: "四本没封面：按书名挑书皮，卡面三本", card: shelf },
      { id: "goal", note: "在追的事：44 天、进度轨道、下一次", card: goal },
      { id: "exam", note: "两周内：只有还剩几天，没有轨道", card: exam },
      { id: "thesis", note: "就是今天", card: thesis },
      { id: "driving", note: "已经过了", card: driving },
      { id: "piano", note: "没有截止日：眉上是计划", card: piano },
      { id: "weekly", note: "上周小结：步骤图没有「现在这一步」", card: weekly },
    ],
    actions: [
      { id: "rent", note: "回话（主按钮）加复制（印章贴纸）", card: rent },
      { id: "speaking", note: "去世界加回话", card: speaking },
      { id: "hotel", note: "打开链接加回话", card: hotel },
      { id: "rebook", note: "只有一个链接：整张卡就是入口", card: rebook },
    ],
    tiles: [
      { id: "parcel-tile", note: "取件码方块", card: parcelTile },
      { id: "meeting-tile", note: "日历方块", card: meetingTile },
      { id: "sleep-tile", note: "柱子方块，点开长成整张卡", card: sleepTile },
      { id: "ielts-tile", note: "步骤方块", card: ieltsTile },
      { id: "vaccine-tile", note: "只有名字和一行灰字：不能点", card: vaccineTile },
    ],
    hub: [
      { id: "rent-hub", note: "3 小时前更新", card: { ...rent, updatedAt: hoursAgo(now, 3) } },
      { id: "weather-hub", note: "1 小时前更新", card: { ...weather, updatedAt: hoursAgo(now, 1) } },
      { id: "sleep-hub", note: "昨天更新", card: { ...sleepBars, updatedAt: iso(at(now, -1, 22, 10)) } },
      { id: "goal-hub", note: "刚更新", card: { ...goal, updatedAt: iso(now) } },
      { id: "plan-hub", note: "几天前更新", card: { ...plan, updatedAt: iso(at(now, -4, 9, 40)) } },
    ],
    recent: { today: [goal, reading, plan, parcel], tomorrow: [run, sleepBars, interview, vaccineTile] },
    details: [
      { id: "interview-detail", note: "事卡点开：色场高 240，地点和备注直接展开", card: interview },
      { id: "plan-detail", note: "图卡点开：大标题，步骤全展开", card: plan },
      { id: "pantry-detail", note: "清单超过 12 条：顶上有搜索框", card: pantry },
    ],
    legacy: [
      { id: "legacy-event", note: "第一版日程：日程卡，加进日历", card: signing },
      { id: "legacy-plan", note: "第一版计划：步骤", card: interviewWeek },
      { id: "legacy-notes", note: "第一版整理：名目都短，画成事实", card: flatNotes },
      { id: "legacy-notes-list", note: "第一版整理：名目太长，写成清单", card: tripNotes },
    ],
    charts: [
      {
        id: "network",
        note: "关系：主角在中间，有来往的连一道弧",
        eyebrow: "chart.network",
        title: "这周的稿子要过谁的手？",
        model: {
          kind: "network",
          lead: { name: "你" },
          others: [
            { name: "设计", note: "交设计稿" },
            { name: "老周", note: "定方向" },
            { name: "法务", note: "看合同" },
            { name: "小林", note: "排期" },
            { name: "客户", note: "验收" },
          ],
          ties: [
            { from: 0, to: 1 },
            { from: 3, to: 4 },
          ],
        },
      },
      {
        id: "tree",
        note: "结构：根、枝、叶，主角是一片叶",
        eyebrow: "chart.tree",
        title: "搬家要准备哪些？",
        model: {
          kind: "tree",
          root: "搬家",
          branches: [
            { name: "证件", leaves: [{ name: "户口本", note: "在老家" }, { name: "租房合同", note: "找王姐要" }] },
            { name: "东西", leaves: [{ name: "书", note: "6 箱" }, { name: "冰箱", note: "要约师傅" }] },
          ],
          focus: { branch: 1, leaf: 1 },
        },
      },
      {
        id: "quadrant",
        note: "分布：两条细线分四块，主角是一个点",
        eyebrow: "chart.quadrant",
        title: "这几件事先做哪件？",
        model: {
          kind: "quadrant",
          xLow: "不急",
          xHigh: "急",
          yLow: "不重要",
          yHigh: "重要",
          points: [
            { name: "交房租", x: 0.86, y: 0.82 },
            { name: "回邮件", x: 0.7, y: 0.3 },
            { name: "体检", x: 0.25, y: 0.72 },
            { name: "整理照片", x: 0.2, y: 0.18 },
          ],
          focus: 0,
        },
      },
    ],
  };
}
