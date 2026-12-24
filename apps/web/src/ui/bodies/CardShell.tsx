/**
 * 这一组卡片（任意门、写好的、整理好的资料）共用的骨架和胶囊按钮，照 iPhone 的 CardKit.swift 里的 CardShell、CardButton。
 * 只用到 CardShell 的眉、标题、详情、内容、脚这几个区：卡片四边 12，字再往里缩 8（离卡边 20）；区与区之间 12，眉到标题 8。
 * 这几张卡里没有贴边的画布，所以内容区和字一样缩进。
 */
import type { ReactNode } from "react";

export function BodyShell(props: {
  eyebrow?: string | null;
  title?: string | null;
  detail?: string | null;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
  /** 整张卡都能点（资料卡）：鼠标点哪都行，键盘用卡里的按钮。 */
  onClick?: () => void;
}) {
  const hasHeader = Boolean(props.eyebrow || props.title || props.detail);
  return (
    <article className={`body-card surface ${props.onClick ? "tappable" : ""} ${props.className ?? ""}`} onClick={props.onClick}>
      {hasHeader && (
        <header className="body-card-header">
          {props.eyebrow && <p className="body-card-eyebrow">{props.eyebrow}</p>}
          {props.title && <h3 className="body-card-title card-headline">{props.title}</h3>}
          {props.detail && <p className="body-card-detail">{props.detail}</p>}
        </header>
      )}
      {props.children !== undefined && props.children !== null && <div className="body-card-content">{props.children}</div>}
      {props.actions && <div className="body-card-actions">{props.actions}</div>}
    </article>
  );
}

/** 卡里的胶囊按钮（CardButton 的 chip 尺寸）：主按钮是墨色实底，次按钮是卡里凹进去的一块。 */
export function ChipButton(props: { title: string; icon?: ReactNode; primary?: boolean; onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      className={`body-chip pressable ${props.primary ? "primary" : "recessed"}`}
      onClick={(event) => {
        event.stopPropagation();
        props.onClick();
      }}
      aria-label={props.label}
    >
      {props.icon}
      <span>{props.title}</span>
    </button>
  );
}
