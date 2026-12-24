/**
 * 替他写好的一段话（照 iPhone 的 GadgetCards.swift 的 DraftCard；这个道具已经停用，只为以前对话里留下的卡片）。
 * 标题是邮件主题或卡名，下面一行写给谁；正文能选中。复制以后按钮上写「已复制」，1.8 秒后变回来。
 * 网页版多一个「分享」：浏览器能分享时才有（iPhone 这张卡上只有复制）。
 */
import type { DraftBody } from "@sofy/protocol";
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n.ts";
import { Glyph } from "../kit/Glyph.tsx";
import { BodyShell, ChipButton } from "./CardShell.tsx";
import "./bodies.css";

export function DraftCard(props: { draft: DraftBody; onToast: (text: string) => void }) {
  const { draft } = props;
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  const whole = [draft.subject, draft.text].filter(Boolean).join("\n\n");
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(whole);
      setCopied(true);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      props.onToast(t("draft.copyFailed"));
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: draft.subject ?? draft.title, text: whole });
    } catch {
      // 他自己关掉了分享面板，或者浏览器不让：都不用说什么。
    }
  };

  return (
    <BodyShell
      className="draft-card"
      title={draft.subject ?? draft.title}
      detail={draft.to ? t("draft.to", { name: draft.to }) : null}
      actions={
        <div className="body-actions-row">
          <ChipButton title={t(copied ? "draft.copied" : "draft.copy")} icon={copied ? <Glyph name="check" size={14} /> : undefined} onClick={copy} />
          {canShare && <ChipButton title={t("draft.share")} icon={<Glyph name="share" size={14} />} onClick={share} />}
        </div>
      }
    >
      <p className="draft-text">{draft.text}</p>
    </BodyShell>
  );
}
