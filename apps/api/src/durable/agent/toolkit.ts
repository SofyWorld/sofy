import type { Connection } from "agents";
import { localDay } from "@sofy/memory";
import { channelConfigured, channelLinkUrl, CHANNEL_IDS, isChannel, type ChannelBinding, type ChannelId } from "../../domains/channels/index.ts";
import { ACCOUNTS, connectedPage, mcpResultText, mcpTool, publicOrigin, type McpToolInfo } from "../../domains/connectors/account-connectors.ts";
import { CONNECTORS, connectorViews, disabledToolNames, LINKED_CONNECTORS, type ConnectorOverrides } from "../../domains/tools/connectors.ts";
import type { Tool } from "../../domains/tools/index.ts";
import { cachedWorkCalendar, describeComingDays, loadWorkCalendar, type WorkCalendar } from "../../platform/days.ts";
import { log } from "../../platform/log.ts";
import { t, type MessageId } from "../../platform/messages.ts";
import type { SofyWiring } from "./wiring.ts";

/**
 * 工具页：开关、账号插件（Notion 这类远程 MCP）、别的聊天软件，
 * 和跟着开关走的「日子」（工作日、假期、节气）。
 */
export class AgentToolkit {
  constructor(private readonly wiring: SofyWiring) {}

  /** 开机时：账号插件登录完跳回 App 的那一页、连上断开时工具页跟着变。 */
  start(): void {
    const { mcp } = this.wiring.host.agent;
    // 账号插件（Notion 这类远程 MCP）登录完，对方跳回 /connectors/callback/<他的 id>，SDK 换好令牌后用这一页跳回 App。
    mcp.configureOAuthCallback({ customHandler: (result) => connectedPage(result.serverId ?? "", result.authSuccess, result.authSuccess ? undefined : result.authError) });
    // 连上、断开、工具列好了，工具页都跟着变。
    mcp.onServerStateChanged(() => this.broadcast());
  }

  /** 工具页的目录：聊天软件的密钥没配齐的显示「快做好了」。 */
  views() {
    const { env } = this.wiring.host;
    return connectorViews(this.connectorOverrides, this.wiring.profile.uiLang).map((view) => (isChannel(view.id) && !channelConfigured(env, view.id) ? { ...view, status: "soon" as const } : view));
  }

  /** 工具页的目录发给这一台。 */
  send(connection: Connection): void {
    this.wiring.host.send(connection, { type: "toolkit", connectors: this.views() });
  }

  /** 工具页的目录重发给所有连着的设备（连上、断开账号插件，健康令牌变了……）。 */
  broadcast(): void {
    this.wiring.host.broadcast({ type: "toolkit", connectors: this.views() });
  }

  /** 他在工具页里改过的开关，只存和默认不一样的。 */
  get connectorOverrides(): ConnectorOverrides {
    // 健康数据开没开看有没有连着的设备；账号插件开没开看有没有登录授权过。
    const accounts = Object.fromEntries(Object.keys(ACCOUNTS).map((id) => [id, this.accountLinked(id)]));
    const channels = Object.fromEntries(CHANNEL_IDS.map((id) => [id, Boolean(this.channelBindings[id])]));
    return { ...this.savedOverrides, ...accounts, ...channels, health: this.wiring.health.store.isLinked() };
  }

  private get savedOverrides(): ConnectorOverrides {
    const saved = this.wiring.profile.get("connectors");
    if (!saved) return {};
    try {
      const parsed: unknown = JSON.parse(saved);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
      return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean" && !LINKED_CONNECTORS.has(entry[0])));
    } catch (error) {
      if (error instanceof SyntaxError) return {};
      throw error;
    }
  }

  /** 他在工具页上开、关一样（set_tool）。 */
  set(connection: Connection, id: string, enabled: boolean): void {
    const connector = CONNECTORS.find((item) => item.id === id);
    // 配对设备连的，在这里只能断开（作废所有设备令牌）；连接要在工具页里生成令牌。
    if (connector && LINKED_CONNECTORS.has(connector.id)) {
      if (!enabled) this.wiring.health.revokeAll();
    } else if (connector && isChannel(connector.id)) {
      // 别的聊天软件：连接是去那边认一下他是谁，断开是忘掉那边的账号。
      this.#background(connector.id, enabled ? this.connectChannel(connection, connector.id) : this.disconnectChannel(connector.id));
      return;
    } else if (connector?.via === "account" && ACCOUNTS[connector.id]) {
      // 账号插件：连接是去对方那里登录授权，断开是删掉令牌。
      this.#background(connector.id, enabled ? this.connectAccount(connection, connector.id) : this.disconnectAccount(connector.id));
      return;
    } else if (connector?.kind === "addable") {
      this.wiring.profile.set("connectors", JSON.stringify({ ...this.savedOverrides, [connector.id]: enabled }));
    }
    // 所有设备都更新，另一台手机上开着主控台也跟着变。
    this.broadcast();
  }

  #background(connector: string, work: Promise<void>): void {
    work.catch((error: unknown) => log.error("toolkit.set_failed", { connector }, error));
  }

  // MARK: 账号插件（account-connectors.ts）

  /** 登录授权过、还连着。正在重连、列工具时也算连着；等他去登录、登录失败的不算。 */
  accountLinked(id: string): boolean {
    const server = ACCOUNTS[id] ? this.wiring.host.agent.getMcpServers().servers[id] : undefined;
    return Boolean(server && server.state !== "authenticating" && server.state !== "failed");
  }

  /** 他点了「连接」：交给 SDK 发起授权，授权地址发给这台设备，App 打开登录窗口。已经授权过的直接连上。 */
  private async connectAccount(connection: Connection, id: string): Promise<void> {
    const account = ACCOUNTS[id];
    if (!account) return;
    const { host } = this.wiring;
    try {
      const result = await host.agent.addMcpServer(id, account.url, { id, callbackHost: publicOrigin(host.env), callbackPath: `/connectors/callback/${host.name}` });
      if (result.state === "authenticating") host.send(connection, { type: "account_auth", connector: id, url: result.authUrl });
      else this.broadcast();
    } catch (error) {
      log.error("accounts.connect_failed", { connector: id }, error);
      host.send(connection, { type: "account_auth", connector: id, error: t(this.wiring.profile.uiLang, "connector.account.failed") });
    }
  }

  private async disconnectAccount(id: string): Promise<void> {
    const { agent } = this.wiring.host;
    if (agent.getMcpServers().servers[id]) await agent.removeMcpServer(id);
    this.broadcast();
  }

  /** 连着的账号插件交给模型的工具：只挑名字对得上的几样（Notion 是读写页面的四样）。 */
  accountTools(): Tool[] {
    const { mcp } = this.wiring.host.agent;
    const tools: Tool[] = [];
    for (const [id, account] of Object.entries(ACCOUNTS)) {
      if (!this.accountLinked(id)) continue;
      const label = t("zh-Hans", `connector.${id}.title` as MessageId);
      for (const info of mcp.listTools({ serverId: id })) {
        if (!account.tools.test(info.name)) continue;
        tools.push(mcpTool(info as McpToolInfo, async (name, args) => mcpResultText(await mcp.callTool({ serverId: id, name, arguments: args })), label));
      }
    }
    return tools;
  }

  // MARK: 别的聊天软件（channels/）

  /** 连着的聊天软件，回话往哪儿送（存在 profile 里）。 */
  get channelBindings(): Partial<Record<ChannelId, ChannelBinding>> {
    const saved = this.wiring.profile.get("channels");
    if (!saved) return {};
    try {
      const parsed = JSON.parse(saved) as Partial<Record<ChannelId, ChannelBinding>>;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      log.error("channels.bindings_unreadable", {}, error);
      return {};
    }
  }

  private saveChannelBindings(bindings: Partial<Record<ChannelId, ChannelBinding>>): void {
    this.wiring.profile.set("channels", Object.keys(bindings).length ? JSON.stringify(bindings) : "");
  }

  /** 他点了「连接」：开一个连接码，连接地址交给 App 用系统登录窗口打开（和账号插件同一条路）。 */
  private async connectChannel(connection: Connection, id: ChannelId): Promise<void> {
    const { host } = this.wiring;
    const fail = () => host.send(connection, { type: "account_auth", connector: id, error: t(this.wiring.profile.uiLang, "connector.account.failed") });
    if (!channelConfigured(host.env, id)) return fail();
    try {
      const directory = host.env.Accounts.get(host.env.Accounts.idFromName("directory"));
      const code = await directory.issueChannelCode(id, host.name);
      if (!code) return fail();
      host.send(connection, { type: "account_auth", connector: id, url: channelLinkUrl(host.env, id, code) });
    } catch (error) {
      log.error("channels.connect_failed", { channel: id }, error);
      fail();
    }
  }

  private async disconnectChannel(id: ChannelId): Promise<void> {
    const { host } = this.wiring;
    const { [id]: _gone, ...rest } = this.channelBindings;
    this.saveChannelBindings(rest);
    try {
      await host.env.Accounts.get(host.env.Accounts.idFromName("directory")).unlinkChannel(id, host.name);
    } catch (error) {
      log.error("channels.disconnect_failed", { channel: id }, error);
    }
    this.broadcast();
  }

  /** 那边认出了他（Telegram 点了「开始」、Discord 和 Slack 授权完）：记下回话往哪儿送，工具页上显示连上了。 */
  channelLinked(binding: ChannelBinding): void {
    this.saveChannelBindings({ ...this.channelBindings, [binding.channel]: binding });
    this.broadcast();
  }

  // MARK: 日子（days.ts）

  /** 他所在地区今年和明年的工作日、假期（days.ts）。取不到放假数据时只按周一到周五，从不报错。 */
  workCalendar(now: Date): Promise<WorkCalendar> {
    const year = Number(localDay(now, this.wiring.profile.timezone).slice(0, 4));
    return loadWorkCalendar(this.wiring.profile.region, [year, year + 1]);
  }

  /** 每轮带给模型的日子：今天农历几号、一个月里的节气、两个月里的假期和调休。说中文的才写农历。他关了「日子」就不给。 */
  async daysNote(now: Date): Promise<string> {
    return this.describeDays(await this.workCalendar(now), now);
  }

  /** 同上，不等网（后台计划的输入是同步拼的）。 */
  daysNoteNow(now: Date): string {
    const year = Number(localDay(now, this.wiring.profile.timezone).slice(0, 4));
    return this.describeDays(cachedWorkCalendar(this.wiring.profile.region, [year, year + 1]), now);
  }

  private describeDays(calendar: WorkCalendar, now: Date): string {
    if (disabledToolNames(this.connectorOverrides).has("look_up_days")) return "";
    const { profile } = this.wiring;
    return `日子（排计划、说「放假前」「这周末」时用，别为了显得知道专门提）：\n${describeComingDays(calendar, localDay(now, profile.timezone), profile.spoken.startsWith("zh"))}`;
  }
}
