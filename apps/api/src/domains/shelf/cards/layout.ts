import { Sofy } from "./skill.generated.js";

/**
 * 卡角的黏土物件：App 带着图的那些名字，和按字猜一件（模型没给时兜底）。
 */

/** 卡面一角画得出的物件：App 带着图的那些。日历物件上印着 24，配给别的日子像写错了，不给。 */
export const FACE_OBJECTS = Object.keys(Sofy.OBJ).filter((name) => name !== "calendar");

/**
 * 卡上没配物件时按字猜一件（近期卡面兜底用）。和 App 的 ClayObject.guess 同一个意思，这里只收中文和英文的常见词；
 * 排在前面的先认（「步数、心率」是健康不是运动）。只收词不收单字：单字到处都是（「Hook 存对话」的「存」被认成钱）。
 */
const OBJECT_WORDS: [string, string[]][] = [
  ["phone", ["电话", "打给", "视频通话", "call"]],
  // 睡眠排在健康前面：深睡、入睡这些讲的是睡，不是笼统的健康。
  ["moon", ["睡觉", "睡眠", "深睡", "浅睡", "入睡", "失眠", "午睡", "早睡", "晚睡", "睡得", "熬夜", "上床", "作息", "sleep"]],
  ["heart", ["健康", "心率", "体检", "血压", "体重", "掉秤"]],
  ["plane", ["机票", "航班", "飞机", "起飞", "出差", "旅行", "flight"]],
  ["ticket", ["电影", "演出", "演唱会", "门票", "车票", "看展", "展览", "movie"]],
  ["football", ["足球", "踢球", "soccer"]],
  ["trophy", ["比赛", "冠军", "决赛", "联赛", "赛事", "奖杯"]],
  ["gamepad", ["游戏", "手游", "game"]],
  ["guitar", ["吉他", "尤克里里", "guitar"]],
  ["clapper", ["追剧", "剧集", "美剧", "韩剧", "日剧", "综艺", "剪辑", "拍视频", "vlog"]],
  ["gift", ["快递", "取件", "包裹", "礼物", "生日", "签收", "补货"]],
  ["ramen", ["吃饭", "约饭", "午饭", "晚饭", "拉面", "面馆", "餐"]],
  ["cup", ["咖啡", "茶", "喝水"]],
  ["bottle", ["水壶", "补水"]],
  ["apple", ["饮食", "减肥", "减脂", "节食", "水果", "卡路里", "热量", "营养"]],
  ["headphones", ["听力", "播客", "音乐", "听歌", "歌单", "podcast"]],
  ["cards", ["单词", "背单词", "复习", "一词"]],
  ["envelope", ["邮件", "回信", "email"]],
  ["gradcap", ["毕业", "学位", "答辩"]],
  ["easel", ["汇报", "演讲", "幻灯片", "述职", "路演", "ppt"]],
  ["document", ["简历", "面试", "文档", "报告", "合同", "一页纸"]],
  ["pencil", ["作业", "论文", "写作", "练习"]],
  ["book", ["读书", "看书", "书单", "上课", "课程", "考试", "备考", "雅思", "托福"]],
  ["shoe", ["跑步", "散步", "步数", "公里", "徒步"]],
  ["dumbbell", ["健身", "运动", "蹲", "撑", "力量"]],
  ["yogamat", ["拉伸", "伸展", "stretch"]],
  ["umbrella", ["下雨", "带伞", "降温", "天气"]],
  ["house", ["搬家", "租房", "房租", "看房", "装修", "回家", "家人"]],
  // 理财几件排在 coins 前面，只收 coins 没有的词（「钱包」比「钱」具体）。
  ["piggy", ["储蓄", "攒钱", "存钱罐"]],
  ["wallet", ["钱包", "付款", "支付"]],
  ["calculator", ["计算", "报税", "个税", "退税"]],
  ["barchart", ["股票", "基金", "投资", "收益", "涨幅", "上涨", "增长", "业绩"]],
  ["safe", ["保险", "密码"]],
  ["coins", ["花钱", "省钱", "存钱", "账单", "记账", "花销", "支出", "工资", "预算", "存款", "还款", "续费", "扣款", "¥", "$"]],
  ["globe", ["京都", "东京", "旅游", "国外", "境外"]],
  ["camera", ["拍照", "照片", "相册"]],
  // 上班排最后：别的更具体的先认。
  ["briefcase", ["上班", "工作", "加班", "入职", "辞职", "跳槽", "通勤"]],
];

/** 理财那几件（piggy 到 coins）。 */
const MONEY_OBJECTS = new Set(["piggy", "wallet", "calculator", "barchart", "safe", "coins"]);

/**
 * 卡角用哪件：写卡时配的那件，除非字里讲的明明是别的。
 * - 卡上写着钱数、配的又不是理财那几件：按字重猜。
 * - 配的那件在字里一个词都没着落、字里认得出另一件：照字来。认不出词的物件照留。
 */
export function objectFor(named: string | undefined, text: string): string | undefined {
  const guess = guessObject(text);
  if (!named) return guess;
  if (!guess || guess === named) return named;
  if (MONEY_AMOUNT.test(text)) return MONEY_OBJECTS.has(named) ? named : guess;
  const words = OBJECT_WORDS.find(([name]) => name === named)?.[1];
  const lower = text.toLowerCase();
  return words && !words.some((word) => lower.includes(word)) ? guess : named;
}

const MONEY_AMOUNT = /\d\s*(?:元|块钱|美元)|[¥￥$]\s*\d/;

export function guessObject(text: string): string | undefined {
  const lower = text.toLowerCase();
  const hit = (pool: [string, string[]][]) => pool.find(([name, words]) => FACE_OBJECTS.includes(name) && words.some((word) => lower.includes(word)))?.[0];
  // 写着钱数的（38.5 元、¥51）讲的是钱：先在理财几件里认，认不出给一把硬币。花在什么上（吃饭、买东西）只是钱的去处，
  if (MONEY_AMOUNT.test(text)) return hit(OBJECT_WORDS.filter(([name]) => MONEY_OBJECTS.has(name))) ?? (FACE_OBJECTS.includes("coins") ? "coins" : undefined);
  return hit(OBJECT_WORDS);
}
