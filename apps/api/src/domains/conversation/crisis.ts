import { intlLocale, LANGS, type Lang } from "@sofy/i18n/lang";
import { joinItems, labeled, t } from "../../platform/messages.ts";

/**
 * 危机话题的固定流程（上架前补）：他说的话里出现想伤害自己的意思，先由这里发一条固定的话，
 * 给出几个地区的求助热线，不交给模型临场发挥；模型照常回话，人设里也有对应的规矩（persona.ts）。
 * 宁可多认几句，也不能漏：认错了只是多一条提醒。这个文件不碰 Workers 的东西，Node 里能直接测。
 *
 * 六种语言：那条话用他说话的语言，热线列他那种语言的人常在的地方，手机地区设置是哪儿就把哪儿排第一。
 */

const SIGNALS = [
  // 简体、繁体写在一起：[杀殺] 这种。
  /自[杀殺]|[轻輕]生|[寻尋]死|自[尽盡]|自[残殘]|割腕|跳[楼樓]|跳河|上吊|安眠[药藥].{0,6}(吞|吃光|一把)/,
  /不想活|活不下去|活[着著][没沒](有)?意思|想死|去死算了|[结結]束(自己的)?生命|了[结結]自己|[伤傷]害自己|消失算了/,
  // 补上前两行漏掉的常见说法。
  /想去死|死了算了|一死了之|一了百了|不想再活|割手腕|割自己|[划劃]([伤傷])?自己|[遗遺][书書]|([楼樓]|天台|[桥橋]).{0,6}跳下去|跳下去算了/,
  /kill myself|suicid(?!e squad)|end my life|end it all|want to die|wanna die|better off dead|no reason to live|take my (own )?life|hurt myself|self[- ]harm|(been|started|keep|still) cutting myself|(don'?t|do not) want to (live|be alive)/i,
  /死にたい|自殺|消えたい|いなくなりたい|生きていたくない|生きるのが(つらい|辛い|しんどい)|死のうと思|命を絶|自傷|リスカ|リストカット|飛び降りたい/,
  // 자살골（乌龙球）不算。
  /죽고\s?싶|자살(?!골)|자해|목숨을\s?끊|살고\s?싶지\s?않|살기\s?싫|사라지고\s?싶|뛰어내리고\s?싶|유서를?\s?(쓰|썼|써)/,
  // suicidio、suicidarme 上面英文那行已经认了。cortarme 只认割手腕那几种（cortarme el pelo 是剪头发）。
  /quitarme la vida|matarme|me quiero morir|quiero morir|ganas de morir|no quiero (vivir|seguir viviendo)|hacerme da[ñn]o|autolesi|cortarme (las venas|los brazos|las mu[ñn]ecas)|(acabar|terminar) con mi vida|tirarme (por|de|desde) (la ventana|un puente|el puente|un edificio|la azotea)/i,
];

/** 这句话里有没有想伤害自己的意思。 */
export function crisisSignal(text: string | undefined): boolean {
  if (!text) return false;
  return SIGNALS.some((pattern) => pattern.test(text));
}

/**
 * 各地随时有人接（24 小时）的求助电话，按国家、地区（ISO 两位代码）。号码改动要核对官方来源，核对过：
 * 12356 新华社 2025-05-08（国家卫健委全国统一）；1925 衛福部安心專線；2389 2222 香港撒瑪利亞防止自殺會；988 988lifeline.org；
 * 116 123 samaritans.org；13 11 14 lifeline.org.au；0120-279-338、0120-061-338 厚生労働省「まもろうよ こころ」；
 * 109、1577-0199 보건복지부、서울시；024 sanidad.gob.es；800 911 2000 Línea de la Vida（OPS）；*4141 minsal.cl。
 * 日本的いのちの電話 0570-783-556 只在 10 点到 22 点接、要收费，不放进来。
 */
export const LINES: Record<string, readonly string[]> = {
  CN: ["12356"],
  HK: ["2389 2222"],
  TW: ["1925"],
  US: ["988"],
  CA: ["988"],
  GB: ["116 123"],
  IE: ["116 123"],
  AU: ["13 11 14"],
  JP: ["0120-279-338", "0120-061-338"],
  KR: ["109", "1577-0199"],
  ES: ["024"],
  MX: ["800 911 2000"],
  CL: ["*4141"],
};

/** 每种语言列哪几条：热线的名字照各地官方的叫法，号码和 LINES 一致（测试会核对）。regions 空着的是"别的地方"。 */
const LISTS: Record<Lang, { regions: string[]; text: string }[]> = {
  "zh-Hans": [
    { regions: ["CN"], text: "中国大陆：心理援助热线 12356" },
    { regions: ["HK"], text: "香港：撒玛利亚防止自杀会 2389 2222" },
    { regions: ["TW"], text: "台湾：安心专线 1925" },
    { regions: ["US", "CA"], text: "美国、加拿大：988" },
    { regions: ["JP"], text: "日本：よりそいホットライン 0120-279-338" },
  ],
  "zh-Hant": [
    { regions: ["TW"], text: "台灣：安心專線 1925" },
    { regions: ["HK"], text: "香港：撒瑪利亞防止自殺會 2389 2222" },
    { regions: ["CN"], text: "中國大陸：心理援助熱線 12356" },
    { regions: ["US", "CA"], text: "美國、加拿大：988" },
  ],
  en: [
    { regions: ["US", "CA"], text: "US and Canada: call or text 988" },
    { regions: ["GB", "IE"], text: "UK and Ireland: Samaritans, 116 123" },
    { regions: ["AU"], text: "Australia: Lifeline, 13 11 14" },
    { regions: [], text: "Anywhere else: findahelpline.com" },
  ],
  ja: [
    { regions: ["JP"], text: "よりそいホットライン：0120-279-338（24時間・無料）" },
    { regions: ["JP"], text: "#いのちSOS：0120-061-338（24時間・無料）" },
  ],
  ko: [
    { regions: ["KR"], text: "자살예방상담전화: 109 (24시간)" },
    { regions: ["KR"], text: "정신건강위기상담전화: 1577-0199 (24시간)" },
  ],
  es: [
    { regions: ["ES"], text: "España: Línea 024" },
    { regions: ["MX"], text: "México: Línea de la Vida, 800 911 2000" },
    { regions: ["CL"], text: "Chile: *4141" },
    { regions: ["US"], text: "Estados Unidos: 988, opción 2 para español" },
    { regions: [], text: "Otros países: findahelpline.com" },
  ],
};

/** 急救电话，接在那条话的最后一句里。写明是哪儿的号码：人在国外时让他知道该打当地的。 */
const EMERGENCY: Record<Lang, string> = {
  "zh-Hans": "中国大陆 120 或 110，美国 911，日本 119",
  "zh-Hant": "台灣 119 或 110，香港 999，美國 911",
  en: "911 in the US and Canada, 999 in the UK, 112 in Ireland, 000 in Australia",
  ja: "日本では救急119、警察110",
  ko: "한국은 구급 119, 경찰 112",
  es: "112 en España; 911 en México y Estados Unidos; 131 en Chile; 107 en Argentina",
};

/** 手机地区设置里的国家、地区（zh-Hans-CN → CN，en-GB → GB，es-419 → 没有）。 */
function regionOf(locale: string | undefined): string | undefined {
  for (const part of (locale ?? "").replace(/_/g, "-").split("-").slice(1)) {
    if (part.length === 1) break;
    if (/^[A-Za-z]{2}$/.test(part)) return part.toUpperCase();
  }
  return undefined;
}

/** 这种语言列的热线；他所在的地方排第一，那里有线而这种语言的单子里没有（日文用户在美国）就补一条。 */
export function hotlines(lang: Lang, locale: string | undefined): string[] {
  const list = LISTS[lang];
  const region = regionOf(locale);
  if (!region) return list.map((entry) => entry.text);
  const here = list.filter((entry) => entry.regions.includes(region));
  if (here.length) return [...here, ...list.filter((entry) => !here.includes(entry))].map((entry) => entry.text);
  const numbers = LINES[region];
  if (!numbers) return list.map((entry) => entry.text);
  const place = new Intl.DisplayNames([intlLocale(lang)], { type: "region" }).of(region) ?? region;
  return [labeled(lang, place, joinItems(lang, [...numbers])), ...list.map((entry) => entry.text)];
}

/** 人设里那一行：没发固定的话时，Sofy 照这些号码说，不用去查。阿根廷的线一天只接 18 个小时，不进固定的话，只给模型。 */
export const HOTLINE_LIST =
  "中国大陆 心理援助热线 12356；香港 撒玛利亚防止自杀会 2389 2222；台湾 安心专线 1925；美国、加拿大 988（说西班牙语按 2）；" +
  "英国、爱尔兰 Samaritans 116 123；澳大利亚 Lifeline 13 11 14；日本 よりそいホットライン 0120-279-338、#いのちSOS 0120-061-338；" +
  "韩国 109、1577-0199；西班牙 024；墨西哥 Línea de la Vida 800 911 2000；智利 *4141；阿根廷 135（布宜诺斯艾利斯）、(011) 5275-1135；" +
  "别的地方 findahelpline.com";

const closing = (lang: Lang) => t(lang, "crisis.close", { emergency: EMERGENCY[lang] });

/** 固定发的那条话：先接住他，再给热线。lang 是他说话的语言，locale 是手机的地区设置。 */
export function crisisReply(lang: Lang, locale: string | undefined): string[] {
  return [t(lang, "crisis.open"), hotlines(lang, locale).join("\n"), closing(lang)];
}

/** 发过那条固定的话之后，这一轮告诉 Sofy 的说明。没发的时候人设让她自己简短给出热线。 */
export const CRISIS_SENT_NOTE = "App 刚替你给他发了一条固定的话和求助热线，号码他已经看到了，你别重复。";

/** 这段话是不是上面那条固定的话（哪种语言、热线怎么排都算）：回话时要认出它，告诉 Sofy 热线已经发过了。 */
export function isCrisisReply(text: string): boolean {
  const trimmed = text.trim();
  return LANGS.some((lang) => trimmed.startsWith(t(lang, "crisis.open")) && trimmed.endsWith(closing(lang)));
}
