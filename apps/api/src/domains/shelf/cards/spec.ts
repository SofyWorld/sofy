
/** 第一版排卡（make_card，并进 show_card）留下的卡：对话里那几条还要能读出卡上画了什么。 */

/** 模型交回来的这张卡的写法，原样交给卡片容器里的引擎。 */
export type CardSpec = Record<string, unknown>;

/** 不是给人看的字段：模板名、类型色、物件、样式、图要取的类别。 */
const HIDDEN_KEYS = new Set(["t", "kind", "object", "style", "find", "think", "tags", "acts", "cls", "color", "mark"]);

/**
 * 这张卡上实际画了什么，写给下一轮的 Sofy 看：以前只记得排卡前那句 ask，
 * 他问「第三个是啥」「打开它」时，她不知道卡上排了哪几样、第几个是谁、链接是哪个。
 * 按卡上的顺序把字、数、真东西的名字、网址连成一行，最多 400 字。
 */
export function describeSpec(spec: CardSpec): string {
  const parts: string[] = [];
  const walk = (node: unknown, key = "") => {
    if (HIDDEN_KEYS.has(key) || node === null || node === undefined) return;
    if (typeof node === "string") {
      const text = node.includes("<") ? node.replace(/<[^>]*>/g, " ") : node;
      const clean = text.replace(/\s+/g, " ").trim();
      if (clean) parts.push(clean);
      return;
    }
    if (typeof node === "number") {
      parts.push(String(node));
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, index) => {
        if (item && typeof item === "object") parts.push(`${index + 1}.`);
        walk(item, key);
      });
      return;
    }
    if (typeof node === "object") {
      const record = node as Record<string, unknown>;
      if (typeof record.find === "string" && typeof record.q === "string") {
        parts.push(typeof record.name === "string" && record.name ? record.name : record.q);
        return;
      }
      for (const [child, value] of Object.entries(record)) walk(value, child);
    }
  };
  walk(spec.slots);
  walk(spec.regions);
  walk(spec.html);
  return parts.join(" ").replace(/(\d+\.) (?=\d+\.)/g, "").slice(0, 400);
}
