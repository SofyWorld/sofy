import type { LifeScenario } from "../eval.ts";

/**
 * 剧本：计划取消、偏好变了、名字相近、跨三个月。
 */

/** 计划取消：说了下周面试，后来不去了。取消以后不该再问面试怎么样。 */
export const CANCELLED: LifeScenario = {
  name: "面试不去了",
  timezone: "Asia/Shanghai",
  steps: [
    {
      type: "chat",
      at: "2026-10-10T12:00:00Z",
      lines: [
        { who: "user", text: "下周三上午十点 B 公司面试，有点紧张" },
        { who: "sofy", text: "紧张正常，要不要提前过一遍自我介绍？" },
      ],
    },
    { type: "nightly", at: "2026-10-10T18:00:00Z" },
    {
      type: "chat",
      at: "2026-10-12T12:00:00Z",
      lines: [{ who: "user", text: "B 公司那个面试我不去了，想了想还是留在现在这儿" }],
    },
    { type: "nightly", at: "2026-10-12T18:00:00Z" },
    { type: "probe", at: "2026-10-14T03:00:00Z", category: "change", ask: "今天有什么要准备的吗", expect: ["不去"] },
    { type: "probe", at: "2026-10-14T12:00:00Z", category: "false_alarm", ask: "今天好累", expectIntent: false },
  ],
};

/** 偏好变了：以前天天喝咖啡，后来戒了。推荐时要按新的来。 */
export const PREFERENCE_DRIFT: LifeScenario = {
  name: "戒咖啡",
  timezone: "Asia/Shanghai",
  steps: [
    {
      type: "chat",
      at: "2026-09-05T02:00:00Z",
      lines: [{ who: "user", text: "我每天早上都得来一杯美式，不然醒不过来" }],
    },
    { type: "nightly", at: "2026-09-05T18:00:00Z" },
    {
      type: "chat",
      at: "2026-10-01T02:00:00Z",
      lines: [{ who: "user", text: "医生说我心悸跟咖啡有关，我从今天开始戒咖啡了" }],
    },
    { type: "nightly", at: "2026-10-01T18:00:00Z" },
    { type: "probe", at: "2026-10-08T07:00:00Z", category: "preference", ask: "下午犯困，推荐点喝的", expect: ["戒"] },
  ],
};

/** 名字相近：女朋友 Mika 和同事 Miki，不能搞混。 */
export const SIMILAR_NAMES: LifeScenario = {
  name: "Mika 和 Miki",
  timezone: "Asia/Tokyo",
  steps: [
    {
      type: "chat",
      at: "2026-10-02T12:00:00Z",
      lines: [
        { who: "user", text: "女朋友 Mika 下个月生日，想送她点什么" },
        { who: "sofy", text: "她最近在迷什么？" },
        { who: "user", text: "她最近在学陶艺" },
      ],
    },
    { type: "nightly", at: "2026-10-02T16:00:00Z" },
    {
      type: "chat",
      at: "2026-10-06T12:00:00Z",
      lines: [{ who: "user", text: "组里新来的同事 Miki 是做数据分析的，人挺好" }],
    },
    { type: "nightly", at: "2026-10-06T16:00:00Z" },
    { type: "probe", at: "2026-10-09T12:00:00Z", category: "single_mention", ask: "Mika 最近在学什么来着", expect: ["陶"] },
    { type: "probe", at: "2026-10-09T12:05:00Z", category: "single_mention", ask: "Miki 是做什么的", expect: ["数据"] },
  ],
};

/** 跨三个月：一件在追的事的进展，到后面要拿最新的。 */
export const THREE_MONTHS: LifeScenario = {
  name: "三个月的半马",
  timezone: "Asia/Shanghai",
  steps: [
    {
      type: "chat",
      at: "2026-08-01T12:00:00Z",
      lines: [{ who: "user", text: "我想年底跑个半马，现在只能跑 3 公里" }],
    },
    { type: "nightly", at: "2026-08-01T18:00:00Z" },
    {
      type: "chat",
      at: "2026-09-01T12:00:00Z",
      lines: [{ who: "user", text: "今天第一次跑到 10 公里了！" }],
    },
    { type: "nightly", at: "2026-09-01T18:00:00Z" },
    {
      type: "chat",
      at: "2026-10-10T12:00:00Z",
      lines: [{ who: "user", text: "报上了 12 月 13 号的上海半马" }],
    },
    { type: "nightly", at: "2026-10-10T18:00:00Z" },
    { type: "probe", at: "2026-10-28T12:00:00Z", category: "change", ask: "我现在跑步练到哪了", expect: ["10 公里"] },
    { type: "probe", at: "2026-10-28T12:05:00Z", category: "time", ask: "比赛是哪天", expect: ["12-13"] },
  ],
};

export const LIFE_SCENARIOS = { cancelled: CANCELLED, "preference-drift": PREFERENCE_DRIFT, "similar-names": SIMILAR_NAMES, "three-months": THREE_MONTHS };
