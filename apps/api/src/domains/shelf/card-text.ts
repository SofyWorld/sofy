import type { FeedBody } from "@sofy/protocol";

/** 卡片给模型看的一行：key、结论、详情、内容块。 */
export function describeCard(card: Extract<FeedBody, { type: "card" }>): string {
  const parts = [`${card.key ? `[key ${card.key}] ` : ""}${card.kind ? `${card.kind}：` : ""}${card.title}`];
  const detail = card.detail ?? card.subtitle;
  if (detail) parts.push(detail);
  for (const block of card.blocks ?? []) {
    switch (block.type) {
      case "text": parts.push(block.text); break;
      case "steps": parts.push(block.items.map((item) => `${item.done ? "✓" : "○"}${item.text}${(item.detail ?? item.when) ? `（${item.detail ?? item.when}）` : ""}`).join("；")); break;
      case "list": parts.push(block.items.map((item) => `${item.text}${item.detail ? `（${item.detail}）` : ""}`).join("；")); break;
      case "facts": parts.push(block.rows.map((row) => `${row.label}：${row.value}`).join("；")); break;
      case "rows":
      case "times": parts.push(block.rows.map((row) => `${row.time} ${row.title}${row.detail ? `（${row.detail}）` : ""}`).join("；")); break;
      case "figure": parts.push(`${block.value}${block.unit ?? ""}${block.caption ? ` ${block.caption}` : ""}`); break;
      case "quote": parts.push(`${block.who}说：${block.text}`); break;
      case "books": parts.push(block.items.map((book, index) => `${index + 1}.《${book.title}》${book.author ? ` ${book.author}` : ""}${book.note ? `：${book.note}` : ""}`).join("；")); break;
      case "goal": {
        const goal = [
          block.deadline ? `截止 ${block.deadline}` : "",
          block.daysLeft !== undefined ? (block.daysLeft >= 0 ? `还有 ${block.daysLeft} 天` : `已经过了 ${-block.daysLeft} 天`) : "",
          block.level ? `现在：${block.level}` : "",
          block.sticking ? `卡在：${block.sticking}` : "",
          block.next ? `下一次 ${block.next.when}${block.next.what ? ` ${block.next.what}` : ""}` : "",
        ].filter(Boolean);
        if (goal.length) parts.push(goal.join("，"));
        break;
      }
    }
  }
  // 近期的消息卡（news 版式）出处和日子只写在版式空位里：不带上的话，回话模型看到的是一条没出处的消息，
  // 人设要它先 search_web 再说，闲聊里就为了提一句近期的事多查一轮（首字中位 11.7 秒，一半回话查了资料）。
  const slots = card.layout?.slots as Record<string, unknown> | undefined;
  const source = typeof slots?.source === "string" ? slots.source.trim() : "";
  const when = typeof slots?.when === "string" ? slots.when.trim() : "";
  if (typeof slots?.head === "string" && slots.head.trim() && !parts.includes(slots.head.trim())) parts.push(slots.head.trim());
  if (source || when) parts.push(`出处：${[source, when].filter(Boolean).join("，")}${card.updatedAt ? `（${card.updatedAt.slice(0, 10)} 查到）` : ""}`);
  if (card.sticker?.kind === "ticket") parts.push(`号码 ${card.sticker.code}`);
  if (card.event) parts.push(card.event.added ? "他已经加进日历" : "他还没加进日历");
  return parts.join("。");
}
