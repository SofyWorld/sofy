/**
 * 模型写的 **加粗** 和 ==高亮== 在中文里常带英文习惯的空格：「按 **23:00 躺** 来」。
 * 中文字和记号之间的空格排出来就是一个突兀的空当，这里在回话定稿时收掉。
 * 只收两边都是中日文字（含全角标点）的那个空格；中文和数字、英文之间的空格照留。记号里头贴着边的空格也去掉。
 */
const CJK = /[　-〿぀-ヿ㐀-䶿一-鿿豈-﫿＀-￯]/;
const PAIR = /(\*\*|==)([^*=\n]+?)\1/g;

export function tidyEmphasis(text: string): string {
  let out = "";
  let last = 0;
  for (const match of text.matchAll(PAIR)) {
    const [whole, marker, raw] = match;
    if (marker === undefined || raw === undefined) continue;
    const start = match.index;
    const inner = raw.trim();
    if (!inner) continue;
    let before = text.slice(last, start);
    // 开头：前面是中文字 + 一个空格，记号里第一个字也是中文，空格去掉。
    if (/ $/.test(before) && CJK.test(before.at(-2) ?? "") && CJK.test(inner[0] ?? "")) before = before.slice(0, -1);
    out += before + marker + inner + marker;
    last = start + whole.length;
    // 结尾：记号里最后一个字是中文，后面一个空格再接中文字，空格去掉。
    if (text[last] === " " && CJK.test(inner.at(-1) ?? "") && CJK.test(text[last + 1] ?? "")) last += 1;
  }
  return out + text.slice(last);
}
