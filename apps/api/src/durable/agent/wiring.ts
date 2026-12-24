import { getAgentByName, type Connection } from "agents";
import type { Memory } from "@sofy/memory";
import { BudgetService } from "../../domains/billing/budget.ts";
import { OutboundService } from "../../domains/channels/service.ts";
import { deliver as deliverToChannel, dropPending as dropChannelPending } from "../../domains/channels/index.ts";
import { GestureService } from "../../domains/conversation/gestures.ts";
import { ReplyService } from "../../domains/conversation/reply.ts";
import { TurnController } from "../../domains/conversation/turn.ts";
import { DeviceService, type ConnectionState } from "../../domains/devices/service.ts";
import { editionId } from "../../domains/edition/edition.ts";
import { EditionService } from "../../domains/edition/service.ts";
import { HealthService } from "../../domains/health/service.ts";
import { TrackedService } from "../../domains/health/tracked-service.ts";
import type { AgentContext, AgentEvents } from "../../domains/kernel/context.ts";
import { EventBus } from "../../domains/kernel/events.ts";
import { MemoryService } from "../../domains/memory/service.ts";
import { FlagService } from "../../domains/ops/flags.ts";
import { PaceService } from "../../domains/pace/service.ts";
import { AgendaService } from "../../domains/proactive/agenda.ts";
import type { ProactiveNeighbours } from "../../domains/proactive/neighbours.ts";
import { PlannerService } from "../../domains/proactive/planner.ts";
import { CalendarReplayService } from "../../domains/reminders/calendar-replay.ts";
import { RemindersService } from "../../domains/reminders/service.ts";
import { ReportsService } from "../../domains/reports/service.ts";
import { ShelfService } from "../../domains/shelf/service.ts";
import { CardTemplater } from "../../domains/shelf/templater.ts";
import { SkillsService } from "../../domains/skills/service.ts";
import { disabledToolNames } from "../../domains/tools/connectors.ts";
import type { ToolHost } from "../../domains/tools/index.ts";
import { sendLiveActivityPush, sendPush } from "../../platform/push.ts";
import { formatLocalISO } from "../../platform/time.ts";
import { spendLedger } from "../spend.ts";
import { walletOf, walletStatusFor } from "../wallet.ts";
import { AgentAccount } from "./account.ts";
import { AgentAdmin } from "./admin.ts";
import { ClientMessages } from "./client-messages.ts";
import { agentContext } from "./context.ts";
import { AgentConversation } from "./conversation.ts";
import { AgentGoals } from "./goals.ts";
import type { AgentHost } from "./host.ts";
import { AgentLifecycle } from "./lifecycle.ts";
import { AgentMeter } from "./meter.ts";
import { editionNeighbours, proactiveNeighbours, replyNeighbours, reportsNeighbours } from "./neighbours.ts";
import { AgentPages } from "./pages.ts";
import { AgentProfile } from "./profile.ts";
import { AgentScan } from "./scan.ts";
import { AgentStores } from "./stores.ts";
import { toolHost } from "./tool-host.ts";
import { AgentToolkit } from "./toolkit.ts";
import { TurnContextBuilder } from "./turn-context.ts";
import { AgentWorlds } from "./worlds.ts";
import { PlayableService } from "../../domains/shelf/playable/service.ts";
import { webSearch } from "../../domains/shelf/playable/search.ts";
import type { WebSource } from "../../domains/ops/trace.ts";
import type { WebAccess } from "../../domains/tools/web.ts";
import { WebCacheStore } from "../../domains/tools/web-cache.ts";

/**
 * SofyAgent 的组合根。实例上的每样东西在这里第一次用时造一次：
 * 领域服务（domains/<域>/，缓存字段以 Domain 结尾）、实例里的部件（durable/agent/*.ts，以 Wiring 结尾）和还没归到服务的 store。
 * 这里不做事，只把谁要谁接上；状态在领域服务里（这一轮回话的状态在 turns）。
 */
export class SofyWiring {
  /** 回话这一轮的状态和排队（domains/conversation/turn.ts）：正在回、说没说出字、被顶掉、点了停止、排着几句、谁在等。 */
  readonly turns = new TurnController();

  private eventBus?: EventBus<AgentEvents>;
  private agentContext?: AgentContext;
  private storesWiring?: AgentStores;
  private profileWiring?: AgentProfile;
  private meterWiring?: AgentMeter;
  private pagesWiring?: AgentPages;
  private toolkitWiring?: AgentToolkit;
  private worldsWiring?: AgentWorlds;
  private turnContextWiring?: TurnContextBuilder;
  private toolHostWiring?: ToolHost;
  private goalsWiring?: AgentGoals;
  private conversationWiring?: AgentConversation;
  private messagesWiring?: ClientMessages;
  private adminWiring?: AgentAdmin;
  private accountWiring?: AgentAccount;
  private scanWiring?: AgentScan;
  private lifecycleWiring?: AgentLifecycle;
  private proactiveWiring?: ProactiveNeighbours;
  private budgetDomain?: BudgetService;
  private flagsDomain?: FlagService;
  private devicesDomain?: DeviceService<Connection>;
  private calendarDomain?: CalendarReplayService;
  private trackedDomain?: TrackedService;
  private gesturesDomain?: GestureService;
  private healthDomain?: HealthService;
  private skillsDomain?: SkillsService;
  private remindersDomain?: RemindersService;
  private shelfDomain?: ShelfService;
  private paceDomain?: PaceService;
  private memoryDomain?: MemoryService;
  private outboundDomain?: OutboundService;
  private replyDomain?: ReplyService;
  private plannerDomain?: PlannerService;
  private agendaDomain?: AgendaService;
  private reportsDomain?: ReportsService;
  private editionDomain?: EditionService;
  private playableDomain?: PlayableService;
  private webCacheStore?: WebCacheStore;
  private templaterDomain?: CardTemplater;

  constructor(readonly host: AgentHost) {}

  // MARK: 底子

  /** 领域之间的事（domains/kernel/events.ts）：SofyAgent 在构造时接上谁听什么。 */
  get events(): EventBus<AgentEvents> {
    return (this.eventBus ??= new EventBus<AgentEvents>());
  }

  /** 交给领域服务的端口（domains/kernel/context.ts）。都是现算的：时区、语言、钱包跟着他变。 */
  get context(): AgentContext {
    return (this.agentContext ??= agentContext(this));
  }

  get stores(): AgentStores {
    return (this.storesWiring ??= new AgentStores(this.host));
  }

  get profile(): AgentProfile {
    return (this.profileWiring ??= new AgentProfile(this.host));
  }

  get meter(): AgentMeter {
    return (this.meterWiring ??= new AgentMeter(this.host, { capped: (caps) => this.budget.noteCaps(caps), charge: (entries) => this.budget.charge(entries), free: () => this.budget.unpaid, blocked: (category) => this.budget.blocked(category) }));
  }

  // MARK: 实例里的部件（durable/agent/）

  get pages(): AgentPages {
    return (this.pagesWiring ??= new AgentPages(this));
  }

  get toolkit(): AgentToolkit {
    return (this.toolkitWiring ??= new AgentToolkit(this));
  }

  get worlds(): AgentWorlds {
    return (this.worldsWiring ??= new AgentWorlds(this));
  }

  get turnContext(): TurnContextBuilder {
    return (this.turnContextWiring ??= new TurnContextBuilder(this));
  }

  /** 工具模块用的接口（见 tools/kit.ts）：只露出它们需要的。 */
  get toolHost(): ToolHost {
    return (this.toolHostWiring ??= toolHost(this));
  }

  get goals(): AgentGoals {
    return (this.goalsWiring ??= new AgentGoals(this));
  }

  get conversation(): AgentConversation {
    return (this.conversationWiring ??= new AgentConversation(this));
  }

  get messages(): ClientMessages {
    return (this.messagesWiring ??= new ClientMessages(this));
  }

  get admin(): AgentAdmin {
    return (this.adminWiring ??= new AgentAdmin(this));
  }

  get account(): AgentAccount {
    return (this.accountWiring ??= new AgentAccount(this));
  }

  get scan(): AgentScan {
    return (this.scanWiring ??= new AgentScan(this));
  }

  get lifecycle(): AgentLifecycle {
    return (this.lifecycleWiring ??= new AgentLifecycle(this));
  }

  // MARK: 领域服务（domains/）

  /** 今天还能花多少（domains/billing/budget.ts）：软上限、全站刹车、钱包、Sofy 主动的那份。 */
  get budget(): BudgetService {
    const { env, name } = this.host;
    return (this.budgetDomain ??= new BudgetService(this.context, {
      caps: () => spendLedger(env).caps(),
      walletStatus: () => walletStatusFor(env, name),
      setExempt: () => walletOf(env, name).setExempt(true),
      charge: (book, cny) => walletOf(env, name).charge(book, cny),
      flagOn: (flag) => this.flags.on(flag),
      spentToday: () => this.meter.traces.spentToday(),
      recentCosts: (kind) => this.meter.traces.recent(10, kind).map((row) => row.cost),
      eveningEditionAhead: (now) => {
        const today = formatLocalISO(now, this.profile.timezone).slice(0, 10);
        return this.profile.active(now) && !this.stores.editions.recent(now, 1).some((edition) => edition.id === editionId(today, "evening"));
      },
    }));
  }

  /** 运行时开关的快照（domains/ops/flags.ts）。 */
  get flags(): FlagService {
    return (this.flagsDomain ??= new FlagService(this.context, () => spendLedger(this.host.env).flagSnapshot(this.host.name)));
  }

  /** 他连着的设备（domains/devices）：在用哪台、交给手机的工具、推送、限流。 */
  get devices(): DeviceService<Connection> {
    const { host } = this;
    return (this.devicesDomain ??= new DeviceService<Connection>(
      this.context,
      {
        all: () => host.connections(),
        id: (connection) => connection.id,
        state: (connection) => (connection.state as ConnectionState | null) ?? {},
        setState: (connection, state) => connection.setState(state),
        send: (connection, message) => host.send(connection, message),
      },
      {
        calendarRemoved: () => disabledToolNames(this.toolkit.connectorOverrides).has("add_event"),
        sendPush: (device, body, extra) => sendPush(host.env, device, body, extra),
        claimPushToken: async (token) => {
          const previous = await host.env.Accounts.get(host.env.Accounts.idFromName("directory")).claimPushToken(token, host.name);
          if (previous) await (await getAgentByName(host.env.SofyAgent, previous)).releasePushToken(token);
        },
      },
    ));
  }

  /** 手机没连着时记下的日历（domains/reminders/calendar-replay.ts）。 */
  get calendar(): CalendarReplayService {
    return (this.calendarDomain ??= new CalendarReplayService(this.context, {
      callDevice: (tool, input) => this.devices.call(tool, input),
      shelfCard: (key, now) => this.shelf.cards(now).find((card) => card.key === key),
      goal: (id) => this.stores.goals.get(id),
      setGoalEvent: (id, field, eventId) => {
        const goal = this.stores.goals.get(id);
        if (goal) this.stores.goals.put({ ...goal, [field]: eventId });
      },
    }));
  }

  /** 他在长期里看的数（domains/health/tracked-service.ts）。 */
  get tracked(): TrackedService {
    return (this.trackedDomain ??= new TrackedService(this.context, () => this.health.store, () => this.context.waitUntil(this.edition.ledgerChanged())));
  }

  /** 表情、拍一拍、收尾的短句（domains/conversation/gestures.ts）。 */
  get gestures(): GestureService {
    return (this.gesturesDomain ??= new GestureService(this.context, { turns: this.turns, spoken: () => this.profile.spoken, replyToLatest: () => this.conversation.replyToLatest() }));
  }

  /** 健康（domains/health）：手表、手机推上来的数据和设备令牌。 */
  get health(): HealthService {
    return (this.healthDomain ??= new HealthService(this.context));
  }

  /** 技能（domains/skills）：排下一次、到点跑、跑完记结果、工具页的列表。 */
  get skills(): SkillsService {
    return (this.skillsDomain ??= new SkillsService(this.context));
  }

  /** 提醒（domains/reminders）：到点说一句、「接下来」的列表。「接下来」里到点原样说的技能从技能那边要。 */
  get reminders(): RemindersService {
    return (this.remindersDomain ??= new RemindersService(this.context, () => this.skills.repeatingReminders()));
  }

  /** 卡和主控台（domains/shelf）：一张卡是哪张、放哪一栏、什么时候收、主控台现在摆着哪些、开机时的几次补齐。 */
  get shelf(): ShelfService {
    // 卡一放上，没套模板的在后台照卡片库的模板套（shelf/templater.ts）：对话、计划、日程、编期写的卡都走这一条。
    return (this.shelfDomain ??= new ShelfService(this.context, (card) => this.templater.schedule(card)));
  }

  /** 找他的节奏（domains/pace）：一天推几次、哪段时间不推，他说的、看出来的。 */
  get pace(): PaceService {
    return (this.paceDomain ??= new PaceService(this.context, {
      memory: () => this.memory.memory,
      recentOutreach: (limit) => this.meter.traces.recentOutreach(limit),
      pushesToday: (now) => this.stores.proactive.sentToday("push", now, this.profile.timezone) + this.stores.editions.pushedToday(now, this.profile.timezone),
      learnedMessage: () => this.memory.learnedMessage(),
    }));
  }

  /** 记忆（domains/memory）：提取、凌晨整理、意图到点、记忆页和偏好页。 */
  get memory(): MemoryService {
    return (this.memoryDomain ??= new MemoryService(this.context, {
      describeEvent: (event) => this.shelf.describeEvent(event),
      pace: { current: (now) => this.pace.current(now), set: (change, userSeq, now) => this.pace.set(change, userSeq, now) },
      taste: () => this.stores.taste,
    }));
  }

  /** 他的记忆本身（@sofy/memory）。 */
  get mind(): Memory {
    return this.memory.memory;
  }

  /** 回话送去哪儿（domains/channels/service.ts）：别的聊天软件、灵动岛上「交给 Sofy」那个活动。谁在等记在 turns 上。 */
  get outbound(): OutboundService {
    const { env } = this.host;
    return (this.outboundDomain ??= new OutboundService(this.context, {
      turns: this.turns,
      deliver: (reply, text) => deliverToChannel(env, reply, this.toolkit.channelBindings[reply.channel] ?? null, text),
      dropPending: (reply) => dropChannelPending(env, reply),
      liveActivity: (target, update) => sendLiveActivityPush(env, target, update),
    }));
  }

  /** 回话（domains/conversation/reply.ts）：拼上下文、流式说、多轮调工具、记忆工具、后台补卡的正文。 */
  get reply(): ReplyService {
    return (this.replyDomain ??= new ReplyService(this.context, replyNeighbours(this)));
  }

  /** 主动这一块要从别的领域拿的（domains/proactive/neighbours.ts）。 */
  get proactiveNeighbours(): ProactiveNeighbours {
    return (this.proactiveWiring ??= proactiveNeighbours(this));
  }

  /** 计划和心跳（domains/proactive/planner.ts）：什么时候想、想什么、怎么想；和做到点的排在同一条队里。 */
  get planner(): PlannerService {
    return (this.plannerDomain ??= new PlannerService(this.context, this.proactiveNeighbours));
  }

  /** 待办到点（domains/proactive/agenda.ts）：写卡、收卡、不打扰地查、主动说一句，盯着的事到点查、当面说、安静了几天的问候。 */
  get agenda(): AgendaService {
    return (this.agendaDomain ??= new AgendaService(this.context, this.proactiveNeighbours));
  }

  /** 卡的报告（domains/reports）：点开现写、后台提前写、同一张只写一篇。 */
  get reports(): ReportsService {
    return (this.reportsDomain ??= new ReportsService(this.context, reportsNeighbours(this)));
  }

  /** 近期一期（domains/edition）：编期、定下来、排卡面、推开头、理主控台的时间、兴趣的后验、给过他的账。 */
  get edition(): EditionService {
    return (this.editionDomain ??= new EditionService(this.context, editionNeighbours(this)));
  }

  /** 每件事能播的东西（domains/shelf/playable）：视频、播客单集、歌的试听，挑卡的样子之前取好存着。 */
  get playable(): PlayableService {
    return (this.playableDomain ??= new PlayableService(this.context, { search: webSearch(this.web("video")) }));
  }

  /**
   * 查资料（tools/web.ts）：每次真发出去都记进他的仪表和全局账本，按谁查的分开记。后台的几处（排卡、找视频、写报告、盯事）
   * 同样的请求几小时内走他自己的缓存（web-cache.ts）；回话里他问的是现在，不走缓存。
   */
  web(source: WebSource): WebAccess {
    const cache = source === "chat" ? undefined : (this.webCacheStore ??= new WebCacheStore(this.host.sql));
    return { env: this.host.env, spent: (use) => this.meter.traces.web(use, source), held: () => this.meter.blocked("search"), ...(cache ? { cache } : {}) };
  }

  /** 卡照卡片库的模板出（domains/shelf/templater.ts）：挑模板、按空位找视频、图、数，填好记在卡上。 */
  get templater(): CardTemplater {
    return (this.templaterDomain ??= new CardTemplater(this.context, { playable: (key, subject, options) => this.playable.ensure(key, subject, options), spoken: () => this.profile.spoken, gone: (key, ids) => this.playable.gone(key, ids), storedMedia: (key) => this.playable.stored(key), ledgerEntries: () => this.tracked.ledgerEntries() }));
  }
}
