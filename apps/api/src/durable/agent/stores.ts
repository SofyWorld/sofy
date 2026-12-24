import { FeedStore } from "../../domains/conversation/feed.ts";
import { FileStore } from "../../domains/conversation/files.ts";
import { EditionStore } from "../../domains/edition/edition.ts";
import { FindStore, urlsIn } from "../../domains/edition/finds.ts";
import { GoalStore } from "../../domains/goals/goals.ts";
import { AttentionStore } from "../../domains/proactive/attention.ts";
import { ProactiveStore } from "../../domains/proactive/proactive.ts";
import { SurroundingsStore } from "../../domains/proactive/surroundings.ts";
import { TasteStore } from "../../domains/shelf/cards/taste.ts";
import { CONTINUITY_ITEMS } from "./shared.ts";
import type { AgentHost } from "./host.ts";

/**
 * 实例里还没归到哪个领域服务的 store：都在这个实例的 SQLite 里，第一次用时造一次。
 * 已经有服务的领域（健康、技能、记忆、报告、近期……）的 store 由它的服务管，从服务上拿。
 */
export class AgentStores {
  private feedStore?: FeedStore;
  private fileStore?: FileStore;
  private proactiveStore?: ProactiveStore;
  private editionStore?: EditionStore;
  private findStore?: FindStore;
  private attentionStore?: AttentionStore;
  private surroundingsStore?: SurroundingsStore;
  private goalStore?: GoalStore;
  private tasteStore?: TasteStore;

  constructor(private readonly host: AgentHost) {}

  /** 对话流（feed.ts）：卡、小字、他和 Sofy 说的话都在里面。 */
  get feed(): FeedStore {
    this.feedStore ??= new FeedStore(this.host.sql);
    return this.feedStore;
  }

  /** 他发来的文件和 Sofy 整理给他的资料（原件和抽出来的文字），见 files.ts。 */
  get files(): FileStore {
    this.fileStore ??= new FileStore(this.host.ctx.storage.sql);
    return this.fileStore;
  }

  /** Sofy 替他挂着的事和接下来的日程。 */
  get proactive(): ProactiveStore {
    this.proactiveStore ??= new ProactiveStore(this.host.sql);
    return this.proactiveStore;
  }

  /** 近期一期一期的（见 edition.ts）。 */
  get editions(): EditionStore {
    this.editionStore ??= new EditionStore(this.host.sql);
    return this.editionStore;
  }

  /** 查到的东西：搜索、读网页记下的每一条（见 finds.ts）。 */
  get finds(): FindStore {
    this.findStore ??= new FindStore(this.host.sql);
    return this.findStore;
  }

  /** 他在小组件上看了哪些卡（见 attention.ts）。 */
  get attention(): AttentionStore {
    this.attentionStore ??= new AttentionStore(this.host.sql);
    return this.attentionStore;
  }

  /** 他身边的情况：大致位置、天气、时区变化、打开 App 的时刻（见 surroundings.ts）。 */
  get surroundings(): SurroundingsStore {
    this.surroundingsStore ??= new SurroundingsStore(this.host.sql);
    return this.surroundingsStore;
  }

  /** 他在追的事。 */
  get goals(): GoalStore {
    this.goalStore ??= new GoalStore(this.host.sql);
    return this.goalStore;
  }

  /** 他的模板架：喜欢过的卡、说过不要的模板，和他对每张卡的反应（见 cards/taste.ts）。 */
  get taste(): TasteStore {
    this.tasteStore ??= new TasteStore(this.host.sql);
    return this.tasteStore;
  }

  /** 存他发来的一张照片（base64 的 JPEG），交回 id。 */
  saveImage(data: string): string {
    const id = crypto.randomUUID();
    this.host.sql`INSERT INTO images (id, data, at) VALUES (${id}, ${data}, ${new Date().toISOString()})`;
    return id;
  }

  image(id: string): string | null {
    const [row] = this.host.sql<{ data: string }>`SELECT data FROM images WHERE id = ${id}`;
    return row?.data ?? null;
  }

  deleteImage(id: string): void {
    this.host.sql`DELETE FROM images WHERE id = ${id}`;
  }

  /**
   * 卡上、按钮上认得的网址：查到过的（finds）、后台替他留意时查到的（线头笔记）、他自己在对话里发来的。
   * 别的网址多半是模型照着出处编的，点开是错的页面。
   */
  knownUrls(): string[] {
    const said = this.feed.recent(CONTINUITY_ITEMS * 4).flatMap((entry) => (entry.body.type === "user" ? urlsIn(entry.body.text) : []));
    const notes = this.proactive.threads("all").flatMap((thread) => thread.notes.flatMap((note) => urlsIn(note.text)));
    return [...this.finds.urls(), ...notes, ...said];
  }
}
