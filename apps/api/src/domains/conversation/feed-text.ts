import type { FeedBody } from "@sofy/protocol";

/**
 * 对话流里几样东西写成给模型、给记忆看的一段字（从 agent/shared.ts 挪来，agent/shared.ts 照旧转出去）。
 * 不碰 Workers 的东西，领域服务和 Node 里的测试都能直接引。
 */

export function describePlan(plan: Extract<FeedBody, { type: "plan" }>): string {
  const steps = plan.steps.map((step, index) => `${index + 1}. ${step.text}${step.when ? `（${step.when}）` : ""}`).join("；");
  return `${plan.goal ? `${plan.goal}。` : ""}${steps}`;
}

export function describeNotes(notes: Extract<FeedBody, { type: "notes" }>): string {
  const points = notes.points.map((point) => (point.label ? `${point.label}：${point.text}` : point.text)).join("；");
  return `${notes.summary ? `${notes.summary}。` : ""}${points}`;
}

export function blockText(block: Extract<FeedBody, { type: "sofy" }>["blocks"][number]): string {
  switch (block.type) {
    case "heading":
    case "paragraph":
      return block.text;
    case "numbered":
      return block.items.map((item, index) => `${index + 1}. ${item}`).join("\n");
    case "source":
      return block.title;
  }
}
