/**
 * 几个领域之间共用的类型（从 durable/agent/shared.ts 挪来，那边照旧转出去）：领域不 import durable 这一层。
 */

export type ProfileKey = "timezone" | "locale" | "opened" | "push" | "connectors" | "shelf_v2" | "shelf_v3" | "shelf_v4" | "compose_version" | "health_planned" | "planned_at" | "seen_at" | "quiet_checks" | "plan_version" | "asked_preference" | "insight_at" | "things_naming_at" | "beat_at" | "edition_seen" | "edition_skipped" | "goal-week" | "user_name" | "sofy_name" | "avatar" | "calendar_device" | "channels" | "context_day" | "token_epoch" | "appstore_since" | "appstore_synced" | "appstore_billed";

/** 技能到点自己跑（见 skills.ts）。rule 是排这一次时的规则，规则改了才重排，跳过一次时的那个时间不被冲掉。 */
export interface SkillRunPayload {
  skillId: string;
  rule: string;
}

export interface ReminderPayload {
  text: string;
  /** 写进他手机日历的那条，取消时删掉。 */
  eventId?: string;
}

/** Sofy 主动开口的一轮：为什么开口（写给模型看），以及要不要推到他手机上。 */
export interface Initiative {
  reason: string;
  push: boolean;
  /** 为这个意图开的口：说出话以后就当问过了，不靠模型记得调 handled_intent。 */
  intentId?: number;
  /** 模型没给选项时补上的按钮。 */
  choices?: string[];
  /** 记回应率用：哪一类主动开口。 */
  kind: "open" | "checkin" | "intent" | "reminder" | "agenda";
  /** 技能到点照做法办的一轮：没什么要说就不出声（不算出错），跑完记下结果。 */
  skill?: { id: string; name: string };
}
