import { useState, type CSSProperties } from "react";
import type { LearnedView } from "@sofy/protocol";
import { applyLearnedEdit, learnedEditMessage } from "@sofy/client/hub/memory";
import { locale, t } from "../../i18n.ts";
import { useHub, type Hub } from "../context.ts";
import { HubDialog } from "../dialog.tsx";
import { GroupLabel, HubChip, HubCompactRow, HubGroupLabel, HubListCard, HubSwitch, SEPARATOR } from "../kit.tsx";
import { EditField } from "./EditField.tsx";

type LearnedEdit = { action: "rewrite"; text: string } | { action: "confirm" | "remove" };

/** 改一条学到的东西：先在本地改掉，界面马上有反应；服务端改好会回一份完整的。 */
function editLearned(hub: Hub, item: LearnedView, edit: LearnedEdit): void {
  const message = learnedEditMessage(item.id, item.text, edit);
  if (!message) return;
  if (!hub.store.sendHub(message)) return hub.toast(t("common.networkDown"));
  hub.store.updateHub("learned", (learned) => applyLearnedEdit(learned, message));
}

function openLearned(hub: Hub): void {
  hub.push({ key: "memory:learned", title: t("hub.memory.learned.title"), render: () => <LearnedPage /> });
}

/**
 * 记忆页的「你的偏好」一组（照 iPhone LearnedGroup）：最新三条紧凑行；Sofy 猜的、等他确认的那条右边直接两个胶囊答「对」「不是」。
 * 组名右边「全部 N」点开是能改能删的整页，暂停学习中也写在组名上。还没有偏好时一行告诉他怎么让她记。
 */
export function LearnedGroup() {
  const hub = useHub();
  const learned = hub.snapshot.hub.learned;
  const items = learned?.items ?? [];
  return (
    <section className="hub-section">
      <HubGroupLabel
        text={learned?.paused ? t("hub.memory.learned.titlePaused") : t("hub.memory.learned.title")}
        trailing={items.length === 0 ? t("hub.memory.learned.peek") : t("hub.memory.learned.all", { count: items.length })}
        onTrailing={() => openLearned(hub)}
      />
      <HubListCard separatorInset={SEPARATOR.card}>
        {items.length === 0 ? (
          <button type="button" className="hub-row-button pressable" onClick={() => openLearned(hub)}>
            <HubCompactRow text={t("hub.memory.learned.emptyRow")} />
          </button>
        ) : null}
        {items.slice(0, 3).map((item) =>
          item.source === "guessed" ? (
            <div key={item.id} className="hub-row compact learned-guess">
              <span className="hub-row-line">{item.text}</span>
              <HubChip title={t("hub.memory.learned.confirm")} soft onClick={() => editLearned(hub, item, { action: "confirm" })} />
              <HubChip title={t("hub.memory.learned.reject")} soft onClick={() => editLearned(hub, item, { action: "remove" })} />
            </div>
          ) : (
            <button key={item.id} type="button" className="hub-row-button pressable" onClick={() => openLearned(hub)}>
              <HubCompactRow text={item.text} />
            </button>
          ),
        )}
      </HubListCard>
    </section>
  );
}

/** 你的偏好整页：你说的、Sofy 猜的、卡片口味三组，底下暂停学习和全部重来（要再问一遍）。 */
function LearnedPage() {
  const hub = useHub();
  const [editing, setEditing] = useState<LearnedView | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmsReset, setConfirmsReset] = useState(false);
  const learned = hub.snapshot.hub.learned;
  const items = learned?.items ?? [];
  const now = new Date();
  const close = () => setEditing(null);
  const run = (edit: LearnedEdit) => {
    if (editing) editLearned(hub, editing, edit);
    close();
  };
  const edit = (item: LearnedView) => {
    setDraft(item.text);
    setEditing(item);
  };

  const groups = [
    ["hub.memory.learned.said", items.filter((item) => item.source === "said")],
    ["hub.memory.learned.guessed", items.filter((item) => item.source === "guessed")],
    ["hub.memory.learned.taste", items.filter((item) => item.source === "taste")],
  ] as const;

  const setPaused = (paused: boolean) => {
    if (!hub.store.sendHub({ type: "set_learning", paused })) return hub.toast(t("common.networkDown"));
    hub.store.updateHub("learned", (current) => ({ type: "learned", items: current?.items ?? [], paused }));
  };
  const reset = () => {
    setConfirmsReset(false);
    if (!hub.store.sendHub({ type: "set_learning", reset: true })) return hub.toast(t("common.networkDown"));
    hub.store.updateHub("learned", (current) => current && { ...current, items: [] });
  };

  const taste = editing?.source === "taste";
  return (
    <div className="hub-groups">
      {groups.map(([name, members]) =>
        members.length > 0 ? (
          <section key={name} className="hub-section">
            <GroupLabel text={t(name)} />
            <HubListCard separatorInset={SEPARATOR.card}>
              {members.map((item) => (
                <LearnedRow key={item.id} item={item} now={now} onEdit={() => edit(item)} onAnswer={(action) => editLearned(hub, item, { action })} />
              ))}
            </HubListCard>
          </section>
        ) : null,
      )}
      {items.length === 0 ? <p className="memory-page-gone">{t("hub.memory.learned.none")}</p> : null}

      <section className="hub-section">
        <GroupLabel text={t("hub.memory.learned.learning")} />
        <HubListCard separatorInset={SEPARATOR.card}>
          <div className="learned-toggle">
            <span className="hub-row-text">
              <span className="learned-toggle-title">{t("hub.memory.learned.pause")}</span>
              <span className="memory-row-detail">{t("hub.memory.learned.pauseDetail")}</span>
            </span>
            <HubSwitch on={learned?.paused ?? false} label={t("hub.memory.learned.pause")} onChange={setPaused} />
          </div>
          <button type="button" className="hub-row-button learned-reset" onClick={() => setConfirmsReset(true)}>
            {t("hub.memory.learned.reset")}
          </button>
        </HubListCard>
      </section>

      <HubDialog
        open={editing !== null}
        onClose={close}
        title={taste ? t("hub.memory.learned.removeTaste") : t("hub.memory.learned.editTitle")}
        message={taste ? t("hub.memory.learned.removeTasteMessage") : t("hub.memory.learned.editMessage")}
        field={
          taste ? undefined : (
            <EditField
              value={draft}
              label={t("hub.memory.learned.editTitle")}
              placeholder={t("hub.memory.learned.editPlaceholder")}
              onChange={setDraft}
              onSubmit={() => run({ action: "rewrite", text: draft })}
            />
          )
        }
        buttons={
          taste
            ? [
                { title: t("common.cancel"), onClick: close },
                { title: t("hub.memory.remove"), kind: "danger", onClick: () => run({ action: "remove" }) },
              ]
            : [
                { title: t("hub.memory.save"), kind: "primary", onClick: () => run({ action: "rewrite", text: draft }) },
                { title: t("hub.memory.remove"), kind: "danger", onClick: () => run({ action: "remove" }) },
                { title: t("common.cancel"), onClick: close },
              ]
        }
      />
      <HubDialog
        open={confirmsReset}
        onClose={() => setConfirmsReset(false)}
        title={t("hub.memory.learned.resetConfirm")}
        message={t("hub.memory.learned.resetMessage")}
        buttons={[
          { title: t("common.cancel"), onClick: () => setConfirmsReset(false) },
          { title: t("hub.memory.learned.reset"), kind: "danger", onClick: reset },
        ]}
      />
    </div>
  );
}

/**
 * 一条学到的东西：说法、管哪里从哪来；口味多一根把握的细条；Sofy 猜的下面两个按钮直接答。
 * 点他说的、猜的偏好可以改说法或删掉；口味只能删。
 */
function LearnedRow(props: { item: LearnedView; now: Date; onEdit: () => void; onAnswer: (action: "confirm" | "remove") => void }) {
  const { item } = props;
  return (
    <div className="learned-row">
      <button type="button" className="hub-row-button learned-row-main" onClick={props.onEdit}>
        <span className="memory-row-text">{item.text}</span>
        <span className="memory-row-detail">{learnedDetail(item)}</span>
        {item.strength !== undefined ? <StrengthBar value={item.strength} /> : null}
      </button>
      {item.source === "guessed" ? (
        <div className="learned-answers">
          <button type="button" className="learned-pill primary pressable" onClick={() => props.onAnswer("confirm")}>
            {t("hub.memory.learned.confirmLong")}
          </button>
          <button type="button" className="learned-pill pressable" onClick={() => props.onAnswer("remove")}>
            {t("hub.memory.learned.reject")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** 管哪里，从哪来。每种搭配是一整句，日期照浏览器的语言写。 */
function learnedDetail(item: LearnedView): string {
  const card = item.scope === "card";
  switch (item.source) {
    case "said": {
      if (item.at) {
        const day = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(item.at));
        return card ? t("hub.memory.learned.cardSaidOn", { day }) : t("hub.memory.learned.chatSaidOn", { day });
      }
      return card ? t("hub.memory.learned.cardSaid") : t("hub.memory.learned.chatSaid");
    }
    case "guessed":
      return card ? t("hub.memory.learned.cardGuessed") : t("hub.memory.learned.chatGuessed");
    case "taste":
      return item.detail ?? t("hub.memory.learned.taste");
  }
}

/** 口味有多大把握：一根细条，随时间淡掉。 */
function StrengthBar(props: { value: number }) {
  const share = Math.max(0.06, Math.min(1, props.value));
  return (
    <span
      className="learned-strength"
      style={{ "--share": share } as CSSProperties}
      role="img"
      aria-label={t("hub.memory.learned.strength", { percent: Math.round(Math.min(1, Math.max(0, props.value)) * 100) })}
    />
  );
}
