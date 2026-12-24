/**
 * 卡片上的按钮（apps/apple/Sofy/Design/CardKit.swift 的 CardButton、CardActions）。
 * 图卡的脚是 32 高的胶囊：主按钮墨色实心，其余凹进去的浅灰；事卡底下是 44 高、17 号字、平分一行的一对。
 * 回话交给对话（当作他说了那句话）；复制就地做；加日历、打开世界、打开链接交给外面。
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n.ts";
import { CalendarMark, Check } from "./icons.tsx";
import type { Action, Card } from "@sofy/client/cards/model";
import type { Handlers } from "./primitives.tsx";

export function CardButton(props: { title: string; icon?: ReactNode; primary?: boolean; size?: "chip" | "large"; onClick: () => void }) {
  const size = props.size ?? "chip";
  return (
    <button type="button" className={`sc-btn ${size} ${props.primary ? "primary" : "secondary"} pressable`} onClick={props.onClick}>
      {props.icon}
      <span className="sc-btn-title">{props.title}</span>
    </button>
  );
}

/** 主按钮排在最前，最多两个。 */
export function shownActions(actions: Action[]): Action[] {
  return [...actions].sort((a, b) => Number(b.primary) - Number(a.primary)).slice(0, 2);
}

/** 「已复制」停 1.6 秒。 */
const COPIED_SECONDS = 1.6;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 不在安全上下文、没给权限：退回老办法。
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    return copied;
  }
}

/** 交出去的动作办成了没有：外面给 true（或者 Promise 给 true）就是办成了。 */
async function succeeded(result: unknown): Promise<boolean> {
  try {
    return (await result) === true;
  } catch {
    return false;
  }
}

export function CardActions(props: { card: Card; actions?: Action[]; style?: "chips" | "event"; handlers: Handlers }) {
  const style = props.style ?? "chips";
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // 在这台设备上刚加好、服务端还没回显的时候先显示成已添加。
  const [addedHere, setAddedHere] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const shown = shownActions(props.actions ?? props.card.actions);

  const perform = (action: Action) => {
    switch (action.verb) {
      case "reply":
        props.handlers.reply(action.value ?? action.title);
        break;
      case "open":
        if (action.value) props.handlers.action(action);
        break;
      case "copy":
        void copyText(action.value ?? "").then((copied) => {
          if (!copied) return;
          setCopiedId(action.id);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopiedId(null), COPIED_SECONDS * 1000);
        });
        break;
      case "calendar":
        // 卡上没有日程就没什么可加的（和 iPhone 一样，按钮不做事）。
        if (props.card.event) {
          void succeeded(props.handlers.action(action)).then((added) => {
            if (added) setAddedHere(true);
          });
        }
        break;
      case "world":
        if (action.value) props.handlers.action(action);
        break;
    }
  };

  return (
    <div className={`sc-actions ${style}`}>
      {shown.map((action) => {
        if (action.verb === "calendar" && (props.card.event?.added || addedHere)) {
          return (
            <span className={`sc-added ${style}`} key={action.id}>
              <Check size={12} weight={2.2} />
              <span>{t("card.action.added")}</span>
            </span>
          );
        }
        const copied = copiedId === action.id;
        const iconSize = style === "event" ? 16 : 14;
        return (
          <CardButton
            key={action.id}
            title={copied ? t("card.action.copied") : action.title}
            icon={copied ? <Check size={iconSize} /> : action.verb === "calendar" ? <CalendarMark size={iconSize} /> : undefined}
            primary={action.primary}
            size={style === "event" ? "large" : "chip"}
            onClick={() => perform(action)}
          />
        );
      })}
    </div>
  );
}
