import assert from "node:assert/strict";
import { test } from "node:test";
import { Converter } from "opencc-js/cn2t";
import { detectLang, intlLocale, langFromLocale, promptLangName, replyLanguageNote, SIMPLIFIED_TRADITIONAL, spokenLang, textLang } from "./lang.ts";

test("手机的语言设置对应到六种之一，别的语言一律英文", () => {
  const cases: [string | undefined, string][] = [
    ["zh-Hans-CN", "zh-Hans"],
    ["zh-CN", "zh-Hans"],
    ["zh_SG", "zh-Hans"],
    ["zh-Hant-TW", "zh-Hant"],
    ["zh-TW", "zh-Hant"],
    ["zh-HK", "zh-Hant"],
    ["zh-Hans-HK", "zh-Hans"],
    ["en-GB", "en"],
    ["ja-JP", "ja"],
    ["ko-KR", "ko"],
    ["es-419", "es"],
    ["es-ES", "es"],
    ["fr-FR", "en"],
    ["pt-BR", "en"],
    [undefined, "en"],
    ["", "en"],
  ];
  for (const [locale, lang] of cases) assert.equal(langFromLocale(locale), lang, String(locale));
});

test("日期格式：手机正好是这种语言就照手机的地区，否则用这种语言的默认地区", () => {
  assert.equal(intlLocale("en", "en-GB"), "en-GB");
  assert.equal(intlLocale("en", "fr-FR"), "en-US");
  assert.equal(intlLocale("ja", "en-US"), "ja-JP");
  assert.equal(intlLocale("zh-Hant", "zh-HK"), "zh-HK");
  assert.equal(intlLocale("es"), "es-419");
});

test("简繁对照每一对都和 OpenCC 逐字转的一样", () => {
  const toTraditional = Converter({ from: "cn", to: "tw" });
  const chars = [...SIMPLIFIED_TRADITIONAL];
  assert.equal(chars.length % 2, 0);
  for (let index = 0; index < chars.length; index += 2) assert.equal(toTraditional(chars[index]!), chars[index + 1], chars[index]);
  assert.equal(new Set(chars).size, chars.length, "有重复的字");
});

test("认得出六种语言", () => {
  const cases: [string, string | undefined][] = [
    ["今天有点累，想早点睡", "zh-Hans"],
    ["今天有點累，想早點睡", "zh-Hant"],
    ["我想你", "zh"],
    ["哈哈", "zh"],
    ["今日はちょっと疲れたので早めに寝ます", "ja"],
    ["오늘 좀 피곤해서 일찍 잘게", "ko"],
    ["ㅋㅋㅋ", "ko"],
    ["I'm a bit tired today", "en"],
    ["what should I eat tonight", "en"],
    ["hoy estoy un poco cansada", "es"],
    ["¿Qué hago mañana?", "es"],
    ["hola", "es"],
    ["Je suis un peu fatigué aujourd'hui", "other"],
    ["Je pense que tu as raison", "other"],
    ["Ich bin heute müde", "other"],
    ["Obrigado, você é muito gentil", "other"],
    ["Я сегодня устал", "other"],
    ["ok", undefined],
    ["lol ok", undefined],
    ["Tokyo", undefined],
    ["👍", undefined],
    ["12:30", undefined],
  ];
  for (const [text, lang] of cases) assert.equal(detectLang(text), lang, text);
});

test("中文用户问日语、韩语、英语的说法，还是中文", () => {
  assert.equal(detectLang("〜わけにはいかない 和 〜ざるを得ない 有什么区别"), "zh-Hans");
  assert.equal(detectLang("「いただきます」是什么意思"), "zh-Hans");
  assert.equal(detectLang("사랑해 是什么意思"), "zh-Hans");
  assert.equal(detectLang("procrastination 怎么读"), "zh-Hans");
  assert.equal(detectLang("我在看 the office"), "zh");
});

test("日语、韩语里夹着汉字或英文，还是日语、韩语", () => {
  assert.equal(detectLang("明日の会議は何時から？"), "ja");
  assert.equal(detectLang("この word の意味を教えて"), "ja");
  assert.equal(detectLang("仕事に没頭している"), "ja");
  assert.equal(detectLang("내일 meeting 몇 시야?"), "ko");
  assert.equal(detectLang("你好 는 무슨 뜻이에요?"), "ko");
});

test("Sofy 用哪种语言说话：从最新一句往前找看得出来的", () => {
  assert.equal(spokenLang(["今天好累", "ok"], "en"), "zh-Hans");
  assert.equal(spokenLang(["今日は疲れた", "👍"], "zh-Hans"), "ja");
  assert.equal(spokenLang(["今天好累", "what should I eat tonight"], "zh-Hans"), "en");
  assert.equal(spokenLang(["ok"], "ja"), "ja");
  assert.equal(spokenLang([], "ko"), "ko");
  // 分不出简繁：往前找分得出的，日语里的「後」不算；都分不出就看界面。
  assert.equal(spokenLang(["我們晚點再說", "哈哈"], "en"), "zh-Hant");
  assert.equal(spokenLang(["後で話そう", "哈哈"], "en"), "zh-Hans");
  assert.equal(spokenLang(["哈哈"], "zh-Hant"), "zh-Hant");
  assert.equal(spokenLang(["Je suis fatigué"], "en"), "other");
  // 日文界面只写汉字的短句算日文，带了中文才用的字才算中文。
  assert.equal(spokenLang(["了解"], "ja"), "ja");
  assert.equal(spokenLang(["会議中"], "ja"), "ja");
  assert.equal(spokenLang(["这个怎么说"], "ja"), "zh-Hans");
  assert.equal(spokenLang(["了解"], "zh-Hans"), "zh-Hans");
  // 只有一个词的招呼切不动：前面说过整句中文就还是中文；没别的可看、或者接着说了整句英文才是英文。
  assert.equal(spokenLang(["王维写的最有名的诗是什么", "可以", "hello"], "en"), "zh-Hans");
  assert.equal(spokenLang(["今天好累", "thanks!", "hello"], "en"), "zh-Hans");
  assert.equal(spokenLang(["hello"], "zh-Hans"), "en");
  assert.equal(spokenLang(["今天好累", "hello", "what should I eat tonight"], "zh-Hans"), "en");
  assert.equal(spokenLang(["hola", "hello"], "zh-Hans"), "en");
});

test("固定文案的语言：六种以外的用界面语言", () => {
  assert.equal(textLang("other", "en"), "en");
  assert.equal(textLang("ja", "en"), "ja");
});

test("回话语言的提醒：简体中文不用说，其余每轮都说", () => {
  assert.equal(replyLanguageNote("zh-Hans"), "");
  assert.match(replyLanguageNote("ja"), /你用日语回他，工具里写给他看的字（提醒、技能、卡片、在追的事）也用日语/);
  assert.match(replyLanguageNote("zh-Hant"), /繁体中文（台湾用词）/);
  assert.match(replyLanguageNote("other"), /你用他说话用的那种语言回他/);
  assert.equal(promptLangName("es"), "西班牙语");
});
