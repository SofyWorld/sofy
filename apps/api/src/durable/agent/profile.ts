import type { MessageValues } from "@sofy/i18n/format";
import { intlLocale, langFromLocale, spokenLang, textLang, type Lang, type Spoken } from "@sofy/i18n/lang";
import type { FeedBody } from "@sofy/protocol";
import type { ProfileKey } from "../../domains/kernel/types.ts";
import { isActive } from "../../domains/proactive/proactive.ts";
import { regionOf } from "../../domains/proactive/rhythm.ts";
import { t, type MessageId } from "../../platform/messages.ts";
import { DEFAULT_TIMEZONE } from "../../platform/time.ts";
import type { AgentHost } from "./host.ts";

/**
 * 他的资料和他说什么话：profile 表、时区、界面语言和说话的语言、给他看的字、
 * 他上次什么时候出现。只读写 profile 表和对话流，没有自己的状态。
 */
export class AgentProfile {
  constructor(private readonly host: AgentHost) {}

  get(key: ProfileKey): string | undefined {
    return this.host.sql<{ value: string }>`SELECT value FROM profile WHERE key = ${key}`[0]?.value;
  }

  set(key: ProfileKey, value: string): void {
    this.host.sql`INSERT INTO profile (key, value) VALUES (${key}, ${value})
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`;
  }

  get timezone(): string {
    return this.get("timezone") ?? DEFAULT_TIMEZONE;
  }

  /** 他所在的地区（作息、假期按它）。 */
  get region(): string | undefined {
    return regionOf(this.timezone, this.get("locale"));
  }

  /** 界面语言：跟着手机的语言设置，六种以外的一律英文。 */
  get uiLang(): Lang {
    return langFromLocale(this.get("locale"));
  }

  /**
   * 他说话用的语言：从他最近说的一句往前找看得出来的（「ok」「哈哈」看不出来），他还没开口就用界面语言。
   * Sofy 回话、主动找他、记新的事都跟着它。很多中文用户的手机设成英文，只看手机会出现中文对话里夹英文。
   */
  get spoken(): Spoken {
    const rows = this.host.sql<{ body: string }>`SELECT body FROM feed
      WHERE json_extract(body, '$.type') = 'user' ORDER BY seq DESC LIMIT 5`;
    return spokenLang(rows.reverse().map((row) => (JSON.parse(row.body) as Extract<FeedBody, { type: "user" }>).text), this.uiLang);
  }

  /** 系统小字、推送、卡片上固定的字用的语言：跟着他说的话；他说六种以外的语言时用界面语言。 */
  get textLang(): Lang {
    return textLang(this.spoken, this.uiLang);
  }

  /** 系统小字里的日期、时刻格式：手机正好是这种语言就照手机的地区。 */
  get noteLocale(): string {
    return intlLocale(this.textLang, this.get("locale"));
  }

  /**
   * Sofy 替他写、写给他看的固定文案，用他说话的语言（textLang）：系统小字、推送、Sofy 的固定回话、卡片上的字、
   * 记忆页和工具页上关于他的那几句（技能多久跑一次、上次跑得怎样）。
   */
  msg(id: MessageId, values?: MessageValues): string {
    return t(this.textLang, id, values);
  }

  /** 和 App 自己的界面字放在一起的：错误提示、连接器和技能模板的介绍。跟着手机的语言（uiLang），和 App 一致。 */
  uiMsg(id: MessageId, values?: MessageValues): string {
    return t(this.uiLang, id, values);
  }

  /** 他最近一次说话的时间。 */
  lastUserAt(): { lastUserAt?: Date } {
    const [row] = this.host.sql<{ at: string }>`SELECT at FROM feed WHERE json_extract(body, '$.type') = 'user' ORDER BY seq DESC LIMIT 1`;
    return row ? { lastUserAt: new Date(row.at) } : {};
  }

  /** 他上次出现（说话或打开 App）的时间。 */
  lastSeenAt(): Date | undefined {
    const seen = Date.parse(this.get("seen_at") ?? "");
    const said = this.lastUserAt().lastUserAt?.getTime() ?? Number.NaN;
    const latest = Math.max(Number.isFinite(seen) ? seen : 0, Number.isFinite(said) ? said : 0);
    return latest > 0 ? new Date(latest) : undefined;
  }

  /** 他这几天还在用（见 QUIET_RULES）。 */
  active(now: Date): boolean {
    return isActive(this.lastSeenAt(), now);
  }
}
