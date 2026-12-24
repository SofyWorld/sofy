import { getAgentByName } from "agents";

/**
 * token 的版本号。滑动续期以后一张有效的 token 能一直续下去，所以要能作废：
 * - 每个人一个版本号，存在他自己的 SofyAgent 里（不经过全局的 Accounts：连接、续期时多一次就近的调用，不排全局的队）；
 * - 登录 token、入场券里带着发出时的版本号（ep，没有就是 0，以前发的都是 0）；
 * - 连接、续期、调接口时，token 的版本号比他现在的小就不认（auth.ts 的 verifyToken、renewToken、verifyTicket）；
 * - 「退出所有设备」、删号时加一：之前发出的 token 全部作废，连着的设备过几秒断开，重连时回 401、回登录页；
 * - 清空数据会把 SofyAgent 整个重置，版本号原样带到新实例上（erase.ts），作废过的 token 不会因此复活。
 */

export async function currentEpoch(env: Env, userId: string): Promise<number> {
  return (await getAgentByName(env.SofyAgent, userId)).tokenEpoch();
}

/** 版本号加一，返回新的。 */
export async function bumpEpoch(env: Env, userId: string): Promise<number> {
  return (await getAgentByName(env.SofyAgent, userId)).bumpTokenEpoch();
}

/** 清空数据以后的新实例：接着用原来的版本号（只往上，不往下）。 */
export async function restoreEpoch(env: Env, userId: string, epoch: number): Promise<void> {
  if (epoch > 0) await (await getAgentByName(env.SofyAgent, userId)).restoreTokenEpoch(epoch);
}
