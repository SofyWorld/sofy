import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBackLayer } from "../back.ts";

/** 确认框里的一个按钮：primary 是墨色，danger 是红字（删除、清空），其余是浅底。 */
export interface DialogButton {
  title: string;
  kind?: "primary" | "danger" | "plain";
  disabled?: boolean;
  onClick: () => void;
}

/**
 * 屏幕中间的一个小框（照系统的确认框）：一句标题、一段说明，可以带一个输入框，下面一两个按钮。
 * 改名字、退出登录、删号、清空数据都用它。点外面、按 Esc、返回键是取消；打开时焦点进输入框（没有就进框）。
 */
export function HubDialog(props: { open: boolean; onClose: () => void; title: string; message?: string; field?: ReactNode; buttons: DialogButton[] }) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useBackLayer(props.open, () => onClose.current());
  useEffect(() => {
    if (!props.open) return;
    const before = document.activeElement as HTMLElement | null;
    const input = panel.current?.querySelector("input");
    (input ?? panel.current)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose.current();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, [props.open]);
  if (!props.open) return null;
  return createPortal(
    <div className="hub-dialog-backdrop" onClick={(event) => event.target === event.currentTarget && props.onClose()}>
      <div ref={panel} className="hub-dialog" role="alertdialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <h2 id={titleId} className="hub-dialog-title">
          {props.title}
        </h2>
        {props.message ? <p className="hub-dialog-message">{props.message}</p> : null}
        {props.field ? <div className="hub-dialog-field">{props.field}</div> : null}
        <div className={`hub-dialog-buttons ${props.buttons.length > 2 ? "stacked" : ""}`}>
          {props.buttons.map((button) => (
            <button key={button.title} type="button" className={`hub-dialog-button pressable ${button.kind ?? "plain"}`} disabled={button.disabled} onClick={button.onClick}>
              {button.title}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
