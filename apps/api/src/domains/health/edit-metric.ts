import type { EditMetricMessage } from "@sofy/protocol";
import type { HealthStore } from "./health.ts";
import { TRACKABLE, type TrackedStore } from "./tracked.ts";

/**
 * 他在长期页直接改一块数：和 Sofy 用 track_metric 改的是同一份，不经过模型。
 * 改名只限他自己报的数（手表的数名字跟着语言走）。返回 null 是改好了，字符串是没改的原因（给日志看，不给他看）。
 */
export function editMetric(tracked: TrackedStore, health: HealthStore, today: string, edit: Omit<EditMetricMessage, "type">): string | null {
  const custom = tracked.custom.get(edit.id);
  if (!custom && !(TRACKABLE as readonly string[]).includes(edit.id)) return "unknown_metric";
  switch (edit.action) {
    case "rename":
      if (!custom) return "not_custom";
      if (!edit.name) return "no_name";
      tracked.custom.put({ ...custom, name: edit.name });
      return null;
    case "alert":
      return tracked.setAlert(health, today, edit.id, edit.below ?? null, edit.above ?? null) ? null : "full";
    case "style":
      // 没在看的先加上：他要的是看得见的那一块。
      if (!tracked.add(health, today, edit.id)) return "full";
      tracked.setRequest(edit.id, edit.request ?? null);
      return null;
    case "remove":
      return tracked.remove(health, today, edit.id) ? null : "not_tracked";
  }
}
