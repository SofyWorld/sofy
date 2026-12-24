import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CardAction, CardBody, Choice, FileRef, InviteBody, SofyBody, UserBody } from "@sofy/protocol";
import type { SofyApi } from "@sofy/client/api";
import { legacyCard, type Entry, type Row, type Step } from "@sofy/client/feed";
import { plainBubble, replyBubbles } from "@sofy/client/markdown";
import { DocumentCard, DoorCard, DraftCard, FileTile, JourneyCard, PageCard, TicketPicker } from "../bodies/index.ts";
import { CardView } from "../cards/CardView.tsx";
import { labeled, t } from "../i18n.ts";
import { Glyph } from "../kit/Glyph.tsx";
import { NoteGlyph } from "./NoteGlyph.tsx";
import { loadedPhoto, photoURL } from "./photos.ts";
import { ReplyLines } from "./Reply.tsx";

/** 长按、右键或者点旁边的小圆钮，要打开一条消息的菜单。 */
export interface MenuRequest {
  itemId: string;
  /** 按着的这一条气泡的字（复制的就是它）。 */
  text: string;
  /** Sofy 这一整段（听一下念的）。他自己的话没有。 */
  spoken?: string;
  /** Sofy 的话才能点表情、举报。 */
  fromSofy: boolean;
  reaction?: string;
  anchor: { x: number; y: number } | DOMRect;
}

/** 对话里每一条能做的事，由首页接到对话状态和连接上。 */
export interface RowActions {
  api: SofyApi;
  sofyName: string;
  choose(choice: Choice): void;
  /** 卡片上的按钮当作他说了这句话：说的话和那张卡的 key。 */
  reply(text: string, card?: string): void;
  menu(request: MenuRequest): void;
  acceptInvite(invite: InviteBody): void;
  continueWorld(worldId: string): void;
  /** 卡上的按钮交出来的动作。加日历时回 true，卡上就地写「已加进日历」。 */
  cardAction(action: CardAction, card: CardBody, itemId: string): boolean | void;
  pageSignal(itemId: string, signal: "like" | "dislike" | "open" | "save" | "dismiss", distilled?: Record<string, unknown>): void;
  toast(text: string): void;
}

/** 对话里的一行（照 iPhone 的 FeedRow）。 */
export function FeedRowView(props: { row: Row; live: boolean; actions: RowActions }) {
  const { row, actions } = props;
  if (row.kind === "steps") return <StepsRow steps={row.steps} live={props.live} />;
  if (row.kind === "cards") {
    // 同一轮连着出的几张卡：横着滑，一张比一行窄一点，右边露出下一张的边（照 iPhone CardGroupRow）。
    return (
      <div className="feed-card-group" role="group">
        {row.entries.map((entry) =>
          entry.body.type === "card" ? (
            <div key={entry.id} className="feed-card-group-item">
              <CardView card={entry.body} context="chat" onReply={(text) => actions.reply(text, entry.body.type === "card" ? entry.body.key : undefined)} onAction={(action, acted) => actions.cardAction(action, acted, entry.id)} />
            </div>
          ) : null,
        )}
      </div>
    );
  }
  const entry = row.entry;
  const body = entry.body;
  switch (body.type) {
    case "timestamp":
      return <p className="feed-caption timestamp">{body.text}</p>;
    case "scene":
      return (
        <div className="feed-scene">
          <span />
          <p>{body.text}</p>
          <span />
        </div>
      );
    case "sofy":
      return <SofyBubble entry={entry} body={body} actions={actions} />;
    case "host":
      return (
        <div className="bubble-column sofy">
          <div className="bubble sofy first last">
            <ReplyLines lines={replyBubbles([{ type: "paragraph", text: body.text }]).flat()} />
          </div>
        </div>
      );
    case "user":
      return <UserBubble entry={entry} body={body} actions={actions} />;
    case "choices":
      if (body.choices.some((choice) => choice.detail)) {
        return (
          <div className="feed-tickets">
            <TicketPicker choices={body.choices} onChoose={actions.choose} />
          </div>
        );
      }
      return (
        <div className="choice-row">
          {body.choices.map((choice) => (
            <button key={choice.id} type="button" className="choice-pill pressable" onClick={() => actions.choose(choice)}>
              {choice.title}
            </button>
          ))}
        </div>
      );
    case "note":
      return (
        <p className="feed-note footnote">
          <NoteGlyph symbol={body.symbol} />
          <span>{body.text}</span>
        </p>
      );
    case "nudge":
      return <p className="feed-caption">{t(body.from === "sofy" ? "feed.nudgeFromSofy" : "feed.nudgeFromYou", { name: actions.sofyName })}</p>;
    case "invite":
      return (
        <div className="bubble-column sofy attached">
          <DoorCard invite={body} onOpen={() => actions.acceptInvite(body)} onContinue={actions.continueWorld} />
        </div>
      );
    case "journey":
      return (
        <div className="feed-journey">
          <JourneyCard journey={body} />
        </div>
      );
    case "draft":
      return (
        <div className="bubble-column sofy attached">
          <DraftCard draft={body} onToast={actions.toast} />
        </div>
      );
    case "document":
      return (
        <div className="feed-wide feed-file">
          <DocumentCard file={body.file} summary={body.summary} api={actions.api} />
        </div>
      );
    case "card":
      return <FeedCard card={body} itemId={entry.id} actions={actions} />;
    case "page":
      return (
        <div className="feed-wide feed-page">
          <PageCard
            itemId={entry.id}
            page={body}
            api={actions.api}
            onReply={(text) => actions.reply(text)}
            onSignal={(signal, distilled) => actions.pageSignal(entry.id, signal, distilled)}
          />
        </div>
      );
    case "event":
    case "plan":
    case "notes": {
      // 第一版的日程、计划、整理（以后不再产生，老对话里还有）当成卡显示，和 iPhone 一样。
      const card = legacyCard(body, legacyLabels);
      return card ? <FeedCard card={card} itemId={entry.id} actions={actions} /> : null;
    }
    default:
      // 新版服务端加的、这一版认不得的，先不显示。
      return null;
  }
}

const legacyLabels = {
  addToCalendar: t("card.legacy.addToCalendar"),
  whenAt: (when: string, location: string) => t("card.legacy.whenAt", { when, location }),
  labeled,
};

/** 卡片占满对话的宽，不跟气泡一样只占 78%。卡上的按钮当作他说了那句话，接着在那张卡上办。 */
function FeedCard(props: { card: CardBody; itemId: string; actions: RowActions }) {
  const { card, actions } = props;
  return (
    <div className="feed-wide">
      <CardView card={card} context="chat" onReply={(text) => actions.reply(text, card.key)} onAction={(action, acted) => actions.cardAction(action, acted, props.itemId)} />
    </div>
  );
}

/**
 * Sofy 说的话：一段话按空行拆成几条短气泡连着排，连在一起的地方圆角收小，看得出是一口气说的。
 * 他点的表情贴在第一条的右上角。
 */
function SofyBubble(props: { entry: Entry; body: SofyBody; actions: RowActions }) {
  const bubbles = replyBubbles(props.body.blocks);
  const whole = bubbles.map(plainBubble).join("\n\n");
  const reaction = props.body.userReaction;
  return (
    <div className={`bubble-column sofy ${reaction ? "reacted" : ""}`}>
      {bubbles.map((lines, index) => (
        <MenuTarget
          key={index}
          className={`bubble sofy ${index === 0 ? "first" : ""} ${index === bubbles.length - 1 ? "last" : ""}`}
          request={(anchor) => ({ itemId: props.entry.id, text: plainBubble(lines), spoken: whole, fromSofy: true, reaction, anchor })}
          onMenu={props.actions.menu}
        >
          <ReplyLines lines={lines} />
          {index === 0 && reaction ? <ReactionBadge emoji={reaction} byYou /> : null}
        </MenuTarget>
      ))}
    </div>
  );
}

/** 他说的话：照片在上面一张张靠右排，再是文件，最后是墨色气泡。Sofy 偶尔点的表情贴在左上角。 */
function UserBubble(props: { entry: Entry; body: UserBody; actions: RowActions }) {
  const { entry, body } = props;
  const photos = entry.localPhotos ?? body.images?.map((image) => ({ id: image.id, width: image.width, height: image.height })) ?? [];
  return (
    <div className={`bubble-column user ${body.reaction ? "reacted" : ""}`}>
      {photos.map((photo, index) => (
        <FeedPhoto key={index} photo={photo} api={props.actions.api} />
      ))}
      {body.files?.map((file: FileRef) => <FileTile key={file.id} file={file} api={props.actions.api} />)}
      {body.voiceSeconds ? (
        <VoiceNote seconds={body.voiceSeconds} transcript={body.text} />
      ) : body.text ? (
        <MenuTarget className="bubble user" request={(anchor) => ({ itemId: entry.id, text: body.text, fromSofy: false, anchor })} onMenu={props.actions.menu}>
          <span className="bubble-text">{body.text}</span>
          {body.reaction ? <ReactionBadge emoji={body.reaction} byYou={false} /> : null}
        </MenuTarget>
      ) : null}
    </div>
  );
}

/** 他从手机上按住说的一条语音：网页上没有录音，只是个样子，转出来的字跟在下面。 */
function VoiceNote(props: { seconds: number; transcript: string }) {
  const width = Math.min(76 + (props.seconds - 1) * 3, 210);
  return (
    <>
      <div className="voice-note" style={{ width }} role="img" aria-label={t("feed.voice", { seconds: props.seconds })}>
        <span className="voice-seconds">{props.seconds}″</span>
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
          <path d="M9 8.6a5 5 0 0 1 0 6.8M12.8 5.6a9 9 0 0 1 0 12.8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="5.6" cy="12" r="1.9" fill="currentColor" />
        </svg>
      </div>
      {props.transcript ? <p className="voice-transcript">{props.transcript}</p> : null}
    </>
  );
}

function ReactionBadge(props: { emoji: string; byYou: boolean }) {
  return (
    <span className={`reaction-badge ${props.byYou ? "mine" : "theirs"}`} role="img" aria-label={t(props.byYou ? "feed.reactedByYou" : "feed.reactedBySofy", { emoji: props.emoji })}>
      {props.emoji}
    </span>
  );
}

/**
 * 一条能打开菜单的气泡：电脑上右键（选着字时让浏览器自己的菜单出来）或者点旁边浮出来的小圆钮，
 * 手机上长按。菜单里是表情、复制、听一下、分享、举报（照 iPhone 的 MessageMenu）。
 */
function MenuTarget(props: { className: string; request: (anchor: MenuRequest["anchor"]) => MenuRequest; onMenu: (request: MenuRequest) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  /** 上次由长按打开的时候：安卓的浏览器长按后还会来一下 contextmenu，那一下只拦住浏览器自己的菜单。 */
  const pressedOpen = useRef(0);
  const [pressed, setPressed] = useState(false);
  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
    setPressed(false);
  };
  useEffect(() => cancel, []);
  const open = (anchor: MenuRequest["anchor"]) => props.onMenu(props.request(anchor));
  const rect = () => ref.current?.getBoundingClientRect() ?? new DOMRect();
  return (
    <div
      ref={ref}
      className={`${props.className} menu-target ${pressed ? "pressed" : ""}`}
      onContextMenu={(event) => {
        if (performance.now() - pressedOpen.current < 1_000) {
          event.preventDefault();
          return;
        }
        // 选着这条里的字时右键：让浏览器自己的菜单出来（复制选中的那几个字）。
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && ref.current?.contains(selection.anchorNode)) return;
        event.preventDefault();
        const touch = (event.nativeEvent as Partial<PointerEvent>).pointerType === "touch";
        // 键盘上的菜单键打开时没有指针的位置：贴着气泡。
        const keyboard = event.clientX === 0 && event.clientY === 0;
        open(touch || keyboard ? rect() : { x: event.clientX, y: event.clientY });
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "touch") return;
        const { clientX: x, clientY: y } = event;
        press.current = {
          x,
          y,
          timer: window.setTimeout(() => {
            press.current = null;
            setPressed(false);
            pressedOpen.current = performance.now();
            navigator.vibrate?.(8);
            open(rect());
          }, 420),
        };
        setPressed(true);
      }}
      onPointerMove={(event) => {
        if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 8) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
    >
      {props.children}
      <span className="bubble-more-rail">
        <button
          type="button"
          className="bubble-more glass pressable"
          aria-label={t("menu.more")}
          title={t("menu.more")}
          onClick={(event) => {
            event.stopPropagation();
            open(rect());
          }}
        >
          <Glyph name="more" size={16} />
        </button>
      </span>
    </div>
  );
}

/**
 * 对话里的一张照片：刚发的用本机那张，别的带着登录去后端取（/images/<id>），取过的这次打开都记着。
 * 最大 220 宽、260 高，按原比例，圆角 18。
 */
function FeedPhoto(props: { photo: { url?: string; id?: string; width: number; height: number }; api: SofyApi }) {
  const { photo } = props;
  const [url, setUrl] = useState(photo.url ?? (photo.id ? loadedPhoto(photo.id) : undefined));
  useEffect(() => {
    if (url || !photo.id) return;
    let alive = true;
    photoURL(props.api, photo.id).then(
      (loaded) => {
        if (alive) setUrl(loaded);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [photo.id, props.api, url]);
  const ratio = Math.max(photo.width, 1) / Math.max(photo.height, 1);
  // 和 iPhone 一样：按比例放进 220×260 的框里。
  const width = Math.min(220, 260 * ratio);
  return (
    <div className="feed-photo" style={{ width, aspectRatio: `${ratio}` }}>
      {url ? <img src={url} alt="" draggable={false} /> : null}
    </div>
  );
}

/** Sofy 这一轮查了什么、看了哪页：平时收成一行「查了 3 次资料」，点一下展开逐条看。 */
function StepsRow(props: { steps: Step[]; live: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const searches = props.steps.filter((step) => step.symbol === "magnifyingglass").length;
  const reads = props.steps.length - searches;
  const summary = props.live
    ? t("feed.stepsLive")
    : searches > 0 && reads > 0
      ? t("feed.stepsBoth", { searches, reads })
      : searches > 0
        ? t("feed.stepsSearches", { count: searches })
        : reads > 0
          ? t("feed.stepsReads", { count: reads })
          : "";
  return (
    <div className="feed-steps">
      <button type="button" className="steps-toggle footnote" aria-expanded={expanded} title={t(expanded ? "feed.stepsCollapse" : "feed.stepsExpand")} onClick={() => setExpanded(!expanded)}>
        <NoteGlyph symbol="magnifyingglass" size={13} />
        <span>{summary}</span>
        <svg className={`steps-chevron ${expanded ? "open" : ""}`} width="10" height="10" viewBox="0 0 24 24" aria-hidden>
          <path d="M9 5.6l6.4 6.4L9 18.4" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {expanded ? (
        <ul className="steps-list footnote">
          {props.steps.map((step, index) => (
            <li key={index}>
              <NoteGlyph symbol={step.symbol} size={13} />
              <span>{step.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
