import type { Random } from "./seeds.ts";

export interface CheckResult {
  attribute: string;
  attributeValue: number;
  modifier: number;
  roll: number;
  total: number;
  difficulty: number;
  success: boolean;
  /** 掷出 20 或 1。 */
  critical: "success" | "failure" | null;
}

/** d20 判定：d20 加属性修正（(属性 - 10) / 2 向下取整），不低于难度即成功。骰子由代码掷，不让模型编。 */
export function rollCheck(attribute: string, attributeValue: number, difficulty: number, random: Random = Math.random): CheckResult {
  const roll = Math.floor(random() * 20) + 1;
  const modifier = Math.floor((attributeValue - 10) / 2);
  const total = roll + modifier;
  const critical = roll === 20 ? "success" : roll === 1 ? "failure" : null;
  const success = critical === "success" || (critical !== "failure" && total >= difficulty);
  return { attribute, attributeValue, modifier, roll, total, difficulty, success, critical };
}
