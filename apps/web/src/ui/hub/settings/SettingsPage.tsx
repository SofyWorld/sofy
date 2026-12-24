import { useEffect, useRef, useState } from "react";
import { ApiError } from "@sofy/client/api";
import { readClaims } from "@sofy/client/session";
import { APP_BUILD } from "../../config.ts";
import { failureText } from "../../errors.ts";
import { lang, t } from "../../i18n.ts";
import { avatarJPEG, loadedPhoto, photoURL } from "../../home/photos.ts";
import { SHELL } from "../../shell.ts";
import { useHub } from "../context.ts";
import { HubDialog } from "../dialog.tsx";
import { Glyph } from "../../kit/Glyph.tsx";
import { HubChevron, HubCompactRow, HubGroupLabel, HubListCard, HubRow, HubSwitch, SEPARATOR } from "../kit.tsx";
import { MemoryTab } from "../memory/MemoryTab.tsx";
import { ConnectionsPage, SkillsPage } from "../tools/ToolsPages.tsx";
import { PlusCard } from "./PlusCard.tsx";

/** 这台浏览器上 Sofy 的通知：浏览器不支持、关着、开着、被浏览器拦了。 */
export type NotifyState = "unsupported" | "off" | "on" | "blocked";

/** 设置页从首页拿的：通知、退出登录、账号是谁，删号、清空数据办完以后怎么收尾。 */
export interface SettingsProps {
  notify: NotifyState;
  onNotify: (on: boolean) => void;
  onSignOut: () => void;
  /** 当前登录的 token：读出账号 ID 和怎么登录的。 */
  token: string | null;
  /** 号删掉了：等于退出登录，本机的对话也清掉。 */
  onDeleted: () => void;
  /** 数据清空了，账号留着：本机的对话清掉，重新连一次，从头认识。 */
  onWiped: () => void;
}

/** 帮助和条款的网页，按界面语言打开。 */
function legalURL(page: "support" | "privacy" | "terms"): string {
  return `https://example.com/${page}?lang=${encodeURIComponent(lang)}`;
}

function signInKind(token: string | null): string {
  return (token ? readClaims(token)?.kind : undefined) ?? "";
}

/**
 * 设置（照 iPhone 的 SettingsPage，主控台右上角推进来的一整页）：会员卡（额度，只看不买）、他是谁（点进去是账号和数据）、
 * 技能、记忆、连接（从主控台挪进来），这台设备（通知、帮电脑登录）、帮助和条款、退出登录、版本号。
 * 清空数据、删号这种收不回来的事放在「账号和数据」里，不和平常要点的东西挨着。订阅在手机上买。一天推几次、几点不推不做成开关，跟 Sofy 说一句就改。
 */
export function SettingsPage(props: SettingsProps) {
  const hub = useHub();
  const [confirmsSignOut, setConfirmsSignOut] = useState(false);
  const name = hub.snapshot.profile.name?.trim();
  const kind = signInKind(props.token);
  const signInLine =
    kind === "apple"
      ? t("settings.signInApple")
      : kind === "google"
        ? t("settings.signInGoogle")
        : kind === "phone"
          ? t("settings.signInPhone")
          : kind === "test"
            ? t("settings.signInTest")
            : t("settings.signInEmail");
  const notifyDetail = props.notify === "blocked" ? t("settings.notifyBlocked") : props.notify === "on" ? t("settings.notifyOn") : t("settings.notifyOff");

  return (
    <div className="hub-settings">
      <PlusCard />
      <HubListCard>
        <button
          type="button"
          className="hub-row manage pressable"
          onClick={() => hub.push({ key: "account", title: t("settings.accountTitle"), render: () => <AccountPage {...props} /> })}
        >
          <UserAvatar size={40} />
          <span className="hub-row-text">
            <span className="hub-row-title">{name || t("hub.masthead.you")}</span>
            <span className="hub-row-detail">{signInLine}</span>
          </span>
          <HubChevron />
        </button>
      </HubListCard>

      <HubListCard>
        {(
          [
            ["pencil", "settings.entry.skills", "settings.skills.line", () => <SkillsPage />],
            ["bulb", "settings.entry.memory", "settings.memory.line", () => <MemoryTab />],
            ["calendar", "settings.entry.connections", "settings.connections.line", () => <ConnectionsPage />],
          ] as const
        ).map(([object, title, detail, render]) => (
          <button key={title} type="button" className="hub-row-button pressable" onClick={() => hub.push({ key: title, title: t(title), render })}>
            <HubRow glyph={{ object }} title={t(title)} detail={t(detail)} />
          </button>
        ))}
      </HubListCard>

      <section className="hub-section">
        <HubGroupLabel text={t("settings.device")} />
        <HubListCard>
          {props.notify !== "unsupported" ? (
            <HubRow
              glyph={{ symbol: "bell" }}
              title={t("settings.notifications")}
              detail={notifyDetail}
              accessory={<HubSwitch on={props.notify === "on"} label={t("settings.notifications")} disabled={props.notify === "blocked"} onChange={props.onNotify} />}
            />
          ) : null}
          <button type="button" className="hub-row-button pressable" onClick={() => hub.push({ key: "computer", render: () => <ComputerPage onSignedOut={props.onSignOut} /> })}>
            <HubRow glyph={{ symbol: "laptop" }} title={t("claim.title")} detail={t("settings.computerDetail")} />
          </button>
        </HubListCard>
        {props.notify === "blocked" ? <p className="hub-note">{t("settings.notificationsBlocked")}</p> : null}
        {SHELL === "windows" ? <p className="hub-note">{t("settings.quickCapture")}</p> : null}
      </section>

      <section className="hub-section">
        <HubGroupLabel text={t("settings.help")} />
        <HubListCard>
          {(
            [
              ["envelope", "settings.support", "support"],
              ["document", "consent.privacy", "privacy"],
              ["checklist", "consent.terms", "terms"],
            ] as const
          ).map(([object, title, page]) => (
            <a key={page} className="hub-row-button pressable" href={legalURL(page)} target="_blank" rel="noopener noreferrer">
              <HubRow glyph={{ object }} title={t(title)} />
            </a>
          ))}
        </HubListCard>
      </section>

      <div className="hub-settings-footer">
        <button type="button" className="capsule wide soft pressable" onClick={() => setConfirmsSignOut(true)}>
          {t("settings.signOut")}
        </button>
        <p className="secondary">{t("settings.version", { build: APP_BUILD })}</p>
      </div>

      <HubDialog
        open={confirmsSignOut}
        onClose={() => setConfirmsSignOut(false)}
        title={t("settings.signOutConfirm")}
        message={t("settings.signOutMessage")}
        buttons={[
          { title: t("common.cancel"), onClick: () => setConfirmsSignOut(false) },
          {
            title: t("settings.signOut"),
            kind: "danger",
            onClick: () => {
              setConfirmsSignOut(false);
              hub.leave(props.onSignOut);
            },
          },
        ]}
      />
    </div>
  );
}

/**
 * 账号和数据：怎么登录的、账号 ID（联系我们时附上它），以及清空数据、删除账号两件收不回来的事。
 * 都要再问一遍：删号弹确认框；清空数据要他亲手打「清空」两个字。
 */
function AccountPage(props: SettingsProps) {
  const hub = useHub();
  const [copied, setCopied] = useState(false);
  const [confirmsDelete, setConfirmsDelete] = useState(false);
  const [confirmsWipe, setConfirmsWipe] = useState(false);
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const kind = signInKind(props.token);
  const userId = props.token ? readClaims(props.token)?.userId : undefined;
  const method =
    kind === "apple"
      ? t("settings.methodApple")
      : kind === "google"
        ? t("settings.methodGoogle")
        : kind === "phone"
          ? t("settings.methodPhone")
          : kind === "test"
            ? t("settings.methodTest")
            : t("settings.methodEmail");
  const wipeWord = t("settings.wipeWord");
  const wordMatches = word.trim().toLocaleLowerCase() === wipeWord.toLocaleLowerCase();

  const copy = () => {
    if (!userId) return;
    void navigator.clipboard?.writeText(userId).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1_600);
      },
      () => {},
    );
  };

  const run = async (job: () => Promise<void>, done: () => void, failed: string) => {
    setBusy(true);
    try {
      await job();
      hub.leave(done);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return hub.leave(props.onSignOut);
      hub.toast(failureText(error, failed));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hub-settings">
      <section className="hub-section">
        <HubGroupLabel text={t("settings.groupSignIn")} />
        <HubListCard separatorInset={SEPARATOR.card}>
          <HubCompactRow text={t("settings.signInMethod")} end={method} />
          {userId ? (
            <button type="button" className="hub-row-button pressable" aria-label={copied ? t("settings.copied") : t("settings.copyId")} onClick={copy}>
              <HubCompactRow text={t("settings.accountId")} end={copied ? t("settings.copied") : userId.slice(0, 8).toUpperCase()} />
            </button>
          ) : null}
        </HubListCard>
      </section>
      <section className="hub-section">
        <HubGroupLabel text={t("settings.data")} />
        <HubListCard separatorInset={SEPARATOR.card}>
          <button
            type="button"
            className="hub-row-button pressable"
            onClick={() => {
              setWord("");
              setConfirmsWipe(true);
            }}
          >
            <HubRow title={t("settings.wipe")} detail={t("settings.wipeDetail")} danger accessory={null} />
          </button>
          <button type="button" className="hub-row-button pressable" onClick={() => setConfirmsDelete(true)}>
            <HubRow title={t("settings.delete")} detail={t("settings.deleteDetail")} danger accessory={null} />
          </button>
        </HubListCard>
      </section>

      <HubDialog
        open={confirmsWipe}
        onClose={() => setConfirmsWipe(false)}
        title={t("settings.wipeConfirm")}
        message={t("settings.wipeMessage", { word: wipeWord })}
        field={
          <input
            className="hub-dialog-input"
            value={word}
            placeholder={wipeWord}
            aria-label={wipeWord}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            onChange={(event) => setWord(event.target.value)}
          />
        }
        buttons={[
          { title: t("common.cancel"), onClick: () => setConfirmsWipe(false) },
          {
            title: t("settings.wipeButton"),
            kind: "danger",
            disabled: !wordMatches || busy,
            onClick: () => {
              setConfirmsWipe(false);
              void run(() => hub.api.wipeData(), props.onWiped, t("settings.wipeFailed"));
            },
          },
        ]}
      />
      <HubDialog
        open={confirmsDelete}
        onClose={() => setConfirmsDelete(false)}
        title={t("settings.deleteConfirm")}
        message={t("settings.deleteMessage")}
        buttons={[
          { title: t("common.cancel"), onClick: () => setConfirmsDelete(false) },
          {
            title: t("settings.deleteButton"),
            kind: "danger",
            disabled: busy,
            onClick: () => {
              setConfirmsDelete(false);
              void run(() => hub.api.deleteAccount(), props.onDeleted, t("settings.deleteFailed"));
            },
          },
        ]}
      />
    </div>
  );
}

/**
 * 登录电脑（照 iPhone 的 ComputerSignInPage）：网页版、Windows 版屏幕上出一个码，在这里输码下面那 6 位，电脑就登进同一个号。
 * 安卓上用系统相机扫码会直接打开 /pair/<码> 那一页（PairLanding），这里是扫不了时自己输。
 */
function ComputerPage(props: { onSignedOut: () => void }) {
  const hub = useHub();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [device, setDevice] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  const ready = code.length === 6 && !busy;

  const claim = async () => {
    if (!ready) return;
    setBusy(true);
    setFailure(null);
    try {
      setDevice(await hub.api.pairClaim(code));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return hub.leave(props.onSignedOut);
      setFailure(failureText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hub-computer">
      <div className="hub-computer-head">
        <span className="hub-computer-glyph" aria-hidden>
          <Glyph name="laptop" size={30} />
        </span>
        <h2 className="display">{device === null ? t("claim.title") : t("claim.done")}</h2>
        <p className="secondary">{device === null ? t("claim.detail") : device ? t("claim.doneDetail", { device }) : t("claim.detail")}</p>
        {failure ? <p className="hub-computer-failure">{failure}</p> : null}
      </div>
      {device === null ? (
        <>
          <HubGroupLabel text={t("settings.computerCode")} />
          <div className="hub-computer-card surface">
            <p className="hub-computer-how">{t("settings.computerHow")}</p>
            <input
              ref={field}
              className="hub-computer-code"
              value={code}
              placeholder="ABC234"
              aria-label={t("pair.codeLabel")}
              inputMode="text"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              spellCheck={false}
              onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
              onKeyDown={(event) => {
                if (event.key === "Enter") void claim();
              }}
            />
          </div>
          <button type="button" className="capsule wide ink pressable hub-computer-go" disabled={!ready} aria-busy={busy || undefined} onClick={() => void claim()}>
            {busy ? <span className="spinner" aria-hidden /> : t("claim.confirm")}
          </button>
        </>
      ) : (
        <button type="button" className="capsule wide ink pressable hub-computer-go" onClick={hub.pop}>
          {t("common.ok")}
        </button>
      )}
    </div>
  );
}

/**
 * 换头像（照 iPhone 的 AvatarPicker）：上面是现在的头像，下面从相册选一张，选了立刻换上。
 * iPhone 上那 16 个黏土默认头像是代码现捏的，网页这一版画不出来，挑过的照样显示成素净的人形。
 */
export function AvatarPage() {
  const hub = useHub();
  const picker = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setSaving(true);
    const photo = await avatarJPEG(file);
    setSaving(false);
    if (!photo) return hub.toast(t("hub.avatar.unreadable"));
    if (!hub.store.setProfile({ photo })) hub.toast(t("hub.avatar.offline"));
  };
  return (
    <div className="hub-avatar-page">
      <UserAvatar size={88} />
      <button type="button" className="capsule wide soft pressable" disabled={saving} aria-busy={saving || undefined} onClick={() => picker.current?.click()}>
        {saving ? <span className="spinner" aria-hidden /> : t("hub.avatar.pick")}
      </button>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          void pick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </div>
  );
}

/** 圆形头像：照片；没有照片就是白底上一个灰色的人形（iPhone 上挑的黏土头像网页这一版画不出来，也先这样）。 */
export function UserAvatar(props: { size: number }) {
  const hub = useHub();
  const photo = hub.snapshot.profile.avatar?.photo;
  const [url, setUrl] = useState(() => (photo ? loadedPhoto(photo) : undefined));
  useEffect(() => {
    if (!photo) {
      setUrl(undefined);
      return;
    }
    let alive = true;
    setUrl(loadedPhoto(photo));
    photoURL(hub.api, photo).then(
      (loaded) => {
        if (alive) setUrl(loaded);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [photo, hub.api]);
  return (
    <span className="hub-avatar" style={{ width: props.size, height: props.size }} aria-hidden>
      {url ? (
        <img src={url} alt="" draggable={false} />
      ) : (
        <svg viewBox="0 0 40 40" width={props.size} height={props.size}>
          <circle cx="20" cy="15.6" r="6.6" />
          <path d="M7.6 34.6c1.6-6.6 6.6-10.2 12.4-10.2s10.8 3.6 12.4 10.2" />
        </svg>
      )}
    </span>
  );
}

/** 点名字改名字：写在主控台的最上面。空的是清掉（显示「你」）。 */
export function RenameDialog(props: { open: boolean; onClose: () => void }) {
  const hub = useHub();
  const [draft, setDraft] = useState("");
  useEffect(() => {
    if (props.open) setDraft(hub.snapshot.profile.name ?? "");
    // 只在打开的那一下取现在的名字。
  }, [props.open]);
  const save = () => {
    props.onClose();
    if (draft.trim() === (hub.snapshot.profile.name ?? "")) return;
    if (!hub.store.setProfile({ name: draft.slice(0, 16) })) hub.toast(t("common.networkDown"));
  };
  return (
    <HubDialog
      open={props.open}
      onClose={props.onClose}
      title={t("hub.rename.title")}
      message={t("hub.rename.message")}
      field={
        <input
          className="hub-dialog-input"
          value={draft}
          maxLength={16}
          placeholder={t("hub.rename.placeholder")}
          aria-label={t("hub.rename.placeholder")}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) save();
          }}
        />
      }
      buttons={[
        { title: t("common.cancel"), onClick: props.onClose },
        { title: t("common.ok"), kind: "primary", onClick: save },
      ]}
    />
  );
}
