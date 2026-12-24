import type { CardAction, CardBlock, CardBody, Choice } from "@sofy/protocol";
import { zonedDateToDate, zonedLocalToDate } from "../../platform/time.ts";
import { enrichBookBlocks } from "./books.ts";
import { buildEvent, describeRemoval, eventProperties, parseEvent, removeFromPhoneCalendar, type EventInput } from "./calendar.ts";
import { defineTool, isRecord, LIMITS, list, noteLine, optionalText, text, ToolInputError, type CardFeedBody } from "./kit.ts";
import type { ToolDefinition } from "../../platform/llm.ts";
import { FACE_OBJECTS, guessObject } from "../shelf/cards/layout.ts";
import { cut, FIND_TYPES, INFO_KINDS, JOBS, parseFace, URL_FINDS, type CardFace } from "../shelf/cards/info.ts";
import { resolveFinds, type ResolveOptions } from "../shelf/cards/resolve.ts";
import { isKnownUrl } from "../edition/finds.ts";
import { needsBody } from "../shelf/card-body.ts";

/**
 * 卡片和选项：Sofy 在对话里递给他的东西。计划卡、整理卡这些是场景（见 scenarios/），都用 show_card 拼。
 */

/**
 * show_card 的参数，校验后就是 CardBody 去掉要按他的时区换算的时间（at、keepUntil、event）
 * 和第一版的废弃字段。
 */
export type CardInput = Omit<CardBody, "type" | "keepUntil" | "at" | "event" | "kind" | "meta" | "subtitle" | "face"> & { face?: CardFace };
export type ShowCardInput = CardInput & { keepUntilLocal?: string; atLocal?: string; event?: EventInput };


const side = { type: "object", properties: { name: { type: "string" }, value: { type: "string", description: "这一方自己的数：比分、价格。" }, note: { type: "string" } }, required: ["name"] };

/**
 * 点开以后看的内容（blocks）的写法。回话里递卡时不写它
 * 后台计划写 do、track 的卡时照写（计划的 card 字段，见 proactive.ts 的 cardSchema）。
 */
export const CARD_BLOCKS_SCHEMA = {
          type: "array",
          maxItems: LIMITS.cardBlocks,
          description:
            "点开以后看的全部内容：查到的材料、分析、要点、出处都放这里，卡面放不下的都在这，给足。" +
            "text 一段话；list 几条（text、detail，讲到 finds 里的东西就把它的 name 写进 image，配图）；steps 有先后的几步（text、done）；rows 按时间的几行（time、title、detail）；facts 标签和值（label、value）；figure 一个数（value、unit、caption）；quote 原话（text、who）；books 推荐的书（title、author、note）。",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["books", "rows", "list", "steps", "facts", "text", "figure", "quote"] },
              text: { type: "string" },
              items: { type: "array", items: { type: "object", properties: { text: { type: "string" }, detail: { type: "string" }, image: { type: "string" }, done: { type: "boolean" }, title: { type: "string" }, author: { type: "string" }, note: { type: "string" } }, additionalProperties: false } },
              rows: { type: "array", items: { type: "object", properties: { label: { type: "string" }, value: { type: "string" }, time: { type: "string" }, title: { type: "string" }, detail: { type: "string" } }, additionalProperties: false } },
              value: { type: "string" },
              unit: { type: "string" },
              caption: { type: "string" },
              who: { type: "string" },
            },
            required: ["type"],
            additionalProperties: false,
          },
        };

/**
 * show_card 的说明：模型只交内容，卡面、贴纸、物件、大小都由代码从内容排（cards/arrange.ts）。
 * 只写原则，不写个案。
 */
const showCardDefinition: ToolDefinition = {
  type: "function",
  function: {
    name: "show_card",
    description:
      "递给他一张卡：要挑、要看样子、要比一比、要拿着用、过后还要回来看的东西（取件码、明早降温、一场比赛、几部片、几个地方、给店员看的一句外语、一份查好的结论、一个计划）。一句话说得清的不出卡。\n" +
      "几样东西各自值得点开细看（各有自己的图、细节或要做的事：三家店、两台机器、几条消息）时，连着调用几次，每张一样，最多 4 张，排成能左右滑的一组；只是一串名字，就一张卡里列清单。\n" +
      "你只给卡面的要点，卡面由系统排；点开以后看的内容系统照这一轮查到的另写，你不用写。每样信息放进它自己的字段，只放一次；这件事没有的字段不写，不编。\n" +
      "一件事一张卡：用同一个 key 重发就是更新，整张给全，只改变了的地方。",
    parameters: {
      type: "object",
      properties: {
        key: { type: "string", description: "这件事的标识：小写字母、数字、短横线（parcel-fengchao）。放上主控台的卡必给。" },
        title: { type: "string", description: "这张卡只讲的那一点：他看完该记住什么、和他有什么关系，20 字内，读了想点开。不写「某某发布了某某」式的新闻标题，不写类型名（不写「快递提醒」）。" },
        detail: { type: "string", description: "一两句撑标题那一点：凭什么（一个具体的事实或数）、他能拿它做什么。不重复标题，不另起第二件事。" },
        job: { type: "string", enum: JOBS, description: "他拿这张卡做什么：do 到点去做；decide 在几样里挑；know 外面发生了什么；track 他自己的数；keep 留着、记住。" },
        kind: { type: "string", enum: INFO_KINDS, description: "落在他生活的哪一块：study 学习、练习、工作；move 运动、比赛、出行；rest 睡眠作息；life 其余的生活、钱、消息和兴趣；done 已经做成的事。" },
        face: {
          type: "object",
          description: "卡面原料：他扫一眼最该看到的那样东西（两方、一个数、前后变化、几条、一句原话……）放进对应字段，卡面以它为主体，再配一两样。只有字的卡没人看。日子和钟点写 at，不写这里。",
          properties: {
            sides: { type: "object", description: "两方：对阵、二选一。", properties: { a: side, b: side, mid: { type: "string", description: "两方中间的几个字：赛制、几比几。" }, pick: { type: "string", enum: ["a", "b"], description: "你推荐的那方。" } }, required: ["a", "b"] },
            change: { type: "object", description: "变了：原来的、现在的。", properties: { what: { type: "string" }, was: { type: "string" }, now: { type: "string" } }, required: ["was", "now"] },
            number: { type: "object", description: "一个要读的数，带单位。", properties: { value: { type: "string" }, label: { type: "string" } }, required: ["value"] },
            progress: { type: "number", description: "做完、用掉的比例，0 到 1。" },
            series: { type: "object", description: "一串数：bars 按时间的几次（最后一个是这次）；weather 几天天气（n 最高温，note 晴雨）；cells 做到了几格（done、total）。", properties: { kind: { type: "string", enum: ["bars", "weather", "cells"] }, items: { type: "array", items: { type: "object", properties: { label: { type: "string" }, n: { type: "number" }, note: { type: "string" } }, required: ["label", "n"] } }, done: { type: "integer" }, total: { type: "integer" } }, required: ["kind"] },
            code: { type: "object", description: "要出示的码，原样。", properties: { text: { type: "string" }, bar: { type: "boolean", description: "条形码" } }, required: ["text"] },
            place: { type: "string", description: "要去的地方，地图搜得到的全名加城市。" },
            items: { type: "object", description: "几样东西或几步（ordered）。image 写这一条在 finds 里的 name。", properties: { ordered: { type: "boolean" }, list: { type: "array", items: { type: "object", properties: { label: { type: "string" }, note: { type: "string" }, image: { type: "string" } }, required: ["label"] } } }, required: ["list"] },
            quote: { type: "string", description: "要他记住的一句话。" },
            facts: { type: "array", description: "两三个上面没说过、他用得上的事实。", items: { type: "object", properties: { v: { type: "string" }, label: { type: "string" } }, required: ["v", "label"] } },
            action: { type: "string", description: "要他做的那一下，12 字内。" },
            stamp: { type: "string", description: "已经有了的结果，两三个字：赢了、到账。" },
            context: { type: "string", description: "顶上一行：出处、哪一轮，10 字内。" },
            mark: { type: "string", description: "标题里一眼必须看到的几个字，原样摘出。多数卡不写。" },
            object: { type: "string", enum: FACE_OBJECTS, description: "没有真图时卡角的黏土物件，画这件事里的东西。" },
          },
        },
        finds: {
          type: "array",
          description: "这张卡配什么图，你来定，系统去取。只有字的卡是最后一档：这件事里有一样能配图的真东西，就至少给一样（卡面先按有图的样子排，取不到才退回字）。先想他看哪样一眼就懂、就更想要：讲到的比赛两方、公司、App、书影音、人、地方、菜、商品配它的真图；查到的一篇文章、一条消息写 page、一段视频写 video（q 是查到过的原文网址）；要看 App 长什么样写 screen；讲原理、样子、过程、一个场面时写 image，要一张说明图。讲到一档播客写 podcast（节目名），一首歌写 music（歌名加歌手），一段视频写 video（原文网址）：系统会去取能直接播的那一段，卡就是能播的。",
          items: { type: "object", properties: { find: { type: "string", enum: FIND_TYPES }, q: { type: "string", description: "搜得到的全名，西方的用原名；org 写机构本身（讲商汤的新模型写商汤科技，不写模型名），开源项目写 GitHub 上的「账号/仓库」；page、video 写原文网址；image 用两到四个英文词，像在图库里搜（heat pump diagram）。" }, name: { type: "string", description: "卡上显示的名字。" } }, required: ["find", "q"] },
        },
        actions: {
          type: "array",
          maxItems: LIMITS.cardActions,
          description: "按钮，最多两个，字不超过 6 个。do：reply 点了等于他说了 value；open 打开 value 里查到过的链接；copy 复制 value；calendar 把 event 加进日历。",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              style: { type: "string", enum: ["primary", "secondary"] },
              do: { type: "string", enum: ["reply", "open", "copy", "calendar"] },
              value: { type: "string" },
            },
            required: ["title", "style", "do"],
            additionalProperties: false,
          },
        },
        event: { type: "object", description: "能加进他日历的日程，配一个 calendar 按钮。", properties: eventProperties, required: ["title", "start"], additionalProperties: false },
        shelf: { type: "string", enum: ["now", "memory", "tools"], description: "除了对话还放到主控台哪一页：now 两周内落在某一天的事；tools 他要留着翻的资料（赛程、行程、清单）。不给就只在对话里。" },
        at: { type: "string", description: "这件事落在哪天，他的本地时间 YYYY-MM-DD；只有它自己有钟点（几点开赛、几点出发、几点截止）才写到分钟 YYYY-MM-DDTHH:mm，写卡的时刻不算。放进「今天」的卡必给。" },
        rank: { type: "integer", description: "1 今天必须办；2 默认；3 看一眼就行。" },
        keepUntil: { type: "string", description: "留在主控台到什么时候，本地时间 YYYY-MM-DDTHH:mm。跨几天的事给最后一天晚上。" },
      },
      required: ["title", "job", "kind"],
      additionalProperties: false,
    },
  },
};

/** show_card 的参数加上 blocks：后台计划写卡用（do、track 的卡点开没有报告，blocks 照写，见 proactive.ts 的 cardSchema）。 */
export function cardParametersWithBlocks(): Record<string, unknown> {
  const parameters = showCardDefinition.function.parameters as { properties: Record<string, unknown> };
  return { ...parameters, properties: { ...parameters.properties, blocks: CARD_BLOCKS_SCHEMA } };
}

/**
 * 校验过的 show_card 参数换成卡片：本地时间按他的时区换算，书补上封面，讲到的真东西取图（face.assets）。
 * 贴纸和物件不由模型挑，从内容推：这件事有自己的钟点就是时钟（App 把它当到点的事），物件用卡面原料里的或按字猜。Sofy 在后台写的卡也走这里
 * （传 patient：没人在等，取图多等一会儿，见 resolve.ts）。
 */
/** 写卡时取素材的选项：取图怎么等（ResolveOptions），能播的东西去哪取（不给就不取视频音频）。 */
export type CardBodyOptions = ResolveOptions;

export async function cardBody(input: ShowCardInput, now: Date, timezone: string, locale: string, resolve: CardBodyOptions = {}): Promise<CardFeedBody> {
  const { keepUntilLocal, atLocal, event: eventInput, ...card } = input;
  let keepUntil: string | undefined;
  if (keepUntilLocal) {
    const at = zonedLocalToDate(keepUntilLocal, timezone);
    if (!at) throw new ToolInputError("keepUntil 的格式应为 YYYY-MM-DDTHH:mm");
    if (at.getTime() > now.getTime()) keepUntil = at.toISOString();
  }
  let at: string | undefined;
  if (atLocal) {
    const parsed = zonedLocalToDate(atLocal, timezone) ?? zonedDateToDate(atLocal, timezone);
    if (!parsed) throw new ToolInputError("at 的格式应为 YYYY-MM-DDTHH:mm 或 YYYY-MM-DD");
    at = parsed.toISOString();
  }
  const event = eventInput ? buildEvent(eventInput, now, timezone, locale).event : undefined;
  const when = atLocal ?? eventInput?.start;
  const clock = when?.match(/T(\d{2}:\d{2})/)?.[1];
  // 钟点贴纸只给到点要做的事和日程（infoFromFace 同一条）。
  const sticker = clock && (card.face?.job === "do" || event) ? { kind: "clock" as const, time: clock } : undefined;
  const objectName: string | undefined = card.face?.object ?? guessObject(`${card.title} ${card.detail ?? ""}`);
  const [blocks, face] = await Promise.all([enrichBookBlocks(card.blocks), card.face ? withAssets(card.face, resolve) : undefined]);
  return {
    type: "card",
    ...card,
    ...(blocks ? { blocks } : {}),
    ...(face ? { face } : {}),
    ...(sticker && !card.sticker ? { sticker } : {}),
    ...(objectName && !card.object ? { object: { name: objectName } } : {}),
    ...(at ? { at } : event ? { at: event.start } : {}),
    ...(keepUntil ? { keepUntil } : {}),
    ...(event ? { event } : {}),
  };
}

/** 按钮上、配图里的网址只留认得的（查到过的、他发来的，见 finds.ts）：打开认不得的网址的按钮、取不该取的网页的图都不要。 */
export function keepCardLinks<T extends Pick<ShowCardInput, "actions" | "face">>(card: T, known: string[]): T {
  const { actions: given, ...rest } = card;
  const actions = given?.filter((action) => action.do !== "open" || (action.value !== undefined && isKnownUrl(action.value, known)));
  const finds = card.face?.finds?.filter((find) => !URL_FINDS.includes(find.find) || isKnownUrl(find.q, known));
  const face = card.face ? { ...card.face, ...(finds ? { finds } : {}) } : undefined;
  return { ...rest, ...(face ? { face } : {}), ...(actions?.length ? { actions } : {}) } as T;
}

/** 卡上讲到的真东西去取图，取到的放进 face.assets；取不到卡照样出，排版退回名字。 */
async function withAssets(face: CardFace, resolve: ResolveOptions): Promise<CardFace> {
  if (!face.finds?.length) return face;
  const assets = await resolveFinds(face.finds, undefined, resolve);
  return assets.length ? { ...face, assets: assets.map((asset) => ({ ...asset })) } : face;
}

/** 一轮最多连着出几张卡（一组）。 */
const MAX_GROUP = 4;

export const showCardTool = defineTool<ShowCardInput>({
  name: "show_card",
  runsOn: "server",
  definition: () => showCardDefinition,
  parse: parseCard,
  async run(input, { host, turn, now }) {
    // 一轮最多一组：几样东西各自值得点开细看时连着出几张，客户端按 group 排成能左右滑的一组。
    if ((turn.cardsShown ?? 0) >= MAX_GROUP) throw new ToolInputError(`这一轮已经给了 ${MAX_GROUP} 张卡`);
    if (turn.shownCard && !turn.cardGroup) throw new ToolInputError("这一轮已经给过一张卡了");
    turn.cardGroup ??= crypto.randomUUID().slice(0, 8);
    const body = await cardBody(keepCardLinks(input, host.knownUrls()), now, host.timezone, host.noteLocale, {});
    const { updated, itemId, card } = host.placeCard({ ...body, group: turn.cardGroup }, turn.fromCard);
    // 卡先以要点的卡面出现；点开以后看的内容另起一次小调用在后台写，写好补到卡上（card-body.ts，回话那一层发起）。
    if (needsBody(card)) turn.cardBodies = [...(turn.cardBodies ?? []), itemId];
    // 点开有报告的卡（带 key 的 know、decide、keep）：报告在后台提前写，他点开就是现成的。
    if (card.report && card.key) turn.reportCards = [...(turn.reportCards ?? []), card.key];
    turn.cardsShown = (turn.cardsShown ?? 0) + 1;
    turn.shownCard = true;
    turn.acted = true;
    return updated
      ? "那张卡已经更新了。你用一句话带过改了什么。"
      : `卡片已经摆在他面前了${input.shelf ? "，也放到了他的主控台" : ""}。你用一句话带过，别把卡上的内容再念一遍。`;
  },
});

export const removeCardTool = defineTool<{ key: string }>({
  name: "remove_card",
  runsOn: "server",
  definition: () => ({
    type: "function",
    function: {
      name: "remove_card",
      description:
        "把一张卡从他的主控台撤掉：他说那件事取消了、不去了、已经办完了，或者卡上的事已经过时。key 见系统提示里\"主控台上现在有的卡\"。在追的事结束了用 track_goal 的 done，不用这个。",
      parameters: { type: "object", properties: { key: { type: "string" } }, required: ["key"], additionalProperties: false },
    },
  }),
  parse: (args) => ({ key: text(args, "key", LIMITS.cardKey) }),
  async run(input, { host, turn, now }) {
    if (input.key.startsWith("goal-")) throw new ToolInputError("在追的事用 track_goal 把 done 设成 true");
    const card = host.shelfCards().find((candidate) => candidate.key === input.key);
    if (!card) throw new ToolInputError(`主控台上没有 key 为 ${input.key} 的卡`);
    host.putCard({ ...card, keepUntil: now.toISOString() });
    host.note("xmark.circle", host.msg("note.cardRemoved", { title: noteLine(card.title) }));
    turn.acted = true;
    if (!card.event?.added) return "从主控台撤掉了。用一句话说一声就好。";
    // 之前写进了他手机的日历：一起删掉，删没删成如实说。
    if (!card.event.eventId) return "从主控台撤掉了。它之前写进了他手机的日历，但那时没记下是哪一条，删不掉，跟他说一声要他自己在日历里删。";
    const removed = await removeFromPhoneCalendar(host, card.event.eventId);
    return `从主控台撤掉了。${describeRemoval(removed, "他手机日历里那条")}${removed.ok ? "用一句话说一声就好。" : "照实跟他说。"}`;
  },
});

export const offerChoicesTool = defineTool<{ options: string[]; details?: string[] }>({
  name: "offer_choices",
  runsOn: "server",
  definition: () => ({
    type: "function",
    function: {
      name: "offer_choices",
      description:
        "在你这句话下面给他两三个可以直接点的选项，点了就等于他说了那句话。只在需要他拍板、而且选项很明确时用；开放的问题不用。一轮最多用一次。选项只是他的快捷回复，你自己的话照样要说完整、有内容，不要提选项本身（比如\"这几个你挑一个\"）。" +
        "只有一种情况给 details：你排了两三个方案，他挑一个带走（比如三种练法、三条路线）。这时 options 写方案名，details 每个写一句这个方案是什么，App 会画成一排票根；他挑了哪个，你就把那个方案做成卡放进「今天」。普通的是非、快捷回复不给 details。",
      parameters: {
        type: "object",
        properties: {
          options: {
            type: "array",
            minItems: 2,
            maxItems: LIMITS.choices,
            description: "第一个是你推荐的。",
            items: { type: "string", description: `用他的口吻写，像他会说的话，比如"先演练一下""够了"。不超过 ${LIMITS.choiceTitle} 字。` },
          },
          details: {
            type: "array",
            maxItems: LIMITS.choices,
            description: "只在他从几个方案里挑一个带走时给，和 options 一一对应。",
            items: { type: "string", description: `一句话说清这个方案：几点、多久、做什么。不超过 ${LIMITS.choiceDetail} 字。` },
          },
        },
        required: ["options"],
        additionalProperties: false,
      },
    },
  }),
  parse(args) {
    const { options } = args;
    if (!Array.isArray(options) || options.length < 2 || options.length > LIMITS.choices) throw new ToolInputError(`options 要有 2 到 ${LIMITS.choices} 个`);
    const titles = options.map((option: unknown) => text({ option }, "option", LIMITS.choiceTitle));
    if (new Set(titles).size !== titles.length) throw new ToolInputError("选项不能重复");
    if (args.details === undefined) return { options: titles };
    if (!Array.isArray(args.details) || args.details.length !== titles.length) throw new ToolInputError("details 要和 options 一样多，一一对应");
    const details = args.details.map((detail: unknown) => text({ detail }, "detail", LIMITS.choiceDetail));
    return { options: titles, details };
  },
  async run(input, { host, turn }) {
    if (turn.offeredChoices) throw new ToolInputError("这一轮已经给过选项了");
    const choices: Choice[] = input.options.map((title, index) => ({
      id: crypto.randomUUID(),
      title,
      ...(input.details ? { detail: input.details[index] } : {}),
      emphasis: index === 0 ? "primary" : "secondary",
    }));
    host.post({ type: "choices", choices });
    turn.offeredChoices = true;
    turn.acted = true;
    return "选项已经摆在他面前了。说完你这句就停，等他选。";
  },
});

function parseBlock(raw: Record<string, unknown>): CardBlock {
  const detailOf = (item: Record<string, unknown>) => optionalText(item, "detail", LIMITS.cardItemText) ?? optionalText(item, "when", LIMITS.cardItemText);
  switch (raw.type) {
    case "books":
      return {
        type: "books",
        items: list(raw, "items", 1, LIMITS.cardBooks).map((item) => {
          const author = optionalText(item, "author", LIMITS.cardShort);
          const note = optionalText(item, "note", LIMITS.cardItemText) ?? optionalText(item, "detail", LIMITS.cardItemText);
          // 书名号由卡片画，模型带了就去掉。
          const title = (optionalText(item, "title", LIMITS.cardShort) ?? text(item, "text", LIMITS.cardShort)).replace(/^《(.+)》$/, "$1");
          return { title, ...(author ? { author } : {}), ...(note ? { note } : {}) };
        }),
      };
    case "text":
      return { type: "text", text: text(raw, "text", LIMITS.cardText) };
    case "steps":
      return {
        type: "steps",
        items: list(raw, "items", 1, LIMITS.cardItems).map((item) => {
          const detail = detailOf(item);
          return { text: text(item, "text", LIMITS.cardItemText), ...(detail ? { detail } : {}), ...(item.done === true ? { done: true } : {}) };
        }),
      };
    case "list":
      return {
        type: "list",
        items: list(raw, "items", 1, LIMITS.cardItems).map((item) => {
          const detail = detailOf(item);
          const image = optionalText(item, "image", 20);
          return { text: text(item, "text", LIMITS.cardItemText), ...(detail ? { detail } : {}), ...(image ? { image } : {}) };
        }),
      };
    case "facts":
      return { type: "facts", rows: list(raw, "rows", 1, LIMITS.cardFacts).map((row) => ({ label: text(row, "label", 4), value: text(row, "value", LIMITS.cardItemText) })) };
    // times 是第一版的名字，照收。
    case "rows":
    case "times":
      return {
        type: "rows",
        rows: list(raw, "rows", 1, LIMITS.cardItems).map((row) => {
          const detail = detailOf(row);
          return { time: text(row, "time", 8), title: text(row, "title", LIMITS.cardShort), ...(detail ? { detail } : {}) };
        }),
      };
    case "figure": {
      const unit = optionalText(raw, "unit", 6);
      const caption = optionalText(raw, "caption", LIMITS.cardShort);
      return { type: "figure", value: text(raw, "value", 12), ...(unit ? { unit } : {}), ...(caption ? { caption } : {}) };
    }
    case "quote":
      return { type: "quote", who: text(raw, "who", 12), text: text(raw, "text", LIMITS.cardText) };
    default:
      throw new ToolInputError("blocks 里有不认识的 type");
  }
}

/** 点开以后看的内容（blocks）：show_card、计划的卡、另写的正文（card-body.ts）都照这一份校验。没给就是 undefined。 */
export function parseBlocks(args: Record<string, unknown>): CardBlock[] | undefined {
  return Array.isArray(args.blocks) && args.blocks.length ? list(args, "blocks", 1, LIMITS.cardBlocks).map(parseBlock) : undefined;
}

/**
 * 后台写卡时收得宽一点：先照常校验，
 * 字写长了就把标题、说明截在自然的断处，内容块、按钮去掉，再收一次；还不行才算没写成。
 */
export function parseCardLeniently(args: Record<string, unknown>): ShowCardInput {
  try {
    return parseCard(args);
  } catch (error) {
    if (!(error instanceof ToolInputError)) throw error;
    const { blocks: _blocks, actions: _actions, event: _event, ...rest } = args;
    const title = cut(rest.title, LIMITS.cardTitleMax);
    const detail = cut(rest.detail, LIMITS.cardDetail);
    return parseCard({ ...rest, ...(title ? { title } : {}), ...(detail ? { detail } : { detail: undefined }) });
  }
}

export function parseCard(args: Record<string, unknown>): ShowCardInput {
  // subtitle 是第一版的名字，照收。
  const detail = optionalText(args, "detail", LIMITS.cardDetail) ?? optionalText(args, "subtitle", LIMITS.cardDetail);
  const key = optionalText(args, "key", LIMITS.cardKey);
  if (key && !/^[a-z0-9][a-z0-9-]*$/.test(key)) throw new ToolInputError("key 只能用小写字母、数字和短横线");
  if (key?.startsWith("goal-")) throw new ToolInputError("在追的事的卡由 track_goal 更新，不用 show_card");
  const blocks = parseBlocks(args);
  const face = parseFace(args);
  const event = isRecord(args.event) ? parseEvent(args.event) : undefined;
  let primaries = 0;
  const actions: CardAction[] | undefined = Array.isArray(args.actions) && args.actions.length
    ? list(args, "actions", 1, LIMITS.cardActions).map((action, index) => {
        const style = action.style === "primary" ? "primary" : "secondary";
        if (style === "primary" && ++primaries > 1) throw new ToolInputError("一张卡最多一个 primary 按钮");
        const verb = action.do === "open" || action.do === "copy" || action.do === "calendar" ? action.do : "reply";
        const value = optionalText(action, "value", 500);
        if ((verb === "open" || verb === "copy") && !value) throw new ToolInputError(`${verb} 按钮要有 value`);
        if (verb === "open" && value && !/^https?:\/\//.test(value)) throw new ToolInputError("open 的 value 要是 http(s) 链接");
        if (verb === "calendar" && !event) throw new ToolInputError("calendar 按钮要同时给 event");
        return { id: `a${index + 1}`, title: text(action, "title", 6), style, do: verb, ...(value && verb !== "calendar" ? { value } : {}) };
      })
    : undefined;
  if (event && !actions?.some((action) => action.do === "calendar")) throw new ToolInputError("给了 event 就要有一个 do: calendar 的按钮");
  const shelf = args.shelf === "now" || args.shelf === "memory" || args.shelf === "tools" ? args.shelf : undefined;
  const rank = Number(args.rank);
  const keepUntilLocal = optionalText(args, "keepUntil", 32);
  const atLocal = optionalText(args, "at", 32);
  return {
    title: text(args, "title", LIMITS.cardTitleMax),
    ...(detail ? { detail } : {}),
    ...(key ? { key } : {}),
    ...(face ? { face } : {}),
    ...(blocks ? { blocks } : {}),
    ...(actions ? { actions } : {}),
    ...(shelf ? { shelf } : {}),
    ...(Number.isInteger(rank) && rank >= 1 && rank <= 3 ? { rank } : {}),
    ...(keepUntilLocal ? { keepUntilLocal } : {}),
    ...(atLocal ? { atLocal } : {}),
    ...(event ? { event } : {}),
  };
}
