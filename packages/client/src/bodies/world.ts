/**
 * 故事世界的几样小判断（照 iPhone 的 Home/World.swift、GadgetCards.swift）：主持人身上用什么颜色、任意门的故事走完了没有。
 * 不碰 DOM，测试直接跑。
 */
import type { HostView, InviteBody } from "@sofy/protocol";

/** 一种颜色的深浅两版：深色模式下世界的颜色提亮一点，免得在黑底上发闷。 */
export interface InkPair {
  light: string;
  dark: string;
}

/** 画好专门造型的主持人（Companion.swift）：身体用他们自己的颜色，不用后端给的世界色。 */
const COMPANIONS: Record<string, InkPair> = {
  "li-bai": { light: "#3B7F78", dark: "#4E9C94" },
  "yan-zi": { light: "#8C6A3F", dark: "#A88559" },
};

const hex = (value: number) => value.toString(16).padStart(2, "0").toUpperCase();

/** 后端给的 "#1f6f78" 这样的十六进制；深色版每个通道往白提 15%（Color(worldHex:)）。认不出来是 null。 */
export function worldInk(color: string): InkPair | null {
  const digits = color.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(digits)) return null;
  const rgb = Number.parseInt(digits, 16);
  const channels = [(rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff];
  const lift = (channel: number) => channel + Math.floor(((255 - channel) * 15) / 100);
  return { light: `#${channels.map(hex).join("")}`, dark: `#${channels.map(lift).map(hex).join("")}` };
}

/**
 * 主持人身上的颜色（HostCharacter(wire:)）：
 * 换了装的 Sofy（后端给了 outfit）身体是界面的墨色，回 null；画好造型的朋友用自己的颜色；其余用世界的颜色，认不出来也回 null（墨色）。
 */
export function hostInk(host: HostView): InkPair | null {
  if (host.outfit) return null;
  return COMPANIONS[host.costume] ?? worldInk(host.color);
}

/** 门里透出来的那层底色：认不出世界色时用墨色（HostCharacter 的 ink 默认 .ink）。 */
export function doorInk(host: HostView): InkPair | null {
  return COMPANIONS[host.costume] ?? worldInk(host.color);
}

/** 后端没有单独的「走完了」字段，只在 status 那句话里写「走完」：中文照这个认，英文的 ended / finished 也认。 */
export function inviteEnded(invite: Pick<InviteBody, "status">): boolean {
  const status = invite.status;
  if (!status) return false;
  const lowered = status.toLowerCase();
  return status.includes("走完") || ["ended", "finished", "the end"].some((word) => lowered.includes(word));
}
