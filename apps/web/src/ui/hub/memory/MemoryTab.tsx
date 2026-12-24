import { useEffect, useState } from "react";
import type { InterestView, MemorySectionId, MemoryView } from "@sofy/protocol";
import { applyMemoryEdit, groupMemories, memoryEditMessage, saidWhen, searchMemories, type MemoryEdit, type MemorySection } from "@sofy/client/hub/memory";
import { locale, t, type MessageId } from "../../i18n.ts";
import { useHub, type Hub } from "../context.ts";
import { HubDialog } from "../dialog.tsx";
import { HubChevron, HubCompactRow, HubEmptyState, HubGroupLabel, HubListCard, HubMoreRow, HubObject, HubSearchField, NowCardRow, SEPARATOR, StageSticker } from "../kit.tsx";
import { EditField } from "./EditField.tsx";
import { LearnedGroup } from "./LearnedViews.tsx";
import "./memory.css";

/**
 * 记忆（照 iPhone MemoryViews.swift）：Sofy 对他的了解，按类摆成卡片，每张卡是 Sofy 在后台写好的一段话；
 * 点一张卡推进那一类的整页，一条条能改能删（点开多给的是条目和改删，不再把那段话排一遍）。
 * 那段话还没写好时（刚聊完、后台还在写）卡上先列这一类最新的几条，不编内容。
 * 下面是「你感兴趣的」（Sofy 照这些去找东西放进近期）和「你的偏好」。上面一个搜索框，搜到的条目和整页里的一样能改能删。
 */
export function MemoryTab() {
  const hub = useHub();
  const [query, setQuery] = useState("");
  const memories = hub.snapshot.hub.memories;
  const learned = hub.snapshot.hub.learned?.items ?? [];

  // 「你的偏好」要另外要一份（主控台连上时只要了记忆）。没连上就等连上再要。
  const online = hub.snapshot.status === "online";
  useEffect(() => {
    if (online) hub.store.sendHub({ type: "list_learned" });
  }, [hub.store, online]);

  if (!memories) {
    return (
      <div className="memory-loading" role="status" aria-label={t("hub.memory.loading")}>
        <span className="spinner" aria-hidden />
      </div>
    );
  }

  const sections = groupMemories(memories);
  if (sections.length === 0 && learned.length === 0) {
    // 聊过了但还没整理出记忆（一段对话停下来一阵才整理）：别说「一无所知」，像是刚才的话白说了。
    return <MemoryEmpty settling={hub.snapshot.entries.some((entry) => entry.body.type === "user")} />;
  }

  const hits = searchMemories(memories.items, query);
  return (
    <div className="hub-groups">
      {memories.items.length > 0 ? <HubSearchField prompt={t("hub.memory.search")} text={query} onChange={setQuery} /> : null}
      {hits === undefined ? (
        <>
          {sections.length > 0 ? (
            <div className="memory-sections">
              {sections.map((section) => (
                <MemorySectionCard key={section.id} section={section} />
              ))}
            </div>
          ) : null}
          <InterestsGroup />
          <LearnedGroup />
        </>
      ) : (
        <section className="hub-section">
          <HubGroupLabel text={hits.length === 0 ? t("hub.memory.noHits") : t("hub.memory.hits", { count: hits.length })} />
          {hits.length > 0 ? <MemoryRowsCard items={hits.slice(0, 30)} /> : null}
        </section>
      )}
    </div>
  );
}

const SECTION_NAMES: Record<MemorySectionId, MessageId> = {
  about: "hub.memory.section.about",
  work: "hub.memory.section.work",
  life: "hub.memory.section.life",
  interests: "hub.memory.section.interests",
  people: "hub.memory.section.people",
};

/** 一类的名字：你这个人、工作和学习、生活和健康、喜欢的东西、身边的人。 */
export function sectionName(id: MemorySectionId): string {
  return t(SECTION_NAMES[id]);
}

/** 一类的卡：宋体名字加箭头，下面是 Sofy 写的一段话；还没写好时是最新的三条，每条最多两行。点了推进这一类的整页。 */
function MemorySectionCard(props: { section: MemorySection }) {
  const hub = useHub();
  const { section } = props;
  const open = () => hub.push({ key: `memory:${section.id}`, title: sectionName(section.id), render: () => <MemorySectionPage sectionId={section.id} /> });
  return (
    <button type="button" className="memory-section surface pressable" onClick={open}>
      <span className="memory-section-head">
        <span className="card-headline">{sectionName(section.id)}</span>
        <HubChevron />
      </span>
      {section.summary ? (
        <span className="memory-section-summary">{section.summary}</span>
      ) : (
        <span className="memory-section-items">
          {section.items.slice(0, 3).map((item) => (
            <span key={item.id} className="memory-section-item">
              {item.text}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

/**
 * 一类的整页：顶上只有名字认路，下面是这一类的每一条和哪天说的；点一条改说法或删掉。
 * 读的是主控台里的最新数据，改了删了马上变；那段话过几秒在后台重写，回到上一页就是新的。
 */
function MemorySectionPage(props: { sectionId: MemorySectionId }) {
  const hub = useHub();
  const memories = hub.snapshot.hub.memories;
  const items = (memories ? groupMemories(memories) : []).find((section) => section.id === props.sectionId)?.items ?? [];
  if (items.length === 0) return <p className="memory-page-gone">{t("hub.memory.sectionGone")}</p>;
  return (
    <div className="hub-section">
      <MemoryRowsCard items={items} />
      <p className="memory-page-note">{t("hub.memory.sectionNote")}</p>
    </div>
  );
}

/** 一张白卡里的条目，行间细线：正文，下面一行是哪天说的。点一条弹框改说法或删掉。 */
function MemoryRowsCard(props: { items: MemoryView[] }) {
  const hub = useHub();
  const [editing, setEditing] = useState<MemoryView | null>(null);
  const [draft, setDraft] = useState("");
  const now = new Date();
  const close = () => setEditing(null);
  const run = (edit: MemoryEdit) => {
    if (editing) editMemory(hub, editing, edit);
    close();
  };
  return (
    <>
      <HubListCard className="memory-rows" separatorInset={SEPARATOR.card}>
        {props.items.map((item) => (
          <button
            key={item.id}
            type="button"
            className="hub-row-button memory-row"
            onClick={() => {
              setDraft(item.text);
              setEditing(item);
            }}
          >
            <span className="memory-row-text">{item.text}</span>
            <span className="memory-row-detail">{said(item.observedAt, now)}</span>
          </button>
        ))}
      </HubListCard>
      <HubDialog
        open={editing !== null}
        onClose={close}
        title={t("hub.memory.edit.title")}
        message={t("hub.memory.edit.message")}
        field={<EditField value={draft} label={t("hub.memory.edit.title")} onChange={setDraft} onSubmit={() => run({ action: "rewrite", text: draft })} />}
        buttons={[
          { title: t("hub.memory.save"), kind: "primary", onClick: () => run({ action: "rewrite", text: draft }) },
          { title: t("hub.memory.remove"), kind: "danger", onClick: () => run({ action: "remove" }) },
          { title: t("common.cancel"), onClick: close },
        ]}
      />
    </>
  );
}

/** 改一条记忆：先在本地改掉（界面马上有反应），服务端存好会回一份完整的；那一类的概述随后在后台重写。 */
function editMemory(hub: Hub, item: MemoryView, edit: MemoryEdit): void {
  const message = memoryEditMessage(item, edit);
  if (!message) return;
  if (!hub.store.sendHub(message)) return hub.toast(t("common.networkDown"));
  hub.store.updateHub("memories", (memories) => applyMemoryEdit(memories, message));
}

/** 哪天说的：今天、昨天，更早的写日期（照浏览器的语言写月日）。 */
function said(observedAt: string, now: Date): string {
  const when = saidWhen(observedAt, now);
  if (when === "today") return t("hub.memory.saidToday");
  if (when === "yesterday") return t("hub.memory.saidYesterday");
  return t("hub.memory.saidOn", { day: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(new Date(observedAt)) });
}

/**
 * 「你感兴趣的」：Sofy 记下的兴趣，她照这些去找东西放进近期（随近期那一期一起来）。一行一个：名字，灰字写凭什么
 * （她看出来的写明是她看出来的）。点一行可以说不感兴趣了；最后一行起个头跟她说还对什么感兴趣。
 */
function InterestsGroup() {
  const hub = useHub();
  const [dropping, setDropping] = useState<InterestView | null>(null);
  const interests = hub.snapshot.hub.editions?.interests ?? [];
  if (interests.length === 0) return null;
  const drop = (interest: InterestView) => {
    setDropping(null);
    if (!hub.store.sendHub({ type: "drop_interest", id: interest.id })) return hub.toast(t("common.networkDown"));
    hub.store.updateHub("editions", (editions) => editions && { ...editions, interests: editions.interests?.filter((item) => item.id !== interest.id) ?? [] });
  };
  return (
    <section className="hub-section">
      <div className="memory-group-head">
        <HubGroupLabel text={t("hub.memory.interests.title")} />
        <p className="memory-group-note">{t("hub.memory.interests.note")}</p>
      </div>
      <HubListCard separatorInset={SEPARATOR.card}>
        {[
          ...interests.map((interest) => (
            <button key={interest.id} type="button" className="hub-row-button pressable" onClick={() => setDropping(interest)}>
              <NowCardRow title={interest.title} detail={interestDetail(interest)} showsChevron={false} />
            </button>
          )),
          <HubMoreRow key="more" title={t("hub.memory.interests.more")} onClick={() => hub.startWith(t("hub.memory.interests.prompt"))} />,
        ]}
      </HubListCard>
      <HubDialog
        open={dropping !== null}
        onClose={() => setDropping(null)}
        title={dropping?.title ?? ""}
        message={t("hub.memory.interests.dropMessage")}
        buttons={[
          { title: t("common.cancel"), onClick: () => setDropping(null) },
          { title: t("hub.memory.interests.drop"), kind: "danger", onClick: () => dropping && drop(dropping) },
        ]}
      />
    </section>
  );
}

/** 兴趣下面那行灰字：凭什么；她看出来的写明是她看出来的。 */
function interestDetail(interest: InterestView): string | undefined {
  if (!interest.why) return interest.origin === "seen" ? t("hub.memory.interests.seen") : undefined;
  return interest.origin === "seen" ? t("hub.memory.interests.seenWhy", { why: interest.why }) : interest.why;
}

/**
 * 记忆空着（照 iPhone MemoryEmpty）：Sofy 对他的全部了解，他能看、能改、能删。样例是一张「关于你」的清单，上面坐一叠照片。
 * 聊过了只是还没整理：不说「一无所知」，告诉他一会儿就出现，不给按钮。
 */
function MemoryEmpty(props: { settling: boolean }) {
  return (
    <div className="memory-empty">
      <HubEmptyState
        headline={t("hub.memory.empty.headline")}
        line={props.settling ? t("hub.memory.empty.settling") : t("hub.memory.empty.line")}
        actions={props.settling ? [] : [{ title: t("hub.memory.empty.action"), primary: true, prompt: t("hub.memory.empty.prompt") }]}
        sample={
          <>
            <StageSticker order={0} angle={3} x={-12} y={24}>
              <HubListCard className="memory-sample" separatorInset={SEPARATOR.card}>
                <HubCompactRow text={t("hub.memory.empty.sample1")} />
                <HubCompactRow text={t("hub.memory.empty.sample2")} />
                <HubCompactRow text={t("hub.memory.empty.sample3")} />
              </HubListCard>
            </StageSticker>
            <StageSticker order={1} angle={-8} x={104} y={-66}>
              <HubObject name="photos" size={92} />
            </StageSticker>
          </>
        }
      />
    </div>
  );
}
