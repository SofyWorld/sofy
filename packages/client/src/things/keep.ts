import type { GoalView } from "@sofy/protocol";
import type { KeyValue } from "../session.ts";
import type { FinishedGoal } from "./long.ts";

/**
 * 记在这台设备上的两样（照 iPhone TodayStore.pins、LongTermStore.finished）：今天里置顶的卡，和他在长期页上结束（做成）的事。
 * 按账号分开存，换号不串；存不进去（隐私模式、存满了）就只在这次打开里记着。
 */
export class ThingKeep {
  readonly #storage: KeyValue | undefined;
  readonly #account: string;
  pins: readonly string[];
  finished: readonly FinishedGoal[];

  constructor(storage: KeyValue | undefined, account: string) {
    this.#storage = storage;
    this.#account = account;
    this.pins = this.#read<string[]>("pins", (value) => Array.isArray(value) && value.every((id) => typeof id === "string")) ?? [];
    this.finished = this.#read<FinishedGoal[]>("finished", (value) => Array.isArray(value)) ?? [];
  }

  /** 置顶的取消，没置顶的置顶（排到最前）。 */
  togglePin(id: string): void {
    this.pins = this.pins.includes(id) ? this.pins.filter((pin) => pin !== id) : [id, ...this.pins];
    this.#write("pins", this.pins);
  }

  /** 记下结束的一件事；记过的不再记。 */
  remember(goal: GoalView, at: Date): void {
    if (this.finished.some((entry) => entry.goal.id === goal.id)) return;
    this.finished = [{ goal, at: at.toISOString() }, ...this.finished];
    this.#write("finished", this.finished);
  }

  clear(): void {
    this.pins = [];
    this.finished = [];
    for (const name of ["pins", "finished"]) {
      try {
        this.#storage?.removeItem(this.#key(name));
      } catch {
        // 删不掉也只是下次打开时还在，不影响这次。
      }
    }
  }

  #key(name: string): string {
    return `sofy.things.${name}.${this.#account}`;
  }

  #read<T>(name: string, valid: (value: unknown) => boolean): T | undefined {
    try {
      const raw = this.#storage?.getItem(this.#key(name));
      if (!raw) return undefined;
      const value: unknown = JSON.parse(raw);
      return valid(value) ? (value as T) : undefined;
    } catch {
      return undefined;
    }
  }

  #write(name: string, value: unknown): void {
    try {
      this.#storage?.setItem(this.#key(name), JSON.stringify(value));
    } catch {
      // 存不进去：这次打开里照样记着。
    }
  }
}
