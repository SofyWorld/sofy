import { likeness, nameOf, nearness, samePart, simplified } from "./titles.ts";
import { type Asset, type Script, WORKS } from "./resolve-core.ts";
import { Lookup } from "./lookup.ts";
import { mediaPath, officialSites, siteIcon } from "./media.ts";

/** 维基：条目得对得上要的那一类，取它的主图（从 resolve.ts 拆出来）。 */

/**
 * 要找的是哪一类东西，维基的条目得对得上（Claude 这个 App 退到维基，配上了同名荷兰歌手的照片）。
 * 看条目怎么说自己（aboutOf）：is 是里面得有的说法，没写就不要求；clash 是和要的东西冲突的几类，
 * 条目说自己是这几类的不要（「荷兰歌手」是人，「1992年电子游戏」是游戏，「改编自电子游戏的电影」是片：只看中心词）。
 * suffix：名字被同名的别的东西占了时，维基给这一类条目加的后缀（活着 → 活着 (电影)）。
 */
interface Subject {
  /** 记进排查结果的说法。 */
  zh: string;
  is?: RegExp;
  /** 写着生卒年也算 is（人）。 */
  orBorn?: true;
  /** 写着年份段（1503–1519）不当它是人：作品、流派常这么写年代。 */
  dated?: true;
  clash: Sort[];
  suffix: Record<string, string>;
}

type Sort = "person" | "film" | "book" | "music" | "game" | "software" | "org";

/** 人的身份、职业。中文写简体（繁体的简介先化成简体再比），再是日文、韩文；英文的另放，要按整词比（king 不能比中 kingdom）。 */
const PERSON_CJK = [
  "歌手|演员|选手|运动员|球员|棋手|车手|作家|小说家|诗人|画家|艺术家|音乐人|音乐家|歌唱家|作曲家|作词人|制作人|导演|主持人|偶像|艺人|明星|模特|记者|政治家|政治人物|总统|首相|总理|皇帝|国王|女王|王后|企业家|创始人|创办人|科学家|学者|教授|工程师|设计师|建筑师|摄影师|厨师|主播|博主|网红|舞者|演奏家|声优|配音员|漫画家|哲学家|经济学家|数学家|物理学家|医生|律师|将军|教练|投资人|成员",
  "俳優|女優|選手|小説家|詩人|芸術家|音楽家|作詞家|記者|プロデューサー|監督|司会者|アイドル|タレント|大統領|天皇|実業家|創業者|科学者|技術者|デザイナー|建築家|写真家|料理人|声優|漫画家|哲学者|経済学者|数学者|物理学者|医師|弁護士|投資家|シンガーソングライター|ミュージシャン|プロゲーマー|ユーチューバー|配信者|メンバー|棋士|騎手",
  "가수|배우|선수|작가|소설가|시인|화가|예술가|음악가|작곡가|작사가|프로듀서|감독|진행자|아이돌|방송인|기자|정치인|대통령|총리|황제|국왕|여왕|기업인|창업자|과학자|학자|교수|디자이너|건축가|사진가|요리사|성우|만화가|철학자|경제학자|수학자|물리학자|의사|변호사|투자자|싱어송라이터|뮤지션|프로게이머|유튜버|스트리머|멤버",
].join("|");
const PERSON_EN =
  "singer|songwriter|actor|actress|player|footballer|athlete|cricketer|wrestler|boxer|swimmer|cyclist|golfer|writer|author|novelist|poet|painter|artist|musician|composer|rapper|producer|director|filmmaker|presenter|idol|journalist|politician|president|monarch|emperor|empress|king|queen|prince|princess|businessman|businesswoman|businessperson|entrepreneur|executive|founder|investor|scientist|scholar|professor|engineer|designer|architect|photographer|chef|youtuber|streamer|gamer|comedian|dancer|cartoonist|philosopher|economist|mathematician|physicist|chemist|biologist|physician|lawyer|coach|activist|influencer|personality|diplomat|explorer|astronaut|inventor|programmer|researcher|critic|historian|lyricist|guitarist|drummer|pianist|violinist|conductor|vocalist|member|minister|statesman|soldier|monk";

/** 每一类的中心词：条目说自己的那句话以它结尾，就是这一类。 */
const SORTS: Record<Sort, RegExp> = {
  person: new RegExp(`(?:${PERSON_CJK})$|\\b(?:${PERSON_EN})$`, "i"),
  film: /(?:电影|影片|电视剧|剧集|连续剧|动画|动画片|纪录片|节目|映画|ドラマ|アニメ|番組|ドキュメンタリー|영화|드라마|애니메이션|다큐멘터리|\b(?:film|movie|anime|sitcom|miniseries|documentary|(?:television|tv|web|anime|animated|drama|streaming) (?:series|show|programme|program)))$/i,
  book: /(?:小说|书|书籍|漫画|绘本|诗集|小説|書籍|絵本|詩集|소설|책|만화|시집|\b(?:novel|novella|book|memoir|manga|comics?|graphic novel|poem))$/i,
  music: /(?:专辑|单曲|歌曲|唱片|原声带|アルバム|シングル|楽曲|앨범|싱글|노래|\b(?:album|song|single|ep|soundtrack|mixtape))$/i,
  game: /(?:游戏|ゲーム|ゲームソフト|게임|\bgame)$/i,
  software: /(?:软件|应用|应用程序|网站|聊天机器人|浏览器|操作系统|アプリ|アプリケーション|ソフトウェア|ウェブサイト|チャットボット|ブラウザ|앱|애플리케이션|소프트웨어|웹사이트|메신저|챗봇|브라우저|\b(?:app|application|software|website|chatbot|browser|messenger|operating system))$/i,
  org: /(?:公司|集团|企业|机构|组织|实验室|研究所|会社|企業|団体|研究所|회사|기업|단체|연구소|\b(?:company|corporation|conglomerate|organi[sz]ation|startup|firm|laboratory|lab|institute|agency|nonprofit))$/i,
};

/** 一部片：电影、剧、动画、纪录片。改编的片和原作（小说、游戏）常常同名（「沙丘2」查到过 1992 年的游戏 Dune II）。 */
export const FILM: Subject = {
  zh: "一部片",
  is: /电影|電影|影片|(?<![唱照芯名卡图圖晶刀])片$|动画|動畫|电视剧|電視劇|剧集|劇集|连续剧|連續劇|影集|纪录片|紀錄片|映画|アニメ|ドラマ|ドキュメンタリー|\b(film|movie|anime|miniseries|documentary|sitcom)\b|\b(television|tv|web) (series|drama|programme|program|show)\b/i,
  clash: ["person", "game", "book", "music"],
  suffix: { zh: "电影", ja: "映画", en: "film" },
};

export const BOOK: Subject = {
  zh: "一本书",
  is: /小说|小說|小説|书|書|著作|文集|散文|诗集|詩集|漫画|漫畫|绘本|繪本|ノンフィクション|\b(novel|novella|book|memoir|non-?fiction|manga|comic|graphic novel|poetry|essays?)\b/i,
  clash: ["person", "film", "game", "music", "software"],
  suffix: { zh: "小说", ja: "小説", en: "novel" },
};

export const MUSIC: Subject = {
  zh: "一张专辑或一首歌",
  is: /专辑|專輯|歌曲|单曲|單曲|唱片|原声|原聲|アルバム|シングル|楽曲|\b(album|song|single|ep|soundtrack|mixtape|extended play)\b/i,
  clash: ["person", "film", "book", "game", "software"],
  suffix: { zh: "专辑", ja: "アルバム", en: "album" },
};

/** App：软件、网站、网上的服务；条目写的是做它的公司也算（Duolingo、Cursor 的条目就是公司），游戏也是 App。 */
export const APP: Subject = {
  zh: "一个 App",
  is: /软件|应用|程序|平台|网站|服务|聊天机器人|语言模型|人工智能|浏览器|即时通讯|社交|搜索引擎|操作系统|游戏|公司|企业|编辑器|钱包|支付|输入法|ソフト|アプリ|プログラム|プラットフォーム|サービス|サイト|チャットボット|言語モデル|人工知能|ブラウザ|メッセ|ソーシャル|SNS|検索エンジン|ゲーム|企業|会社|エディタ|소프트웨어|앱|애플리케이션|어플리케이션|프로그램|플랫폼|서비스|사이트|챗봇|언어 모델|인공지능|브라우저|메신저|소셜|검색 엔진|운영 체제|게임|기업|회사|\b(?:software|apps?|application|program|platform|service|website|site|online|chatbot|assistant|language model|ai|browser|messenger|messaging|social (?:network|media)|search engine|operating system|game|company|startup|editor|client|wallet|payments?|streaming|marketplace|portal)\b/i,
  clash: ["person", "film", "book", "music"],
  suffix: {},
};

/** 人：说了身份、职业，或者写着生卒年。 */
export const PERSON: Subject = {
  zh: "一个人",
  is: new RegExp(`${PERSON_CJK}|\\b(?:${PERSON_EN})\\b`, "i"),
  orBorn: true,
  clash: ["film", "book", "music", "game", "software"],
  suffix: {},
};

/** 地方、菜、动植物的说法太多，不要求说了什么，只要不是人、作品、软件；商品可以是游戏机、软件。 */
const THING: Sort[] = ["person", "film", "book", "music", "game", "software"];
export const PLACE: Subject = { zh: "一个地方", clash: THING, suffix: {} };
export const DISH: Subject = { zh: "一道菜", clash: THING, suffix: {} };
export const SPECIES: Subject = { zh: "一种动植物", clash: THING, suffix: {} };
/** 一款游戏：条目得说自己是游戏，同名的片、小说、改编不要。 */
export const GAME: Subject = { zh: "一款游戏", is: SORTS.game, clash: ["person", "film", "book", "music"], suffix: {} };

/** 一个队伍或机构：战队、球队、公司、品牌、航空公司、银行、学校、政府部门。不能是人、作品。 */
export const ORG: Subject = {
  zh: "一个队伍或机构",
  // 同名的报纸、节目、地方很多（「Top Esports」搜到了英国的 Times Educational Supplement），条目得说自己是个组织。
  is: /公司|集团|企业|俱乐部|战队|队|银行|航空|大学|学院|学校|品牌|机构|组织|协会|联盟|联合会|部门|政府|电竞|会社|企業|クラブ|チーム|銀行|航空|大学|学校|ブランド|団体|協会|회사|기업|클럽|팀|은행|항공|대학|학교|브랜드|단체|협회|\b(?:team|club|company|corporation|conglomerate|business|enterprise|organi[sz]ation|brand|airline|carrier|bank|university|college|school|agency|ministry|department|esports|franchise|league|federation|association|manufacturer|retailer|startup|holding|firm|operator|studio|developer|publisher of video games)\b/i,
  clash: ["person", "film", "book", "music"],
  suffix: {},
};
/**
 * 一件东西：条目不能是做它的公司。
 * 说自己是公司、机构的条目，主图多半是总部大楼、标志，不是这件东西的样子。
 */
export const PRODUCT: Subject = { zh: "一件东西", clash: ["person", "film", "book", "music", "org"], suffix: {} };

/**
 * 一件作品：画、海报、雕塑、插画、照片、地图、字体、标志、一件设计。条目得说自己是这些（「画家」是人，中心词那一关会挡掉）。
 * 和风格一起，让 Sofy 在卡上给他看东西长什么样。
 */
export const ART: Subject = {
  zh: "一件作品",
  is: /画|海报|招贴|作品|雕塑|雕像|插图|插画|照片|摄影|地图|线路图|路线图|字体|字型|标志|徽标|商标|图标|设计|装置|挂毯|绘画|絵|ポスター|彫刻|彫像|イラスト|写真|地図|路線図|書体|フォント|ロゴ|デザイン|그림|회화|포스터|작품|조각|일러스트|사진|지도|노선도|글꼴|서체|로고|디자인|\b(?:painting|poster|artwork|work of art|sculpture|statue|mural|fresco|print|woodcut|engraving|etching|drawing|illustration|photograph|photo|map|diagram|typeface|font|logo|emblem|design|installation|tapestry|triptych|collage)\b/i,
  dated: true,
  clash: THING,
  suffix: { ja: "絵画", en: "painting" },
};

/** 一种风格、流派、做法：条目的主图多半是那一派的代表作或一个典型的样子（国际主义设计风格配的是 1959 年巴塞尔的一张海报）。 */
export const STYLE: Subject = {
  zh: "一种风格或流派",
  is: /风格|流派|运动|主义|画派|学派|学校|技法|画法|方法|美学|设计|样式|艺术|建筑|摄影|字体|様式|スタイル|運動|主義|派|技法|美学|デザイン|芸術|建築|양식|스타일|운동|주의|사조|화파|기법|미학|디자인|예술|건축|\b(?:style|styles|movement|school|genre|technique|method|aesthetics?|art|design|typography|architecture|photography|illustration|group|collective|language|system|approach|tradition|period)\b/i,
  dated: true,
  clash: THING,
  suffix: {},
};

/** 生卒年：(born 1996)、(1840–1926)、1996年5月7日—、1993년 5월 16일~。只有人这么写。 */
const BORN = /\b(?:born|died)\b|\(\s*(?:c\.\s*)?\d{3,4}\s*[–-]\s*(?:c\.\s*)?\d{0,4}\s*\)|\d{3,4}年.{0,12}?\d{1,2}月\d{1,2}日\s*[—–\-－~〜]|\d{3,4}년\s*\d{1,2}월\s*\d{1,2}일\s*[~\-–]/i;

function bornIn(page: WikiPage): boolean {
  return BORN.test(`${page.description ?? ""}\n${page.extract ?? ""}`);
}

/** 括号里的原名、读音、生卒年。 */
const ASIDE = /（[^）]*）|\([^)]*\)/g;

/**
 * 条目怎么说自己：简介，没有简介用第一段的第一句，括号里的说明去掉；中文的化成简体。
 * 英文只留中心那一段：第一句从 is a 后面算起，到 by、in 这些词为止（album by X 是 album，city in Japan 是 city）。
 */
function aboutOf(page: WikiPage, lang: string): string {
  const description = page.description?.trim();
  let about = (description || (page.extract ?? "").replace(ASIDE, "").split(/[。！？]|\.\s/)[0] || "").replace(ASIDE, " ");
  if (lang === "zh") about = simplified(about);
  if (lang === "en") {
    if (!description) about = /\b(?:is|was|are|were)\s+(?:an?\s+|the\s+)?(.+)$/i.exec(about)?.[1] ?? about;
    about = about.toLowerCase().replace(/\s(?:by|from|in|on|at|for|about|with|directed|written|developed|produced|created|published|released|founded|starring|featuring|based|located|operated|owned|that|which|who|whose|where)(?=\s|$)[\s\S]*$/, "");
  }
  return about.replace(/[\s,.;:，。、；：]+$/, "").trim();
}

/** 维基条目：主图和它的文件名、简介、第一段的第一句、是不是消歧义页、维基数据里的编号。 */
export type WikiPage = {
  title: string;
  index?: number;
  missing?: boolean;
  invalid?: boolean;
  description?: string;
  extract?: string;
  pageprops?: { disambiguation?: string; wikibase_item?: string };
  thumbnail?: { source: string; width: number; height: number };
  pageimage?: string;
};
type WikiAnswer = { query?: { pages?: WikiPage[]; normalized?: { from: string; to: string }[]; converted?: { from: string; to: string }[]; redirects?: { from: string; to: string }[] } };

/**
 * 维基的 Action API 一次取齐要的几样。主图要 960px 的：维基 2026 年 1 月起只给几种固定宽度的缩略图，之前要的 800px 取不到，地方和人因此都没图。
 * 海报、专辑封面这类非自由的图也要（pilicense=any）。重定向跟过去，中文维基的简繁标题也转过去。
 */
const WIKI_QUERY = [
  "action=query",
  "format=json",
  "formatversion=2",
  "redirects=1",
  "converttitles=1",
  "prop=pageimages%7Cdescription%7Cpageprops%7Cextracts",
  "piprop=thumbnail%7Cname",
  "pithumbsize=960",
  "pilicense=any",
  "ppprop=disambiguation%7Cwikibase_item",
  "exintro=1",
  "explaintext=1",
  "exsentences=1",
  "exlimit=20",
].join("&");

/** 日文名先查日文维基，中文名先查中文维基，韩文名先查韩文，最后都查英文。 */
const WIKI_LANGS: Record<Script, string[]> = { kana: ["ja", "zh", "en"], han: ["zh", "ja", "en"], hangul: ["ko", "en"], latin: ["en"] };

/** 条目找到以后怎么取图：默认用条目的主图，App 用官网的图标（appIcon）。 */
type Picker = (look: Lookup, source: string, page: WikiPage) => Promise<Asset | undefined>;

/** 维基百科：按语言依次，先按名字直接找条目，找不到或不对再搜。找到对的条目就停，换一种语言还是同一样东西。 */
export async function wikipedia(look: Lookup, kind: Asset["kind"], subject: Subject, pick?: Picker): Promise<Asset | undefined> {
  const loose = !WORKS.has(look.find.find);
  for (const lang of WIKI_LANGS[look.script]) {
    const source = `维基百科${lang}`;
    const page = (await wikiTitle(look, lang, source, loose, subject, !pick)) ?? (searchable(lang, look.script) ? await wikiSearch(look, lang, source, loose, subject, !pick) : undefined);
    if (page) return pick ? pick(look, source, page) : wikiAsset(look, source, page, kind);
    if (look.outOfTime) break;
  }
  return undefined;
}

/** 只在名字和维基是同一种文字时搜：英文维基里搜「京都」，搜出来的条目名是 Kyoto，对不上。 */
function searchable(lang: string, script: Script): boolean {
  if (script === "latin") return true;
  if (script === "hangul") return lang === "ko";
  return lang === "zh" || lang === "ja";
}

/**
 * 按名字直接找条目，重定向跟过去（中文维基里 Faker → 李相赫）。要的是某一类东西时，顺带找加了这一类后缀的条目（活着 → 活着 (电影)）。
 * 名字直接就是条目的，照名字比；从名字重定向过来的，维基认为说的就是它，只要第几部对得上。
 */
async function wikiTitle(look: Lookup, lang: string, source: string, loose: boolean, subject: Subject, needImage: boolean): Promise<WikiPage | undefined> {
  const suffix = subject.suffix[lang];
  // 真名和显示的名字都问（「神奈川冲浪里」日文维基里没有，「神奈川沖浪裏」有），加后缀的只跟着拿去找的那个名字。
  const name = look.wikiName;
  const names = new Map([[name, name], ...look.names.map((other): [string, string] => [other, other])]);
  if (suffix) names.set(`${name} (${suffix})`, name);
  const asked = [...names.keys()];
  const answer = await look.json<WikiAnswer>(source, `https://${lang}.wikipedia.org/w/api.php?${WIKI_QUERY}&titles=${encodeURIComponent(asked.join("|"))}`);
  if (!answer) return undefined;
  const renamed = new Map([...(answer.query?.normalized ?? []), ...(answer.query?.converted ?? [])].map((step) => [step.from, step.to]));
  const redirects = new Map((answer.query?.redirects ?? []).map((step) => [step.from, step.to]));
  const pages = new Map((answer.query?.pages ?? []).map((page) => [page.title, page]));
  const rejected: string[] = [];
  for (const title of asked) {
    let to = title;
    for (let step = 0; step < 3 && renamed.has(to); step += 1) to = renamed.get(to) ?? to;
    const redirected = redirects.has(to);
    const page = pages.get(redirects.get(to) ?? to);
    if (!page || page.missing || page.invalid) continue;
    const base = names.get(title) ?? name;
    const fits = redirected ? samePart(nameOf(base).part, nameOf(page.title).part) : (loose ? nearness : likeness)(base, page.title) > 0;
    const why = whyNot(page, lang, subject, needImage) ?? (fits ? undefined : "第几部对不上");
    if (!why) return page;
    rejected.push(`${page.title}（${why}）`);
  }
  look.note(source, rejected.length ? `条目不对：${rejected.join("、")}` : "没有这个条目", rejected.length ? "wrong_entry" : "no_entry");
  return undefined;
}

/** 名字直接找不到或被别的东西占了，就搜：搜出来的条目按名字比，挑最像的（沙丘2 → 沙丘：第二部）。 */
async function wikiSearch(look: Lookup, lang: string, source: string, loose: boolean, subject: Subject, needImage: boolean): Promise<WikiPage | undefined> {
  const answer = await look.json<WikiAnswer>(source, `https://${lang}.wikipedia.org/w/api.php?${WIKI_QUERY}&generator=search&gsrnamespace=0&gsrlimit=10&gsrsearch=${encodeURIComponent(look.wikiName)}`);
  if (!answer) return undefined;
  const pages = (answer.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const usable = pages.filter((page) => !whyNot(page, lang, subject, needImage));
  if (!usable.length) {
    look.note(source, pages.length ? `搜到的条目都不对：${pages.slice(0, 4).map((page) => `${page.title}（${whyNot(page, lang, subject, needImage)}）`).join("、")}` : "没搜到");
    return undefined;
  }
  return look.best(source, usable.map((item) => ({ item, titles: [item.title] })), { loose });
}

/** 条目为什么不能用：消歧义页、不是要的那一类、要用主图却没有图。能用就是 undefined。 */
function whyNot(page: WikiPage, lang: string, subject: Subject, needImage: boolean): string | undefined {
  if (page.pageprops?.disambiguation !== undefined) return "消歧义页";
  const about = aboutOf(page, lang);
  const born = !subject.dated && bornIn(page);
  const fits = !subject.is || subject.is.test(about) || (subject.orBorn === true && born);
  const clash = subject.clash.some((sort) => SORTS[sort].test(about) || (sort === "person" && born));
  if (!fits || clash) return `不是${subject.zh}：${about.slice(0, 30) || "没有简介"}`;
  if (needImage && !page.thumbnail) return "没有图";
  return undefined;
}

export function wikiAsset(look: Lookup, source: string, page: WikiPage, kind: Asset["kind"]): Asset | undefined {
  const image = page.thumbnail;
  if (!image) return undefined;
  // 缩略图要的是 960 宽，原图更小时给的就是原图：照片、作品短边不到 400、海报人像不到 300 的放到卡上是糊的，不要。标志、图标是矢量或者本来就小，不管。
  const floor = kind === "photo" || kind === "art" ? 400 : kind === "cover" || kind === "avatar" ? 300 : 0;
  if (Math.min(image.width, image.height) < floor) {
    look.note(source, `${page.title} 的主图太小：${image.width}×${image.height}`, "small_image");
    return undefined;
  }
  // 地址后面跟着的 ?utm_source=… 只是维基记来源用的，去掉，转发的路径短一些。
  const src = mediaPath(image.source.replace(/\?.*$/, ""));
  return look.found(source, page.title, { kind, src, ratio: Math.round((image.width / image.height) * 1000) / 1000, from: "维基百科" });
}

/**
 * App 在维基上找到条目以后取图标（苹果目录取不到时）：先用官网的图标，谷歌的网站图标服务按域名给最大的那张，
 * 多半就是网站给苹果设备准备的 App 图标；没有，再用条目主图里的标志（文件名写着 logo、icon，或者是矢量图）。
 * 主图常是截图、办公楼（Spotify 的是斯德哥尔摩的办公室），不是标志的不要。
 */
export async function appIcon(look: Lookup, source: string, page: WikiPage): Promise<Asset | undefined> {
  for (const host of await officialSites(look, page.pageprops?.wikibase_item)) {
    const icon = await siteIcon(look, host);
    if (icon) return icon;
  }
  if (page.thumbnail && /logo|icon|symbol|ロゴ|로고|标志|標誌|图标|圖標|\.svg$/i.test(page.pageimage ?? "")) return wikiAsset(look, source, page, "logo");
  look.note(source, `${page.title}：没有官网图标，主图也不是标志`);
  return undefined;
}

/**
 * 一张说明性的图：按描述（英文）在维基共享资源里搜文件，取排在前面、够大、对得上的那张。PDF、扫描件不要，太窄太扁的不要。
 * 共享资源的搜索会拿描述里的零星词去碰全文，「senior doing chair squat」搜出过一张教堂里的合影：
 * 图的文件名、说明、分类里要找得到描述里多数的词（imageMatches），找不到宁可不配，配错的图比没有图更糟。
 */
export async function commonsImage(look: Lookup): Promise<Asset | undefined> {
  const best = (await commonsCandidates(look))[0];
  if (best) return look.found("维基共享资源", best.title, { kind: "photo", src: mediaPath(best.url), ratio: best.ratio, from: "维基共享资源" });
  return undefined;
}

/** 维基共享资源里按描述搜到的、对得上的图，好的在前（模板的图格要几张候选一起比，见 template/slots.ts）。 */
export interface StockImage {
  title: string;
  /** 960 宽的缩略图（或别处的原图）地址。 */
  url: string;
  ratio: number;
  /** 原图的短边。 */
  short: number;
  /** 来源自己的分：社区评过的、原图大的高。 */
  score: number;
  from: string;
}

export async function commonsCandidates(look: Lookup): Promise<StockImage[]> {
  type Meta = Record<string, { value?: string } | undefined>;
  type Hit = { title: string; index?: number; imageinfo?: { thumburl?: string; thumbwidth?: number; thumbheight?: number; width: number; height: number; extmetadata?: Meta }[] };
  const source = "维基共享资源";
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${encodeURIComponent(`${look.q} filetype:bitmap|drawing`)}&prop=imageinfo&iiprop=url|size|extmetadata&iiextmetadatafilter=ImageDescription|ObjectName|Categories&iiurlwidth=960`;
  const data = await look.json<{ query?: { pages?: Hit[] } }>(source, url);
  const pages = [...(data?.query?.pages ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  // 对得上的几张里挑最好的（以前取排在最前的那张）：社区评过的优质图、精选图优先，再看原图多大，一样就按搜出来的先后。
  const out: StockImage[] = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info?.thumburl || !info.thumbwidth || !info.thumbheight || Math.min(info.width, info.height) < 720 || /\.(pdf|djvu|tiff?)$/i.test(page.title)) continue;
    const ratio = info.thumbwidth / info.thumbheight;
    if (ratio > 2.4 || ratio < 0.42) continue;
    const meta = info.extmetadata ?? {};
    const about = [page.title, meta.ImageDescription?.value, meta.ObjectName?.value, meta.Categories?.value].filter(Boolean).join(" ");
    if (!imageMatches(look.q, about)) continue;
    const score = commonsScore(meta.Categories?.value ?? "", Math.min(info.width, info.height)) - (page.index ?? 0) * 0.01;
    out.push({ title: page.title.replace(/^File:/, ""), url: info.thumburl, ratio: Math.round(ratio * 1000) / 1000, short: Math.min(info.width, info.height), score, from: "维基共享资源" });
  }
  if (!out.length) look.note(source, pages.length ? "搜到的对不上描述，或者太小、太窄" : "没搜到");
  return out.sort((a, b) => b.score - a.score);
}

/** 维基共享资源上一张图的分：精选图 3、优质图 2、有价值的图 1，再加上原图短边（到 2000 为止，最多 1 分）。 */
export function commonsScore(categories: string, shortSide: number): number {
  const reviewed = /Featured pictures/i.test(categories) ? 3 : /Quality images/i.test(categories) ? 2 : /Valued images/i.test(categories) ? 1 : 0;
  return reviewed + Math.min(shortSide, 2000) / 2000;
}

/** 描述里没意思的词，不拿来对。 */
const IMAGE_STOPWORDS = new Set(["the", "and", "with", "for", "from", "doing", "of", "in", "on", "at", "a", "an", "to", "how", "its", "it", "by", "is", "are", "photo", "image", "picture", "diagram", "illustration", "view", "close", "up"]);

/**
 * 图的文字（文件名、说明、分类）里找得到描述里多数的实词：两个词以内全要有，多了要有六成。词干对上就算（squats 对 squat）。
 * 按词头比，不按字串比：以前「agent memory layer」在一张毫不相干的照片的分类里碰上了 management、memorial、player，配进了详情。
 */
export function imageMatches(query: string, about: string): boolean {
  const text = ` ${about.replace(/<[^>]+>/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const words = [...new Set(query.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 3 && !IMAGE_STOPWORDS.has(word)))];
  if (!words.length) return false;
  const stem = (word: string) => word.replace(/(ing|es|s|ed)$/, "");
  const hits = words.filter((word) => text.includes(` ${stem(word)}`)).length;
  return words.length <= 2 ? hits === words.length : hits / words.length >= 0.6;
}
