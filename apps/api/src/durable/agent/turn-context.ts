import { buildTurnContext, type TurnContext } from "@sofy/memory";
import type { FileRef } from "@sofy/protocol";
import { contextDayKey, contextDayStart, parseAnchor } from "../../domains/conversation/context-day.ts";
import { CRISIS_SENT_NOTE, isCrisisReply } from "../../domains/conversation/crisis.ts";
import { buildTurnNotes, contextHead, describeHomecoming, type SofyContext } from "../../domains/conversation/persona.ts";
import { contextWindow } from "../../domains/conversation/reply-tools.ts";
import { describeScenarios, isChildRelation, selectScenarios } from "../../domains/conversation/scenarios/index.ts";
import { SCREEN_ASK_WORDS } from "../../domains/conversation/client-message.ts";
import { describeGoals } from "../../domains/goals/goals.ts";
import { healthSnapshot } from "../../domains/health/health.ts";
import { memoryEmbedder } from "../../domains/memory/memory-adapters.ts";
import { describeThreadsForChat } from "../../domains/proactive/proactive.ts";
import { describeSurroundings } from "../../domains/proactive/surroundings.ts";
import { describeCard } from "../../domains/shelf/card-text.ts";
import { describeSpec, type CardSpec } from "../../domains/shelf/cards/spec.ts";
import type { Card } from "../../domains/shelf/shelf.ts";
import { disabledConnectorTitles, disabledToolNames } from "../../domains/tools/connectors.ts";
import { SCREEN_PLAYBOOK } from "../../domains/tools/screen.ts";
import type { ChatMessage } from "../../platform/llm.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { blockText, CONTINUITY_ITEMS, describeNotes, describePlan, FILE_CONTEXT_CHARS, NEWCOMER_PAGE, unreadableReason } from "./shared.ts";
import type { SofyWiring } from "./wiring.ts";

/**
 * 回话那一轮最多等这句话的向量多久（从开始拼上下文算）。拼别的东西本来就要两三百毫秒，向量多半已经好了；
 * 还没好就不等，只走全文和人名两路。
 */
const QUERY_EMBED_WAIT_MS = 300;
/** 他在别的 App 里按操作按钮把屏幕交过来（say.via = screen）时，放在那句前面的说明。 */
const SCREEN_HANDOFF_NOTE = [
  "（下面这张是他在别的 App 里按了操作按钮交过来的手机屏幕，没打字。他按这一下是想省掉打字，让你替他把这一屏用上。",
  "先想清楚他为什么这时候截这一屏：屏幕上最要紧的是哪样东西，再对上你知道的他（在追的事、在看的数、最近聊的、他的兴趣），对得上就照那件事办。照下面按场景直接办，不用问他要不要：",
  SCREEN_PLAYBOOK,
  "这一轮只办这一屏：不顺带问别的事、不接着聊别的话题，也别评点屏幕上的东西。办完调一次 screen_result，把结果写成他灵动岛上的一块。回话会跟着显示在灵动岛上，两句以内，说办了什么、记在哪了，别照念屏幕上的字。）",
].join("\n");
/** 以前交过来、已经回过的那几屏：只说一声它是怎么来的。 */
const SCREEN_EARLIER_NOTE = "（下面这张是他以前在别的 App 里按操作按钮交过来的屏幕截图）";

/** promise 在 ms 毫秒里有结果就用它，没有就是 null（它照样在后台跑完，结果不要了）。 */
function settleWithin<T>(promise: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([promise, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)))]).finally(() => clearTimeout(timer));
}

/**
 * 拼回话那一轮的上下文：原文、这一轮的动态段、记忆、场景做法。
 * 读遍了实例里的东西（对话流、主控台、在追的事、身体、身边、日子），所以留在 durable 这一层；规则都在 domains/conversation。
 */
export class TurnContextBuilder {
  constructor(private readonly wiring: SofyWiring) {}

  /** 新号：从头到现在他说过的话不到十句。 */
  isNewcomer(): boolean {
    const { feed } = this.wiring.stores;
    const page = feed.recent(NEWCOMER_PAGE);
    if (page.length > 0 && feed.hasBefore(page[0]!.seq)) return false;
    return page.filter((item) => item.body.type === "user").length < 10;
  }

  /**
   * 他是家长：记忆里记着他的孩子，或者在替一个孩子追一件事。看的是记下的东西，不看他这句说了什么。
   * 替别人追的事是通用的（爸妈、伴侣、学生都行），只有那个人是孩子才算家长。
   */
  isParent(): boolean {
    if (this.wiring.mind.people.list().some((person) => isChildRelation(person.relation))) return true;
    return this.wiring.stores.goals.active().some((goal) => goal.who && isChildRelation(goal.who));
  }

  /**
   * 这一天的原文从哪条开始：一天的第一条（他那里凌晨 4 点以后），第一次拼上下文时定下、记在 profile 里，
   * 一天里不再挪（原文只往后加，前缀缓存整天接得上）。以前一段对话收尾、原文就缩回「这一段加 12 条」，第二段第一轮几乎全不命中。
   */
  contextAnchor(now: Date): { day: string; start: Date; seq: number } {
    const start = contextDayStart(now, this.wiring.profile.timezone);
    const day = contextDayKey(now, this.wiring.profile.timezone);
    const saved = parseAnchor(this.wiring.profile.get("context_day"));
    if (saved?.day === day) return { day, start, seq: saved.seq };
    const seq = this.wiring.stores.feed.firstSeqSince(start.toISOString()) ?? this.wiring.stores.feed.lastSeq() + 1;
    this.wiring.profile.set("context_day", JSON.stringify({ day, seq }));
    return { day, start, seq };
  }

  /**
   * 拼这一轮的上下文，按变化快慢排（见 persona.ts 的 contextHead）：全站一样的人设 →（服务商插进来的工具说明）
   * → 一天冻结一次的画像 → 原文之前几段的摘要 → 这一天只往后加的原文（前面再带上前一天最后 CONTINUITY_ITEMS 条）→ 这一轮的动态段 → 他这句话。
   */
  async buildContext(homecoming?: SofyContext["homecoming"], initiative?: string): Promise<{ messages: ChatMessage[]; used: TurnContext["used"]; fromCard?: string; scenarios: string[]; embed?: { ms: number; used: boolean } }> {
    const now = new Date();
    const contextStarted = Date.now();
    const anchor = this.contextAnchor(now);
    // 原文：这一天的全部加上前一天最后 CONTINUITY_ITEMS 条；太长了按 contextWindow 一档一档往后挪（开头不每轮都变）。
    const items = this.wiring.stores.feed.recent(contextWindow(this.wiring.stores.feed.countSince(anchor.seq - 1) + CONTINUITY_ITEMS));
    const lastUser = [...items].reverse().find((item) => item.body.type === "user");
    const fromCard = !initiative && !homecoming && lastUser?.body.type === "user" ? lastUser.body.card : undefined;
    const userText = homecoming
      ? `从《${homecoming.worldTitle}》回来了`
      : lastUser && lastUser.body.type === "user"
        ? lastUser.body.text
        : "";
    // 这句话的向量一开始就算，拼别的东西的同时等它；QUERY_EMBED_WAIT_MS 里等不到就只走全文和人名两路检索，不挡回话。
    const embedder = memoryEmbedder(this.wiring.host.env);
    const vector = userText ? embedder.embed([userText]).then((vectors) => vectors[0] ?? null) : Promise.resolve(null);
    // 提醒列表、节假日和向量同时取，不排队。
    const remindersPromise = this.wiring.reminders.upcoming();
    const daysPromise = this.wiring.toolkit.daysNote(now);
    const messages: ChatMessage[] = [];
    const recentImageTurns = new Set(items.filter((item) => item.body.type === "user" && (item.body.images?.length ?? 0) > 0).slice(-2).map((item) => item.id));
    const recentFileTurns = new Set(items.filter((item) => item.body.type === "user" && (item.body.files?.length ?? 0) > 0).slice(-2).map((item) => item.id));
    const lastUserItem = lastUser ? items.lastIndexOf(lastUser) : -1;
    let crisisSent = false;
    // 这一轮在回他刚交过来的一屏：它怎么办的说明最后放、紧挨着图。
    const screenTurn = !homecoming && !initiative && this.wiring.outbound.screenTurn();
    let screenNote = "";
    for (const [index, item] of items.entries()) {
      const body = item.body;
      switch (body.type) {
        case "user": {
          if (body.card) {
            const card = this.wiring.shelf.cards(now).find((candidate) => candidate.key === body.card) ?? this.wiring.stores.feed.recent(500).map((entry) => entry.body).find((entry): entry is Card => entry.type === "card" && entry.key === body.card);
            messages.push({ role: "system", content: `（下面这句是对方点了卡片${card ? `「${card.title}」` : ""}[key ${body.card}] 上的按钮）` });
          }
          if (body.voiceSeconds) messages.push({ role: "system", content: "（下面这句是他按住说的语音，转出来的字，可能有同音错字）" });
          // 按操作按钮交过来的屏幕：他人在别的 App 里，要的是看懂和记住，不是陪聊。
          // 正在回的这一屏，怎么办的说明放到最后、紧挨着这张图（下面 screenNote）：放在这里会被每轮的说明压在下面，
          // 模型照着那边的「顺带提一句」去聊别的。
          if (body.via === "screen") {
            if (screenTurn && item.id === lastUser?.id) {
              // 他在快捷指令里挑了用法（记账、翻译……）的，只对还没回的这一屏说。
              const ask = this.wiring.outbound.screenAsk(item.id);
              screenNote = ask ? `${SCREEN_HANDOFF_NOTE}\n（这一次他在快捷指令里选了：${SCREEN_ASK_WORDS[ask]}，照这个办，不用再猜场景。）` : SCREEN_HANDOFF_NOTE;
            } else {
              messages.push({ role: "system", content: SCREEN_EARLIER_NOTE });
            }
          }
          // 文件：最近两条带文件的话把文字直接放进来，更早的只给文件名和 id，要看再用 read_file 翻。
          for (const file of body.files ?? []) {
            messages.push({ role: "system", content: this.describeFile(file, recentFileTurns.has(item.id), body.files?.length) });
          }
          // 最近两条带照片的话把照片本身交给模型看；更早的只说发过照片，省 token。
          const images = body.images ?? [];
          if (images.length && recentImageTurns.has(item.id)) {
            messages.push({
              role: "user",
              content: [
                ...(body.text ? [{ type: "text" as const, text: body.text }] : []),
                ...images.flatMap((image) => {
                  const data = this.wiring.stores.image(image.id);
                  return data ? [{ type: "image_url" as const, image_url: { url: `data:image/jpeg;base64,${data}` } }] : [];
                }),
              ],
            });
          } else {
            const attached = [images.length ? `发了 ${images.length} 张照片` : "", body.files?.length ? `发了 ${body.files.length} 个文件` : ""].filter(Boolean).join("，");
            messages.push({ role: "user", content: attached ? `${body.text}${body.text ? " " : ""}（${attached}）` : body.text });
          }
          break;
        }
        case "sofy": {
          const content = body.blocks.map(blockText).join("\n").trim();
          // App 替她发的那条热线（crisis.ts）排在他这句后面：不当成她说的最后一句（DeepSeek 的思考模式要求最后一条是他的话），
          // 改在下面每轮的说明里告诉她发过了。
          if (index > lastUserItem && isCrisisReply(content)) {
            crisisSent = true;
            break;
          }
          if (content) messages.push({ role: "assistant", content });
          // 他点的表情只是个回应，不用回；当作他对这条的态度记着就好。
          if (content && body.userReaction) messages.push({ role: "system", content: `（他在你上面这条上点了 ${body.userReaction}，没说话）` });
          break;
        }
        // 系统小字、选项、邀请、旅程卡片也让模型知道，比如提醒到点了、他刚才是点选项回的话。
        case "note":
          messages.push({ role: "system", content: `（界面小字）${body.text}` });
          break;
        // 拍一拍只是逗一下，不是一句话；记着就好，不用专门回。
        case "nudge":
          messages.push({ role: "system", content: body.from === "user" ? "（他拍了拍你）" : "（你拍了拍他）" });
          break;
        case "choices":
          messages.push({ role: "system", content: `（给他的选项）${body.choices.map((choice) => choice.title).join(" / ")}` });
          break;
        case "invite":
          messages.push({ role: "system", content: `（你发出的邀请：${body.title}，${body.accepted ? "他接受了" : "他还没去"}）` });
          break;
        case "journey":
          messages.push({ role: "system", content: `（他从《${body.worldTitle}》回来了，待了 ${body.minutes} 分钟）` });
          break;
        // 草稿带上全文，他说"改短一点"时你看得到上一份。
        case "draft":
          messages.push({
            role: "system",
            content: `（你写给他的草稿卡片《${body.title}》${body.to ? `，给${body.to}` : ""}${body.subject ? `，主题：${body.subject}` : ""}）\n${body.text}`,
          });
          break;
        case "event":
          messages.push({ role: "system", content: `（你给他的日程卡片：${this.wiring.shelf.describeEvent(body)}）` });
          break;
        case "plan":
          messages.push({ role: "system", content: `（你给他的计划卡《${body.title}》）${describePlan(body)}` });
          break;
        case "notes":
          messages.push({ role: "system", content: `（你给他的整理卡《${body.title}》）${describeNotes(body)}` });
          break;
        case "card":
          // 后台放在主控台上的卡不进对话原文：后台常原地更新它们，夹在原文中间会让这一点往后的前缀缓存全部作废
          //（查到回话首轮只命中几百 token）。它们写在每轮的说明里（describeShelf）。
          if (!body.hubOnly) messages.push({ role: "system", content: `（你给他的卡片）${describeCard(body)}` });
          break;
        case "page":
          // 记得卡上实际画了什么：他接着问「第三个是啥」「打开它」时照着它说，不用再查一遍。
          messages.push({ role: "system", content: `（你递给他的一张卡：${body.ask}${body.status === "ready" && body.spec ? `。卡上：${describeSpec(body.spec as CardSpec)}` : ""}）` });
          break;
        case "document":
          messages.push({ role: "system", content: `（你整理给他的资料《${body.file.name}》[file ${body.file.id}]${body.summary ? `：${body.summary}` : ""}，要看全文用 read_file）` });
          break;
        case "timestamp":
        case "scene":
        case "host":
          break;
      }
    }
    // 回来这件事本身当作他这一轮的"发言"：有的模型（DeepSeek 的思考模式）要求最后一条是用户的话。
    if (homecoming) messages.push({ role: "user", content: `（我从《${homecoming.worldTitle}》回来了）` });
    // 主动开口的这一轮他没说话：理由写成一条系统说明，再放一句占位的"用户发言"，模型才会接着说。
    if (initiative) {
      messages.push({ role: "system", content: `（这一轮是你主动开口，他没有说话。）${initiative}` });
      messages.push({ role: "user", content: "（没说话）" });
    }

    // 每轮都变的部分放在他最后一句话前面：几点了、提醒、这一轮相关的记忆和可以顺带提的事。
    const goals = describeGoals(this.wiring.stores.goals.active(), now, this.wiring.profile.timezone, this.wiring.stores.goals);
    const buttonNote = fromCard
      ? fromCard.startsWith("goal-")
        ? "对方这句是点了在追的事那张卡上的按钮：就在对话里带着做这一步，不另出卡；有进展用 track_goal 更新。"
        : `对方这句是点了卡片 [key ${fromCard}] 上的按钮：接着办的就是这张卡，要改就用同一个 key 更新，办完就 remove_card，除非真是另一件事，不出新卡。`
      : "";
    // 这一轮用得上的场景做法（见 scenarios/）：接他回来的那一轮不给工具，也就不给场景。
    const removedTools = disabledToolNames(this.wiring.toolkit.connectorOverrides);
    const picked = homecoming
      ? []
      : selectScenarios({
          hasImages: lastUser?.body.type === "user" && (lastUser.body.images?.length ?? 0) > 0,
          hasFiles: lastUser?.body.type === "user" && (lastUser.body.files?.length ?? 0) > 0,
          ...(initiative ? { initiative } : {}),
          ...(this.isNewcomer() ? { newcomer: true } : {}),
          ...(this.isParent() ? { parent: true } : {}),
        });
    const scenarios = describeScenarios(picked);
    // 他在长期里看的数，带 id 和今天记了多少：他再报一次时 Sofy 知道往哪记，不重复定义。
    const tracked = `他在长期里看的数：${this.wiring.tracked.store.describe(this.wiring.health.store, formatLocalISO(now, this.wiring.profile.timezone).slice(0, 10))}`;
    // 他今天和昨晚的身体（连了手表才有）：直接放进来，不用每次先调 read_health 多等一轮（「回的是这个人」以后，聊到状态几乎每次都先去读一遍）。
    const body = !removedTools.has("read_health") && this.wiring.health.store.isLinked() && this.wiring.health.store.hasData() ? healthSnapshot(this.wiring.health.store, now, this.wiring.profile.timezone) : "";
    const bodyNote = body ? `他手表最新的样子（背景资料，和话题有关才用，不用每次都提）：\n${body}` : "";
    // 他大概在哪、那里的天气（给过定位才有）：他问要不要带伞时不用先调 get_location 等一轮。
    const place = removedTools.has("get_location") ? "" : describeSurroundings(this.wiring.stores.surroundings, now, this.wiring.profile.timezone, { for: "chat" });
    const placeNote = place ? `他身边（背景资料，和话题有关才用）：\n${place}` : "";
    const recentSaid = items.filter((item) => item.body.type === "user").slice(-3).map((item) => (item.body.type === "user" ? item.body.text : "")).join("\n");
    const crisisNote = crisisSent ? CRISIS_SENT_NOTE : "";
    const deviceNote = initiative ? "" : this.wiring.devices.inUseNote();
    const homecomingNote = homecoming ? describeHomecoming(homecoming) : "";
    const queryVector = userText ? await settleWithin(vector, Math.max(0, QUERY_EMBED_WAIT_MS - (Date.now() - contextStarted))) : null;
    const embed = userText ? { ms: Date.now() - contextStarted, used: queryVector !== null } : undefined;
    const memory = await buildTurnContext(this.wiring.mind, { userText, now, timezone: this.wiring.profile.timezone, queryVector, embedderModel: embedder.model, includeTime: false, dayStart: anchor.start, ...(items[0] ? { segmentsBefore: items[0].seq } : {}), ...(screenNote ? { noIntents: true } : {}) });
    const removedConnectors = disabledConnectorTitles(this.wiring.toolkit.connectorOverrides, this.wiring.profile.uiLang);
    messages.unshift(...contextHead({ portrait: memory.portrait, journeys: this.wiring.worlds.recentJourneys(), ...(removedConnectors.length ? { removedConnectors } : {}), recentSegments: memory.recentSegments }));
    const notes = buildTurnNotes({ now, timezone: this.wiring.profile.timezone, language: this.wiring.profile.spoken, reminders: await remindersPromise, memory: [homecomingNote, crisisNote, deviceNote, goals, tracked, bodyNote, placeNote, await daysPromise, this.wiring.shelf.describe(now), buttonNote, memory.dynamic, initiative || screenNote ? "" : this.wiring.pace.askedNote(now), initiative || screenNote ? "" : describeThreadsForChat(this.wiring.stores.proactive.threads(), recentSaid)].filter(Boolean).join("\n\n"), scenarios });
    const lastUserIndex = messages.map((message) => message.role).lastIndexOf("user");
    const before = lastUserIndex > 0 ? lastUserIndex : messages.length;
    messages.splice(before, 0, { role: "system", content: notes }, ...(screenNote ? [{ role: "system" as const, content: screenNote }] : []));
    return { messages, used: memory.used, ...(fromCard ? { fromCard } : {}), scenarios: picked.map((scenario) => scenario.id), ...(embed ? { embed } : {}) };
  }

  /**
   * 对话里的一个文件交给模型时怎么写：full 的把抽出来的文字放进去（一条消息里几个文件平分 FILE_CONTEXT_CHARS），
   * 否则只给名字和 id。读不出文字的照实说为什么。
   */
  describeFile(file: FileRef, full: boolean, sharing = 1): string {
    const head = `（他发来的文件《${file.name}》[file ${file.id}]${file.pages ? `，${file.pages} 页` : ""}）`;
    if (!full) return `${head}要看内容用 read_file。`;
    const limit = Math.floor(FILE_CONTEXT_CHARS / Math.max(sharing, 1));
    const content = this.wiring.stores.files.text(file.id, 0, limit);
    if (!content?.text.trim()) return `${head}${unreadableReason(file)}`;
    const rest = content.chars - content.text.length;
    const more = rest > 0 ? `\n（后面还有大约 ${rest} 字没放进来。他问到后面的内容时用 read_file 从第 ${content.text.length} 字往后读。）` : "";
    return `${head}下面是文件里的文字，排版已经去掉：\n${content.text}${more}`;
  }
}
