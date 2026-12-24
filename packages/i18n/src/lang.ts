/**
 * 运行时的语言判断：后端、网页都用这一份（不引 Node 的东西，Worker 和浏览器里都能跑）。
 *
 * 两种语言：界面跟着手机（langFromLocale），Sofy 说的话、推送、卡片、系统小字跟着他说的话（spokenLang）。
 * 他说的是六种以外的语言时，Sofy 照他的语言回，固定文案用界面语言。
 */

import { SOURCE_LANG, TARGET_LANGS } from "./languages.ts";

export type Lang = typeof SOURCE_LANG | (typeof TARGET_LANGS)[number];
export const LANGS: readonly Lang[] = [SOURCE_LANG, ...TARGET_LANGS];

/** 他说的话：六种之一，或者六种以外的语言（法语、俄语、泰语……）。 */
export type Spoken = Lang | "other";

export function isLang(value: unknown): value is Lang {
  return typeof value === "string" && (LANGS as readonly string[]).includes(value);
}

/** 写进提示词的语言名。提示词是中文写的，名字也用中文。 */
export const LANG_NAMES: Record<Lang, string> = {
  "zh-Hans": "简体中文",
  "zh-Hant": "繁体中文",
  en: "英语",
  ja: "日语",
  ko: "韩语",
  es: "西班牙语",
};

/** 格式化日期、数字时默认用的地区。 */
const INTL_LOCALES: Record<Lang, string> = { "zh-Hans": "zh-CN", "zh-Hant": "zh-TW", en: "en-US", ja: "ja-JP", ko: "ko-KR", es: "es-419" };

/** 手机的语言设置（zh-Hans-CN、zh-TW、en-GB、es-419……）对应到六种之一；别的语言一律英文。 */
export function langFromLocale(locale: string | undefined): Lang {
  const parts = (locale ?? "").replace(/_/g, "-").toLowerCase().split("-");
  switch (parts[0]) {
    case "zh":
      if (parts.includes("hans")) return "zh-Hans";
      return parts.includes("hant") || parts.some((part) => part === "tw" || part === "hk" || part === "mo") ? "zh-Hant" : "zh-Hans";
    case "en":
    case "ja":
    case "ko":
    case "es":
      return parts[0];
    default:
      return "en";
  }
}

/** Intl 用的地区：手机正好是这种语言就照手机的（英国用户看 28 Oct），否则用这种语言的默认地区。 */
export function intlLocale(lang: Lang, deviceLocale?: string): string {
  const primary = deviceLocale?.split(/[-_]/)[0]?.toLowerCase();
  if (deviceLocale && primary === lang.split("-")[0] && langFromLocale(deviceLocale) === lang) {
    try {
      const [canonical] = Intl.getCanonicalLocales(deviceLocale.replace(/_/g, "-"));
      if (canonical) return canonical;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return INTL_LOCALES[lang];
}

// MARK: 听他说的是哪种语言

/** 引号里是他在引别人的话（问「〜わけにはいかない」是什么意思的是中文用户），不算。 */
const QUOTED = /「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"/g;

/** 中文才用、日文里没有的字（简繁都算）。有这些字的是中文，哪怕夹着一串没加引号的日语。 */
const CHINESE_NOT_JAPANESE = /[这們们這么麼吗嗎呢说說个还让讓给吧啊你她很沒]/u;

/**
 * 简繁对照里最常用的一批，两边都不会出现对方的字。「后、里、发、台、干、只」这种简体字在繁体里也另有用处，不收。
 * 测试里用 OpenCC 核对过每一对。
 */
export const SIMPLIFIED_TRADITIONAL =
  "这這们們个個说說时時会會对對还還没沒为為过過来來么麼吗嗎让讓给給见見现現开開关關问問间間门門东東车車长長书書话話语語读讀写寫学學习習" +
  "认認识識记記讲講请請谢謝谁誰该該样樣种種点點头頭买買卖賣钱錢机機电電脑腦网網线線经經国國实實动動题題难難应應当當爱愛欢歡乐樂听聽" +
  "觉覺视視边邊远遠进進运運万萬与與两兩从從体體医醫华華单單历歷号號变變员員图圖场場处處备備复復够夠妈媽宝寶岁歲师師带帶帮幫广廣" +
  "张張录錄忆憶态態总總恋戀惊驚惯慣战戰报報择擇换換据據数數断斷无無旧舊显顯术術杂雜权權条條极極标標树樹桥橋梦夢楼樓气氣汉漢满滿" +
  "灯燈热熱爷爺环環画畫疗療离離称稱稳穩笔筆简簡红紅级級纪紀纸紙练練组組细細终終结結绝絕统統继繼续續维維绿綠编編联聯职職脸臉节節" +
  "药藥获獲营營虽雖补補装裝观觀规規计計订訂讨討议議许許论論设設访訪证證评評词詞试試诗詩误誤课課调調谈談负負财財责責败敗货貨质質" +
  "购購费費资資赛賽赶趕转轉轮輪软軟轻輕较較输輸达達迟遲选選递遞邮郵银銀错錯镜鏡闭閉闻聞阳陽阴陰队隊际際险險页頁顺順须須顾顧" +
  "预預领領频頻颜顏风風飞飛饭飯馆館鱼魚鸟鳥鸡雞齐齊龙龍";
const SIMPLIFIED_ONLY = new Set([...SIMPLIFIED_TRADITIONAL].filter((_, index) => index % 2 === 0).concat("着"));
const TRADITIONAL_ONLY = new Set([...SIMPLIFIED_TRADITIONAL].filter((_, index) => index % 2 === 1).concat([..."裡裏後於隻麵髮"]));

/** 他的话是简体还是繁体；两边的字一样多（「我想你」）就看不出来。 */
function chineseScript(text: string): "zh-Hans" | "zh-Hant" | undefined {
  let simplified = 0;
  let traditional = 0;
  for (const char of text) {
    if (SIMPLIFIED_ONLY.has(char)) simplified += 1;
    else if (TRADITIONAL_ONLY.has(char)) traditional += 1;
  }
  if (simplified === traditional) return undefined;
  return simplified > traditional ? "zh-Hans" : "zh-Hant";
}

/**
 * 拉丁字母的几种语言各自才用的常见词。法语、葡语、意语和西语共用的（de、la、que、en、con、por、para、tu、mi……）不收，
 * 不然一句法语会被认成西语，Sofy 就用西语回一个法国人。
 */
const ENGLISH_WORDS = new Set(
  "the and is are was were am you your i i'm im it it's its to of in on for with that this what what's how why when where who can can't does did don't dont doesn't just have has had will would should could about my we they she his her please thanks thank hi hello hey yes yeah not be been but if or an at from get got want need today tomorrow yesterday know think really there here".split(" "),
);
const SPANISH_WORDS = new Set(
  "el los las y estoy está estás están tengo tienes tiene quiero quieres puedes puedo puede hola gracias muy también hoy mañana ayer pero yo hay soy eres voy eso esto hacer cuando donde ya necesito ayuda gusta bueno buena buenas buenos mucho mucha ahora entonces nunca siempre usted ella ellos nosotros qué cómo más sí".split(" "),
);
/** 六种以外、也用拉丁字母的语言（法、德、葡、意）各自才用的常见词。 */
const OTHER_LATIN_WORDS = new Set(
  "je suis est sont les des une pas ne vous nous avec pour mais oui très c'est j'ai ça du au aux cette ce qui dans sur bonjour merci et il elle ich und nicht das ist die der ein eine mit auf für nein danke bitte wir auch wie não você eu obrigado obrigada muito isso com uma um os ao da dos das che non sono per ciao grazie molto anche questo della nel".split(" "),
);
/** 西语才有的字母和标点（é 法语也有，不算）。 */
const SPANISH_MARK = /[ñ¿¡áíóú]/giu;
/** 西语没有、法德葡意有的字母。 */
const OTHER_LATIN_MARK = /[àèìòùâêîôûçãõäöëïÿœæßåø]/giu;

function latinLang(text: string): Spoken | undefined {
  const words = text.toLowerCase().match(/[\p{Script=Latin}][\p{Script=Latin}'’]*/gu) ?? [];
  let english = 0;
  let spanish = (text.match(SPANISH_MARK)?.length ?? 0) * 2;
  let other = (text.match(OTHER_LATIN_MARK)?.length ?? 0) * 2;
  for (const raw of words) {
    const word = raw.replace(/’/g, "'");
    if (ENGLISH_WORDS.has(word)) english += 1;
    if (SPANISH_WORDS.has(word)) spanish += 1;
    if (OTHER_LATIN_WORDS.has(word)) other += 1;
  }
  const best = Math.max(english, spanish, other);
  if (best === 0) return undefined;
  if (other === best) return english === best || spanish === best ? undefined : "other";
  if (english === spanish) return undefined;
  return english > spanish ? "en" : "es";
}

/**
 * 一句话是用哪种语言说的。中文分不出简繁时是 "zh"；看不出来（「ok」「👍」「Tokyo」）是 undefined，
 * 这种话不该把对话切到别的语言，交给 spokenLang 往前看。
 */
export function detectLang(text: string): Spoken | "zh" | undefined {
  const own = text.replace(QUOTED, " ");
  const han = own.match(/\p{Script=Han}/gu)?.length ?? 0;
  const kana = own.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0;
  const hangul = own.match(/\p{Script=Hangul}/gu)?.length ?? 0;
  const chinese = () => chineseScript(own) ?? "zh";
  if (CHINESE_NOT_JAPANESE.test(own) && han > hangul) return chinese();
  if (hangul > 0 && hangul >= han + kana) return "ko";
  if (kana > 0 && kana >= (kana + han) * 0.3) return "ja";
  if (han > 0) return chinese();
  if (hangul > 0) return "ko";
  const latin = own.match(/\p{Script=Latin}/gu)?.length ?? 0;
  const letters = own.match(/\p{L}/gu)?.length ?? 0;
  if (letters - latin > latin) return "other";
  return latin > 0 ? latinLang(own) : undefined;
}

/** 用拉丁字母写的、只有一个词的话（「hello」「hola」「thanks!」）：看得出语言，但不够说明他换了语言。 */
function oneWord(text: string): boolean {
  const own = text.replace(QUOTED, " ");
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(own)) return false;
  return (own.match(/[\p{Script=Latin}][\p{Script=Latin}'’]*/gu) ?? []).length <= 1;
}

/** 日文界面的人只写汉字的短句（「了解」「明日」「会議中」）多半是日文，带了中文才用的字（这、吗、你……）才算中文。 */
function readAs(text: string, uiLang: Lang): Spoken | "zh" | undefined {
  const found = detectLang(text);
  const chinese = found === "zh" || found === "zh-Hans" || found === "zh-Hant";
  return chinese && uiLang === "ja" && !CHINESE_NOT_JAPANESE.test(text.replace(QUOTED, " ")) ? "ja" : found;
}

/**
 * Sofy 这会儿该用哪种语言说话。said 是他最近说的几句，旧的在前：从最新一句往前找，第一句看得出语言的为准；
 * 中文分不出简繁时再往前找分得出的，都分不出就看界面是不是繁体。一句都看不出来（新用户还没开口）就用界面语言。
 */
export function spokenLang(said: readonly string[], uiLang: Lang): Spoken {
  let found: Spoken | "zh" | undefined;
  let index = said.length - 1;
  for (; index >= 0 && found === undefined; index--) found = readAs(said[index] ?? "", uiLang);
  if (found === undefined) return uiLang;
  // 只有一个词的招呼（「hello」「thanks」）切不动语言：前面说过整句别的语言，就还按那种
  // 再说一句整句的才算换了。
  if (oneWord(said[index + 1] ?? "")) {
    for (let earlier = index; earlier >= 0; earlier--) {
      const before = readAs(said[earlier] ?? "", uiLang);
      if (before === undefined || before === found) continue;
      if (!oneWord(said[earlier] ?? "")) return spokenLang(said.slice(0, earlier + 1), uiLang);
    }
  }
  if (found !== "zh") return found;
  for (; index >= 0; index--) {
    const earlier = readAs(said[index] ?? "", uiLang);
    if (earlier === "zh-Hans" || earlier === "zh-Hant") return earlier;
  }
  return uiLang === "zh-Hant" ? "zh-Hant" : "zh-Hans";
}

/** 固定文案（系统小字、推送、卡片上的字）用哪种语言：他说六种以外的语言时用界面语言。 */
export function textLang(spoken: Spoken, uiLang: Lang): Lang {
  return spoken === "other" ? uiLang : spoken;
}

/** 写进提示词的语言名：「用英语写」「用繁体中文（台湾用词）写」；六种以外的语言写成「用他说话用的那种语言写」。 */
export function promptLangName(spoken: Spoken): string {
  if (spoken === "other") return "他说话用的那种语言";
  return spoken === "zh-Hant" ? "繁体中文（台湾用词）" : LANG_NAMES[spoken];
}

/**
 * 每轮提醒模型用哪种语言说话的那一句。提示词和工具结果都是简体中文，别的语言聊几轮会被带成中文，
 * 所以除了简体中文，每轮都说一句。他让换一种语言（陪他练日语）就照他说的换。
 * 工具里写给他看的字（提醒、技能、卡片、在追的事）也一样：工具说明里的例子是中文，不提一句会照着例子写成中文。
 */
export function replyLanguageNote(spoken: Spoken): string {
  if (spoken === "zh-Hans") return "";
  const heard = spoken === "other" ? "他说话用的不是中文" : `他说话用的是${LANG_NAMES[spoken]}`;
  const name = promptLangName(spoken);
  return `${heard}，你用${name}回他，工具里写给他看的字（提醒、技能、卡片、在追的事）也用${name}（系统说明和工具结果是简体中文，别被带过去）；他让你换一种语言就照他说的换。`;
}
