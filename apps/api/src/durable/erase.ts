import { getAgentByName } from "agents";
import { spendLedger } from "./spend.ts";
import { currentEpoch, restoreEpoch } from "./token-epoch.ts";
import { log } from "../platform/log.ts";

/** 清空数据、删号后，Sofy 和世界的实例隔几秒在自己的定时任务里真正清空（见 SofyAgent.eraseAccount、WorldAgent）。 */
export const ERASE_DELAY_SECONDS = 5;

/** 等旧实例清完最多等多久：定时任务隔 ERASE_DELAY_SECONDS 到点，再多给十秒。 */
const ERASE_WAIT_MS = ERASE_DELAY_SECONDS * 1000 + 10_000;
const ERASE_POLL_MS = 500;

export class EraseTimeoutError extends Error {
  constructor() {
    super("清空数据超时");
  }
}

/**
 * 清空这个用户在后端的全部数据，账号本身（登录方式）不动。清空数据和删号都走这里。
 * Sofy 实例在自己的定时任务里清，这里等到清完再返回：App 收到成功马上重连，连上的一定是新的空实例。
 */
export async function eraseUserData(env: Env, userId: string): Promise<void> {
  const directory = env.Accounts.get(env.Accounts.idFromName("directory"));
  await directory.forgetPairs(userId);
  await spendLedger(env).forgetUser(userId);
  // token 的版本号存在 SofyAgent 里，清空会把它也清掉：先记下，清完写回新实例，作废过的 token 不会因为清空复活（见 token-epoch.ts）。
  const epoch = await currentEpoch(env, userId);
  const sofy = await getAgentByName(env.SofyAgent, userId);
  // 正式版用户的记号也一样（只会从测试变正式）：清空以后管理口照样不能看他的内容（见 routes/admin.ts）。
  const appStoreSince = await sofy.appStoreSince();
  try {
    await sofy.eraseAccount();
  } catch (error) {
    // 实例已经在清了（比如上一次的定时任务刚好到点）：照样往下等它清完。
    if (!(error instanceof Error && error.message === "destroyed")) throw error;
  }
  const deadline = Date.now() + ERASE_WAIT_MS;
  while (Date.now() < deadline) {
    await scheduler.wait(ERASE_POLL_MS);
    try {
      const fresh = await getAgentByName(env.SofyAgent, userId);
      if (!(await fresh.erasing())) {
        await restoreEpoch(env, userId, epoch);
        if (appStoreSince) await fresh.restoreAppStoreSince(appStoreSince);
        return;
      }
    } catch (error) {
      // 旧实例正在被重置时调用会断，下一轮就是新实例。
      if (!(error instanceof Error)) throw error;
      log.warn("erase.waiting_reset", {}, error);
    }
  }
  throw new EraseTimeoutError();
}
