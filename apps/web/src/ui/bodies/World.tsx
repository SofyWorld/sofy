/**
 * 故事世界在对话里留下的东西（照 iPhone 的 GadgetCards.swift 的任意门、FeedViews.swift 的旅程卡、WorldHub.swift 的 HostBadge）。
 *
 * 主持人画成 Sofy 的样子，身体是那个世界的颜色（后端新加的主持人在 iPhone 上也是这样画的）。
 * iPhone 上画好专门造型的李白、晏子，和后端给了装扮（头饰、道具）的 Sofy，网页上还没有这几样画法：
 * 李白、晏子画成他们颜色的 Sofy；换了装的画原版 Sofy（墨色身体），头饰和道具不画。
 */
import type { HostView, InviteBody, JourneyBody } from "@sofy/protocol";
import type { CSSProperties } from "react";
import { t } from "../i18n.ts";
import { SofyFigure } from "../sofy/SofyFigure.tsx";
import { BodyShell, ChipButton } from "./CardShell.tsx";
import { usePageDark } from "./dark.ts";
import { doorInk, hostInk, inviteEnded } from "@sofy/client/bodies/world";
import "./bodies.css";

/** 主持人的小像：Sofy 的半身取景，宽 size、高 0.86 × size。 */
export function HostBadge(props: { host: HostView; size: number }) {
  const dark = usePageDark();
  const ink = hostInk(props.host);
  return (
    <span className="host-badge" style={{ width: props.size, height: props.size * 0.86 }} aria-hidden>
      <SofyFigure mood="idle" variant="badge" width={props.size} color={ink ? (dark ? ink.dark : ink.light) : undefined} />
    </span>
  );
}

/** 一扇门：拱形门框，门里透出这个世界的颜色，主持人站在里面；关上时门板合起来。176 × 118，和 iPhone 一样的几何。 */
function DoorArt(props: { host: HostView; open: boolean }) {
  const dark = usePageDark();
  const ink = doorInk(props.host);
  const figure = hostInk(props.host);
  const style = (ink ? { "--door-light": ink.light, "--door-dark": ink.dark } : {}) as CSSProperties;
  // 门框 82 × 112 立在地上，上面是半圆；门板推开在右边，30 宽、比门框矮 8，往外斜。
  const arch = "M47 118V47A41 41 0 0 1 129 47V118";
  return (
    <div
      className={`door-art ${ink ? "tinted" : ""}`}
      style={style}
      role="img"
      aria-label={props.open ? t("door.artOpen", { name: props.host.name }) : t("door.artClosed")}
    >
      <svg width="176" height="118" viewBox="0 0 176 118" aria-hidden>
        <rect className="door-ground" x="0" y="116" width="176" height="2" rx="1" />
        <path className="door-glow" d={arch} />
        {!props.open && (
          <>
            <path className="door-shut" d={arch} />
            <rect className="door-seam" x="87.4" y="6" width="1.2" height="112" />
          </>
        )}
        <path className="door-frame" d={arch} />
        {props.open && <path className="door-leaf" d="M129 118V14L159 26.48V111.76Z" />}
      </svg>
      {props.open && (
        <span className="door-figure">
          <SofyFigure mood="idle" variant="badge" width={58} color={figure ? (dark ? figure.dark : figure.light) : undefined} />
        </span>
      )}
    </div>
  );
}

/**
 * 任意门：通往一个故事世界。没去过时是一扇开着的门，主持人站在门里；去过之后这张卡就是那个世界的存档，
 * 写着停在哪，点"接着玩"回去。走完了门关上、盖一个章。
 */
export function DoorCard(props: { invite: InviteBody; onOpen: () => void; onContinue: (worldId: string) => void }) {
  const { invite } = props;
  const ended = inviteEnded(invite);
  const worldId = invite.worldId;
  let action = null;
  if (worldId && invite.accepted) {
    action = <ChipButton title={t(ended ? "door.again" : "door.continue")} primary={!ended} onClick={() => props.onContinue(worldId)} />;
  } else if (!invite.accepted) {
    action = <ChipButton title={t("door.open")} primary onClick={props.onOpen} />;
  }
  return (
    <BodyShell className="door-card" actions={action}>
      <div className="door-art-row">
        <DoorArt host={invite.host} open={!ended} />
        {ended && <span className="door-stamp">{t("door.ended")}</span>}
      </div>
      <div className="door-text">
        <p className="card-headline door-title">{invite.title}</p>
        <p className="door-detail">{invite.status ?? invite.reason}</p>
      </div>
    </BodyShell>
  );
}

/** 从世界回来后，现实对话里留下的旅程卡片：浅灰底的一块，居中写去了哪、发生了什么、待了多久。 */
export function JourneyCard(props: { journey: JourneyBody }) {
  const { journey } = props;
  const values = { episode: journey.episodeIndex, minutes: journey.minutes };
  return (
    <div className="journey">
      <div className="journey-card">
        <p className="journey-head">
          <HostBadge host={journey.host} size={26} />
          <span>{t("journey.back", { world: journey.worldTitle })}</span>
        </p>
        <p className="journey-summary">{journey.summary}</p>
        <p className="journey-meta">{t(journey.ended ? "journey.ended" : "journey.unfinished", values)}</p>
      </div>
    </div>
  );
}
