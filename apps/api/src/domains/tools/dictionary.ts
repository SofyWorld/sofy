import { defineTool, functionTool, ToolInputError, type ToolHost } from "./kit.ts";
import { log } from "../../platform/log.ts";

/**
 * 词典和例句：查词、按考纲出词、找古诗，都查 D1 里的 sofy-reference，
 * 数据是开源的 ECDICT（英汉）、JMdict（日英）、CC-CEDICT（汉英）、Tatoeba（例句）和 chinese-poetry（古诗词），见 scripts/reference。
 * 词义、读音、诗的原文有出处，备考出题、陪孩子背诗不靠模型凭印象写，也不花一次联网搜索。
 */

const MAX_EXAMPLES = 3;
const MAX_EXAM_WORDS = 40;
const MAX_POEMS = 3;
const POEM_CHARS = 900;

/** 考纲标记 → 给模型看的名字。 */
const EXAM_NAMES: Record<string, string> = { zk: "中考", gk: "高考", cet4: "四级", cet6: "六级", ky: "考研", toefl: "托福", ielts: "雅思", gre: "GRE" };
const EXAMS = Object.keys(EXAM_NAMES);

/** 查不到库时（没配好、D1 出错）给模型的话：照实说，别凭印象补。 */
const UNAVAILABLE = "词典这会儿查不了。要说词义、读音、原文的话照实说没查到，别凭印象补；需要的话 search_web。";

function database(host: ToolHost): D1Database | undefined {
  return host.env.REFERENCE;
}

/** FTS5 的一个整词查询：用双引号括起来，里面的引号写两遍。trigram 至少要 3 个字。 */
const ftsPhrase = (text: string) => `"${text.replace(/"/g, '""')}"`;

type Script = "latin" | "kana" | "han" | "other";

function scriptOf(text: string): Script {
  if (/[぀-ヿ]/.test(text)) return "kana";
  if (/[㐀-鿿豈-﫿]/.test(text)) return "han";
  if (/^[\p{Script=Latin}\d\s'’.-]+$/u.test(text)) return "latin";
  return "other";
}

/** 他用哪种语言看例句的翻译：说中文的给中文，说日文的给日文，别的给英文。 */
function pairLangFor(host: ToolHost): "cmn" | "jpn" | "eng" {
  return host.textLang.startsWith("zh") ? "cmn" : host.textLang === "ja" ? "jpn" : "eng";
}

// MARK: 查词

interface LookUpWordInput {
  word: string;
  lang: "en" | "ja" | "zh" | undefined;
}

export const lookUpWordTool = defineTool<LookUpWordInput>({
  name: "look_up_word",
  runsOn: "server",
  definition: () =>
    functionTool(
      "look_up_word",
      "查一个英文、日文或中文的词：释义、读音（音标、假名、拼音）、在哪些考试的考纲里（四六级、雅思、托福、考研、中考、高考）、常不常用，再带几句真实的例句和翻译。讲单词、出题、改作文、解释孩子作业里的词时先查它，词义和例句照它说，不凭印象编。一次查一个词或一个短语。",
      {
        type: "object",
        properties: {
          word: { type: "string", description: "要查的词，原样写：take off、勉強、学习。" },
          lang: { type: "string", enum: ["en", "ja", "zh"], description: "可选：这个词是哪种语言的。只写汉字的词（「勉強」「学习」）分不清是日文还是中文时给；不给就两种都查。" },
        },
        required: ["word"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const word = typeof args.word === "string" ? args.word.trim() : "";
    if (!word) throw new ToolInputError("word 不能是空的");
    if (word.length > 60) throw new ToolInputError("一次查一个词或一个短语，不超过 60 个字");
    const lang = args.lang === "en" || args.lang === "ja" || args.lang === "zh" ? args.lang : undefined;
    return { word, lang };
  },
  async run(input, { host }) {
    const db = database(host);
    if (!db) return UNAVAILABLE;
    try {
      const script = scriptOf(input.word);
      const langs = input.lang ? [input.lang] : script === "latin" ? ["en"] : script === "kana" ? ["ja"] : script === "han" ? ["zh", "ja"] : ["en"];
      const parts: string[] = [];
      for (const lang of langs) {
        const found = lang === "en" ? await english(db, input.word, pairLangFor(host)) : lang === "ja" ? await japanese(db, input.word, pairLangFor(host)) : await chinese(db, input.word, pairLangFor(host));
        if (found) parts.push(found);
      }
      return parts.length ? parts.join("\n\n") : `词典里没有「${input.word}」。可能拼错了，或者是专名、新词；照实说，别凭印象编释义。`;
    } catch (error) {
      log.warn("dictionary.failed", { tool: "dictionary" }, error);
      return UNAVAILABLE;
    }
  },
});

interface EnglishRow {
  word: string;
  phonetic: string | null;
  translation: string;
  definition: string | null;
  tags: string | null;
  rank: number;
  exchange: string | null;
}

/** 规则变形退回原形的几种猜法：studies → study，stopped → stop，taking → take。 */
function baseForms(word: string): string[] {
  const lower = word.toLowerCase();
  const forms = new Set<string>();
  if (lower.endsWith("ies")) forms.add(`${lower.slice(0, -3)}y`);
  if (lower.endsWith("es")) forms.add(lower.slice(0, -2));
  if (lower.endsWith("s")) forms.add(lower.slice(0, -1));
  if (lower.endsWith("ied")) forms.add(`${lower.slice(0, -3)}y`);
  if (lower.endsWith("ed")) {
    forms.add(lower.slice(0, -2));
    forms.add(lower.slice(0, -1));
    if (/(.)\1ed$/.test(lower)) forms.add(lower.slice(0, -3));
  }
  if (lower.endsWith("ing")) {
    forms.add(lower.slice(0, -3));
    forms.add(`${lower.slice(0, -3)}e`);
    if (/(.)\1ing$/.test(lower)) forms.add(lower.slice(0, -4));
  }
  forms.delete(lower);
  return [...forms].filter((form) => form.length > 1);
}

/** 词频名次说成人话：前 3000 是最常用的那一批。 */
function frequencyBand(rank: number): string {
  if (rank <= 3000) return "最常用的 3000 词之一";
  if (rank <= 8000) return "常用词";
  if (rank <= 20000) return "中等常用";
  if (rank < 999_999) return "不太常用";
  return "";
}

/** ECDICT 的变形：p 过去式、d 过去分词、i 现在分词、3 三单、s 复数、r 比较级、t 最高级、0 原形。 */
function describeExchange(exchange: string | null): string {
  if (!exchange) return "";
  const names: Record<string, string> = { p: "过去式", d: "过去分词", i: "现在分词", 3: "三单", s: "复数", r: "比较级", t: "最高级", 0: "原形" };
  return exchange
    .split("/")
    .map((part) => part.split(":"))
    .filter(([kind, form]) => kind && form && names[kind])
    .map(([kind, form]) => `${names[kind!]} ${form}`)
    .join("，");
}

async function english(db: D1Database, word: string, pairLang: string): Promise<string | undefined> {
  let row = await db.prepare("SELECT word, phonetic, translation, definition, tags, rank, exchange FROM en_words WHERE word = ?1 COLLATE NOCASE ORDER BY rank LIMIT 1").bind(word).first<EnglishRow>();
  let from = "";
  if (!row) {
    for (const form of baseForms(word)) {
      row = await db.prepare("SELECT word, phonetic, translation, definition, tags, rank, exchange FROM en_words WHERE word = ?1 COLLATE NOCASE ORDER BY rank LIMIT 1").bind(form).first<EnglishRow>();
      if (row) {
        from = `（「${word}」是它的变形）`;
        break;
      }
    }
  }
  if (!row) return undefined;
  // 本身也是个词的变形（studied 是形容词，也是 study 的过去式）：原形一起带上，讲题时多半要的是原形。
  const lemma = /(?:^|\/)0:([^/]+)/.exec(row.exchange ?? "")?.[1];
  const base = lemma && lemma.toLowerCase() !== row.word.toLowerCase() ? await db.prepare("SELECT word, phonetic, translation FROM en_words WHERE word = ?1 COLLATE NOCASE ORDER BY rank LIMIT 1").bind(lemma).first<Pick<EnglishRow, "word" | "phonetic" | "translation">>() : null;
  const exams = (row.tags ?? "").split(/\s+/).map((tag) => EXAM_NAMES[tag]).filter(Boolean);
  const lines = [`${row.word}${from}${row.phonetic ? ` /${row.phonetic}/` : ""}`, row.translation];
  if (row.definition) lines.push(`英文释义：${row.definition.replace(/\n/g, "；")}`);
  const facts = [exams.length ? `考纲：${exams.join("、")}` : "", frequencyBand(row.rank), describeExchange(row.exchange)].filter(Boolean);
  if (facts.length) lines.push(facts.join("；"));
  if (base) lines.push(`原形 ${base.word}${base.phonetic ? ` /${base.phonetic}/` : ""}：${base.translation.split("\n")[0]}`);
  const examples = await sentenceExamples(db, row.word, "eng", pairLang === "eng" ? "cmn" : pairLang);
  if (examples.length) lines.push(`例句（Tatoeba）：\n${examples.join("\n")}`);
  return `【英汉，ECDICT】\n${lines.join("\n")}`;
}

interface JapaneseRow {
  kanji: string | null;
  kana: string;
  gloss: string;
  common: number;
}

async function japanese(db: D1Database, word: string, pairLang: string): Promise<string | undefined> {
  const { results } = await db
    .prepare("SELECT w.kanji, w.kana, w.gloss, w.common FROM ja_keys k JOIN ja_words w ON w.id = k.id WHERE k.key = ?1 ORDER BY w.common DESC LIMIT 3")
    .bind(word)
    .all<JapaneseRow>();
  if (!results.length) return undefined;
  const entries = results.map((row) => `${row.kanji ? `${row.kanji}【${row.kana}】` : row.kana}${row.common ? "（常用）" : ""}\n${row.gloss}`);
  const examples = await sentenceExamples(db, word, "jpn", pairLang === "jpn" ? "eng" : pairLang);
  return `【日英，JMdict】\n${entries.join("\n")}${examples.length ? `\n例句（Tatoeba）：\n${examples.join("\n")}` : ""}`;
}

interface ChineseRow {
  simplified: string;
  traditional: string | null;
  pinyin: string;
  gloss: string;
}

async function chinese(db: D1Database, word: string, pairLang: string): Promise<string | undefined> {
  const { results } = await db.prepare("SELECT simplified, traditional, pinyin, gloss FROM zh_words WHERE simplified = ?1 OR traditional = ?1 LIMIT 4").bind(word).all<ChineseRow>();
  if (!results.length) return undefined;
  const entries = results.map((row) => `${row.simplified}${row.traditional ? `（${row.traditional}）` : ""} ${row.pinyin}：${row.gloss}`);
  const examples = await sentenceExamples(db, word, "cmn", pairLang === "cmn" ? "eng" : pairLang);
  return `【汉英，CC-CEDICT】\n${entries.join("\n")}${examples.length ? `\n例句（Tatoeba）：\n${examples.join("\n")}` : ""}`;
}

interface SentenceRow {
  lang: string;
  text: string;
  pair_lang: string;
  pair: string;
}

/**
 * 含这个词的例句，配他看得懂的翻译，短的在前。三个字以上走全文索引；更短的（中文、日文的两个字）直接扫。
 * 英文要整词对上：查 cat 不要 category。
 */
async function sentenceExamples(db: D1Database, word: string, lang: string, pairLang: string): Promise<string[]> {
  const rows: SentenceRow[] = [];
  const sides: [string, string][] = [
    [lang, pairLang],
    [pairLang, lang],
  ];
  for (const [left, right] of sides) {
    // 对照表里一对只存一个方向（eng-cmn、eng-jpn、jpn-cmn），这个词可能在左边，也可能在右边。
    const column = left === lang ? "text" : "pair";
    const query =
      word.length >= 3
        ? db.prepare(`SELECT s.lang, s.text, s.pair_lang, s.pair FROM sentences_fts f JOIN sentences s ON s.id = f.rowid WHERE sentences_fts MATCH ?1 AND s.lang = ?2 AND s.pair_lang = ?3 ORDER BY length(s.${column}) LIMIT 20`).bind(`${column} : ${ftsPhrase(word)}`, left, right)
        : db.prepare(`SELECT lang, text, pair_lang, pair FROM sentences WHERE lang = ?2 AND pair_lang = ?3 AND ${column} LIKE ?1 ORDER BY length(${column}) LIMIT 20`).bind(`%${word}%`, left, right);
    const { results } = await query.all<SentenceRow>();
    rows.push(...results);
  }
  const wordPattern = /^[A-Za-z' -]+$/.test(word) ? new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i") : undefined;
  const picked: string[] = [];
  for (const row of rows) {
    const [mine, theirs] = row.lang === lang ? [row.text, row.pair] : [row.pair, row.text];
    if (wordPattern && !wordPattern.test(mine)) continue;
    // 太短的（一两个词）当不了例句。
    if (mine.length < Math.max(8, word.length + 4)) continue;
    picked.push(`- ${mine} —— ${theirs}`);
    if (picked.length >= MAX_EXAMPLES) break;
  }
  return picked;
}

// MARK: 考纲词

interface ExamWordsInput {
  exam: string;
  count: number;
  from: number;
}

export const examWordsTool = defineTool<ExamWordsInput>({
  name: "exam_words",
  runsOn: "server",
  definition: () =>
    functionTool(
      "exam_words",
      `按考纲取一批英文单词，从最常用的往后排，带音标和中文释义：给备考的人（四六级、雅思、托福、考研、中考、高考）排每天背的词、出选词填空和默写题时用，词从这里取，不凭印象挑。接着上次往后取就把 from 设成上次的最后一个序号加一。一次最多 ${MAX_EXAM_WORDS} 个。`,
      {
        type: "object",
        properties: {
          exam: { type: "string", enum: EXAMS, description: "zk 中考，gk 高考，cet4 四级，cet6 六级，ky 考研，toefl 托福，ielts 雅思，gre GRE。" },
          count: { type: "integer", minimum: 1, maximum: MAX_EXAM_WORDS, description: "要几个，默认 20。" },
          from: { type: "integer", minimum: 1, description: "从第几个起（按常用程度排的序号），默认 1。" },
        },
        required: ["exam"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const exam = typeof args.exam === "string" ? args.exam.trim().toLowerCase() : "";
    if (!EXAMS.includes(exam)) throw new ToolInputError(`exam 要是 ${EXAMS.join("、")} 之一`);
    const count = args.count === undefined ? 20 : Number(args.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_EXAM_WORDS) throw new ToolInputError(`count 是 1 到 ${MAX_EXAM_WORDS} 的整数`);
    const from = args.from === undefined ? 1 : Number(args.from);
    if (!Number.isInteger(from) || from < 1) throw new ToolInputError("from 是从 1 开始的整数");
    return { exam, count, from };
  },
  async run(input, { host }) {
    const db = database(host);
    if (!db) return UNAVAILABLE;
    try {
      const total = await db.prepare("SELECT COUNT(*) AS n FROM exam_words WHERE exam = ?1").bind(input.exam).first<{ n: number }>();
      const { results } = await db
        .prepare("SELECT e.position, e.word, w.phonetic, w.translation FROM exam_words e JOIN en_words w ON w.word = e.word WHERE e.exam = ?1 AND e.position >= ?2 ORDER BY e.position LIMIT ?3")
        .bind(input.exam, input.from, input.count)
        .all<{ position: number; word: string; phonetic: string | null; translation: string }>();
      if (!results.length) return `${EXAM_NAMES[input.exam]}的考纲词一共 ${total?.n ?? 0} 个，从第 ${input.from} 个往后没有了。`;
      const lines = results.map((row) => `${row.position}. ${row.word}${row.phonetic ? ` /${row.phonetic}/` : ""} ${row.translation.split("\n")[0]}`);
      return `${EXAM_NAMES[input.exam]}考纲词（ECDICT，共 ${total?.n ?? "?"} 个，按常用程度排），第 ${results[0]!.position} 到 ${results.at(-1)!.position} 个：\n${lines.join("\n")}\n下一批从 from=${results.at(-1)!.position + 1} 取。`;
    } catch (error) {
      log.warn("dictionary.failed", { tool: "exam_words" }, error);
      return UNAVAILABLE;
    }
  },
});

// MARK: 古诗词

interface LookUpPoemInput {
  query: string;
  author: string | undefined;
}

interface PoemRow {
  title: string;
  author: string | null;
  dynasty: string | null;
  collection: string | null;
  body: string;
  famous: number;
}

export const lookUpPoemTool = defineTool<LookUpPoemInput>({
  name: "look_up_poem",
  runsOn: "server",
  definition: () =>
    functionTool(
      "look_up_poem",
      "找古诗词的原文：按题目、作者或记得的一句找，唐诗、宋词、元曲、诗经、楚辞、千家诗和三字经这类蒙学都有。背诗、默写、讲一首诗、孩子作业里要原文时先查，原文照它写，一个字都不凭印象改。只给作者时列他的名篇。",
      {
        type: "object",
        properties: {
          query: { type: "string", description: "题目、记得的一句，或者作者名：「静夜思」「春眠不觉晓」「水调歌头」。" },
          author: { type: "string", description: "可选：作者，同题的诗多时（水调歌头）用来对。" },
        },
        required: ["query"],
        additionalProperties: false,
      },
    ),
  parse: (args) => {
    const query = typeof args.query === "string" ? args.query.trim().replace(/[，。、；！？,.!?;\s]+$/u, "") : "";
    if (!query) throw new ToolInputError("query 不能是空的");
    if (query.length > 40) throw new ToolInputError("query 写题目、作者或一句诗，不超过 40 个字");
    const author = typeof args.author === "string" && args.author.trim() ? args.author.trim() : undefined;
    return { query, author };
  },
  async run(input, { host }) {
    const db = database(host);
    if (!db) return UNAVAILABLE;
    try {
      const poems = await findPoems(db, input);
      if (!poems.length) {
        // 只给了作者名：列他的名篇。
        const { results } = await db.prepare("SELECT title FROM poems WHERE author = ?1 ORDER BY famous DESC, id LIMIT 12").bind(input.author ?? input.query).all<{ title: string }>();
        if (results.length) return `${input.author ?? input.query}的诗（名篇在前）：${results.map((row) => `《${row.title}》`).join("、")}。要哪首的原文再查一次题目。`;
        return `没找到「${input.query}」。可能记错了字，或者不在这几部集子里（全唐诗、宋词、元曲、诗经、楚辞、千家诗、蒙学）；照实说，别凭印象默写原文。`;
      }
      // 原文给前几首；同名的、别的版本只列第一句，要哪首再按那一句查（苏轼的水调歌头有四首）。
      const full = poems.slice(0, MAX_POEMS).filter((poem, index) => index === 0 || poem.famous);
      const rest = poems.filter((poem) => !full.includes(poem));
      const texts = full.map((poem) => {
        const body = poem.body.length > POEM_CHARS ? `${poem.body.slice(0, POEM_CHARS)}…（太长，只列了开头）` : poem.body;
        return `《${poem.title}》${[poem.dynasty, poem.author].filter(Boolean).join("·")}${poem.collection ? `（${poem.collection}）` : ""}\n${body}`;
      });
      const others = rest.map((poem) => `《${poem.title}》${poem.author ?? ""}（${poem.collection ?? ""}）：${poem.body.split("\n")[0]}`);
      const versions = full.length > 1 && full.every((poem) => poem.title === full[0]!.title && poem.author === full[0]!.author) ? "\n同一首有几个版本时，课本和背诵用第一个。" : "";
      return `${texts.join("\n\n")}${versions}${others.length ? `\n\n同名或相近的还有（只列第一句，要原文再按那一句查）：\n${others.join("\n")}` : ""}`;
    } catch (error) {
      log.warn("dictionary.failed", { tool: "look_up_poem" }, error);
      return UNAVAILABLE;
    }
  },
});

async function findPoems(db: D1Database, input: LookUpPoemInput): Promise<PoemRow[]> {
  const columns = "p.title, p.author, p.dynasty, p.collection, p.body, p.famous";
  // 课本、蒙学里通行的版本排前面（静夜思在全唐诗里是「床前看月光」，千家诗里才是「床前明月光」），再是名篇。
  const order = "ORDER BY p.famous DESC, p.collection IN ('千家诗', '蒙学') DESC, length(p.body)";
  // 题目完全对上的最准。
  const exact = await db
    .prepare(`SELECT ${columns} FROM poems p WHERE p.title = ?1 ${input.author ? "AND p.author = ?2" : ""} ${order} LIMIT 8`)
    .bind(...(input.author ? [input.query, input.author] : [input.query]))
    .all<PoemRow>();
  if (exact.results.length) return exact.results;
  // 组诗、乐府里的一首，题目前面带着集名（「辋川集 鹿柴」「杂曲歌辞 渭城曲」）：对题目的最后一段。
  const tail = await db
    .prepare(`SELECT ${columns} FROM poems p WHERE p.title LIKE '% ' || ?1 ${input.author ? "AND p.author = ?2" : ""} ${order} LIMIT 8`)
    .bind(...(input.author ? [input.query, input.author] : [input.query]))
    .all<PoemRow>();
  if (tail.results.length) return tail.results;
  if (input.query.length < 3) return [];
  // 记得的一句或者题目的一部分：全文索引。
  const { results } = await db
    .prepare(`SELECT ${columns} FROM poems_fts f JOIN poems p ON p.id = f.rowid WHERE poems_fts MATCH ?1 ${input.author ? "AND p.author = ?2" : ""} ${order} LIMIT 8`)
    .bind(...(input.author ? [ftsPhrase(input.query), input.author] : [ftsPhrase(input.query)]))
    .all<PoemRow>();
  return results;
}
