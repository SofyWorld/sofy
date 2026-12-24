#!/usr/bin/env node
/**
 * 把开源的词典、例句和古诗词整理成 SQL，导进 D1 的 sofy-reference。Sofy 的「词典和例句」从这里查（src/reference.ts）。
 *
 * 数据各自下载到一个目录里（不进仓库），然后：
 *   node scripts/reference/build.mjs <数据目录> <输出目录>
 *   wrangler d1 execute sofy-reference --remote --file <输出目录>/schema.sql，再按顺序 execute 其余的 .sql
 *
 * 要的文件（都是开源、可以商用的）：
 *   ecdict.csv                         ECDICT 英汉词典，MIT，https://github.com/skywind3000/ECDICT
 *   jmdict-eng-*.json                  JMdict 日英词典（jmdict-simplified 的 JSON），CC BY-SA 4.0，EDRDG
 *   cedict.txt.gz                      CC-CEDICT 汉英词典，CC BY-SA 4.0，MDBG
 *   {eng,cmn,jpn}_sentences.tsv.bz2    Tatoeba 例句，CC BY 2.0 FR，https://tatoeba.org
 *   {eng-cmn,eng-jpn,jpn-cmn}_links.tsv.bz2  Tatoeba 例句之间的对照
 *   poetry/*.json                      chinese-poetry 古诗词，MIT，https://github.com/chinese-poetry/chinese-poetry
 *                                      （全唐诗、宋词、元曲、诗经、楚辞、蒙学，文件名是「目录_文件名」）
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import * as OpenCC from "opencc-js";

const [dataDir, outDir] = process.argv.slice(2);
if (!dataDir || !outDir) {
  console.error("用法：node scripts/reference/build.mjs <数据目录> <输出目录>");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const toSimplified = OpenCC.Converter({ from: "hk", to: "cn" });
/** 每个 SQL 文件最多这么多行，D1 一次导入太大的文件容易超时。 */
const ROWS_PER_FILE = 40_000;
/** 一条 INSERT 带几行：D1 单条语句有长度上限（100KB）。 */
const ROWS_PER_INSERT = 50;
const MAX_STATEMENT_BYTES = 90_000;

const quote = (value) => (value === null || value === undefined ? "NULL" : typeof value === "number" ? String(value) : `'${String(value).replace(/'/g, "''")}'`);

/** 一张表写成几个 SQL 文件：<表>-<序号>.sql。 */
function writeTable(table, columns, rows) {
  let fileIndex = 0;
  for (let start = 0; start < rows.length; start += ROWS_PER_FILE) {
    const path = join(outDir, `${table}-${String(fileIndex++).padStart(3, "0")}.sql`);
    const parts = [];
    const chunk = rows.slice(start, start + ROWS_PER_FILE);
    let batch = [];
    let bytes = 0;
    const flush = () => {
      if (batch.length) parts.push(`INSERT INTO ${table} (${columns.join(", ")}) VALUES\n${batch.join(",\n")};\n`);
      batch = [];
      bytes = 0;
    };
    for (const row of chunk) {
      const values = `(${row.map(quote).join(", ")})`;
      if (batch.length >= ROWS_PER_INSERT || bytes + values.length > MAX_STATEMENT_BYTES) flush();
      batch.push(values);
      bytes += values.length;
    }
    flush();
    writeFileSync(path, parts.join(""));
  }
  console.log(`${table}: ${rows.length} 行，${fileIndex} 个文件`);
}

/** 简单的 CSV 读法：ECDICT 的字段里有引号括着的换行。 */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") field += char;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

const EXAMS = ["zk", "gk", "cet4", "cet6", "ky", "toefl", "ielts", "gre"];

function buildEnglish() {
  const [header, ...rows] = parseCsv(readFileSync(join(dataDir, "ecdict.csv"), "utf8"));
  const at = Object.fromEntries(header.map((name, index) => [name, index]));
  const words = [];
  const exams = Object.fromEntries(EXAMS.map((exam) => [exam, []]));
  for (const row of rows) {
    const word = row[at.word]?.trim();
    const translation = row[at.translation]?.trim();
    if (!word || !translation || word.length > 40) continue;
    const tags = (row[at.tag] ?? "").trim();
    const frq = Number(row[at.frq]) || 0;
    const bnc = Number(row[at.bnc]) || 0;
    const collins = Number(row[at.collins]) || 0;
    const oxford = row[at.oxford] === "1";
    // 不在考纲、不常用、柯林斯和牛津都没收的生僻词和专名不要：词典小一半，查得到的都是学习用得上的。
    const common = (frq > 0 && frq <= 60_000) || (bnc > 0 && bnc <= 60_000);
    if (!tags && !common && !collins && !oxford) continue;
    // 网络释义（[网络] 开头的那行）常是机翻的专名，不要。
    const meaning = translation.split("\\n").filter((line) => !line.startsWith("[网络]")).join("\n").slice(0, 400);
    if (!meaning) continue;
    const rank = frq || bnc || 999_999;
    words.push([word.toLowerCase() === word ? word : word, row[at.phonetic] || null, meaning, (row[at.definition] ?? "").split("\\n").slice(0, 3).join("\n").slice(0, 300) || null, tags || null, rank, row[at.exchange] || null, collins || null]);
    for (const tag of tags.split(/\s+/)) if (exams[tag]) exams[tag].push({ word, rank });
  }
  writeTable("en_words", ["word", "phonetic", "translation", "definition", "tags", "rank", "exchange", "collins"], words);
  const examRows = [];
  for (const exam of EXAMS) {
    exams[exam].sort((a, b) => a.rank - b.rank).forEach((entry, index) => examRows.push([exam, index + 1, entry.word]));
  }
  writeTable("exam_words", ["exam", "position", "word"], examRows);
}

function buildJapanese() {
  const file = readdirSync(dataDir).find((name) => /^jmdict-eng-.*\.json$/.test(name));
  if (!file) throw new Error("找不到 jmdict-eng-*.json");
  const { words } = JSON.parse(readFileSync(join(dataDir, file), "utf8"));
  const rows = [];
  const keys = [];
  for (const word of words) {
    const kanji = word.kanji.map((item) => item.text);
    const kana = word.kana.map((item) => item.text);
    const common = word.kanji.some((item) => item.common) || word.kana.some((item) => item.common);
    const senses = word.sense.slice(0, 4).map((sense) => {
      const pos = sense.partOfSpeech.slice(0, 2).join(",");
      const glosses = sense.gloss.filter((gloss) => gloss.lang === "eng").slice(0, 4).map((gloss) => gloss.text).join("; ");
      return pos ? `(${pos}) ${glosses}` : glosses;
    });
    const id = Number(word.id);
    rows.push([id, kanji.slice(0, 3).join("、") || null, kana.slice(0, 3).join("、"), senses.join("\n"), common ? 1 : 0]);
    for (const key of new Set([...kanji, ...kana])) keys.push([key, id]);
  }
  writeTable("ja_words", ["id", "kanji", "kana", "gloss", "common"], rows);
  writeTable("ja_keys", ["key", "id"], keys);
}

function buildChinese() {
  const text = gunzipSync(readFileSync(join(dataDir, "cedict.txt.gz"))).toString("utf8");
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const match = /^(\S+) (\S+) \[([^\]]+)\] \/(.+)\/\s*$/.exec(line);
    if (!match) continue;
    const [, traditional, simplified, pinyin, glosses] = match;
    rows.push([simplified, traditional === simplified ? null : traditional, pinyin, glosses.split("/").slice(0, 6).join("; ")]);
  }
  writeTable("zh_words", ["simplified", "traditional", "pinyin", "gloss"], rows);
}

function readTsv(name) {
  const path = join(dataDir, name);
  if (!existsSync(path)) throw new Error(`找不到 ${name}`);
  return execFileSync("bzcat", [path], { maxBuffer: 1 << 30 }).toString("utf8").split("\n").filter(Boolean).map((line) => line.split("\t"));
}

/** 例句太长的不要：学习用的是短句。 */
const MAX_SENTENCE = 140;

function buildSentences() {
  const texts = new Map();
  for (const lang of ["eng", "cmn", "jpn"]) {
    for (const [id, , text] of readTsv(`${lang}_sentences.tsv.bz2`)) {
      if (text && text.length <= MAX_SENTENCE) texts.set(id, lang === "cmn" ? toSimplified(text) : text);
    }
  }
  const rows = [];
  let next = 1;
  for (const [pair, a, b] of [["eng-cmn", "eng", "cmn"], ["eng-jpn", "eng", "jpn"], ["jpn-cmn", "jpn", "cmn"]]) {
    const seen = new Set();
    for (const [left, right] of readTsv(`${pair}_links.tsv.bz2`)) {
      const first = texts.get(left);
      const second = texts.get(right);
      // 同一句只留一个对照，免得查一个词出来五句一样的。
      if (!first || !second || seen.has(left)) continue;
      seen.add(left);
      rows.push([next++, a, first, b, second, Number(left)]);
    }
  }
  writeTable("sentences", ["id", "lang", "text", "pair_lang", "pair", "tatoeba_id"], rows);
}

/** 一首诗：体裁、集子、作者、题目、正文。famous：在唐诗三百首、宋词三百首、千家诗、蒙学里的，搜的时候排前面。 */
function buildPoems() {
  const dir = join(dataDir, "poetry");
  const poems = [];
  const famous = new Set();
  // 名篇按作者加第一句认：同一个词牌下一个人写了好几首（苏轼的水调歌头有四首），只有「明月几时有」那首是名篇。
  const firstLine = (lines) => toSimplified(String((lines ?? []).flat(2).find((line) => typeof line === "string") ?? "")).replace(/[，。、；！？\s]/g, "").slice(0, 10);
  const key = (author, lines) => `${toSimplified(author ?? "")}|${firstLine(lines)}`;
  const read = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
  const add = (poem) => {
    const body = poem.lines.flat(2).filter((line) => typeof line === "string").map((line) => toSimplified(line.trim())).filter(Boolean).join("\n");
    if (!body || !poem.title) return;
    poems.push({ ...poem, title: toSimplified(poem.title), author: poem.author ? toSimplified(poem.author) : null, body });
  };
  for (const poem of read("全唐诗_唐诗三百首.json")) famous.add(key(poem.author, poem.paragraphs));
  for (const poem of read("宋词_宋词三百首.json")) famous.add(key(poem.author, poem.paragraphs));
  for (const name of readdirSync(dir).filter((file) => /^全唐诗_poet\.tang\.\d+\.json$/.test(file))) {
    for (const poem of read(name)) add({ title: poem.title, author: poem.author, dynasty: "唐", collection: "全唐诗", lines: poem.paragraphs ?? [] });
  }
  for (const name of readdirSync(dir).filter((file) => /^宋词_ci\.song\.\d+\.json$/.test(file))) {
    for (const poem of read(name)) add({ title: poem.rhythmic, author: poem.author, dynasty: "宋", collection: "宋词", lines: poem.paragraphs ?? [] });
  }
  for (const poem of read("元曲_yuanqu.json")) add({ title: poem.title, author: poem.author, dynasty: "元", collection: "元曲", lines: poem.paragraphs ?? [] });
  for (const poem of read("诗经_shijing.json")) add({ title: poem.title, author: null, dynasty: "先秦", collection: `诗经·${poem.chapter}·${poem.section}`, lines: poem.content ?? [], famous: true });
  for (const poem of read("楚辞_chuci.json")) add({ title: poem.title, author: poem.author, dynasty: "先秦", collection: "楚辞", lines: poem.content ?? [], famous: true });
  // 千家诗：一首一首的，作者写成「（唐）孟浩然」。
  const qianjia = read("蒙学_qianjiashi.json");
  for (const group of qianjia.content ?? []) {
    for (const poem of group.content ?? []) {
      const author = /^（(.+?)）(.+)$/.exec(poem.author ?? "");
      famous.add(key(author?.[2] ?? poem.author, poem.paragraphs));
      add({ title: poem.chapter, author: author?.[2] ?? poem.author, dynasty: author?.[1] ?? null, collection: "千家诗", lines: poem.paragraphs ?? [], famous: true });
    }
  }
  // 三字经、弟子规、千字文这类整篇的蒙学，一篇一首。
  for (const [file, title] of [["蒙学_sanzijing-new.json", "三字经"], ["蒙学_dizigui.json", "弟子规"], ["蒙学_qianziwen.json", "千字文"], ["蒙学_baijiaxing.json", "百家姓"], ["蒙学_zhuzijiaxun.json", "朱子家训"], ["蒙学_zengguangxianwen.json", "增广贤文"]]) {
    const data = read(file);
    const lines = Array.isArray(data.paragraphs) ? data.paragraphs : (data.content ?? []).flatMap((part) => part.paragraphs ?? part.content ?? []);
    add({ title, author: typeof data.author === "string" ? data.author : null, dynasty: null, collection: "蒙学", lines: lines.flat().filter((line) => typeof line === "string"), famous: true });
  }
  // 千家诗和别的集子里重复的同一首，只留一首（先放进来的全唐诗那首），名气记在它身上。
  const byKey = new Map();
  for (const poem of poems) {
    const id = `${poem.title}|${poem.author ?? ""}|${poem.body.slice(0, 12)}`;
    const kept = byKey.get(id);
    const isFamous = poem.famous || famous.has(key(poem.author, poem.body.split("\n")));
    if (kept) kept.famous ||= isFamous;
    else byKey.set(id, { ...poem, famous: isFamous });
  }
  const rows = [...byKey.values()].map((poem, index) => [index + 1, poem.title, poem.author, poem.dynasty, poem.collection, poem.body, poem.famous ? 1 : 0]);
  writeTable("poems", ["id", "title", "author", "dynasty", "collection", "body", "famous"], rows);
}

const only = process.argv[4];
const steps = { en: buildEnglish, ja: buildJapanese, zh: buildChinese, sentences: buildSentences, poems: buildPoems };
for (const [name, step] of Object.entries(steps)) if (!only || only === name) step();
