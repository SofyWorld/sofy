import type { FeedItem } from "@sofy/protocol";
import { promptLangName, type Spoken } from "@sofy/i18n/lang";
import { ModelRequestError, requestToolCall, type Meter } from "../../platform/llm.ts";
import { log } from "../../platform/log.ts";
import type { AgentContext } from "../kernel/context.ts";
import { ToolInputError } from "../tools/kit.ts";
import { type PlayableMedia, type PlayableSubject, staleTitle, titleMatches } from "./playable/rules.ts";
import { composeCard } from "./cards/compose.ts";
import { objectFor } from "./cards/layout.ts";
import { carriesLedger, ledgerProblems, ledgerText, type LedgerRef, refLabels, scopeProblems, unownedProblem } from "../edition/ledger-refs.ts";
import type { LedgerEntry } from "../health/tracked.ts";
import { byValue, chronological, defaultFind, FILL_TOOL, FILL_TOOL_NAME, fillTemplate, seriesMeaningful } from "./cards/template/fill.ts";
import { slotDefaults, templateInputs } from "./cards/template/inputs.ts";
import { missedForData, missedLine, PICK_TEMPLATE_TOOL, PICK_TOOL_NAME, pickedApp, pickedForms, pickedNumbersQuery, pickedPlay, pickTemplateMessages } from "./cards/template/pick.ts";
import { settle } from "./cards/template/store.ts";
import { catalogForm, needsImage, validateData } from "./cards/template/catalog.ts";
import { stockMedia, storedTemplate, type TemplateFace } from "./cards/template/stored.ts";
import { type Card, isGoalCard } from "./shelf.ts";

/**
 * 一张卡照卡片库的模板出。今天页、对话里递的卡、计划写的卡、日程卡
 * 都走这一条：卡写好以后挑模板（pick.ts，只看短目录）→ 按挑中的模板的格子找素材（能播的那一段、原文正文、图表要的数）→
 * 照模板填、每个图格找图（cards/template/fill.ts）→ 记在卡上（face.template），排卡面时照它画。
 * 一个模板都填不成，卡照代码的兜底样子画（envelope.ts 的 fallbackEnvelope）。
 *
 * 长期里在追的事（目标卡、记录的数）不走这里：那些数是他自己的记录，按数据的形状直接定样子（long-envelope.ts），不用模型猜、不用找。
 */

type TemplaterContext = Pick<AgentContext, "env" | "userId" | "clock" | "timezone" | "llm" | "feedLog" | "broadcast" | "waitUntil" | "web">;

export interface TemplaterNeighbours {
  /** 这张卡能播的那一段（shelf/playable，按卡存着）。 */
  playable(key: string, subject: PlayableSubject, options?: { retry?: boolean }): Promise<PlayableMedia & { tried?: string[] }>;
  spoken(): Spoken | undefined;
  /** App 报上来放不了的视频号记到这张卡名下；卡上的视频因此没了是 true。 */
  gone(key: string, ids: string[]): boolean;
  /** 这张卡存着的能播的东西（不联网）：有视频就在挑样子时告诉模型。 */
  storedMedia(key: string): PlayableMedia | undefined;
  /** 他账上现在记着的几块（TrackedService.ledgerEntries）：填出来的字里讲成他的数要在这里找得到。 */
  ledgerEntries(): LedgerEntry[];
}

/** 这张卡讲的那一条原文（编一期时是找来的那条；别的卡从写卡时的 page 找法里取）。 */
export interface CardSource {
  title: string;
  line: string;
  url?: string;
}

export interface TemplateOptions {
  source?: CardSource;
  /** 同一期几张卡共用：同一张图不用两次。 */
  used?: Set<string>;
  meter?: Meter;
  /** 管理口重套（force）：能播的东西存着的是空的也马上重取。 */
  retry?: boolean;
  /** 主控台上别的卡已经用了哪些模板、各几张（让一天的卡不重样）；不给就当没有。 */
  onShelf?: Map<string, number>;
}

/** 一次最多补套几张（每张两三次低档调用）。 */
const MAX_RETEMPLATE = 8;
/** 往回看多少条找卡。 */
const LOOKBACK = 500;

export class CardTemplater {
  readonly #context: TemplaterContext;
  readonly #neighbours: TemplaterNeighbours;
  /** 正在套的卡（同一张卡在套的时候又写了一次，不再并行套第二遍）。 */
  readonly #busy = new Set<string>();

  constructor(context: TemplaterContext, neighbours: TemplaterNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
  }

  /**
   * 要不要套：有 key 的内容卡（对话里递的、放上主控台的都算；不是在追的事、不是记忆），这份内容还没套过（套过没成的也不再套，等内容变了）。
   * 对话里递的卡没有 shelf，以前要求有 shelf，聊天的卡一张都没套过模板。
   */
  static wants(card: Card): boolean {
    return !!card.key && card.shelf !== "memory" && !isGoalCard(card) && !storedTemplate(card.face) && !(card.face as { templateTrail?: unknown } | undefined)?.templateTrail;
  }

  /** 卡刚放上（ShelfService.place）：没套过的在后台套，套好原地换掉卡面。对话不等它。 */
  schedule(card: Card): void {
    if (!CardTemplater.wants(card) || this.#busy.has(card.key!)) return;
    this.#context.waitUntil(this.refill(card.key!).catch((error: unknown) => log.error("card.template_failed", { user: this.#context.userId }, error)));
  }

  /** 照卡上现在的内容套一次、记回卡上。卡在套的过程中又改了（标题、说明变了）就不记，等新的那次。 */
  async refill(key: string, options: { force?: boolean; used?: Set<string>; meter?: Meter; replace?: boolean } = {}): Promise<boolean> {
    const latest = this.#latest(key);
    if (!latest || (!options.force && !CardTemplater.wants(latest)) || this.#busy.has(key)) return false;
    this.#busy.add(key);
    const job = options.meter ? undefined : this.#context.llm.jobMeter("card");
    try {
      const now = this.#context.clock.now();
      const fresh = await this.template(latest, now, { ...(options.used ? { used: options.used } : {}), ...(options.force ? { retry: true } : {}), onShelf: this.#shelfForms(key, now), meter: options.meter ?? job!.meter });
      if (fresh === latest) return false;
      // replace：原来的卡面放不了了（App 报视频都删了），不拿它和新的比谁更满。
      const body = options.replace ? fresh : keepRicher(latest, fresh, now, inMainland(this.#context.timezone()), (old) => stillHolds(old, fresh));
      const done = !!storedTemplate(body.face);
      const current = this.#latest(key);
      if (!current || current.title !== latest.title || current.detail !== latest.detail) return false;
      return this.#attach(body, now) && done;
    } catch (error) {
      if (!(error instanceof ModelRequestError || error instanceof ToolInputError || error instanceof SyntaxError)) throw error;
      log.warn("card.template_failed", { user: this.#context.userId, card: key }, error);
      return false;
    } finally {
      this.#busy.delete(key);
      job?.finish();
    }
  }

  /** App 报这张卡的视频放不了（删了、下架了）：记下来，卡上的视频连备选都放不了就跳过这些重找、重套这张卡。 */
  async mediaGone(key: string, ids: string[]): Promise<void> {
    if (!this.#neighbours.gone(key, ids)) return;
    log.info("card.media_gone", { user: this.#context.userId, card: key, ids: ids.length });
    await this.refill(key, { force: true, replace: true });
  }

  /** 主控台上这几张卡都套一遍（管理口验收、补救用）：force 连套过的也重套。 */
  async refillAll(cards: Card[], force: boolean): Promise<{ tried: number; templated: number }> {
    const picked = cards.filter((card) => card.key && card.shelf !== "memory" && !isGoalCard(card) && (force || !storedTemplate(card.face))).slice(0, MAX_RETEMPLATE);
    const job = this.#context.llm.jobMeter("card");
    const used = new Set<string>();
    let templated = 0;
    try {
      for (const card of picked) if (await this.refill(card.key!, { force, used, meter: job.meter })) templated += 1;
    } finally {
      job.finish();
    }
    log.info("card.retemplated", { user: this.#context.userId, tried: picked.length, templated });
    return { tried: picked.length, templated };
  }

  /**
   * 照模板填这张卡：挑模板（没给 draft 就问一次）、找素材、填，填好的放在 face.template，内容多久就旧了也记下
   * （keepUntil 取早的那个）。一个模板都填不成就原样返回。
   */
  async template(body: Card, now: Date, options: TemplateOptions = {}): Promise<Card> {
    const { env } = this.#context;
    const meter = options.meter ?? this.#context.llm.meter("card");
    const face = body.face as { job?: string; kind?: string; finds?: { find?: string; q?: string; name?: string }[] } | undefined;
    const url = options.source?.url ?? face?.finds?.find((find) => find.find === "page")?.q;
    const source: CardSource = options.source ?? { title: body.title, line: body.detail ?? "", ...(url ? { url } : {}) };
    const stored = body.key ? this.#neighbours.storedMedia(body.key) : undefined;
    const pickCard = { title: body.title, ...(body.detail ? { detail: body.detail } : {}), face: faceContent(body.face), ...(url ? { url } : {}) };
    const pick = async (missed?: string) => JSON.parse(await requestToolCall(env.SOFY_MODEL, env, { messages: pickTemplateMessages(pickCard, options.onShelf, missed), tools: [PICK_TEMPLATE_TOOL], noThinking: true, meter }, PICK_TOOL_NAME)) as Record<string, unknown>;
    const asked = await pick();
    const zone = this.#context.timezone();
    const draft = options.retry ? keepPlay(asked, body.face, inMainland(zone)) : asked;
    // 这张卡以前挑过视频卡、找到的视频还存着（中国大陆的人 YouTube 不算）：视频卡一直在候选里，用存着的那段，不重搜。
    // 挑模板每次会差一点，这次没挑上视频卡，找到过的视频就丢了。
    // 存着的视频要和这张卡的文案对得上才复用。
    const kept = stored?.video && !(inMainland(this.#context.timezone()) && stored.video.provider === "youtube") && videoFitsCard(stored.video.title, body, now) ? stored : undefined;
    // 讲他账上几类各多少的卡，数据的形状就是一组分类的数：先试并排的柱、横条（几类多了用环图），模型挑的排在后面
    const chosen = [...new Set([...splitCharts(ownData(body) ? refLabels(ledgerRefs(body)).length : 0), ...pickedForms(draft)])];
    const reuse = !!kept && !chosen.includes("4.1.2");
    const picked = reuse ? [...chosen, "4.1.2"] : chosen;
    if (!picked.length) {
      log.warn("card.template", { user: this.#context.userId, asked: 0, reason: "no_forms" });
      return body;
    }
    // 讲两方的卡（对阵、A 和 B 比）用两边的标志画（arrange.ts 的 faceoff），卡片库里没有赛前两方的模板：
    // 套别的模板只能配一张照片，配上来的常是不相干的现场照。只有现场比分（6.2.6）照模板。
    const sides = (body.face as { sides?: { a?: { name?: unknown }; b?: { name?: unknown } } } | undefined)?.sides;
    if (typeof sides?.a?.name === "string" && typeof sides?.b?.name === "string" && !picked.includes("6.2.6")) {
      log.info("card.template", { user: this.#context.userId, card: body.key ?? "-", asked: picked.length, reason: "sides" });
      return body;
    }
    const timezone = this.#context.timezone();
    const { playable: found, page, pageImages, numbers, coverage } = await templateInputs(
      { web: this.#context.web("card"), timezone, playable: (key, subject, retry) => this.#neighbours.playable(key, subject, retry) },
      { key: body.key ?? source.title, play: reuse ? undefined : forViewer(withSince(playOf(draft, picked, body.title), body.updatedAt ?? now.toISOString()), zone), url: source.url, numbersQuery: pickedNumbersQuery(draft) ?? (picked.some((id) => id.startsWith("1.")) ? body.title : undefined), now, topic: body.title, ...(options.retry ? { retry: true } : {}) },
    );
    const playable = reuse ? { media: kept } : found;
    if (playable?.media) playable.media = withKnownAlternates(playable.media, body.face);
    if (playable?.mismatch) log.info("card.playable_mismatch", { user: this.#context.userId, card: body.key ?? "-" });

    const language = this.#neighbours.spoken();
    // 讲他自己的数的卡：账上那几天每天、各类多少也放进原料，图照它填（卡上的字常只写了合计）。
    const ledger = ownData(body) ? ledgerText(ledgerRefs(body)) : "";
    const material = [`${source.title}${source.line ? ` ${source.line}` : ""}`, source.url ? `原文：${source.url}` : "", page ? `原文正文（节选）：\n${page}` : "", numbers ? `搜到的数：\n${numbers}` : "", ledger ? `他账上记着的（图上的数照这里填，钱写金额）：\n${ledger}` : ""].filter(Boolean).join("\n");
    const trace: string[] = [];
    const ledgerEntries = this.#neighbours.ledgerEntries();
    const ownLedgerProblems = (text: string, title: string, chart: boolean) => [
          ...ledgerProblems(text, ledgerRefs(body)),
          ...scopeProblems(title, `${text}\n${body.detail ?? ""}`, ledgerRefs(body)),
          // 讲他自己的数的图要画账上的数：笔数、序号、一个字的表头画出来看不懂。
          // 只管分了类的账（记账这种）：睡眠分期图画的是各段分钟，不是账上那天的总数。
          ...(chart && refLabels(ledgerRefs(body)).length >= 2 && !carriesLedger(text, ledgerRefs(body)) ? ["图上没有他账上的数：每一项写那一项多少钱（照「他账上记着的」）"] : []),
        ];
    const cornerObject = objectFor(body.object?.name, `${body.title} ${body.detail ?? ""}`);
    const fill = (forms: string[]) => fillTemplate(
      {
        forms,
        input: { draft: { title: body.title, ...(body.detail ? { detail: body.detail } : {}), face: faceContent(body.face) }, material, ...(language && language !== "zh-Hans" ? { language: promptLangName(language) } : {}) },
        ...(source.url ? { pageUrl: source.url } : {}),
        job: face?.job ?? "know",
        kind: face?.kind ?? "life",
        timed: !!(body.event?.start ?? body.at),
        // 卡角的物件按卡上讲的选（写卡时配的那件对不上字就换，layout.ts objectFor）。
        ...(cornerObject ? { object: cornerObject } : {}),
        options: { patient: true },
        used: options.used ?? new Set(),
        ...(playable?.media ? { playable: playable.media } : {}),
        defaults: slotDefaults(face?.finds, source.url, pageImages, [pickedApp(draft)].filter((app): app is string => !!app)),
        trace,
        // 讲成他的数（睡眠、步数、花销……）要在他账上找得到，原文举的例子不能填成他的，每张卡都查。
        ledgerCheck: (text: string, title: string, chart: boolean) => [
          ...unownedProblem(text, ledgerEntries, title),
          ...(ownData(body) ? ownLedgerProblems(text, title, chart) : []),
        ],
        ...(ownData(body) ? { ownData: true, categories: refLabels(ledgerRefs(body)) } : {}),
      },
      {
        ask: (messages) => requestToolCall(env.SOFY_MODEL, env, { messages, tools: [FILL_TOOL], noThinking: true, meter }, FILL_TOOL_NAME),
        find: defaultFind,
        settle: (pick) => settle(pick, env.VOICE, now),
        now,
      },
    );
    const first = await fill(byRichness(picked));
    let { template } = first;
    const tried = [...first.tried];
    // 挑的图表都因为数不对没画成、最后落到了字卡：把为什么告诉挑的模型、让它照原料里实际有的数重挑一次（只重挑一次）。
    // 挑的那一步看不到数够不够，填的那一步才知道；不重挑，一张有数的卡就只剩一张字卡。
    const missed = first.tried.filter((entry) => entry.form.startsWith("1.") && missedForData(entry.reason)).map((entry) => entry.form);
    if (missed.length && !template?.form.startsWith("1.")) {
      const again = pickedForms(await pick(missedLine(missed)).catch(() => ({}))).filter((id) => id.startsWith("1.") && !first.tried.some((entry) => entry.form === id));
      if (again.length) {
        const second = await fill(again);
        tried.push(...second.tried);
        if (second.template) template = second.template;
      }
    }
    log.info("card.template", { user: this.#context.userId, card: body.key ?? "-", asked: picked.length, video: Boolean(playable?.media?.video), audio: Boolean(playable?.media?.audio), page: page.length, pageImages: pageImages.length, numbers: numbers.length, images: trace, ...(template ? { form: template.form, rank: template.rank, found: template.media.length, stored: template.media.filter((entry) => entry.stored).length } : {}), tried: tried.map((entry) => `${entry.form}:${entry.reason}`) });
    // 这一次怎么套的记在卡上（找视频的搜索词和搜到的标题、每个模板为什么没成、每个图格的经过）：日志里不写卡上的字，
    // 排查时用管理口拉他自己的数据看（ts-log-user-content）。
    const play = forViewer(playOf(draft, picked, body.title), zone);
    const app = pickedApp(draft);
    // 存着的视频什么样（排查「找到过视频却没挑」用）：没有这一行、行里没视频（几个被 App 报了放不了）、哪家的视频、有没有告诉挑的模型。
    const storedTrail = !stored ? "none" : !stored.video ? `empty${stored.gone?.length ? `:gone${stored.gone.length}` : ""}` : `${stored.video.provider}${reuse ? ":reused" : kept ? "" : ":skipped"}`;
    const trail = { at: now.toISOString(), forms: byRichness(picked), stored: storedTrail, ...(play ? { play } : {}), ...(app ? { app } : {}), ...(playable?.media?.video ? { video: playable.media.video.title } : {}), ...(playable?.media?.video ? { poster: !!playable.media.video.poster } : {}), ...(playable?.mismatch ? { mismatch: playable.mismatch } : {}), ...(playable?.tried ? { videoTried: playable.tried } : {}), tried: tried.map((entry) => `${entry.form}:${entry.reason}`), images: trace, page: page.length, pageImages: pageImages.length, ...(source.url ? { source: source.url } : {}), ...(coverage ? { coverage } : {}) };
    if (!template) return { ...body, face: { ...(body.face ?? {}), templateTrail: trail } } as Card;
    const keepUntil = body.keepUntil && body.keepUntil < template.validUntil ? body.keepUntil : template.validUntil;
    return { ...body, face: { ...(body.face ?? {}), template, templateTrail: trail }, keepUntil } as Card;
  }

  /** 主控台上现在别的卡（还没过期、套上了模板的）用了哪些模板、各几张。 */
  #shelfForms(except: string, now: Date): Map<string, number> {
    const latest = new Map<string, Card>();
    for (const entry of this.#context.feedLog.recent(LOOKBACK)) if (entry.body.type === "card" && entry.body.key) latest.set(entry.body.key, entry.body);
    const counts = new Map<string, number>();
    const at = now.toISOString();
    for (const [key, card] of latest) {
      if (key === except || !card.shelf || card.shelf === "memory" || isGoalCard(card) || (card.keepUntil && card.keepUntil <= at)) continue;
      const form = storedTemplate(card.face)?.form;
      if (form) counts.set(form, (counts.get(form) ?? 0) + 1);
    }
    return counts;
  }

  #latest(key: string): Card | undefined {
    const item = this.#context.feedLog.recent(LOOKBACK).reverse().find((entry) => entry.body.type === "card" && entry.body.key === key);
    return item?.body.type === "card" ? item.body : undefined;
  }

  /** 套上的模板记回卡上：face.template、留到什么时候、排好的卡面。原地改，不动 updatedAt。 */
  #attach(card: Card, now: Date): boolean {
    const feed = this.#context.feedLog;
    const item = feed.recent(LOOKBACK).reverse().find((entry) => entry.body.type === "card" && entry.body.key === card.key);
    if (!item || item.body.type !== "card") return false;
    const layout = composeCard(card, this.#context.timezone());
    const body = { ...item.body, face: card.face, ...(card.keepUntil ? { keepUntil: card.keepUntil } : {}), ...(layout ? { compose: { layout, at: now.toISOString() } } : {}) } as typeof item.body;
    const updated: FeedItem = { ...item, body };
    feed.update(updated);
    this.#context.broadcast({ type: "item", item: updated });
    return true;
  }
}

/**
 * 挑出来的几个照「满不满」的先后试（视频 > 图表 > 要图的 > 字），同一档里照模型排的先后：卡片库的「Most expressive first」。
 * 模型常把视频卡排在第二。
 */
export function byRichness(forms: string[]): string[] {
  const rank = (id: string) => {
    const form = catalogForm(id);
    if (!form) return 0;
    if (form.playable) return 3;
    if (id.startsWith("1.")) return 2.5;
    return needsImage(form) ? 2 : 1;
  };
  return forms.map((id, index) => ({ id, index, rank: rank(id) })).sort((a, b) => b.rank - a.rank || a.index - b.index).map((entry) => entry.id);
}

/**
 * 原来那张照现在的规矩还站得住才留：
 * 字段照现在的校验过得了；是视频卡的，这次存着的视频还对得上卡的文案（没被跳过、也没清掉）。
 */
export function stillHolds(old: TemplateFace, fresh: Card): boolean {
  const form = catalogForm(old.form);
  if (!form || validateData(form, old.data as Record<string, unknown>).errors.length) return false;
  if (ownData(fresh) && old.background === "photo" && !form.playable) return false;
  // 讲他自己的数的卡，留下的旧样子上的字（大标题、图上的字）也要和现在的账对得上：数对、分类说法对（「两天账 全在买东西」）。
  if (ownData(fresh) && form.id.startsWith("1.") && refLabels(ledgerRefs(fresh)).length >= 2 && !carriesLedger(JSON.stringify(old.data), ledgerRefs(fresh))) return false;
  if (ownData(fresh) && ledgerProblems([old.title.lead, old.title.text, old.label, JSON.stringify(old.data)].filter(Boolean).join("\n"), ledgerRefs(fresh)).length) return false;
  // 图表照现在的规矩再看一遍数（全一样、合计和分项混着、从零起的瀑布图）：重套全被拒以后不能靠「留旧的」把坏图留下
  if (form.id.startsWith("1.") && !seriesMeaningful(old.data, `${fresh.title}\n${fresh.detail ?? ""}\n${JSON.stringify(faceContent(fresh.face) ?? {})}`)) return false;
  // 照片做底的图是图库按描述搜来的：现在照片底不收这种图（深睡卡留着抱膝的图库照片）。
  if (old.background === "photo" && !form.playable && old.media.some((entry) => entry.slot === "image" && stockMedia(entry))) return false;
  if (form.playable !== "video") return true;
  const stored = (fresh.face as { templateTrail?: { stored?: unknown } } | undefined)?.templateTrail?.stored;
  return typeof stored === "string" && /^(bilibili|youtube)(:reused)?$/.test(stored);
}

/** 几类各多少画成什么：两三类并排的柱或横条，四类并排的柱或环图，再多用环图、矩形树图。不到两类不管。 */
export function splitCharts(categories: number): string[] {
  if (categories < 2) return [];
  if (categories <= 3) return ["1.2.1", "1.4.1"];
  if (categories === 4) return ["1.2.1", "1.5.1"];
  return ["1.5.1", "1.5.4"];
}

/** 卡讲的是他自己的数（编一期写卡时记下引用了账上哪几块，edition/ledger-refs.ts）。 */
export function ownData(card: Card): boolean {
  return ledgerRefs(card).length > 0;
}

function ledgerRefs(card: Card): LedgerRef[] {
  const refs = (card.face as { ledgerRefs?: unknown } | undefined)?.ledgerRefs;
  return Array.isArray(refs) ? (refs as LedgerRef[]) : [];
}

/** 一个模板有多「满」：能播的 3，图表 2.5，配上图的 2，照片做底的字卡 1.5，只有字 1，没套上 0。 */
export function richness(template: TemplateFace | undefined): number {
  if (!template) return 0;
  if (catalogForm(template.form)?.playable) return 3;
  // 图表（数都查得到出处才过得了）比照片配大字讲得多。
  if (template.form.startsWith("1.")) return 2.5;
  if (!template.media.length) return 1;
  // 字是主角的样子（2.x）只是拿照片做底，算不上配图的卡。
  return template.form.startsWith("2.") ? 1.5 : 2;
}

/**
 * 重套出来的比原来的「瘦」（原来有视频、有图，这次只剩字）就留着原来的，只换上这次的经过：挑模板、搜视频每次都会差一点，
 * 不能重套一次就退一档。原来的过期了不留。
 */
export function keepRicher(before: Card, after: Card, now: Date, mainland = false, holds: (old: TemplateFace) => boolean = () => true): Card {
  const old = storedTemplate(before.face);
  const next = storedTemplate(after.face);
  // 原来那张现在的规矩下放不了的不留：中国大陆的人 YouTube 打不开。
  if (mainland && (old?.data as { media?: { provider?: unknown } } | undefined)?.media?.provider === "youtube") return after;
  // 只防退成字卡：新的有视频、有图、是图表就用新的（为了一天的卡不重样，视频卡会让位给别的样子）。
  if (!old || old.validUntil <= now.toISOString() || richness(next) >= richness(old) || !holds(old)) return after;
  const trail = (after.face as { templateTrail?: Record<string, unknown> } | undefined)?.templateTrail;
  // 留下的旧样子，卡角的物件也照现在的字选（旧的深睡卡留着一颗红心）。
  const object = objectFor(after.object?.name, `${after.title} ${after.detail ?? ""}`);
  const cornered = old.corner.type === "sticker" && object && object !== old.corner.object ? { ...old, corner: { type: "sticker" as const, object } } : old;
  // 按日子排的图从早到晚（之前存的可能是倒着的）。
  const form = catalogForm(old.form);
  const data = { ...(old.data as Record<string, unknown>) };
  if (form?.id.startsWith("1.")) {
    chronological(form, data);
    byValue(form, data, refLabels(ledgerRefs(after)));
  }
  const kept = { ...cornered, data };
  return { ...after, face: { ...(after.face ?? {}), template: kept, ...(trail ? { templateTrail: { ...trail, kept: old.form } } : {}) }, ...(before.keepUntil ? { keepUntil: before.keepUntil } : {}) } as Card;
}

/**
 * 重套时上次找到了视频，就沿用上次找视频的搜索词：每次让模型重写一遍，词一变搜到的就不一样，上次找到的视频这次就没了
 *存着的视频按词存，词不变就直接拿到。
 * 上次没找到的不沿用，让模型换个词再找。
 */
export function keepPlay(asked: Record<string, unknown>, face: unknown, cn = false): Record<string, unknown> {
  const trail = (face as { templateTrail?: { play?: unknown; video?: unknown } } | undefined)?.templateTrail;
  // 上次是按另一个地区找的（中国大陆只找 B 站），词多半是给 YouTube 写的英文，不沿用。
  const same = !!trail?.play && typeof trail.play === "object" && Boolean((trail.play as { cn?: unknown }).cn) === cn;
  return trail?.video && same ? { ...asked, play: trail.play } : asked;
}

/**
 * B站视频服务器验不了（412），删没删只有 App 知道，所以上次卡上带着的备选 bvid 不能丢：这次拿到的还是同一个视频、
 * 却没带备选（存着的是早先只搜到一个的那次），就把上次的备选接上。
 */
export function withKnownAlternates(media: PlayableMedia, face: unknown): PlayableMedia {
  const video = media.video;
  if (!video || video.provider !== "bilibili" || video.poster) return media;
  const data = storedTemplate(face)?.data as { media?: { bvids?: unknown } } | undefined;
  const known = Array.isArray(data?.media?.bvids) ? data.media.bvids.filter((id): id is string => typeof id === "string") : [];
  if (!known.includes(video.id)) return media;
  const alternates = [...new Set([...(video.alternates ?? []), ...known])].filter((id) => id !== video.id).slice(0, 4);
  return alternates.length ? { ...media, video: { ...video, alternates } } : media;
}

/** 视频讲的是不是这张卡说的事：标题（或说明）里的名字在视频标题里对得上，视频标题也不是写着旧日子的那种。 */
export function videoFitsCard(video: string, card: Pick<Card, "title" | "detail">, now: Date): boolean {
  return [card.title, card.detail ?? ""].some((text) => !!text && titleMatches(text, video) && !staleTitle(text, video, now));
}

/** 中国大陆的时区。 */
const MAINLAND_ZONES = new Set(["Asia/Shanghai", "Asia/Chongqing", "Asia/Chungking", "Asia/Harbin", "Asia/Urumqi", "PRC"]);

/** 时区在中国大陆：只看时区，不看手机的地区设置。 */
export function inMainland(timezone: string): boolean {
  return MAINLAND_ZONES.has(timezone);
}

/** 在中国大陆的人 YouTube 打不开：找视频时标上，只找 B 站。 */
export function forViewer(play: PlayableSubject | undefined, timezone: string): PlayableSubject | undefined {
  return play?.kind === "video" && inMainland(timezone) ? { ...play, cn: true } : play;
}

/** 找视频时早于这件事三天以上的排后面（事前的预告、上一期的晚报）：按卡写好、更新的时候算。 */
export function withSince(play: PlayableSubject | undefined, updatedAt: string): PlayableSubject | undefined {
  if (play?.kind !== "video") return play;
  const at = Date.parse(updatedAt);
  return Number.isFinite(at) ? { ...play, since: new Date(at - 3 * 86_400_000).toISOString() } : play;
}

/**
 * 去哪找能播的那一段：只在挑了能播的模板（4.1.2、5.1.2）时找。挑了却没写搜什么，就按卡的标题找。
 */
export function playOf(draft: Record<string, unknown>, picked: string[], title: string): PlayableSubject | undefined {
  const kind = picked.map((id) => catalogForm(id)?.playable).find(Boolean);
  if (!kind) return undefined;
  const play = pickedPlay(draft);
  if (play && (play.kind === "video") === (kind === "video")) return play;
  return kind === "video" ? { kind: "video", q: title } : { kind: "podcast", q: title };
}

/** 卡面原料里给模型看的那部分：去掉找图的单子和取到的图（模型照模板重新写怎么找）。 */
export function faceContent(face: unknown): unknown {
  if (!face || typeof face !== "object") return undefined;
  const { finds: _finds, assets: _assets, playable: _playable, template: _template, templateTrail: _trail, ledgerRefs: _refs, ...content } = face as Record<string, unknown>;
  return content;
}
