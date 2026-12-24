import { log } from "../../../platform/log.ts";
import type { AgentContext } from "../../kernel/context.ts";
import { type PlayableMedia, type PlayableSubject, subjectKey } from "./rules.ts";
import { type WebSearch, fetchPlayable } from "./sources.ts";
import { ThingMediaStore } from "./store.ts";

type PlayableContext = Pick<AgentContext, "sql" | "clock">;

export interface PlayableNeighbours {
  /** 网页搜索（YouTube、B站的视频页靠它找）。 */
  search: WebSearch;
  /** 换掉取的那一步（测试用）；不给就是 sources.ts 的 fetchPlayable。 */
  fetch?: typeof fetchPlayable;
}

const HOUR_MS = 3_600_000;
/** 取到的多久再取一次：播客要跟上新的一集；视频、歌不会变，过一个月再对一遍（删了、下架了的换掉）。 */
const FRESH_MS: Record<PlayableSubject["kind"], number> = { podcast: 12 * HOUR_MS, video: 30 * 24 * HOUR_MS, song: 30 * 24 * HOUR_MS, album: 30 * 24 * HOUR_MS };
/** 什么都没取到的，过一天再试：可能只是那会儿限流、超时。 */
const EMPTY_RETRY_MS = 24 * HOUR_MS;
/** 一件事最多记多少个放不了的视频号。 */
const MAX_GONE = 20;

/**
 * 每件事能播的东西（视频、播客单集、歌的试听）：事建好、或者它讲的东西换了的时候取一次，存在这件事名下；
 * 挑卡的样子时用 stored 直接拿（不联网），有 video 才挑视频卡（4.1.2 一段短片），有 audio 才挑音频卡（5.1.2 一段节目、5.1.1 几秒短音），
 * 有 tracks 才挑歌单（5.2.1）。取不到就是没有，挑别的样子。
 */
export class PlayableService {
  readonly #context: PlayableContext;
  readonly #neighbours: PlayableNeighbours;
  readonly #store: ThingMediaStore;

  constructor(context: PlayableContext, neighbours: PlayableNeighbours) {
    this.#context = context;
    this.#neighbours = neighbours;
    this.#store = new ThingMediaStore(context.sql);
  }

  /** 已经存着的（不联网）：挑样子时用。换了要取的东西、或者从没取过，是 undefined。 */
  stored(thingId: string, subject?: PlayableSubject): PlayableMedia | undefined {
    const row = this.#store.get(thingId);
    if (!row || (subject && row.subject !== subjectKey(subject))) return undefined;
    return row.media;
  }

  /**
   * 取好存起来：存着的还新鲜就直接给，不新鲜或换了东西就重取。取的时候出错不抛，给存着的旧的（没有就空的）。
   * retry：存着的是空的、或视频没封面，不等一天马上重取（管理口重套时：找视频的代码改过，旧的空结果别挡着）。
   * 这次真去取了的，tried 带上每一家卡在哪（「B站:no_cover」这类短码），记在卡的 templateTrail 上排查用。
   */
  async ensure(thingId: string, subject: PlayableSubject, options: { retry?: boolean } = {}): Promise<PlayableMedia & { tried?: string[] }> {
    const key = subjectKey(subject);
    const row = this.#store.get(thingId);
    const now = this.#context.clock.now();
    if (row && row.subject === key) {
      const age = now.getTime() - Date.parse(row.fetchedAt);
      // 视频没读到封面也按没取到算，过一天再取（B站的视频页常常这会儿拦、过会儿放）。
      // B站的视频服务器本来就读不到封面（App 自己取），不算没取到；不然每次重套都重搜，搜到的每次不一样。
      const empty = !row.media.audio && (!row.media.video || (!row.media.video.poster && row.media.video.provider !== "bilibili"));
      if (!((empty || lonely(row.media)) && options.retry) && age < (empty ? EMPTY_RETRY_MS : FRESH_MS[subject.kind])) return row.media;
    }
    const started = Date.now();
    let media: PlayableMedia;
    let tried: string[] = [];
    try {
      const gone = row?.media.gone ?? [];
      const search: WebSearch = gone.length ? async (query) => (await this.#neighbours.search(query)).filter((result) => !gone.some((id) => result.url.includes(id))) : this.#neighbours.search;
      const result = await (this.#neighbours.fetch ?? fetchPlayable)(subject, search, now);
      media = gone.length ? { ...result.media, gone } : result.media;
      tried = result.reasons;
      if (!media.video && !media.audio) log.warn("playable.missing", { kind: subject.kind, chars: subject.q.length, tried: result.reasons });
    } catch (error) {
      log.warn("playable.fetch_failed", { kind: subject.kind, ms: Date.now() - started }, error);
      return row && row.subject === key ? row.media : {};
    }
    // 这次没取到、上次取到过（同一样东西）：多半是这会儿限流，旧的接着用，过一天再试。
    const same = row && row.subject === key ? row.media : undefined;
    const keep = same && lonely(same) ? withBackups(same, media) : !media.video && !media.audio && same && (same.video || same.audio) ? same : media;
    this.#store.put(thingId, { subject: key, media: keep, fetchedAt: (keep === media ? now : new Date(now.getTime() - FRESH_MS[subject.kind] + EMPTY_RETRY_MS)).toISOString() });
    log.info("playable.fetched", { kind: subject.kind, video: Boolean(keep.video), audio: Boolean(keep.audio), tracks: keep.tracks?.length ?? 0, ms: Date.now() - started });
    return tried.length ? { ...keep, tried } : keep;
  }

  /**
   * App 报上来这张卡的几个视频号放不了（删了、下架了）：记下来以后找视频跳过；卡上的视频连备选都放不了，就把它清掉，
   * 下次取马上重找。返回卡上的视频是不是因此没了（是就该重套这张卡）。
   */
  gone(thingId: string, ids: string[]): boolean {
    const row = this.#store.get(thingId);
    if (!row) return false;
    const known = new Set(row.media.gone ?? []);
    const fresh = ids.filter((id) => !known.has(id));
    if (!fresh.length) return false;
    const gone = [...known, ...fresh].slice(-MAX_GONE);
    const video = row.media.video;
    const playing = video ? [video.id, ...(video.alternates ?? [])].filter((id) => !gone.includes(id)) : [];
    const dead = !!video && video.provider === "bilibili" && !video.poster ? !playing.length : !!video && gone.includes(video.id);
    const { video: _video, ...rest } = row.media;
    const media: PlayableMedia = dead ? { ...rest, gone } : { ...row.media, ...(video ? { video: { ...video, alternates: playing.filter((id) => id !== video.id) } } : {}), gone };
    this.#store.put(thingId, { subject: row.subject, media, fetchedAt: dead ? new Date(0).toISOString() : row.fetchedAt });
    return dead;
  }

  /** 事删了。 */
  forget(thingId: string): void {
    this.#store.delete(thingId);
  }
}

/**
 * 存着的 B 站视频没封面、也没备选：服务器验不了它还在不在（412），删了 App 就只能退成别的样子。
 * 重套时再搜一遍补上备选，但主视频不换。
 */
function lonely(media: PlayableMedia): boolean {
  const video = media.video;
  return !!video && video.provider === "bilibili" && !video.poster && !video.alternates?.length;
}

function withBackups(stored: PlayableMedia, fetched: PlayableMedia): PlayableMedia {
  const video = stored.video!;
  const found = fetched.video?.provider === "bilibili" ? [fetched.video.id, ...(fetched.video.alternates ?? [])] : [];
  const alternates = [...new Set(found)].filter((id) => id !== video.id).slice(0, 3);
  return alternates.length ? { ...stored, video: { ...video, alternates } } : stored;
}
