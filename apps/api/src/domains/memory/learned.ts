import type { Lang } from "@sofy/i18n/lang";
import { isCardPreference, type MemoryItem } from "@sofy/memory";
import type { LearnedView } from "@sofy/protocol";
import { SofyT, type ShelfRecord } from "../shelf/cards/skill.generated.js";
import { t, type MessageId } from "../../platform/messages.ts";

/**
 * 记忆页的「你的偏好」：
 * 他明说的和 Sofy 猜的偏好来自记忆（kind = preference），卡片口味来自模板架（cards/taste.ts）。
 * 这里只把两边翻成他看得懂的一行字（用他说话的语言），改和删由 SofyAgent 分给各自的存储。
 */

/** 口味分到这么高算满把握。新记下的一条是 2 分。 */
const FULL_STRENGTH = 6;

export function preferenceView(item: MemoryItem, lang: Lang): LearnedView {
  return {
    id: `p${item.id}`,
    source: item.status === "candidate" ? "guessed" : "said",
    scope: isCardPreference(item) ? "card" : "chat",
    text: item.text,
    ...(item.status === "candidate" ? { detail: t(lang, "learned.guessed") } : {}),
    at: item.updatedAt,
  };
}

/** 模板名，比如「到点海报」，在字表里（card.template.<模板 id>，每个库模板都有，见测试）；库里没有就不提名字。 */
function templateName(base: string | undefined, lang: Lang): string | undefined {
  if (!base || !Object.hasOwn(SofyT.T, base)) return undefined;
  return t(lang, `card.template.${base}` as MessageId);
}

export function tasteView(record: ShelfRecord, lang: Lang): LearnedView {
  const strength = Math.min(1, Math.max(0, record.score / FULL_STRENGTH));
  const name = templateName(record.base, lang);
  // 那张卡讲的事（排卡时他要的东西），原样显示。
  const card = record.from?.slice(0, 24);
  const common = { id: `t${record.id}`, source: "taste" as const, scope: "card" as const, strength: Math.round(strength * 100) / 100 };
  switch (record.type) {
    case "pref": {
      // 类别标签是排卡时模型写的，基本是中文，只在简体中文里显示。
      const tags = lang === "zh-Hans" && record.tags?.length ? record.tags.join("、") : undefined;
      return {
        ...common,
        text: name ? t(lang, "learned.likesTemplate", { name }) : t(lang, "learned.likesThis"),
        detail: tags ? t(lang, "learned.likesWhen", { tags }) : card ? t(lang, "learned.likedCardAbout", { card }) : t(lang, "learned.likedCard"),
      };
    }
    case "avoid":
      return { ...common, text: name ? t(lang, "learned.avoidTemplate", { name }) : t(lang, "learned.avoidThis"), detail: card ? t(lang, "learned.avoidCard", { card }) : t(lang, "learned.avoidAny") };
    case "skel":
      return { ...common, text: card ? t(lang, "learned.skelFrom", { card }) : t(lang, "learned.skelLiked"), detail: t(lang, "learned.skelDetail", { count: record.slots?.length ?? 0 }) };
  }
}

/** 先放他说的，再放猜的，最后是口味；同一组里新的在前。 */
export function learnedViews(preferences: MemoryItem[], shelf: ShelfRecord[], lang: Lang): LearnedView[] {
  const said = preferences.filter((item) => item.status === "active");
  const guessed = preferences.filter((item) => item.status === "candidate");
  const newest = (a: MemoryItem, b: MemoryItem) => b.updatedAt.localeCompare(a.updatedAt);
  return [...said.sort(newest), ...guessed.sort(newest)].map((item) => preferenceView(item, lang)).concat(shelf.map((record) => tasteView(record, lang)));
}

// MARK: 猜的偏好当面问
// 猜的偏好以前只能等他去工具页点「对」，几乎没人点，猜了也白猜。现在交给计划那一步：挑个自然的时候问一句，
// 他在对话里认了就记成他说的，说不是就删掉。问之前、认之前都不照着办。

/** 给计划看的猜的偏好，带编号；问的那条待办在 why 里写上编号，说出口时就知道问的是哪条。 */
export function guessedPreferenceLines(preferences: MemoryItem[]): string {
  return preferences
    .filter((item) => item.kind === "preference" && item.status === "candidate")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 5)
    .map((item) => `- 你猜的偏好 [p${item.id}]（他没说过，不照着办；想确认就挑个自然的时候问一句，why 里写上编号）：${item.text}`)
    .join("\n");
}

/** 一条主动开口的 why 里问的是哪条猜的偏好。 */
export function askedPreferenceId(why: string): number | undefined {
  const match = /\[p(\d+)\]/.exec(why);
  return match ? Number(match[1]) : undefined;
}

/** 问过以后一天内他回话时，告诉回话那一轮怎么收尾。 */
export const ASKED_PREFERENCE_MS = 24 * 3_600_000;

export function askedPreferenceNote(item: MemoryItem): string {
  const record = item.topic
    ? `用 remember 记成他说的偏好（topic 用 ${item.topic}，会取代这条猜的）`
    : `用 remember 记成他说的偏好，再用 forget 删掉 [${item.id}] 这条猜的`;
  return `你问过他一个猜的偏好：「${item.text}」（[${item.id}]）。他这几句话要是认了，${record}；说不是，用 forget 删掉 [${item.id}]。他没接这个话就不管。记完一句话接住就好，不另起话题。`;
}
