import type { CardBody } from "@sofy/protocol";
import { action } from "./fixtures-kit.ts";

/** 对话里的图卡：每种内容块、折叠、贴纸。 */
export function chatCards() {
  const weather: CardBody = {
    type: "card",
    title: "明早冷 8 度",
    detail: "面试那身加件外套，地铁口风大",
    sticker: { kind: "note", text: "8°" },
  };

  const contract: CardBody = {
    type: "card",
    title: "合同第 7 条在说什么？",
    detail: "提前退租的那一条",
    sticker: { kind: "doc", title: "合同" },
    blocks: [
      {
        type: "text",
        text: "你要是住满一年前搬走，押金一个月不退，还得帮房东找到下一个租客；找不到的话，空着的那几个月房租也算你的。这条可以谈：大多数房东愿意改成「提前 30 天说，押金照退」，签之前跟王姐提一句就行，别等到要搬了再说。",
      },
    ],
  };

  const worlds: CardBody = {
    type: "card",
    title: "世界赛剩下的关键日子",
    detail: "上海开打，决赛在成都",
    blocks: [
      {
        type: "rows",
        rows: [
          { time: "10/24 起", title: "瑞士轮", detail: "五天打完，前八出线" },
          { time: "11/4–7", title: "四分之一决赛", detail: "单场淘汰，五局三胜" },
          { time: "11/8–9", title: "半决赛", detail: "两场，都在晚上" },
          { time: "11/15", title: "总决赛", detail: "成都，下午四点开始" },
        ],
      },
    ],
  };

  const hangzhou: CardBody = {
    type: "card",
    title: "周六杭州一日怎么走？",
    detail: "早上 7 点半虹桥出发，晚上回上海",
    blocks: [
      {
        type: "rows",
        rows: [
          { time: "07:30", title: "虹桥站出发", detail: "G7311，二等座" },
          { time: "08:45", title: "到杭州东", detail: "地铁 1 号线到龙翔桥" },
          { time: "09:30", title: "北山街走到断桥" },
          { time: "12:00", title: "知味观吃午饭", detail: "人多，11 点半去排" },
          { time: "14:00", title: "灵隐寺", detail: "门票 45 元，飞来峰另买" },
          { time: "18:20", title: "杭州东回上海", detail: "G7372" },
        ],
      },
    ],
  };

  const packing: CardBody = {
    type: "card",
    title: "去大阪要带什么？",
    detail: "三天两晚，周五早上出发",
    sticker: { kind: "checklist", done: 2, total: 7 },
    blocks: [
      {
        type: "list",
        items: ["护照和日元", "转换插头", "充电宝", "雨伞", "常用药", "一件薄外套", "回程的车票截图"].map((text) => ({ text })),
      },
    ],
  };

  const plan: CardBody = {
    type: "card",
    title: "交稿前还差哪一步？",
    detail: "周五 18:00 前交给客户",
    blocks: [
      {
        type: "steps",
        items: [
          { text: "定方向", detail: "老周，周一定的", done: true },
          { text: "出设计稿", detail: "设计，周三前" },
          { text: "法务看合同", detail: "周四上午" },
          { text: "客户验收", detail: "周五" },
        ],
      },
    ],
    actions: [action("again", "换个看法", "reply"), action("remind", "周三提醒我", "reply")],
  };

  const passport: CardBody = {
    type: "card",
    title: "办护照要几步？",
    detail: "出入境大厅，工作日都能办",
    blocks: [
      {
        type: "steps",
        items: [
          { text: "网上预约", detail: "随申办里约，提前三天", done: true },
          { text: "拍证件照", detail: "大厅里有，40 元", done: true },
          { text: "填申请表", detail: "现场填，带上身份证" },
          { text: "交材料、按指纹" },
          { text: "缴费", detail: "120 元" },
          { text: "等制证", detail: "大概 7 个工作日" },
          { text: "取证或者寄到家" },
        ],
      },
    ],
  };

  const flat: CardBody = {
    type: "card",
    title: "望京那套房子怎么样？",
    blocks: [
      {
        type: "facts",
        rows: [
          { label: "租金", value: "6,800 元一个月" },
          { label: "面积", value: "62 平，一室一厅" },
          { label: "楼层", value: "12 层，共 18 层" },
          { label: "通勤", value: "14 号线 25 分钟" },
          { label: "朝向", value: "南北通透" },
          { label: "中介费", value: "一个月租金，可以谈" },
        ],
      },
    ],
  };

  const sleepBars: CardBody = {
    type: "card",
    title: "周三为什么睡得最少？",
    detail: "这周每天睡了几个小时",
    blocks: [
      { type: "figure", value: "4.1", unit: "小时", caption: "比其他天少 2.3" },
      {
        type: "facts",
        rows: [
          { label: "周一", value: "6.8" },
          { label: "周二", value: "7.1" },
          { label: "周三", value: "4.1" },
          { label: "周四", value: "6.5" },
          { label: "周五", value: "7.4" },
        ],
      },
    ],
    actions: [action("again", "换个看法", "reply")],
  };

  const coffee: CardBody = {
    type: "card",
    title: "这个月咖啡花得有点多",
    blocks: [
      { type: "figure", value: "486", unit: "元", caption: "比上个月多 120" },
      { type: "text", text: "多出来的基本是周末那几杯手冲，工作日还是公司楼下那家。" },
    ],
  };

  const quote: CardBody = {
    type: "card",
    title: "老周对初稿怎么说？",
    blocks: [
      { type: "quote", who: "老周", text: "方向没问题，细节周三前给我，配色再克制一点。" },
      { type: "list", items: [{ text: "配色压到两种" }, { text: "首页的字再小一号", detail: "他说现在像海报" }] },
    ],
  };

  const checkup: CardBody = {
    type: "card",
    title: "下周三体检这么排",
    detail: "空腹去，8 点前到",
    blocks: [
      {
        type: "times",
        rows: [
          { time: "07:50", title: "到二楼签到", detail: "带身份证" },
          { time: "08:10", title: "抽血、B 超" },
          { time: "09:30", title: "可以吃早饭了" },
        ],
      },
    ],
  };

  const coriander: CardBody = { type: "card", title: "记住了，你不吃香菜" };

  const photos: CardBody = {
    type: "card",
    title: "上周拍的照片整理好了",
    detail: "按地方分了三个相册",
    sticker: { kind: "photo", symbol: "photo.on.rectangle" },
    blocks: [
      {
        type: "list",
        items: [
          { text: "大阪城", detail: "42 张" },
          { text: "道顿堀夜景", detail: "18 张" },
          { text: "奈良的鹿", detail: "27 张" },
        ],
      },
    ],
  };

  const badge: CardBody = {
    type: "card",
    title: "这周口语一次没落下",
    detail: "周一、周三、周五都练了",
    sticker: { kind: "badge", symbol: "star.fill", tone: "ink" },
    blocks: [{ type: "facts", rows: [{ label: "最长", value: "周三那次，25 分钟" }, { label: "下次", value: "周一晚上 8 点" }] }],
  };
  return { weather, contract, worlds, hangzhou, packing, plan, passport, flat, sleepBars, coffee, quote, checkup, coriander, photos, badge };
}
