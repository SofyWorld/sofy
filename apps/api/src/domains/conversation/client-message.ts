import type { CardAttention, ClientInfo, ClientMessage, DeviceContextMessage, DevicePlatform, HelloMessage, OpenWorldRequest, Presence } from "@sofy/protocol";
import { isPushEndpoint, validPushKeys } from "../../platform/webpush.ts";
import { parseCalendar, parsePlace } from "../proactive/surroundings.ts";
import { isValidLocale, isValidTimezone } from "../../platform/time.ts";
import { isRecord } from "../tools/kit.ts";

/** 一条用户消息的上限，防止有人塞进巨量文字把上下文和账单撑爆。 */
export const MAX_SAY_LENGTH = 4000;

/** 一个表情（带肤色、组合的也算一个字）。 */
function isEmoji(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 16) return false;
  const graphemes = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value)];
  return graphemes.length === 1 && /\p{Extended_Pictographic}/u.test(value);
}

/** 客户端生成的 id、题材 id 这类短字符串。 */
function isShortId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

const PLATFORMS: readonly DevicePlatform[] = ["ios", "macos", "android", "web", "windows"];

function isPlatform(value: unknown): value is DevicePlatform {
  return PLATFORMS.includes(value as DevicePlatform);
}

function isPresence(value: unknown): value is Presence {
  return value === "foreground" || value === "background";
}

/** hello 里的 client：设备种类不认识就整个不要；别的字段格式不对就丢掉那一项。 */
function parseClientInfo(value: unknown): ClientInfo | null {
  if (!isRecord(value) || !isPlatform(value.platform)) return null;
  const client: ClientInfo = { platform: value.platform };
  if (typeof value.app === "string" && value.app.length <= 32) client.app = value.app;
  if (Number.isInteger(value.protocol) && (value.protocol as number) >= 1 && (value.protocol as number) <= 1000) client.protocol = value.protocol as number;
  if (Array.isArray(value.features)) {
    client.features = value.features.filter((feature): feature is string => typeof feature === "string" && /^[a-z][a-z0-9_-]{0,31}$/.test(feature)).slice(0, 16);
  }
  if (typeof value.device === "string" && value.device.trim()) client.device = value.device.trim().slice(0, 40);
  if (value.channel === "debug" || value.channel === "testflight" || value.channel === "appstore") client.channel = value.channel;
  return client;
}

/** 把 WebSocket 收到的原始数据解析成 ClientMessage；格式不对返回 null。 */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== "string") return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;

  switch (value.type) {
    case "hello": {
      if (!Number.isInteger(value.lastSeq) || (value.lastSeq as number) < 0) return null;
      const hello: HelloMessage = { type: "hello", lastSeq: value.lastSeq as number };
      // 时区和语言是可选的，格式不对就当没给，不因此拒绝连接。
      if (typeof value.timezone === "string" && value.timezone.length <= 64 && isValidTimezone(value.timezone)) {
        hello.timezone = value.timezone;
      }
      if (typeof value.locale === "string" && value.locale.length <= 35 && isValidLocale(value.locale)) {
        hello.locale = value.locale;
      }
      if (Array.isArray(value.tools)) {
        hello.tools = value.tools.filter((tool): tool is string => typeof tool === "string" && tool.length <= 64).slice(0, 32);
      }
      // 新的客户端（网页版、安卓、Windows 版）报的设备和在不在看。格式不对就当没报，按老版本 App 算。
      const client = parseClientInfo(value.client);
      if (client) hello.client = client;
      if (isPresence(value.presence)) hello.presence = value.presence;
      return hello;
    }
    case "presence":
      return isPresence(value.state) ? { type: "presence", state: value.state } : null;
    case "push_register": {
      const { channel, platform, token, keys } = value;
      if (!isPlatform(platform) || typeof token !== "string") return null;
      if (channel === "fcm") return token.length > 0 && token.length <= 4096 && /^[\w:.-]+$/.test(token) ? { type: "push_register", channel, platform, token } : null;
      if (channel !== "webpush" || token.length > 2048 || !isPushEndpoint(token) || !isRecord(keys)) return null;
      const { p256dh, auth } = keys;
      if (typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length > 128 || auth.length > 64 || !validPushKeys({ p256dh, auth })) return null;
      return { type: "push_register", channel, platform, token, keys: { p256dh, auth } };
    }
    case "notifications": {
      if (typeof value.on !== "boolean") return null;
      // 要忘的 token 不像推送 token 或推送地址，就当没带（忘这条连接报过的）。
      const token = typeof value.token === "string" && value.token.length > 0 && value.token.length <= 4096 ? value.token : undefined;
      return { type: "notifications", on: value.on, ...(token && !value.on ? { token } : {}) };
    }
    case "set_profile": {
      const profile: { type: "set_profile"; name?: string; sofyName?: string; avatar?: { preset?: string; photo?: string } } = { type: "set_profile" };
      for (const key of ["name", "sofyName"] as const) {
        if (value[key] === undefined) continue;
        const name = profileName(value[key]);
        if (name === null) return null;
        profile[key] = name;
      }
      if (value.avatar !== undefined) {
        const { avatar } = value;
        if (!isRecord(avatar)) return null;
        const { preset, photo } = avatar;
        if (photo !== undefined) {
          if (typeof photo !== "string" || photo.length > MAX_IMAGE_BASE64 || !/^[A-Za-z0-9+/=]+$/.test(photo)) return null;
          profile.avatar = { photo };
        } else if (preset !== undefined) {
          if (typeof preset !== "string" || !/^(person|animal)-\d{1,2}$/.test(preset)) return null;
          profile.avatar = { preset };
        } else {
          profile.avatar = {};
        }
      }
      return profile;
    }
    case "say": {
      const { text, clientId } = value;
      if (typeof text !== "string" || typeof clientId !== "string") return null;
      const trimmed = text.trim();
      const images = parseImages(value.images);
      if (images === null) return null;
      const files = parseFileIds(value.files);
      if (files === null) return null;
      if ((trimmed.length === 0 && images.length === 0 && files.length === 0) || trimmed.length > MAX_SAY_LENGTH || clientId.length > 64) return null;
      // 点卡片按钮说的话带着那张卡的 key（格式同 show_card 的 key）；不像 key 的就当没带。
      const card = typeof value.card === "string" && /^[a-z0-9][a-z0-9-]{0,47}$/.test(value.card) ? value.card : undefined;
      // 按住说的语音带着录了几秒；不像秒数的就当打字发的。
      const seconds = value.voiceSeconds;
      const voiceSeconds = typeof seconds === "number" && Number.isInteger(seconds) && seconds >= 1 && seconds <= 60 ? seconds : undefined;
      // 从别的 App 按操作按钮交过来的屏幕；不认得的来源当在对话里发的。
      const via = value.via === "screen" ? value.via : undefined;
      return { type: "say", text: trimmed, clientId, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}), ...(card ? { card } : {}), ...(voiceSeconds ? { voiceSeconds } : {}), ...(via ? { via } : {}) };
    }
    case "choose":
      return typeof value.choiceId === "string" ? { type: "choose", choiceId: value.choiceId } : null;
    case "list_worlds":
      return { type: "list_worlds" };
    case "list_upcoming":
      return { type: "list_upcoming" };
    case "list_memories":
      return { type: "list_memories" };
    case "list_tracked":
      return { type: "list_tracked" };
    case "list_goals":
      return { type: "list_goals" };
    case "edit_goal": {
      const { id, action } = value;
      if (!isShortId(id) || (action !== "update" && action !== "done" && action !== "remove")) return null;
      const fields: Partial<Record<"title" | "deadline" | "rhythm" | "nextStep" | "nextAt", string>> = {};
      for (const key of ["title", "deadline", "rhythm", "nextStep", "nextAt"] as const) {
        const field = value[key];
        if (field === undefined) continue;
        if (typeof field !== "string" || field.length > 60) return null;
        fields[key] = field.trim();
      }
      if (fields.title === "") return null;
      return { type: "edit_goal", id, action, ...fields };
    }
    case "edit_metric": {
      const { id, action } = value;
      if (typeof id !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(id) || (action !== "rename" && action !== "alert" && action !== "style" && action !== "remove")) return null;
      const bound = (raw: unknown) => (raw === undefined ? undefined : typeof raw === "number" && Number.isFinite(raw) && Math.abs(raw) <= 1e9 ? raw : null);
      const below = bound(value.below);
      const above = bound(value.above);
      if (below === null || above === null) return null;
      const text = (raw: unknown, max: number) => (raw === undefined ? undefined : typeof raw === "string" && raw.trim() && raw.length <= max ? raw.trim() : null);
      const name = text(value.name, 8);
      const request = text(value.request, 80);
      if (name === null || request === null || (action === "rename" && !name)) return null;
      return { type: "edit_metric", id, action, ...(name ? { name } : {}), ...(below !== undefined ? { below } : {}), ...(above !== undefined ? { above } : {}), ...(request ? { request } : {}) };
    }
    case "history":
      return Number.isInteger(value.beforeSeq) && (value.beforeSeq as number) > 0 ? { type: "history", beforeSeq: value.beforeSeq as number } : null;
    case "open_world": {
      const { requestId, request } = value;
      if (!isShortId(requestId) || !isRecord(request)) return null;
      const open: OpenWorldRequest = {};
      if (isShortId(request.genreId)) open.genreId = request.genreId;
      if (typeof request.presetTitle === "string" && request.presetTitle.length <= 60) open.presetTitle = request.presetTitle;
      if (typeof request.wish === "string" && request.wish.trim()) {
        if (request.wish.length > MAX_SAY_LENGTH) return null;
        open.wish = request.wish.trim();
      }
      return { type: "open_world", requestId, request: open };
    }
    case "accept_invite":
      return isShortId(value.inviteId) && isShortId(value.requestId)
        ? { type: "accept_invite", inviteId: value.inviteId, requestId: value.requestId }
        : null;
    case "returned":
      return isShortId(value.worldId) ? { type: "returned", worldId: value.worldId } : null;
    case "device_result": {
      const { callId, ok, error } = value;
      if (!isShortId(callId) || typeof ok !== "boolean") return null;
      return {
        type: "device_result",
        callId,
        ok,
        ...(typeof error === "string" && error.length <= 64 ? { error } : {}),
        ...(typeof value.detail === "string" && value.detail.length <= 256 ? { detail: value.detail } : {}),
      };
    }
    case "stop":
      return { type: "stop" };
    case "retry":
      return { type: "retry" };
    case "push_token": {
      const { token, environment } = value;
      if (typeof token !== "string" || !/^[0-9a-f]{32,200}$/.test(token)) return null;
      if (environment !== "sandbox" && environment !== "production") return null;
      // 不认识的设备种类当成老版本 App 没报，按手机算。
      return { type: "push_token", token, environment, ...(value.platform === "macos" || value.platform === "ios" ? { platform: value.platform } : {}) };
    }
    case "list_tools":
      return { type: "list_tools" };
    case "set_tool":
      return isShortId(value.id) && typeof value.enabled === "boolean" ? { type: "set_tool", id: value.id, enabled: value.enabled } : null;
    case "event_added":
      return isShortId(value.itemId) ? { type: "event_added", itemId: value.itemId } : null;
    case "list_learned":
      return { type: "list_learned" };
    case "edit_learned": {
      const { id, action, text } = value;
      if (!isShortId(id) || (action !== "rewrite" && action !== "confirm" && action !== "remove")) return null;
      if (action !== "rewrite") return { type: "edit_learned", id, action };
      if (typeof text !== "string" || text.trim().length === 0 || text.length > 200) return null;
      return { type: "edit_learned", id, action, text };
    }
    case "edit_memory": {
      const { id, action, text } = value;
      if (!Number.isInteger(id) || (id as number) <= 0 || (action !== "rewrite" && action !== "remove")) return null;
      if (action === "remove") return { type: "edit_memory", id: id as number, action };
      if (typeof text !== "string" || text.trim().length === 0 || text.length > 200) return null;
      return { type: "edit_memory", id: id as number, action, text: text.trim() };
    }
    case "set_learning": {
      const { paused, reset } = value;
      if ((paused !== undefined && typeof paused !== "boolean") || (reset !== undefined && typeof reset !== "boolean")) return null;
      return { type: "set_learning", ...(paused !== undefined ? { paused } : {}), ...(reset !== undefined ? { reset } : {}) };
    }
    case "list_skills":
      return { type: "list_skills" };
    case "set_skill": {
      const { id, name, when, steps, enabled } = value;
      if (id !== undefined && !isShortId(id)) return null;
      if (enabled !== undefined && typeof enabled !== "boolean") return null;
      const texts = [name, when, steps];
      // 要么只开关（给 id 和 enabled），要么三格都给（长短由 SkillStore 再查）。
      if (texts.every((text) => text === undefined)) return id && enabled !== undefined ? { type: "set_skill", id, enabled } : null;
      if (!texts.every((text) => typeof text === "string" && text.length <= 2000)) return null;
      return { type: "set_skill", ...(id ? { id } : {}), name: name as string, when: when as string, steps: steps as string, ...(enabled !== undefined ? { enabled } : {}) };
    }
    case "remove_skill":
      return isShortId(value.id) ? { type: "remove_skill", id: value.id } : null;
    case "remove_skill_note":
      return isShortId(value.skillId) && typeof value.noteId === "number" && Number.isInteger(value.noteId) ? { type: "remove_skill_note", skillId: value.skillId, noteId: value.noteId } : null;
    case "page_signal": {
      const { itemId, signal, distilled } = value;
      if (!isShortId(itemId) || !PAGE_SIGNALS.includes(signal as PageSignal)) return null;
      // 抽出来的模板只是一段 JSON，形状由 TasteStore 再查；这里只拦太大的。
      const keep = isRecord(distilled) && JSON.stringify(distilled).length <= MAX_DISTILLED ? distilled : undefined;
      return { type: "page_signal", itemId, signal: signal as PageSignal, ...(keep ? { distilled: keep } : {}) };
    }
    case "nudge":
      return { type: "nudge" };
    case "react": {
      const { itemId, emoji } = value;
      if (!isShortId(itemId)) return null;
      if (emoji === undefined) return { type: "react", itemId };
      return isEmoji(emoji) ? { type: "react", itemId, emoji } : null;
    }
    case "dismiss_card":
      // key 的格式同 show_card 的 key。
      return typeof value.key === "string" && /^[a-z0-9][a-z0-9-]{0,47}$/.test(value.key) ? { type: "dismiss_card", key: value.key } : null;
    case "media_gone": {
      // 视频号：B 站 BV 加 10 位，YouTube 11 位。
      const { key, ids } = value;
      if (typeof key !== "string" || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(key) || !Array.isArray(ids) || !ids.length || ids.length > 8) return null;
      if (!ids.every((id) => typeof id === "string" && /^(BV[0-9A-Za-z]{10}|[A-Za-z0-9_-]{11})$/.test(id))) return null;
      return { type: "media_gone", key, ids: ids as string[] };
    }
    case "read_card":
      return typeof value.key === "string" && /^[a-z0-9][a-z0-9-]{0,47}$/.test(value.key) ? { type: "read_card", key: value.key } : null;
    case "open_card":
      return typeof value.key === "string" && /^[a-z0-9][a-z0-9-]{0,47}$/.test(value.key) ? { type: "open_card", key: value.key } : null;
    case "edition_seen":
      return typeof value.id === "string" && /^\d{4}-\d{2}-\d{2}-(morning|evening)$/.test(value.id) ? { type: "edition_seen", id: value.id } : null;
    case "drop_interest":
      return isShortId(value.id) ? { type: "drop_interest", id: value.id } : null;
    case "card_attention": {
      const { widget, cards } = value;
      if (typeof widget !== "boolean" || !Array.isArray(cards) || cards.length > 40) return null;
      const parsed: CardAttention[] = [];
      for (const card of cards) {
        if (!isRecord(card)) return null;
        const { key, title, shownMinutes, taps, flips, lastTapAt, after, leading } = card;
        if (typeof key !== "string" || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(key) || typeof title !== "string" || title.length > 200) return null;
        if (!Number.isInteger(shownMinutes) || (shownMinutes as number) < 0 || !Number.isInteger(taps) || (taps as number) < 0 || typeof leading !== "boolean") return null;
        if (flips !== undefined && (!Number.isInteger(flips) || (flips as number) < 0)) return null;
        if (lastTapAt !== undefined && (typeof lastTapAt !== "string" || Number.isNaN(Date.parse(lastTapAt)))) return null;
        if (after !== undefined && after !== "chatted" && after !== "done") return null;
        parsed.push({ key, title, shownMinutes: shownMinutes as number, taps: taps as number, leading, ...(flips ? { flips: flips as number } : {}), ...(lastTapAt ? { lastTapAt } : {}), ...(after ? { after } : {}) });
      }
      return { type: "card_attention", widget, cards: parsed };
    }
    case "device_context": {
      // 每一项都可选：拿不到、格式不对的就当没给，不因此丢掉整条。
      const context: DeviceContextMessage = { type: "device_context" };
      if (typeof value.battery === "number" && value.battery >= 0 && value.battery <= 1) context.battery = value.battery;
      if (typeof value.charging === "boolean") context.charging = value.charging;
      if (typeof value.lowPower === "boolean") context.lowPower = value.lowPower;
      const place = parsePlace(value.place);
      if (place) context.place = place;
      const calendar = parseCalendar(value.calendar);
      if (calendar) context.calendar = calendar;
      return context;
    }
    default:
      return null;
  }
}

type PageSignal = Extract<ClientMessage, { type: "page_signal" }>["signal"];
const PAGE_SIGNALS: PageSignal[] = ["like", "dislike", "open", "save", "dismiss"];
/** 「好看」时交上来的模板最多多大。 */
const MAX_DISTILLED = 16_000;

/** 一张照片 base64 后最多多大（手机已经缩到长边 1280、JPEG），超了当坏消息。 */
const MAX_IMAGE_BASE64 = 1_400_000;

/** 照片：最多 4 张，每张是 base64 的 JPEG 加宽高。格式不对返回 null（整条消息不要）。 */
/** 他的名字、给 Sofy 起的名字：去掉首尾空白，一行，不超过 16 个字（表情、带声调的字按一个算）；空串是清掉。 */
function profileName(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 200) return null;
  const name = value.trim();
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(name)) return null;
  const characters = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name)].length;
  return characters <= 16 ? name : null;
}

/** 灵动岛上「交给 Sofy」那个实时活动：推送更新用的 token 和它属于哪个 APNs 环境。 */
export interface ScreenActivity {
  token: string;
  environment: "sandbox" | "production";
}

/** 他在快捷指令里给「交给 Sofy」挑的用法（App 的 HandoffAsk）：不给就是让 Sofy 自己看场景。 */
export const SCREEN_ASKS = ["spend", "translate", "explain", "remember"] as const;
export type ScreenAsk = (typeof SCREEN_ASKS)[number];

/** 他在快捷指令里挑了用法时，告诉模型这一屏要它做什么（不挑就按场景自己判断，见 screen.ts 的 SCREEN_PLAYBOOK）。 */
export const SCREEN_ASK_WORDS: Record<ScreenAsk, string> = {
  spend: "把这一屏上的花销记一笔",
  translate: "把这一屏翻译成他的语言",
  explain: "解读这一屏写了什么、他该怎么办",
  remember: "把这一屏上用得着的记下来",
};

export interface ScreenHandoff {
  image: { data: string; width: number; height: number };
  /** 手机给这一屏起的 id（存进对话时当 clientId）：后台传和打开 App 补发可能是同一张，同一个 id 只进一次对话。 */
  id?: string;
  activity?: ScreenActivity;
  ask?: ScreenAsk;
}

/**
 * POST /handoff/screen 的请求体：一张缩好的截图（和 say 里的照片一样的格式），
 * 可以带灵动岛实时活动的 token（{ activity: { token, environment } }）和手机起的 id。图不像就是 null；token、id 不像就当没带。
 */
export function parseScreenHandoff(value: unknown): ScreenHandoff | null {
  if (!isRecord(value)) return null;
  const images = parseImages([{ data: value.data, width: value.width, height: value.height }]);
  if (images?.length !== 1) return null;
  const activity = value.activity;
  const token = isRecord(activity) && typeof activity.token === "string" && /^[0-9a-f]{32,400}$/i.test(activity.token) ? activity.token : undefined;
  const environment = isRecord(activity) && (activity.environment === "sandbox" || activity.environment === "production") ? activity.environment : undefined;
  const ask = SCREEN_ASKS.find((known) => known === value.ask);
  const id = typeof value.id === "string" && /^[A-Za-z0-9-]{8,64}$/.test(value.id) ? value.id : undefined;
  return { image: images[0]!, ...(id ? { id } : {}), ...(token && environment ? { activity: { token, environment } } : {}), ...(ask ? { ask } : {}) };
}

function parseImages(value: unknown): { data: string; width: number; height: number }[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 4) return null;
  const images: { data: string; width: number; height: number }[] = [];
  for (const image of value) {
    if (!isRecord(image)) return null;
    const { data, width, height } = image;
    if (typeof data !== "string" || data.length > MAX_IMAGE_BASE64 || !/^[A-Za-z0-9+/=]+$/.test(data)) return null;
    if (!Number.isInteger(width) || !Number.isInteger(height) || (width as number) <= 0 || (height as number) <= 0) return null;
    images.push({ data, width: width as number, height: height as number });
  }
  return images;
}

/** 文件：先 POST /files 传上去拿到的 id，最多 4 个。格式不对返回 null（整条消息不要）。 */
function parseFileIds(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 4) return null;
  return value.every((id) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id)) ? [...new Set(value as string[])] : null;
}
