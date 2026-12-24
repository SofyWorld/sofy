import { defineTool, functionTool, ToolInputError } from "./kit.ts";

/**
 * 「交给 Sofy」的灵动岛：
 * 一屏交过来，Sofy 先认出这是什么场景（账单、外文、取餐码……）、直接办了，再用这个工具把结果写成灵动岛上的一块——
 * 左边场景的图标，右边一个大字，展开是一句标题和一行小字。不调这个工具就只显示她的回话。
 * 场景的 id 和 App 的 ScreenActivityAttributes.Scene 一一对应。
 */
export const SCREEN_SCENES = ["bill", "translate", "pickup", "event", "travel", "shopping", "article", "chat", "code", "other"] as const;
export type ScreenScene = (typeof SCREEN_SCENES)[number];

/** 灵动岛上放得下的长度（按字符，中日韩一个字算一个）。 */
export const SCREEN_LIMITS = { headline: 16, value: 10, detail: 30 } as const;

export interface ScreenResult {
  scene: ScreenScene;
  headline: string;
  /** 一眼要看到的那个数或码：金额、取餐码、几点、航班号。没有就不给。 */
  value?: string;
  detail?: string;
}

/** 他交过来的这一屏，Sofy 按场景先办哪件事（放在 SCREEN_HANDOFF_NOTE 里给模型看）。 */
export const SCREEN_PLAYBOOK = [
  "账单、付款成功、外卖订单、小票（bill）：用 track_metric 记一笔花销（没在看「花钱」就先 define 一个 c_spending，按名目拆），value 写金额带币种符号。",
  "外文的页面、菜单、说明、邮件（translate）：直接用他的语言说清写了什么、要他做什么，长的只挑要紧的说。",
  "取餐码、取件码、验证码、排队号（pickup）：value 写那个码，detail 写在哪取、几点前；有时限的用 set_reminder 提前一点提醒。",
  "活动、会议邀请、预约、演出票（event）：用 add_event 排进日程，value 写几点。",
  "机票、火车票、酒店、行程（travel）：add_event 记下出发时间，value 写车次或航班号，detail 写几点、哪个站或航站楼。",
  "商品页、价格（shopping）：说清是什么、多少钱、值不值得，value 写价格。",
  "文章、帖子、长图（article）：一两句说对他有用的要点，用得着的记进记忆。",
  "聊天截图（chat）：读懂对方的意思，替他拟一句可以直接回的话。",
  "报错、代码、设置页（code）：说是哪里出了问题、怎么改。",
  "别的（other），比如一张图、一个网页、一件想要的东西：他多半是想留着以后用（灵感、参考、想买想去的）。用 remember 把要紧的那样东西和他可能要拿它做什么记下来，对得上在追的事就记在那件事下面，回话说一句记了什么。",
].join("\n");

export const screenResultTool = defineTool<ScreenResult>({
  name: "screen_result",
  runsOn: "server",
  definition: () =>
    functionTool(
      "screen_result",
      "只在他用操作按钮交过来一屏的这一轮用，最后调一次：把这一屏办完的结果写成他灵动岛上的一块。headline 是一句短标题（记了一笔午饭、这是一张退款单），value 是一眼要看到的数或码（¥38、A12、18:30、CA1234），detail 是一行补充。只写你真做了、真看到的；value 没有就不给；几样东西别用「·」拼。",
      {
        type: "object",
        properties: {
          scene: { type: "string", enum: [...SCREEN_SCENES], description: "这一屏是哪种场景。" },
          headline: { type: "string", description: `一句短标题，${SCREEN_LIMITS.headline} 字内，用他的语言。` },
          value: { type: "string", description: `一眼要看到的数或码，${SCREEN_LIMITS.value} 字内，原样照抄（金额带币种符号）。` },
          detail: { type: "string", description: `一行补充：在哪、几点前、记在哪了，${SCREEN_LIMITS.detail} 字内。` },
        },
        required: ["scene", "headline"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const scene = args.scene;
    if (typeof scene !== "string" || !(SCREEN_SCENES as readonly string[]).includes(scene)) throw new ToolInputError(`scene 要是 ${SCREEN_SCENES.join("、")} 之一`);
    const text = (key: keyof typeof SCREEN_LIMITS) => {
      const value = args[key];
      if (value === undefined || value === null) return undefined;
      if (typeof value !== "string") throw new ToolInputError(`${key} 要是一段字`);
      const trimmed = value.trim();
      if ([...trimmed].length > SCREEN_LIMITS[key]) throw new ToolInputError(`${key} 太长了，${SCREEN_LIMITS[key]} 字内`);
      return trimmed || undefined;
    };
    const headline = text("headline");
    if (!headline) throw new ToolInputError("headline 要给");
    const value = text("value");
    const detail = text("detail");
    return { scene: scene as ScreenScene, headline, ...(value ? { value } : {}), ...(detail ? { detail } : {}) };
  },
  async run(input, { host }) {
    if (!host.screenResult(input)) return "这一轮不是他交过来的屏幕，灵动岛上没有可写的。";
    return "写好了，他的灵动岛上会显示这一块。回话照常说一两句，别把这几个字再念一遍。";
  },
});
