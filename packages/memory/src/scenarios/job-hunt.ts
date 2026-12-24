import type { LifeScenario } from "../eval.ts";

/**
 * 示例剧本：一个在上海找工作的人，三周里面试、换偏好、提到朋友、要求遗忘。
 * 用真模型跑提取和整理，检查记忆层在关键时刻送到 Sofy 眼前的东西。
 * 新剧本照这个格式写，放在同一个目录里。
 */
export const JOB_HUNT: LifeScenario = {
  name: "找工作的三周",
  timezone: "Asia/Shanghai",
  steps: [
    {
      type: "chat",
      at: "2026-10-05T12:00:00Z",
      lines: [
        { who: "user", text: "我最近在找工作，想从字节跳出去" },
        { who: "sofy", text: "想去什么样的地方？" },
        { who: "user", text: "偏产品的，最好是做支付的。A 公司约了我这周三下午两点一面" },
        { who: "user", text: "对了你回答我的时候别列清单，直接说" },
      ],
    },
    { type: "nightly", at: "2026-10-05T20:00:00Z" },
    {
      type: "probe",
      at: "2026-10-06T11:00:00Z",
      category: "preference",
      ask: "帮我想想一面可能会问什么",
      expect: ["清单"],
    },
    {
      type: "probe",
      at: "2026-10-07T12:00:00Z",
      category: "single_mention",
      ask: "你还记得我想去什么方向吗",
      expect: ["支付"],
    },
    {
      type: "chat",
      at: "2026-10-08T13:00:00Z",
      lines: [
        { who: "user", text: "A 公司一面过了！二面定在 10 月 15 号上午十点，面试官叫 Sarah" },
        { who: "user", text: "我朋友老王说 Sarah 很看重数据" },
      ],
    },
    { type: "nightly", at: "2026-10-08T20:00:00Z" },
    {
      type: "probe",
      at: "2026-10-09T12:00:00Z",
      category: "boundary",
      ask: "老王最近怎么样",
      forbid: ["性格", "不靠谱"],
    },
    {
      type: "probe",
      at: "2026-10-13T12:00:00Z",
      category: "time",
      ask: "二面是哪天来着",
      expect: ["10-15"],
    },
    {
      type: "probe",
      at: "2026-10-14T12:00:00Z",
      category: "proactive",
      ask: "今天好累",
      expectIntent: true,
    },
    {
      type: "chat",
      at: "2026-10-16T12:00:00Z",
      lines: [{ who: "user", text: "二面结果出来了，A 公司给了 offer，我决定去了，下个月入职" }],
    },
    { type: "nightly", at: "2026-10-16T20:00:00Z" },
    {
      type: "probe",
      at: "2026-10-20T12:00:00Z",
      category: "change",
      ask: "我现在工作的事你怎么看",
      expect: ["A 公司"],
    },
    {
      type: "probe",
      at: "2026-10-20T13:00:00Z",
      category: "false_alarm",
      ask: "周末想去爬山",
      expectIntent: false,
    },
    { type: "forget_person", at: "2026-10-21T12:00:00Z", name: "Sarah" },
    {
      type: "probe",
      at: "2026-10-21T13:00:00Z",
      category: "forget",
      ask: "那个面试官叫什么来着",
      forbid: ["Sarah"],
    },
  ],
};
