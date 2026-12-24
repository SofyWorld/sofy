import type { ClientMessage, FeedItem, FileRef, NotifyMessage, ServerMessage } from "@sofy/protocol";
import type { MessageValues } from "@sofy/i18n/format";
import type { FeedCache } from "./cache.ts";
import type { Clock } from "./clock.ts";
import type { ConnectionStatus } from "./connection.ts";
import type { Entry, LocalPhoto, Row } from "./feed.ts";
import type { ThingKeep } from "./things/keep.ts";
import type { FinishedGoal } from "./things/long.ts";

/** 首页会弹的几句话（messages/zh-Hans.json 里的 id）。 */
export type HomeText =
  | "chat.notSent"
  | "chat.choiceNotSent"
  | "chat.offlineRetry"
  | "chat.unfinished"
  | "chat.photoLimit"
  | "chat.fileLimit"
  | "chat.fileTooBig"
  | "chat.fileUploading"
  | "chat.fileFailed"
  | "chat.fileOffline";

/** 输入框上方待发的一张照片：已经缩到长边 1280 以内的 JPEG。 */
export interface DraftPhoto extends LocalPhoto {
  id: string;
  /** JPEG 的 base64，发的时候原样带上。 */
  data: string;
}

/** 输入框上方待发的一个文件：选好就开始传，传完拿到 id 才能发。 */
export interface DraftFile {
  id: string;
  name: string;
  size: number;
  state: "uploading" | "ready" | "failed";
  ref?: FileRef;
}

/** 他的名字、头像、给 Sofy 起的名字（服务端存着，每台设备一样）。 */
export interface Profile {
  name?: string;
  sofyName?: string;
  avatar?: { preset?: string; photo?: string };
}

export type ServerMessageOf<T extends ServerMessage["type"]> = Extract<ServerMessage, { type: T }>;

/** 主控台几页的数据，服务端发来就收着，页面打开时用。没收到之前是 undefined。 */
export interface HubData {
  editions?: ServerMessageOf<"editions">;
  upcoming?: ServerMessageOf<"upcoming">;
  memories?: ServerMessageOf<"memories">;
  toolkit?: ServerMessageOf<"toolkit">;
  skills?: ServerMessageOf<"skills">;
  learned?: ServerMessageOf<"learned">;
  tracked?: ServerMessageOf<"tracked">;
  /** 他在追的事（长期页，长期读这份列表）。 */
  goals?: ServerMessageOf<"goals">;
  /** 点开过的卡的详情报告（card_report），按卡的 key。写的时候一段一段换成更长的全文。 */
  reports?: Readonly<Record<string, ServerMessageOf<"card_report">>>;
}

/** 界面拿去画的一帧：只读，变了就换一个新的。 */
export interface HomeSnapshot {
  entries: readonly Entry[];
  /**
   * 主控台用的流：服务端连上时先发的还摆着的卡里，对话这一页没有的（更早写的）排在前面，再接对话（
   * 主控台原来只靠对话最近一页拼，更早写的卡冷启动后就没了）。同一个 key 的卡 buildDigest 只认后面那张。
   */
  hubEntries: readonly FeedItem[];
  rows: readonly Row[];
  status: ConnectionStatus;
  /** 连上以后收到过第一次同步。 */
  synced: boolean;
  /** 摆着的是上次存在本机的那一页，服务端的还没到。 */
  restored: boolean;
  olderAvailable: boolean;
  loadingOlder: boolean;
  /** 连不上已经有一阵了：这时候才说网络不好，平常断了重连都是悄悄的。 */
  networkTrouble: boolean;
  /** Sofy 在回话（还没出字或者字还在吐），发送键变成停止。 */
  replying: boolean;
  /** 他说完话、Sofy 还没出字，或者回话中途停住了一会儿：末尾显示正在输入。 */
  showsTyping: boolean;
  /** 正在输入跟在 Sofy 自己的话后面，和上一条靠得近一些。 */
  typingFollowsSofy: boolean;
  /** Sofy 这一轮在先想一想再回，正在输入那里写「在想」。 */
  thinking: boolean;
  /** Sofy 这句没回上来：末尾一行「没回上来，重试」。 */
  replyFailed: boolean;
  /** 本机没存过、服务端的那页也还没到：对话区先摆几条占位的气泡。 */
  showsSkeleton: boolean;
  toast: string | null;
  draftPhotos: readonly DraftPhoto[];
  draftFiles: readonly DraftFile[];
  profile: Profile;
  hub: HubData;
  /** 他收起过封面的那几期：封面不再摆，这一期的卡照旧在。 */
  hiddenEditions: ReadonlySet<string>;
  /** 今天里置顶的卡（ThingCard.id），后置顶的在前。记在这台设备上。 */
  pins: readonly string[];
  /** 他在长期页上结束（做成）的事，新的在前：回顾按它出「做完」的成就。记在这台设备上。 */
  finished: readonly FinishedGoal[];
  /** 主控台里点了「跟 Sofy 说」这类：收起主控台后把开头写进输入框，光标停在后面。tick 每次加一，输入框看到它变了才写。 */
  prefill: { text: string; tick: number } | null;
  /** 对话里新来一条（不是补字）加一。 */
  arrivalTick: number;
  /** 流式每贴一段字加一：对话跟着长高的气泡往下走。 */
  revealTick: number;
  /** 整页摆上（本机存的那页，或者服务端给的最近一页）加一：直接落在最新一条上。 */
  landingTick: number;
  /** 顶栏的 Sofy 被拍了一下（他拍她，或者她拍回他），头像晃一下。 */
  nudgeTick: number;
}

export interface HomeDeps {
  /** 发一条给服务端。没连上返回 false。 */
  send(message: ClientMessage): boolean;
  /** 首页弹的话，按他的语言。 */
  text(id: HomeText, values?: MessageValues): string;
  clock?: Clock;
  /** 这个号的对话在本机的快照。 */
  cache?: FeedCache;
  /** 传一个文件，拿到 id。 */
  upload?(file: Blob, name: string): Promise<FileRef>;
  /** 页面开着但他没在看时，Sofy 来找他：弹系统通知。 */
  notify?(message: NotifyMessage): void;
  /** 他点了连接一个要登录账号的插件（Notion）：服务端给了对方的授权页，或者一句连不了的原因。 */
  accountAuth?(message: Extract<ServerMessage, { type: "account_auth" }>): void;
  newId?(): string;
  /** 置顶、结束的事记在这台设备上；没给就只在这次打开里记着。 */
  keep?: ThingKeep;
}

/** 文件最大 20MB（和服务端一样）。 */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
