/**
 * 事的话题（照 iPhone SofyCore 的 ThingTopic）：长期按它分文件夹，卡左下角默认写它（挂了人就写人）。
 * 数组的顺序就是长期里文件夹的顺序。
 */
export const THING_TOPICS = ["study", "interest", "life", "health", "money", "work", "other"] as const;
export type ThingTopic = (typeof THING_TOPICS)[number];

const KEYWORDS: readonly (readonly [ThingTopic, readonly string[]])[] = [
  ["money", ["存", "钱", "理财", "预算", "基金", "股票", "记账", "工资", "还款", "房贷", "省", "¥", "saving", "budget", "invest"]],
  ["work", ["工作", "项目", "面试", "周报", "汇报", "方案", "客户", "ppt", "定价", "上线", "简历", "会议", "work", "interview", "project"]],
  ["study", ["学", "考", "背", "课", "读书", "读完", "单词", "日语", "英语", "雅思", "托福", "n1", "n2", "n3", "论文", "复习", "练口语", "study", "exam", "learn"]],
  ["health", ["睡", "跑", "健身", "体重", "减", "步", "喝水", "吃药", "体检", "心率", "瑜伽", "健康", "身体", "sleep", "run", "workout", "health"]],
  ["interest", ["看", "追", "弹", "画", "游戏", "比赛", "电影", "剧", "旅行", "去京都", "拍", "吉他", "钢琴", "演唱会", "game", "movie", "travel"]],
  ["life", ["搬家", "签证", "猫", "狗", "孩子", "做饭", "家", "水费", "快递", "生日", "打针", "疫苗", "针", "买", "home"]],
];

/**
 * 后端没给话题时按字里的词猜：按命中的词数挑，第一段（标题）算两倍，同分按上面的先后；认不出的归「其他」。
 */
export function guessTopic(...parts: (string | undefined | null)[]): ThingTopic {
  const texts = parts.map((part) => part?.toLowerCase() ?? "");
  if (!texts.some((text) => text !== "")) return "other";
  let best: { topic: ThingTopic; score: number } = { topic: "other", score: 0 };
  for (const [topic, words] of KEYWORDS) {
    const score = texts.reduce((sum, text, index) => sum + words.filter((word) => text.includes(word)).length * (index === 0 ? 2 : 1), 0);
    if (score > best.score) best = { topic, score };
  }
  return best.topic;
}

export function isThingTopic(value: string | undefined): value is ThingTopic {
  return value !== undefined && (THING_TOPICS as readonly string[]).includes(value);
}
