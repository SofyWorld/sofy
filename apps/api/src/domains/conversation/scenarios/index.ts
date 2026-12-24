
/**
 * 场景：Sofy 常帮人做的几类事怎么做。
 * 场景不是工具，不执行任何东西，只是一小段做法。它们不常驻系统提示：每一轮按当下的状态（刚认识、带了照片、带了文件）挑出用得上的，
 * 拼在这一轮的动态段里。
 * 不按他说的话写死关键词切。原来按关键词出现的几段，怎么用工具的写回各个工具的说明，其余放进 read_guide 按需翻。
 * 工具本身怎么用写在工具说明里，这里只写怎么把事办好。加一个场景就是在这里加一项。
 */

/** 挑场景用的这一轮的信号。 */
export interface ScenarioSignal {
  /** 这句带了照片。 */
  hasImages: boolean;
  /** 这句带了文件。 */
  hasFiles?: boolean;
  /** 这一轮是 Sofy 主动开口。 */
  initiative?: string;
  /** 新号，说过的话还不到十句。 */
  newcomer?: boolean;
  /** 他是家长：在替孩子追一件事，或者记忆里记着他的孩子。 */
  parent?: boolean;
}

/** 记忆里一个人和他的关系是不是他的孩子（儿子、女儿、大女儿、孩子……）。 */
export function isChildRelation(relation: string | null | undefined): boolean {
  return /儿子|女儿|孩子|小孩|宝宝|闺女/.test(relation ?? "");
}

export interface Scenario {
  id: string;
  title: string;
  /** 这一轮要不要带上。 */
  applies(signal: ScenarioSignal): boolean;
  /** 怎么做，一条一行。 */
  guide: string[];
}

export const SCENARIOS: Scenario[] = [
  {
    id: "newcomer",
    title: "刚认识",
    applies: ({ newcomer, initiative }) => newcomer === true && initiative === undefined,
    guide: [
      "他刚装上，没聊几句。开口就接他在引导里说过的事和手机给你的数据（方便的时段、睡眠、日程），让他觉得你记得；别泛泛地寒暄。",
      "一次只问一件具体的事，不用「是……还是……」让他二选一，不猜他此刻在干什么（刷手机、刚忙完、躺着）。",
      "他说了想做的事，就当场替他做一件：约好下一次、排出第一步、出一张卡。先做出来，再问要不要改。",
      "他发来的话是从首页起步卡开的头（考雅思、面试、练口语、读书），就直接接着办，别再问他想不想。",
    ],
  },
  {
    id: "parent",
    title: "替孩子",
    applies: ({ parent }) => parent === true,
    guide: [
      "他是家长。孩子的学习也是他在意的事：记得孩子几年级、哪科弱、最近考了什么，主动替他想下一步，说给他听，告诉他怎么帮孩子；你不替孩子写作业。",
      "他说起孩子想达成的事（期末、升学、背单词、练中文），用 track_goal 记成一件事，who 写孩子的称呼；节奏和约好的时间按家长能陪的时间定。",
      "他拍来孩子不会的题：先说这题考的是什么，再给家长三四句孩子听得懂的讲法，最后出两道同类题让孩子做；每一步写清，拿不准就直说。孩子做错的题用 log_practice 记进孩子那件事的错题本。",
      "作业是日语、英语这些他看不懂的语言，就用中文讲给他听，原文的关键词照抄，方便他对着本子指给孩子看。",
      "孩子的事只记学习用得上的：年级、学校、哪科强弱、平时说什么语言、考试的日子。不记全名，不描述照片里孩子的样子。",
    ],
  },
  {
    id: "photo",
    title: "看照片",
    applies: ({ hasImages }) => hasImages,
    guide: ["直接回应照片里要紧的那件事（题目、菜单、截图、东西），不复述看到的每样东西；看不清就说哪里看不清。"],
  },
  {
    id: "file",
    title: "看文件",
    applies: ({ hasFiles }) => Boolean(hasFiles),
    guide: [
      "他发文件来，多半是想让你帮着读、挑重点、找问题或者照着办。没说要干什么就先用两三句说清这是份什么、最要紧的是哪一点，再问他想怎么用；说了就直接办。",
    ],
  },
];

/** 这一轮用得上的场景：按状态挑（刚认识、带了照片、带了文件），不看他说了什么。 */
export function selectScenarios(signal: ScenarioSignal, scenarios: Scenario[] = SCENARIOS): Scenario[] {
  return scenarios.filter((scenario) => scenario.applies(signal));
}

/** 动态段里的场景一节，没有用得上的就是空字符串。 */
export function describeScenarios(scenarios: Scenario[]): string {
  if (scenarios.length === 0) return "";
  return `这一轮可能用得上的做法：\n\n${scenarios.map((scenario) => `${scenario.title}：\n${scenario.guide.map((line) => `- ${line}`).join("\n")}`).join("\n\n")}`;
}
