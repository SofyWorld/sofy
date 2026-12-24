import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBackLayer } from "../back.ts";
import { t } from "../i18n.ts";
import "./kit.css";

/** 通栏的大按钮：墨色是首选，浅灰实底是其余。忙的时候换成转圈，不能再点（照 iPhone 的 PrimaryCapsule、AuthButton）。 */
export function Capsule(props: {
  children: ReactNode;
  onClick?: () => void;
  kind?: "ink" | "soft";
  busy?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  className?: string;
}) {
  const kind = props.kind ?? "ink";
  return (
    <button
      type={props.type ?? "button"}
      className={`capsule wide pressable ${props.disabled ? "recessed" : kind} ${props.className ?? ""}`}
      onClick={props.onClick}
      disabled={props.disabled || props.busy}
      aria-busy={props.busy || undefined}
    >
      {props.busy ? <span className="spinner" aria-hidden /> : props.children}
    </button>
  );
}

/** 出错时那行红字。没错就占着位置不显示，免得页面跳。 */
export function InlineError(props: { message: string | null; align?: "start" | "center" }) {
  return (
    <p className={`inline-error ${props.align === "center" ? "center" : ""}`} role={props.message ? "alert" : undefined} aria-hidden={!props.message}>
      {props.message ?? " "}
    </p>
  );
}

/** 黏土物件：一件实物的样子（和 iPhone、卡片同一套图，构建时放在 /cards/obj/）。 */
export function ClayObject(props: { name: string; size: number; className?: string }) {
  return <img className={`clay-object ${props.className ?? ""}`} src={`/cards/obj/${props.name}.webp`} width={props.size} height={props.size} alt="" draggable={false}
    onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} />;
}

/** 玻璃圆按钮：顶栏左右两个、回到最新那一个。 */
export function GlassCircle(props: { label: string; onClick: () => void; size?: number; children: ReactNode; className?: string; expanded?: boolean }) {
  const size = props.size ?? 44;
  return (
    <button
      type="button"
      className={`glass glass-circle pressable ${props.className ?? ""}`}
      style={{ width: size, height: size }}
      onClick={props.onClick}
      aria-label={props.label}
      aria-expanded={props.expanded}
      title={props.label}
    >
      {props.children}
    </button>
  );
}

/**
 * 从下面弹上来的一页（手机）或者屏幕中间的一张（电脑）：「了解更多」、举报、看大图。
 * 点外面、按 Esc 收起；打开时焦点挪进来，关上还给原来的地方。
 */
export function Sheet(props: { open: boolean; onClose: () => void; label: string; children: ReactNode; size?: "page" | "compact" }) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // 外面每次重画都会传一个新的 onClose（对话流式出字时一秒重画好几次）：放进 ref，不然焦点会被来回抢。
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useBackLayer(props.open, () => onClose.current());
  useEffect(() => {
    if (!props.open) return;
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose.current();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [props.open]);
  if (!props.open) return null;
  return createPortal(
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div
        ref={panel}
        className={`sheet ${props.size === "compact" ? "compact" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <span id={titleId} className="visually-hidden">
          {props.label}
        </span>
        <div className="sheet-grabber" aria-hidden />
        <button type="button" className="sheet-close pressable" onClick={props.onClose} aria-label={t("common.close")}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
            <path d="M6.8 6.8l10.4 10.4M17.2 6.8L6.8 17.2" stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" />
          </svg>
        </button>
        {props.children}
      </div>
    </div>,
    document.body,
  );
}

/** 顶上挂一句话，过一会儿自己收（照 iPhone 的 ToastView）。 */
export function Toast(props: { text: string | null }) {
  return (
    <div className="toast-layer" aria-live="polite">
      {props.text ? (
        <div key={props.text} className="toast glass">
          {props.text}
        </div>
      ) : null}
    </div>
  );
}
