import assert from "node:assert/strict";
import { test } from "node:test";
import type { HelloMessage, ServerMessage } from "@sofy/protocol";
import { FakeClock } from "./clock.ts";
import { SofyConnection, type ConnectionStatus } from "./connection.ts";
import type { Channel, ChannelEvents, Dialer } from "./transport.ts";

class FakeLine implements Channel {
  readonly sent: string[] = [];
  closed = false;
  readonly events: ChannelEvents;

  constructor(events: ChannelEvents) {
    this.events = events;
  }

  send(text: string): void {
    if (this.closed) throw new Error("挂了");
    this.sent.push(text);
  }

  close(): void {
    this.closed = true;
  }
}

class FakeDialer implements Dialer {
  readonly lines: FakeLine[] = [];
  dial(events: ChannelEvents): Channel {
    const line = new FakeLine(events);
    this.lines.push(line);
    return line;
  }
  get last(): FakeLine {
    return this.lines[this.lines.length - 1]!;
  }
}

function setup() {
  const clock = new FakeClock();
  const dialer = new FakeDialer();
  const statuses: ConnectionStatus[] = [];
  const messages: ServerMessage[] = [];
  let signedOut = 0;
  let lastSeq = 0;
  const connection = new SofyConnection(
    dialer,
    {
      hello: (): HelloMessage => ({ type: "hello", lastSeq }),
      message: (message) => messages.push(message),
      status: (status) => statuses.push(status),
      signedOut: () => signedOut++,
    },
    clock,
  );
  return {
    clock,
    dialer,
    statuses,
    messages,
    connection,
    signedOut: () => signedOut,
    setLastSeq: (value: number) => {
      lastSeq = value;
    },
  };
}

test("接通先发 hello（带上现在的序号），再收消息；看不懂的跳过，不断开", () => {
  const { dialer, statuses, messages, connection, setLastSeq } = setup();
  connection.start();
  setLastSeq(42);
  dialer.last.events.open();
  assert.deepEqual(statuses, ["connecting", "online"]);
  assert.deepEqual(JSON.parse(dialer.last.sent[0]!), { type: "hello", lastSeq: 42 });
  dialer.last.events.message('{"type":"state","state":{"mode":"reality"}}');
  dialer.last.events.message("不是 JSON");
  dialer.last.events.message('{"no":"type"}');
  assert.deepEqual(messages, [{ type: "state", state: { mode: "reality" } }]);
  assert.equal(connection.send({ type: "stop" }), true);
  assert.equal(dialer.last.sent[1], '{"type":"stop"}');
});

test("握手 8 秒没接通就挂断，按 1、2、4、8、15、15 秒重连", () => {
  const { clock, dialer, connection } = setup();
  connection.start();
  const waits: number[] = [];
  for (let round = 0; round < 6; round++) {
    const before = dialer.lines.length;
    clock.advance(SofyConnection.handshakeMs);
    assert.equal(dialer.lines[before - 1]!.closed, true, "超时的那条挂掉");
    let waited = 0;
    while (dialer.lines.length === before) {
      clock.advance(500);
      waited += 500;
    }
    waits.push(waited);
  }
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 15000, 15000]);
  assert.equal(connection.send({ type: "stop" }), false, "没连上发不出去");
});

test("接通以后退避从头算：再断了 1 秒就重连", () => {
  const { clock, dialer, connection } = setup();
  connection.start();
  dialer.last.events.closed("network");
  clock.advance(1000);
  dialer.last.events.closed("network");
  clock.advance(2000);
  assert.equal(dialer.lines.length, 3);
  dialer.last.events.open();
  dialer.last.events.closed("network");
  clock.advance(1000);
  assert.equal(dialer.lines.length, 4);
});

test("每 20 秒 ping，6 秒内有回音就接着用，没有就挂断重连", () => {
  const { clock, dialer, statuses, connection } = setup();
  connection.start();
  dialer.last.events.open();
  clock.advance(SofyConnection.pingEveryMs);
  assert.equal(dialer.last.sent.at(-1), "ping");
  dialer.last.events.message("pong");
  clock.advance(SofyConnection.pongWithinMs);
  assert.equal(dialer.lines.length, 1, "回了 pong，线还在");
  clock.advance(SofyConnection.pingEveryMs - SofyConnection.pongWithinMs);
  assert.equal(dialer.last.sent.filter((text) => text === "ping").length, 2);
  // 这回 pong 没来，但中间来了别的消息：也算活着。
  dialer.last.events.message('{"type":"state","state":{"mode":"reality"}}');
  clock.advance(SofyConnection.pongWithinMs);
  assert.equal(dialer.lines.length, 1);
  clock.advance(SofyConnection.pingEveryMs - SofyConnection.pongWithinMs);
  clock.advance(SofyConnection.pongWithinMs);
  assert.equal(dialer.lines[0]!.closed, true, "没回音，挂断");
  assert.equal(statuses.at(-1), "offline");
  clock.advance(SofyConnection.firstRetryMs);
  assert.equal(dialer.lines.length, 2);
});

test("回到页面：在等重连就马上连；还连着就 ping，3 秒没回音挂断", () => {
  const { clock, dialer, connection } = setup();
  connection.start();
  dialer.last.events.closed("network");
  connection.wake();
  assert.equal(dialer.lines.length, 2, "不等退避");
  dialer.last.events.open();
  connection.wake();
  assert.equal(dialer.last.sent.at(-1), "ping");
  clock.advance(SofyConnection.wakePongWithinMs);
  assert.equal(dialer.lines[1]!.closed, true);
});

test("登录失效：不再重连，告诉外面", () => {
  const { clock, dialer, connection, signedOut } = setup();
  connection.start();
  dialer.last.events.closed("auth");
  clock.advance(60_000);
  assert.equal(dialer.lines.length, 1);
  assert.equal(signedOut(), 1);
  assert.equal(connection.status, "offline");
});

test("stop 以后不重连，旧线上迟到的回调扔掉", () => {
  const { clock, dialer, messages, connection } = setup();
  connection.start();
  const line = dialer.last;
  line.events.open();
  connection.stop();
  assert.equal(line.closed, true);
  line.events.message('{"type":"state","state":{"mode":"reality"}}');
  line.events.closed("network");
  clock.advance(60_000);
  assert.equal(messages.length, 0);
  assert.equal(dialer.lines.length, 1);
  connection.start();
  assert.equal(dialer.lines.length, 2, "再 start 重新连");
});

test("拨号当场失败也照常退避重连", () => {
  const clock = new FakeClock();
  let dials = 0;
  const statuses: ConnectionStatus[] = [];
  const connection = new SofyConnection(
    {
      dial(events) {
        dials++;
        events.closed("network");
        return { send() {}, close() {} };
      },
    },
    { hello: () => ({ type: "hello", lastSeq: 0 }), message() {}, status: (status) => statuses.push(status), signedOut() {} },
    clock,
  );
  connection.start();
  assert.equal(dials, 1);
  clock.advance(1000);
  assert.equal(dials, 2);
  assert.deepEqual(statuses.slice(0, 3), ["connecting", "offline", "connecting"]);
});
