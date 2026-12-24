import type { Agent, Connection } from "agents";
import type { ServerMessage } from "@sofy/protocol";
import type { Sql } from "@sofy/sql";
import type { ScheduleCallback } from "../../domains/kernel/context.ts";

/**
 * SofyAgent 交给它的部件的那一点 Durable Object。部件不继承 Agent，
 * 要用实例上的东西都从这里拿：受保护的 env、ctx 和 sql 由 SofyAgent 接出来，SDK 公开的（MCP、定时任务的列表、销毁）在 agent 上。
 */
export interface AgentHost {
  /** 这个实例是谁的（账号 id）。 */
  readonly name: string;
  readonly env: Env;
  readonly ctx: DurableObjectState;
  /** 实例的 SQLite，模板字符串的写法（Agent 的 this.sql）。 */
  readonly sql: Sql;
  /** SDK 公开的那些：MCP、定时任务的列表和撤销、销毁。 */
  readonly agent: Agent<Env>;
  /** 排一个定时任务，到点按名字调 SofyAgent 上的同名方法。返回它的 id。 */
  schedule(when: Date | number, callback: AgentCallback, payload?: unknown): Promise<string>;
  /** 现在连着的设备。 */
  connections(): Connection[];
  send(connection: Connection, message: ServerMessage): void;
  /** 发给他连着的所有设备。 */
  broadcast(message: ServerMessage): void;
}

/**
 * 定时任务到点调的方法名：领域排的（ScheduleCallback）加上实例自己排的几样。线上已经排好的按名字找，改名要兼容旧数据；
 * sofy-agent.ts 里在编译时查过每个名字都是 SofyAgent 上的方法。
 */
export type AgentCallback = ScheduleCallback | "checkin" | "destroySelf" | "closeRevokedConnections";
