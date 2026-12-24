import { useEffect, useState, type CSSProperties } from "react";
import type { Wallet } from "@sofy/client/api";
import { locale, t } from "../../i18n.ts";
import { useHub } from "../context.ts";

/**
 * 设置顶上的会员卡（照 iPhone PlusCard、PlusFace）：卡上的大字和进度条就是额度（试用还剩几成、这个月还剩几成）。
 * 要他留意的时候卡才是墨色：快用完（一成以内）、用完了、订阅停了只剩加量包。网页上不卖订阅，卡只看不点，
 * 没订阅时最下面一行小字说在手机上订阅。
 */

interface PlusFace {
  percent?: number;
  caption: string;
  loud: boolean;
}

const DAY = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });
const PERCENT = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function plusFace(wallet: Wallet | undefined): PlusFace {
  if (!wallet) return { caption: t("plus.none"), loud: false };
  const lapsed = wallet.lapsed === true;
  const packMonths = num(wallet.packMonths) ?? 0;
  const end = typeof wallet.periodEnd === "string" ? new Date(wallet.periodEnd) : undefined;
  const refill = end && !Number.isNaN(end.getTime()) ? DAY.format(end) : undefined;
  switch (wallet.tier) {
    case "exempt":
      return { caption: t("plus.unlimited"), loud: false };
    case "plus": {
      const left = Math.max(0, 1 - (num(wallet.periodUsed) ?? 0));
      if (left > 0.005) return { percent: left, caption: refill ? t("plus.monthLeftRefill", { date: refill }) : t("plus.monthLeft"), loud: left <= 0.1 };
      if (packMonths > 0) return { caption: t("plus.usingPack"), loud: true };
      return { percent: 0, caption: refill ? t("plus.monthOutRefill", { date: refill }) : t("plus.monthOut"), loud: true };
    }
    case "trial": {
      const left = Math.min(1, Math.max(0, num(wallet.trialLeft) ?? 0));
      return { percent: left, caption: t("plus.trialLeft"), loud: left <= 0.1 };
    }
    case "pack":
      return { caption: lapsed ? t("plus.lapsedPack") : t("plus.usingPack"), loud: true };
    default:
      return { percent: 0, caption: lapsed ? t("plus.lapsed") : t("plus.trialOut"), loud: true };
  }
}

export function PlusCard() {
  const hub = useHub();
  const [wallet, setWallet] = useState<Wallet>();
  useEffect(() => {
    let live = true;
    hub.api.wallet().then(
      (value) => live && setWallet(value),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [hub.api]);
  const face = plusFace(wallet);
  const subscribed = wallet?.tier === "plus" || wallet?.tier === "exempt";
  return (
    <section className={`plus-card ${face.loud ? "loud" : ""}`} aria-label="Sofy Plus">
      <p className="plus-name">Sofy Plus</p>
      <span className="plus-spacer" />
      {face.percent !== undefined ? <p className="plus-figure">{PERCENT.format(face.percent)}</p> : null}
      <p className={face.percent === undefined ? "plus-caption lead" : "plus-caption"}>{face.caption}</p>
      {face.percent !== undefined ? (
        <span className="plus-meter" style={{ "--share": face.percent } as CSSProperties}>
          <span />
        </span>
      ) : null}
      {subscribed ? null : <p className="plus-note">{t("plus.onPhone")}</p>}
    </section>
  );
}
