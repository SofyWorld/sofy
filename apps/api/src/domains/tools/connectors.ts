import type { Lang } from "@sofy/i18n/lang";
import type { ConnectorView } from "@sofy/protocol";
import { t, type MessageId } from "../../platform/messages.ts";

/**
 * 插件目录。只放接了外部能力的：联网的服务、要手机授权的日历和定位、开源的资料库。
 * Sofy 自己就会的（到点提醒、看照片、说话）不算插件，不列。一项插件打包一组工具，他在主控台的工具页里连接、断开；
 * 断开了的，这些工具就不交给模型。要手机授权的，授权状态由手机自己查，没授权时从工具页直接发起系统授权。
 * 不用他操心的（节假日、资料库、词典：免费、开源、不碰他的数据）是自带的，一直开着，工具页上只写它让 Sofy 多会了什么。
 * 按管什么分组（时间和安排、查资料、身体和身边、你的账号），工具页和插件市场都照这个顺序排。
 * 给他看的字在字表里（connector.*），跟着手机的语言，和工具页上 App 自己的字一致。
 */

/** 插件按管什么分组，目录里的先后就是工具页上的先后。 */
export const CONNECTOR_GROUPS = ["time", "lookup", "around", "accounts"] as const;
export type ConnectorGroup = (typeof CONNECTOR_GROUPS)[number];

const GROUP_TITLES: Record<ConnectorGroup, MessageId> = {
  time: "connector.group.time",
  lookup: "connector.group.lookup",
  around: "connector.group.around",
  accounts: "connector.group.accounts",
};
export interface Connector {
  id: string;
  title: MessageId;
  blurb: MessageId;
  /** 谁提供的：品牌名原样写（DeepSeek、iPhone），要翻的写字表里的 id。 */
  by: { brand: string } | { message: MessageId };
  symbol: string;
  /** 工具页上画的黏土物件（App 的 ClayObject 名字）。新插件在这里定，不用等 App 发版。 */
  object: string;
  abilities: MessageId[];
  privacy?: MessageId;
  /** 这项能力包含的工具名。 */
  tools: string[];
  group: ConnectorGroup;
  /** addable 能连能断；builtin 自带、一直开着；soon 还没做好。 */
  kind: "addable" | "builtin" | "soon";
  /** 怎么连，见协议里的 ConnectorView.via。 */
  via: ConnectorView["via"];
  /** 新用户默认开着。 */
  defaultOn?: boolean;
  permission?: ConnectorView["permission"];
}

/** 配对设备连的（via link）：开没开看有没有连着的设备，不看开关（见 SofyAgent.connectorOverrides）。 */
export const LINKED_CONNECTORS = new Set(["health"]);

/** 目录按加进来的先后写；CONNECTORS 按组排好（同组里照原来的先后）。 */
const CATALOG: Connector[] = [
  {
    id: "web",
    group: "lookup",
    title: "connector.web.title",
    blurb: "connector.web.blurb",
    by: { brand: "DeepSeek" },
    symbol: "globe",
    object: "globe",
    abilities: ["connector.web.ability1", "connector.web.ability2"],
    privacy: "connector.web.privacy",
    tools: ["search_web", "read_page"],
    via: "service",
    kind: "addable",
    defaultOn: true,
  },
  {
    id: "calendar",
    group: "time",
    title: "connector.calendar.title",
    blurb: "connector.calendar.blurb",
    by: { brand: "iPhone" },
    symbol: "calendar",
    object: "calendar",
    abilities: ["connector.calendar.ability1", "connector.calendar.ability2", "connector.calendar.ability3", "connector.calendar.ability4"],
    privacy: "connector.calendar.privacy",
    tools: ["add_event"],
    via: "device",
    kind: "addable",
    defaultOn: true,
    permission: "calendar",
  },
  {
    id: "location",
    group: "around",
    title: "connector.location.title",
    blurb: "connector.location.blurb",
    by: { brand: "iPhone" },
    symbol: "location",
    object: "pin",
    abilities: ["connector.location.ability1", "connector.location.ability2"],
    privacy: "connector.location.privacy",
    tools: ["get_location"],
    via: "device",
    kind: "addable",
    defaultOn: true,
    permission: "location",
  },
  {
    id: "health",
    group: "around",
    title: "connector.health.title",
    blurb: "connector.health.blurb",
    by: { message: "device.watch" },
    symbol: "heart.text.square",
    object: "heart",
    abilities: ["connector.health.ability1", "connector.health.ability2", "connector.health.ability3"],
    privacy: "connector.health.privacy",
    // track_metric 不跟着手表走：他在对话里报的数（读书、花钱、心情）没连手表也要记。
    tools: ["read_health"],
    via: "link",
    kind: "addable",
  },
  {
    id: "days",
    group: "time",
    title: "connector.days.title",
    blurb: "connector.days.blurb",
    by: { message: "connector.days.by" },
    symbol: "calendar.badge.clock",
    object: "moon",
    abilities: ["connector.days.ability1", "connector.days.ability2", "connector.days.ability3"],
    privacy: "connector.days.privacy",
    tools: ["look_up_days"],
    via: "service",
    kind: "builtin",
  },
  {
    id: "library",
    group: "lookup",
    title: "connector.library.title",
    blurb: "connector.library.blurb",
    by: { message: "connector.library.by" },
    symbol: "books.vertical",
    object: "ticket",
    abilities: ["connector.library.ability1", "connector.library.ability2", "connector.library.ability3"],
    privacy: "connector.library.privacy",
    tools: ["look_up_title"],
    via: "service",
    kind: "builtin",
  },
  {
    id: "dictionary",
    group: "lookup",
    title: "connector.dictionary.title",
    blurb: "connector.dictionary.blurb",
    by: { message: "connector.dictionary.by" },
    symbol: "character.book.closed",
    object: "book",
    abilities: ["connector.dictionary.ability1", "connector.dictionary.ability2", "connector.dictionary.ability3"],
    privacy: "connector.dictionary.privacy",
    tools: ["look_up_word", "exam_words", "look_up_poem"],
    via: "service",
    kind: "builtin",
  },
  {
    id: "reminders-app",
    group: "time",
    title: "connector.reminders.title",
    blurb: "connector.reminders.blurb",
    by: { brand: "iPhone" },
    symbol: "checklist",
    object: "checklist",
    abilities: ["connector.reminders.ability1"],
    tools: [],
    via: "device",
    kind: "soon",
  },
  {
    id: "places",
    group: "around",
    title: "connector.places.title",
    blurb: "connector.places.blurb",
    by: { message: "connector.places.by" },
    symbol: "map",
    object: "pin",
    abilities: ["connector.places.ability1", "connector.places.ability2"],
    tools: [],
    via: "device",
    kind: "soon",
  },
  {
    id: "notion",
    group: "accounts",
    title: "connector.notion.title",
    blurb: "connector.notion.blurb",
    by: { brand: "Notion" },
    symbol: "doc.text",
    object: "document",
    abilities: ["connector.notion.ability1", "connector.notion.ability2"],
    privacy: "connector.notion.privacy",
    tools: [],
    via: "account",
    kind: "addable",
  },
  {
    id: "telegram",
    group: "accounts",
    title: "connector.telegram.title",
    blurb: "connector.telegram.blurb",
    by: { brand: "Telegram" },
    symbol: "paperplane",
    object: "envelope",
    abilities: ["connector.telegram.ability1", "connector.telegram.ability2"],
    privacy: "connector.telegram.privacy",
    // 不是给模型的工具，是另一个说话的入口（channels/）。
    tools: [],
    via: "account",
    kind: "addable",
  },
  {
    id: "discord",
    group: "accounts",
    title: "connector.discord.title",
    blurb: "connector.discord.blurb",
    by: { brand: "Discord" },
    symbol: "gamecontroller",
    object: "gamepad",
    abilities: ["connector.discord.ability1", "connector.discord.ability2"],
    privacy: "connector.discord.privacy",
    // 不是给模型的工具，是另一个说话的入口（channels/）。
    tools: [],
    via: "account",
    kind: "addable",
  },
  {
    id: "slack",
    group: "accounts",
    title: "connector.slack.title",
    blurb: "connector.slack.blurb",
    by: { brand: "Slack" },
    symbol: "number",
    object: "briefcase",
    abilities: ["connector.slack.ability1", "connector.slack.ability2"],
    privacy: "connector.slack.privacy",
    // 不是给模型的工具，是另一个说话的入口（channels/）。
    tools: [],
    via: "account",
    kind: "addable",
  },
];

export const CONNECTORS: Connector[] = [...CATALOG].sort((a, b) => CONNECTOR_GROUPS.indexOf(a.group) - CONNECTOR_GROUPS.indexOf(b.group));

/** 他的开关存成"和默认不一样的那几项"，以后加新能力按默认值走，不用迁移。 */
export type ConnectorOverrides = Record<string, boolean>;

export function isConnectorOn(connector: Connector, overrides: ConnectorOverrides): boolean {
  if (connector.kind === "soon") return false;
  if (connector.kind === "builtin") return true;
  return overrides[connector.id] ?? connector.defaultOn ?? false;
}

/** 关掉的能力包含的工具名，这些不交给模型。 */
export function disabledToolNames(overrides: ConnectorOverrides): Set<string> {
  return new Set(CONNECTORS.filter((connector) => !isConnectorOn(connector, overrides)).flatMap((connector) => connector.tools));
}

/** 关掉的、可以加回来的能力名，写进系统提示，他要用时 Sofy 好说去哪开。用他手机的语言，和他工具页上看到的名字一样。 */
export function disabledConnectorTitles(overrides: ConnectorOverrides, lang: Lang): string[] {
  return CONNECTORS.filter((connector) => connector.kind === "addable" && connector.via !== "account" && !LINKED_CONNECTORS.has(connector.id) && !isConnectorOn(connector, overrides)).map((connector) => t(lang, connector.title));
}

/** 工具页上的能力目录，用手机的语言。 */
export function connectorViews(overrides: ConnectorOverrides, lang: Lang): ConnectorView[] {
  return CONNECTORS.map((connector) => ({
    id: connector.id,
    title: t(lang, connector.title),
    blurb: t(lang, connector.blurb),
    by: "brand" in connector.by ? connector.by.brand : t(lang, connector.by.message),
    symbol: connector.symbol,
    object: connector.object,
    abilities: connector.abilities.map((ability) => t(lang, ability)),
    ...(connector.privacy ? { privacy: t(lang, connector.privacy) } : {}),
    via: connector.via,
    group: connector.group,
    groupTitle: t(lang, GROUP_TITLES[connector.group]),
    status: connector.kind === "soon" ? "soon" : connector.kind === "builtin" ? "builtin" : isConnectorOn(connector, overrides) ? "on" : "off",
    ...(connector.permission ? { permission: connector.permission } : {}),
  }));
}
