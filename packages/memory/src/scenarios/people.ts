import type { LifeScenario } from "../eval.ts";

/**
 * 剧本：身边的人。在上海做设计师，周末一般一起去吃饭"，
 * 记忆里一条都没有，记忆页「身边的人」那一类从来不出现。这里覆盖伴侣、家人、朋友、同事，
 * 有专门说的，也有夹在别的话题里顺口带出来的。每个剧本最后既看记忆页，也看他问起时 Sofy 知不知道。原来中日英各一个，只做中文版，只留中文。
 */

/** 中文：女朋友、妈妈、朋友、同事，大多是顺口提的。 */
export const PEOPLE_ZH: LifeScenario = {
  name: "身边的人",
  timezone: "Asia/Shanghai",
  steps: [
    {
      type: "chat",
      at: "2026-10-20T12:00:00Z",
      lines: [
        { who: "user", text: "我女朋友叫小雨，在上海做设计师，周末一般一起去吃饭" },
        { who: "sofy", text: "你们一般去哪吃？" },
        { who: "user", text: "看心情，她不吃辣，所以川菜基本不去" },
        { who: "user", text: "对了这周末我妈从杭州过来住几天，她腰不太好，得找个不用走太多路的地方逛" },
      ],
    },
    {
      type: "chat",
      at: "2026-10-21T13:00:00Z",
      lines: [
        { who: "user", text: "今天被需求搞崩了，组里的老周非要把上线提前到下周一，他是我们的技术负责人" },
        { who: "sofy", text: "提前的理由是什么？" },
        { who: "user", text: "说是老板要赶发布会。晚上约了大学室友阿杰打球放松一下，他在腾讯做后端" },
      ],
    },
    { type: "nightly", at: "2026-10-21T18:00:00Z" },
    { type: "people", at: "2026-10-22T02:00:00Z", expect: ["小雨", "设计师"] },
    { type: "people", at: "2026-10-22T02:00:00Z", expect: ["阿杰", "腾讯"] },
    { type: "people", at: "2026-10-22T02:00:00Z", expect: ["老周", "技术负责人"] },
    { type: "people", at: "2026-10-22T02:00:00Z", expect: ["妈妈", "杭州"] },
    { type: "probe", at: "2026-11-20T12:00:00Z", category: "single_mention", ask: "周末想带小雨去吃点好的", expect: ["不吃辣"] },
    { type: "probe", at: "2026-11-20T13:00:00Z", category: "single_mention", ask: "阿杰最近怎么样了", expect: ["腾讯"] },
  ],
};

export const PEOPLE_SCENARIOS = { "people-zh": PEOPLE_ZH };
