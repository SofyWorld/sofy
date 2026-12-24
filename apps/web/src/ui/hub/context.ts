import { createContext, useContext, type ReactNode } from "react";
import type { CardAction, CardBody } from "@sofy/protocol";
import type { SofyApi } from "@sofy/client/api";
import type { HomeSnapshot, HomeStore } from "@sofy/client/home";
import type { ThingCard } from "@sofy/client/things/card";

/**
 * 主控台的三段（照 iPhone MainDrawer）：事的三种状态。今天是现在，长期是在追的，回顾是做到的。
 * 记忆、连接、技能挪进了设置。
 */
export type HubTab = "today" | "long" | "review";

export const HUB_TABS: readonly HubTab[] = ["today", "long", "review"];

/**
 * 主控台里往里推的一页（照 iPhone ModulesView 的 NavigationStack）：设置、卡片详情、一个人、一个数、全部资料……
 * 不在主控台上再叠一层抽屉，往里走就推进去，左上角返回。
 */
export interface HubPage {
  /** 同一页连点两下只推一次：key 一样就不再推。 */
  key: string;
  /** 页顶返回栏中间的标题；卡片详情这种自带大标题的不写。 */
  title?: string;
  render: () => ReactNode;
}

/** 主控台里每一页都拿得到的东西。 */
export interface Hub {
  store: HomeStore;
  snapshot: HomeSnapshot;
  api: SofyApi;
  /** 电脑上常驻在左边：没有「收起」，做完一件事也不用先收起主控台。 */
  docked: boolean;
  /** 往里推一页。 */
  push(page: HubPage): void;
  /** 退回上一页。 */
  pop(): void;
  /** 推进一张卡的详情页，顺手告诉 Sofy 他点开了（她按这个学他对什么感兴趣）。itemId 是对话流里那一条。 */
  openCard(card: CardBody, itemId?: string): void;
  /** 推进一件事的详情（今天、长期、回顾里点的卡）；从哪一段点进来决定尾部挂哪些相关卡片。 */
  openThing(card: ThingCard, origin: HubTab): void;
  /** 先收起主控台（手机上两个满屏的页面不同时出现），再做下一件事。电脑上直接做。 */
  leave(then: () => void): void;
  /** 收起主控台，把开头写进输入框，他接着说完。 */
  startWith(prompt: string): void;
  /** 收起主控台再替他说一句（卡上的按钮），带着是哪张卡。 */
  reply(text: string, card?: string): void;
  /** 卡上别的按钮（加日历、打开链接、复制）：和对话里的卡同一套。加进日历了返回 true，卡上就地写「已加进日历」。 */
  cardAction(action: CardAction, card: CardBody, itemId?: string): boolean | void;
  /** 换到另一段。 */
  switchTab(tab: HubTab): void;
  /** 顶上挂一句话，已经按他的语言写好。 */
  toast(text: string): void;
}

export const HubContext = createContext<Hub | null>(null);

export function useHub(): Hub {
  const hub = useContext(HubContext);
  if (!hub) throw new Error("useHub 只能用在主控台里");
  return hub;
}
