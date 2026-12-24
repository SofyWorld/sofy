import { ApiError, type SofyApi } from "./api.ts";

/** 一条接通了的线：发一段字、挂断。挂断以后不再有任何回调。 */
export interface Channel {
  send(text: string): void;
  close(): void;
}

export interface ChannelEvents {
  /** 接通了，可以发 hello。 */
  open(): void;
  message(text: string): void;
  /** 断了。auth：登录失效，重连也没用；network：网络断了、服务器出错，过一会儿再连。 */
  closed(reason: "auth" | "network"): void;
}

/**
 * 怎么接通他的 Sofy。现在是 WebSocket 加入场券；以后私有模式里他的 Sofy 在自己的服务器上，
 * 可以换成端到端加密的中转，连接的其余部分（hello、心跳、重连）不用动。
 */
export interface Dialer {
  dial(events: ChannelEvents): Channel;
}

/** 浏览器 WebSocket 里用到的那几样，测试里换成假的。 */
export interface SocketLike {
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send(data: string): void;
  close(): void;
}

const OPEN = 1;

/**
 * WebSocket 加入场券：浏览器的 WebSocket 加不了 Authorization 头，先用 token 换一张一分钟内有效的入场券，放在地址里连。
 * 换券时 401 就是登录失效；WebSocket 本身连不上看不到状态码，一律当网络问题，下次换券时自然见分晓。
 */
export class SocketDialer implements Dialer {
  private readonly api: SofyApi;
  private readonly open: (url: string) => SocketLike;

  constructor(api: SofyApi, open: (url: string) => SocketLike = (url) => new WebSocket(url) as unknown as SocketLike) {
    this.api = api;
    this.open = open;
  }

  dial(events: ChannelEvents): Channel {
    let socket: SocketLike | null = null;
    let done = false;
    const finish = (reason: "auth" | "network") => {
      if (done) return;
      done = true;
      events.closed(reason);
    };
    this.api.ticket().then(
      (ticket) => {
        if (done) return;
        socket = this.open(this.api.socketURL(ticket));
        socket.onopen = () => {
          if (!done) events.open();
        };
        socket.onmessage = (event) => {
          if (!done && typeof event.data === "string") events.message(event.data);
        };
        socket.onclose = () => finish("network");
        // 出错以后浏览器接着会发 close，在那里收尾。
        socket.onerror = () => {};
      },
      (error: unknown) => finish(error instanceof ApiError && error.status === 401 ? "auth" : "network"),
    );
    return {
      send(text) {
        if (done || socket?.readyState !== OPEN) throw new Error("没连上");
        socket.send(text);
      },
      close() {
        done = true;
        if (socket) {
          socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
          socket.close();
        }
      },
    };
  }
}
