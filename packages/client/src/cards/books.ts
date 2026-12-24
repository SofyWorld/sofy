/**
 * 书卡上的几样算法（apps/apple/Sofy/Design/RichBlocks.swift）：没封面时按书名挑书皮、评分的星、多少人评。
 */

/** 没有封面时的五种书皮（上、下两个颜色）。 */
export const JACKETS: readonly (readonly [string, string])[] = [
  ["#2F4A3A", "#1F3328"],
  ["#23314F", "#161F35"],
  ["#B4532F", "#8A3D21"],
  ["#D9A441", "#B7842B"],
  ["#6B4E71", "#4E3853"],
];

/** 按书名挑书皮，和 iPhone 同一个算法：同一本书两边是同一个颜色。 */
export function jacketIndex(title: string): number {
  let hash = 0;
  for (const char of title) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) & 0xffff;
  return hash % JACKETS.length;
}

/** 五颗星各填多少：满、半颗、空（分数是 10 分制，星按 5 颗算）。 */
export function starFills(rating: number): ("full" | "half" | "empty")[] {
  const value = rating / 2;
  return Array.from({ length: 5 }, (_, index) => {
    const fill = Math.min(Math.max(value - index, 0), 1);
    return fill >= 0.75 ? "full" : fill >= 0.25 ? "half" : "empty";
  });
}

/**
 * 多少人：中文、日文按万数（「14.8 万」），别的语言按千、百万缩写（14.8K）。
 * 中文的数字和后面的「人评」空一格（「5234 人评」），日文不空（「5234人が評価」）；别的语言空不空由译文自己写。
 */
export function peopleCount(count: number, locale: string): string {
  const language = locale.toLowerCase();
  if (language.startsWith("zh") || language.startsWith("ja")) {
    const gap = language.startsWith("zh") ? " " : "";
    if (count < 10_000) return `${count}${gap}`;
    const tenThousands = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(count / 10_000);
    const traditional = /^zh-(hant|tw|hk|mo)/.test(language);
    return `${tenThousands}${gap}${traditional ? "萬" : "万"}`;
  }
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(count);
}

/** 评分写一位小数：8.5、9.0。 */
export function ratingText(rating: number, locale: string): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating);
}
