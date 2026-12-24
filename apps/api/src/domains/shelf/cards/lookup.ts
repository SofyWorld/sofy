import type { FindRef } from "./skill.generated.js";
import { likeness, nameOf, nearness, sameCreator } from "./titles.ts";
import { type Asset, type Attempt, BUDGET_MS, type Candidate, PATIENT_BUDGET_MS, PATIENT_TIMEOUT_MS, type ResolveOptions, SOFY_UA, type Script, TIMEOUT_MS, rest, resting, scriptOf } from "./resolve-core.ts";

/** 取一样东西时的那一趟：对名字、限时、记下每个来源的结果（从 resolve.ts 拆出来，见 resolve-core.ts 开头的说明）。 */

/** 取一样东西：要对上的名字和作者、还剩多少时间，一路记下每个来源的结果。 */
export class Lookup {
  readonly key: string;
  /** 卡上显示的名字。 */
  readonly label: string;
  /** 模型写的真名（书和影音带着作者）。 */
  readonly q: string;
  /** 要对上的名字：去掉作者的书名、片名、歌名。 */
  readonly title: string;
  /** 作者、歌手、导演：真名里名字前后多出来的那段，没有就是空的。 */
  readonly by: string;
  readonly script: Script;
  readonly find: FindRef;
  readonly notes: string[] = [];
  /** 每个来源卡在哪一步的短码（「网页:timeout」「维基百科en:no_entry」），取不到时记进日志。 */
  readonly reasons: string[] = [];
  /** 一次请求最多等多久。 */
  readonly requestTimeout: number;
  /** 真名和名字不是一回事（真名是原文）时，真名也拿来比。 */
  private readonly alt: string | undefined;
  private readonly trace: Attempt[] | undefined;
  private readonly deadline: number;

  constructor(find: FindRef, trace?: Attempt[], options: ResolveOptions = {}) {
    this.find = find;
    this.trace = trace;
    this.requestTimeout = options.patient ? PATIENT_TIMEOUT_MS : TIMEOUT_MS;
    this.deadline = Date.now() + (options.patient ? PATIENT_BUDGET_MS : BUDGET_MS);
    this.key = `${find.find}|${find.q}`;
    this.q = find.q.trim();
    this.label = (find.name || find.q).trim();
    this.script = scriptOf(this.q);
    const q = nameOf(this.q).words;
    const name = nameOf(this.label).words;
    let title = this.label;
    let by = "";
    if (name && q !== name && q.startsWith(`${name} `)) by = q.slice(name.length + 1);
    else if (name && q !== name && q.endsWith(` ${name}`)) by = q.slice(0, -name.length - 1);
    else if (q === name && ["book", "film", "music"].includes(find.find) && /[぀-鿿]/.test(this.q) && /\s/.test(this.q)) {
      // 没另写显示的名字，真名是「书名 作者」：中文、日文的名字里一般没有空格，空格后面的是作者。
      const [first = "", ...others] = this.q.split(/\s+/);
      title = first;
      by = nameOf(others.join(" ")).words;
    }
    this.title = title;
    this.by = by;
    this.alt = !by && q !== name ? this.q : undefined;
  }

  get outOfTime(): boolean {
    return Date.now() > this.deadline - 300;
  }

  /**
   * 拿去维基找的名字：查哪几种语言的维基是按真名的文字定的，显示的名字是另一种文字时（真名 The Starry Night，显示「星夜」）用真名。
   * 之前一律用显示的名字，英文维基里找「星夜」，搜出来的是一串不相干的条目。
   */
  get wikiName(): string {
    return !this.by && scriptOf(this.title) !== this.script ? this.q : this.title;
  }

  /** 显示的名字和真名（真名不带作者时）：简繁不同也都问，维基的简繁转换只在中文维基里有。 */
  get names(): string[] {
    return [...new Set(this.by ? [this.title] : [this.title, this.q])];
  }

  /** 拿去搜的词：名字和真名，first 那个先搜。 */
  terms(first: "title" | "q"): string[] {
    return [...new Set(first === "title" ? [this.title, this.q] : [this.q, this.title])].filter((term) => term.length > 0);
  }

  /** code：给日志的短码（timeout、http_403、no_entry、mismatch……），不带名字；不写就是 other。 */
  note(source: string, result: string, code = "other"): void {
    this.notes.push(source ? `${source}${result}` : result);
    this.reasons.push(source ? `${source}:${code}` : code);
    this.trace?.push({ key: this.key, source, result });
  }

  found(source: string, what: string, asset: Pick<Asset, "kind" | "src" | "ratio" | "from" | "icon">): Asset {
    this.note(source, `取到了：${what}`);
    return { key: this.key, name: this.label, type: this.find.find, found: true, ...asset };
  }

  /** 发一个请求。正在歇着的地方不问；出错、超时、限流都记下原因，返回 undefined。 */
  async get(source: string, url: string, headers: Record<string, string> = {}): Promise<Response | undefined> {
    const left = this.deadline - Date.now();
    if (left < 300) {
      this.note(source, "没时间了", "out_of_time");
      return undefined;
    }
    const host = new URL(url).hostname;
    if ((resting.get(host) ?? 0) > Date.now()) {
      this.note(source, "刚被限流，歇着", "resting");
      return undefined;
    }
    try {
      const response = await fetch(url, {
        headers: { "user-agent": SOFY_UA, ...headers },
        signal: AbortSignal.timeout(Math.min(this.requestTimeout, left)),
        // 同一个地址一天里只真问一次，结果放在边缘缓存里，出错的不留：目录和维基对同一处来的请求都限频。
        cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 86400, "300-599": -1 } },
      });
      if (response.ok) return response;
      if (response.status === 429 || (response.status === 403 && host === "itunes.apple.com")) rest(host, response.headers.get("retry-after"));
      // 412 是被风控拦了：这会儿再问也一样，歇十分钟，别占掉后面几条的时间。
      if (response.status === 412) rest(host, "600");
      this.note(source, `HTTP ${response.status}`, `http_${response.status}`);
      return undefined;
    } catch (error) {
      const timeout = error instanceof Error && error.name === "TimeoutError";
      this.note(source, timeout ? "超时" : `出错：${error instanceof Error ? error.message : String(error)}`, timeout ? "timeout" : "error");
      return undefined;
    }
  }

  /** 请求一个 JSON，同上。 */
  async json<T>(source: string, url: string, headers: Record<string, string> = {}): Promise<T | undefined> {
    const response = await this.get(source, url, headers);
    try {
      return response ? ((await response.json()) as T) : undefined;
    } catch (error) {
      this.note(source, `出错：${error instanceof Error ? error.message : String(error)}`, "bad_json");
      return undefined;
    }
  }

  /**
   * 搜出来的几条里挑对得上的那条：名字最像的；一样像的，作者对得上的在前；再一样就按搜出来的顺序。
   * loose：地方、人这类，条目名包含着他说的名字也算。needBy：作者必须对得上（同名的翻唱、伴奏太多的地方）。
   */
  best<T>(source: string, candidates: Candidate<T>[], options: { loose?: boolean; needBy?: boolean } = {}): T | undefined {
    const compare = options.loose ? nearness : likeness;
    const wanted = [this.title, ...(this.alt ? [this.alt] : [])];
    let top: { item: T; score: number } | undefined;
    for (const candidate of candidates) {
      const titles = candidate.titles.filter((title): title is string => Boolean(title?.trim()));
      const tier = Math.max(0, ...wanted.flatMap((want) => titles.map((title) => compare(want, title))));
      if (!tier) continue;
      const byMatch = Boolean(this.by && candidate.by && sameCreator(this.by, candidate.by));
      if (options.needBy && !byMatch) continue;
      const score = tier * 2 + (byMatch ? 1 : 0);
      if (!top || score > top.score) top = { item: candidate.item, score };
    }
    if (!top) {
      const seen = candidates.slice(0, 4).map((candidate) => [candidate.titles.find(Boolean), candidate.by].filter(Boolean).join(" / "));
      this.note(source, seen.length ? `对不上：${seen.join("、")}` : "没搜到", seen.length ? "mismatch" : "not_found");
    }
    return top?.item;
  }
}
