import type { ClientMessage, FeedBody, ServerMessage } from "@sofy/protocol";

/**
 * 主控台一页的模拟数据（近期、长期、工具、记忆各一份，各写各的文件，互不打架）：
 * 放进对话流的卡、连上以后先推的消息、收到这一页的请求怎么回。
 */
export interface HubMock {
  /** 放进对话流的卡（架在近期、长期的），按 at 插进样张对话里。now 是模拟后端起来的时间。 */
  feedCards?(now: number): { at: number; body: FeedBody }[];
  /** 连上以后、对话流之后先推的（这一期 editions、他在看的数 tracked……）。 */
  onHello?(now: number): ServerMessage[];
  /** 这一页的请求：认得就回要推给这个连接的消息（可以是空的），不认得回 undefined，交给下一份。 */
  handle?(message: ClientMessage, now: number): ServerMessage[] | undefined;
}
