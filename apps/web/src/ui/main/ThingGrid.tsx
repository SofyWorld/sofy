import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CardAction } from "@sofy/protocol";
import type { ThingCard } from "@sofy/client/things/card";
import { t } from "../i18n.ts";
import { ThingCardView, type ThingScale } from "./ThingCard.tsx";

/**
 * 两张一排的方卡（照 iPhone ThingGrid），今天、长期的话题页共用。像贴纸一样各歪一点、一张高一点一张低一点，扫读不吃力。
 * 点一下进详情；长按（电脑上右键）出菜单：置顶、不想看这类。
 */

/** 每一排的歪法：左右两张轮着换个方向，不排成一模一样的格子。 */
const TILTS: readonly (readonly [number, number])[] = [
  [2, -1.5],
  [-1.5, 2.5],
  [1.5, -2],
  [-2, 1.5],
];

export interface ThingHandlers {
  onOpen: (card: ThingCard) => void;
  onAction?: ((card: ThingCard, action: CardAction) => boolean | void) | undefined;
  onPin?: ((card: ThingCard) => void) | undefined;
  onDismiss?: ((card: ThingCard) => void) | undefined;
}

export function ThingGrid(props: ThingHandlers & { cards: readonly ThingCard[] }) {
  return (
    <div className="thing-grid">
      {props.cards.map((card, index) => {
        const row = Math.floor(index / 2);
        const tilt = TILTS[row % TILTS.length]![index % 2]!;
        return (
          <ThingTile key={card.id} card={card} handlers={props} style={{ "--tilt": `${tilt}deg`, "--lift": `${index % 2 === 0 ? 4 : -4}px` } as CSSProperties} />
        );
      })}
    </div>
  );
}

/** 一张能点的方卡：按下去缩一下，松手进详情。 */
export function ThingTile(props: { card: ThingCard; handlers: ThingHandlers; scale?: ThingScale; style?: CSSProperties; className?: string }) {
  const { card, handlers } = props;
  const items: MenuItem[] = [];
  if (handlers.onPin) items.push({ title: card.pinned ? t("thing.unpin") : t("thing.pin"), run: () => handlers.onPin?.(card) });
  if (handlers.onDismiss && card.source.kind === "card" && card.source.card.key && !card.source.card.key.startsWith("goal-")) {
    items.push({ title: t("thing.dismiss"), run: () => handlers.onDismiss?.(card) });
  }
  return (
    <LongPressMenu items={items}>
      <div
        role="button"
        tabIndex={0}
        aria-label={card.title}
        className={`thing-tile pressable ${props.className ?? ""}`}
        style={props.style}
        onClick={() => handlers.onOpen(card)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          handlers.onOpen(card);
        }}
      >
        <ThingCardView card={card} scale={props.scale ?? "tile"} onAction={handlers.onAction ? (action) => handlers.onAction?.(card, action) : undefined} />
      </div>
    </LongPressMenu>
  );
}

interface MenuItem {
  title: string;
  run: () => void;
}

/** 手机上按住半秒、电脑上点右键，按的地方弹出几项；点别处、按 Esc、滚一下就关。没有项就原样摆着。 */
function LongPressMenu(props: { items: MenuItem[]; children: ReactNode }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const pressed = useRef(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!at) return;
    menu.current?.querySelector("button")?.focus({ preventScroll: true });
    const shut = (event: Event) => {
      if (event.type === "keydown" && (event as KeyboardEvent).key !== "Escape") return;
      if (event.type === "pointerdown" && menu.current?.contains(event.target as Node)) return;
      if (event.type === "keydown") {
        event.preventDefault();
        event.stopPropagation();
      }
      setAt(null);
    };
    document.addEventListener("pointerdown", shut, true);
    document.addEventListener("keydown", shut, true);
    document.addEventListener("scroll", shut, true);
    return () => {
      document.removeEventListener("pointerdown", shut, true);
      document.removeEventListener("keydown", shut, true);
      document.removeEventListener("scroll", shut, true);
    };
  }, [at]);

  if (props.items.length === 0) return <>{props.children}</>;
  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };

  return (
    <div
      className="thing-menu-target"
      onContextMenu={(event) => {
        event.preventDefault();
        cancel();
        setAt({ x: event.clientX, y: event.clientY });
      }}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse") return;
        const { clientX: x, clientY: y } = event;
        press.current = {
          x,
          y,
          timer: window.setTimeout(() => {
            pressed.current = true;
            press.current = null;
            setAt({ x, y });
          }, 500),
        };
      }}
      onPointerMove={(event) => {
        const start = press.current;
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onClickCapture={(event) => {
        // 按住弹出菜单以后松手，不再顺手把卡打开。
        if (!pressed.current) return;
        pressed.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {props.children}
      {at
        ? createPortal(
            <div ref={menu} className="thing-menu" role="menu" style={{ left: Math.min(at.x, window.innerWidth - 160), top: Math.min(at.y, window.innerHeight - 48 * props.items.length - 16) }}>
              {props.items.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  role="menuitem"
                  className="thing-menu-item pressable"
                  onClick={() => {
                    setAt(null);
                    item.run();
                  }}
                >
                  {item.title}
                </button>
              ))}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
