import { type LiveActivityPush, sendApns, sendLiveActivity } from "./apns.ts";
import { sendFcm } from "./fcm.ts";
import type { PushDevice } from "./push-devices.ts";
import { sendWebPush } from "./webpush.ts";
import { log } from "./log.ts";

/**
 * 远程推送：Sofy 主动开口、他又没开着 App 时，把那句话推到他的一台设备上。都直接从 Worker 发，不经别的服务：
 * iPhone、Mac 走 APNs（见 apns.ts），安卓走 FCM（fcm.ts），浏览器走 Web Push（webpush.ts）。
 * 哪一路的密钥没配就不发那一路，只在对话里留话。
 */

/** sent：推送服务收下了；gone：这个 token 没用了（App 删了、换了机），该把这台设备去掉；failed：别的原因没发出去。 */
export type PushOutcome = "sent" | "gone" | "failed";

/** extra 跟着推送走，App 点开通知时读（比如 open: "metric/sleep" 直接打开那个数）。 */
export async function sendPush(env: Env, device: PushDevice, body: string, extra: Record<string, string> = {}): Promise<PushOutcome> {
  switch (device.channel) {
    case "apns":
      return sendApplePush(env, { token: device.token, environment: device.environment ?? "production" }, body, extra);
    case "fcm":
      return sendFcm(env, device.token, { title: "Sofy", body }, extra);
    case "webpush":
      return device.keys ? sendWebPush(env, { token: device.token, keys: device.keys }, { title: "Sofy", body, ...extra }) : "gone";
  }
}

/** 灵动岛上「交给 Sofy」那个实时活动的推送更新（见 apns.ts sendLiveActivity）。没配 APNs 或推不出去返回 false。 */
export async function sendLiveActivityPush(env: Env, target: { token: string; environment: "sandbox" | "production" }, update: LiveActivityPush): Promise<boolean> {
  const { APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID, APNS_TOPIC } = env;
  if (!APNS_KEY || !APNS_KEY_ID || !APNS_TEAM_ID) return false;
  try {
    const result = await sendLiveActivity({ key: APNS_KEY, keyId: APNS_KEY_ID, teamId: APNS_TEAM_ID, topic: APNS_TOPIC ?? "com.example.sofy" }, target, update);
    if (result.status === 200) return true;
    log.error("push.live_activity_rejected", { status: result.status, reason: result.reason });
    return false;
  } catch (error) {
    log.error("push.live_activity_failed", {}, error);
    return false;
  }
}

async function sendApplePush(env: Env, target: { token: string; environment: "sandbox" | "production" }, body: string, extra: Record<string, string>): Promise<PushOutcome> {
  const { APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID, APNS_TOPIC } = env;
  if (!APNS_KEY || !APNS_KEY_ID || !APNS_TEAM_ID) return "failed";
  try {
    const result = await sendApns(
      { key: APNS_KEY, keyId: APNS_KEY_ID, teamId: APNS_TEAM_ID, topic: APNS_TOPIC ?? "com.example.sofy" },
      target,
      { title: "Sofy", body },
      extra,
    );
    if (result.status === 200) return "sent";
    log.error("push.apns_rejected", { status: result.status, reason: result.reason });
    return result.status === 410 || result.reason === "BadDeviceToken" || result.reason === "Unregistered" ? "gone" : "failed";
  } catch (error) {
    log.error("push.apns_failed", {}, error);
    return "failed";
  }
}
