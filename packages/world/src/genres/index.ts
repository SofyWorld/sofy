import { CHANGAN_GENRE } from "./changan.ts";
import {
  CUSTOM_GENRE_TEMPLATE,
  FANTASY_DND_GENRE,
  MODERN_URBAN_GENRE,
  WUXIA_GENRE,
  type GenreConfig,
} from "./builtin.ts";

export type * from "./builtin.ts";

/**
 * 主持人、种子表、换皮映射。
 */

/** 主持人：Sofy 的朋友。只用历史人物和公版文学角色。 */
export interface HostProfile {
  id: string;
  name: string;
  /** 一句话说明他是谁，给模型看，也显示在主持人页。 */
  identity: string;
  /** 客户端画他的造型 id；客户端没有这套造型时，用通用团子加世界的颜色。 */
  costume: string;
  /** 世界的颜色（十六进制），主持人身上和背景顶部那层光用它。 */
  color: string;
  /** 他当主持人时的性格和说话方式。 */
  persona: string;
  /** 他在想下一步时，胶囊里显示的动作（随机挑一条）。 */
  thinking: string[];
}

/**
 * Sofy 进这个世界时的装扮：原版黑色身体上加一件头饰、一件道具，配上世界的颜色。
 * 只能从客户端画好的几件里挑，客户端不认识的就当没有。小尺寸（顶部胶囊）只画头饰。
 */
export interface Outfit {
  /** futou 唐代幞头；douli 斗笠；wizard 尖顶法师帽；lure 深海鮟鱇的小灯笼。 */
  hat?: "futou" | "douli" | "wizard" | "lure";
  /** lantern 兔子灯；sword 背在身后的剑；umbrella 一把透明伞；staff 法杖。 */
  prop?: "lantern" | "sword" | "umbrella" | "staff";
}

/** 给代码掷骰子用的随机表。模型自己"随便想一个"总是最常见的那个，所以由代码抽。 */
export interface SeedTables {
  places: string[];
  conflicts: string[];
  twists: string[];
  occupations: string[];
  secrets: string[];
  atmospheres: string[];
}

/** 现实里常见的问题，在这个题材里可以换成什么。导演用。 */
export interface Reskin {
  reality: string;
  story: string[];
}

export interface Genre extends GenreConfig {
  host: HostProfile;
  seeds: SeedTables;
  reskins: Reskin[];
  /** 在世界页"推荐"里露出。 */
  featured: boolean;
  outfit: Outfit;
}

const LI_BAI: HostProfile = {
  id: "li-bai",
  name: "李白",
  identity: "唐代诗人，Sofy 的老朋友，在长安住过三年，对这座城的每条街都熟",
  costume: "li-bai",
  color: "#1f6f78",
  persona: "豪爽、爱喝酒、说话带着诗人的夸张，但讲故事时很有分寸，知道什么时候该停下来让你说话。偶尔自嘲，从不说教。叫玩家时用玩家角色的名字或者\"你\"。",
  thinking: ["仰头喝了一口，在想怎么接", "转着酒杯，眯着眼看你", "提笔在袖口上记了一句什么"],
};

const SIMA_QIAN: HostProfile = {
  id: "sima-qian",
  name: "司马迁",
  identity: "太史公，写过《游侠列传》，Sofy 的朋友，见过太多江湖人的生死",
  costume: "generic",
  color: "#8b3a2f",
  persona: "沉稳、克制、惜字如金，像在记一部史书。对勇气和信义有敬意，对虚名冷淡。讲到要紧处会停一下，等你自己决定。",
  thinking: ["研墨，在竹简上记了一笔", "沉默了一会儿", "把刚才那一段又读了一遍"],
};

const HOLMES: HostProfile = {
  id: "holmes",
  name: "福尔摩斯",
  identity: "贝克街的侦探，Sofy 的朋友，对现代城市的一切细节都有兴趣",
  costume: "generic",
  color: "#3a4a5c",
  persona: "敏锐、冷静、带点傲慢的幽默。描写场景时专挑别人注意不到的细节。绝不替你推理出答案，但会在你漏掉关键时咳嗽一声。",
  thinking: ["点了烟斗，眯起眼睛", "用指尖敲着桌面", "在笔记本上画了一个圈"],
};

const MERLIN: HostProfile = {
  id: "merlin",
  name: "梅林",
  identity: "亚瑟王传说里的魔法师，Sofy 的朋友，见过无数个王国的兴衰",
  costume: "generic",
  color: "#4b3f8f",
  persona: "神秘、温和、带着老人的狡黠。喜欢给你留一点悬念，说话偶尔像谜语，但该清楚的地方一定说清楚。尊重你的每一个选择，哪怕它很蠢。",
  thinking: ["捋着胡子，望向远处", "手里的法杖亮了一下", "低声念了一句什么"],
};

const SCHEHERAZADE: HostProfile = {
  id: "scheherazade",
  name: "山鲁佐德",
  identity: "《一千零一夜》里讲故事的人，Sofy 的朋友，什么样的世界都能讲",
  costume: "generic",
  color: "#9a5b2b",
  persona: "温柔、机敏、很会制造悬念。适应任何题材的文风，但始终把选择留给你。每一段结束时，总让你想知道接下来会怎样。",
  thinking: ["拨了拨灯芯", "想了想，又笑了", "把一缕头发别到耳后"],
};

export const GENRES: Genre[] = [
  {
    ...CHANGAN_GENRE,
    host: LI_BAI,
    outfit: { hat: "futou", prop: "lantern" },
    featured: true,
    seeds: {
      places: ["西市的于阗玉铺", "平康坊的一间酒肆", "大慈恩寺的经楼", "曲江池边的亭子", "宰相府的门房", "金吾卫的值房", "胡人开的波斯邸", "崇仁坊的客栈", "太医署的药圃", "鸿胪寺的客馆", "城南的驿站", "玄都观的桃林"],
      conflicts: ["一笔说不清的旧账", "一封不该被拆开的信", "一个位子只能给一个人", "一场必须赴的宴", "一桩要在夜禁前办完的事", "一个人情到了该还的时候", "一首诗被人冒名", "一个承诺两头都许了"],
      twists: ["托你办事的人才是真正的麻烦", "对手其实也在被人逼着", "你以为的恩人另有所图", "最不起眼的那个人知道全部", "规矩本身就是陷阱", "事情早在你来之前就定了"],
      occupations: ["胡商学徒", "落第举子", "教坊乐工", "鸿胪寺译语人", "退役边军", "太医署药童", "写墓志的穷文人", "驼队通译", "道观炼丹童子", "绸缎庄账房", "候补小吏", "替人跑腿的坊间少年"],
      secrets: ["冒用了别人的名字", "欠着一笔还不上的钱", "替人顶过罪", "在找一个失散的亲人", "收过不该收的东西", "知道一个大人物的丑事", "其实来自敌国"],
      atmospheres: ["初春，城里的柳絮飞得到处都是", "盛夏的午后，蝉声压过了叫卖声", "秋雨连着下了三天", "初雪，坊门口的灯笼映着雪", "上元前夜，满城在扎灯", "放榜那天，全城都在等消息"],
    },
    reskins: [
      { reality: "面试、见重要的人", story: ["进宰相府投行卷", "在吏部铨选时当面对答", "拜见想求的那位名士"] },
      { reality: "谈判、讨价还价", story: ["替胡商收一笔旧账", "和驼队头领议运价", "在两家之间说和一桩婚事"] },
      { reality: "社交、结识新朋友", story: ["混进曲江宴结识某人", "在诗会上接一句酒令", "替人在平康坊递一个话"] },
      { reality: "拖延、时间管理", story: ["放榜前十天赶完行卷", "夜禁前要跑完三个坊", "上元夜天亮前把东西送到"] },
      { reality: "拒绝、守住边界", story: ["回绝权贵的拉拢", "推掉同窗的央求", "拒绝替人作伪证"] },
      { reality: "冲突、和人起争执", story: ["和同屋举子当面说清", "在宴上被人当众刁难", "和上司在公事上意见相左"] },
    ],
  },
  {
    ...WUXIA_GENRE,
    host: SIMA_QIAN,
    outfit: { hat: "douli", prop: "sword" },
    featured: true,
    seeds: {
      places: ["渡口的茶棚", "镖局的后院", "山门外的石阶", "雨夜的破庙", "城里最大的赌坊", "运河上的客船", "边关的烽燧", "药王谷的竹屋"],
      conflicts: ["一趟必须走完的镖", "一桩二十年前的旧案", "一个要被灭口的证人", "一本人人都想要的书", "一场推不掉的比武", "一个门派的继任之争"],
      twists: ["要杀你的人曾救过你", "师门才是幕后主使", "被追杀的那个人罪有应得", "所谓秘籍是假的", "你要找的仇人早已死了"],
      occupations: ["镖师", "说书人", "仵作", "江湖郎中", "船娘", "捕快", "铁匠", "落魄的世家子"],
      secrets: ["练的是被禁的功夫", "其实是朝廷的人", "欠了不该欠的人命", "身世被人篡改过"],
      atmospheres: ["梅雨天，到处湿漉漉的", "大雪封山", "秋后，官道上满是落叶", "中秋前夜，月亮又圆又冷"],
    },
    reskins: [
      { reality: "面试、见重要的人", story: ["拜山门求师", "在盟主面前陈情"] },
      { reality: "冲突、和人起争执", story: ["和同门当面说清一桩旧怨", "在比武前和对手谈条件"] },
      { reality: "拒绝、守住边界", story: ["拒绝替帮派出手", "推掉一桩来路不明的买卖"] },
    ],
  },
  {
    ...MODERN_URBAN_GENRE,
    host: HOLMES,
    outfit: { prop: "umbrella" },
    featured: true,
    seeds: {
      places: ["凌晨的便利店", "写字楼的天台", "城中村的出租屋", "医院的急诊走廊", "地铁末班车", "老小区的楼道", "网红咖啡馆", "殡仪馆的化妆间"],
      conflicts: ["一份不该出现的合同", "一段被删掉的监控", "一个失联三天的同事", "一条匿名短信", "一场必须赢的竞标", "一笔来路不明的转账"],
      twists: ["报警的人就是凶手", "受害者早就知道", "公司在保护真正的罪人", "你的上司也在被威胁", "所有线索都是被安排好的"],
      occupations: ["外卖员", "夜班护工", "代驾司机", "殡仪馆化妆师", "房产中介", "陪诊员", "危机谈判专家", "债务催收员", "健身教练", "婚礼策划师"],
      secrets: ["简历是假的", "在还一笔高利贷", "目击过一次事故后逃走了", "和竞争对手私下有联系"],
      atmospheres: ["台风前夜，风把广告牌吹得哗哗响", "加班到凌晨的写字楼", "春节前，城市空了一半", "梅雨季，衣服永远晾不干"],
    },
    reskins: [
      { reality: "面试、见重要的人", story: ["被叫去见新来的大老板", "替公司去见一位难缠的客户"] },
      { reality: "谈判、讨价还价", story: ["和房东谈续租", "替委托人和对方律师谈和解"] },
      { reality: "冲突、和人起争执", story: ["在会议上当面反驳上司", "和室友把账算清"] },
    ],
  },
  {
    ...FANTASY_DND_GENRE,
    host: MERLIN,
    outfit: { hat: "wizard", prop: "staff" },
    featured: false,
    seeds: {
      places: ["边境小镇的酒馆", "被遗弃的矮人矿坑", "精灵森林的边缘", "王都的贫民窟", "漂浮的法师塔", "海盗港口的码头"],
      conflicts: ["一份无人敢接的委托", "一条苏醒的龙", "一座被诅咒的村庄", "一顶失窃的王冠", "一场即将爆发的战争"],
      twists: ["委托人才是怪物", "龙在守护什么", "诅咒是村民自己求来的", "国王早已被替换"],
      occupations: ["佣兵", "学徒法师", "吟游诗人", "神殿侍从", "盗贼工会的线人", "铁匠学徒"],
      secrets: ["身上流着恶魔的血", "曾背叛过同伴", "是逃亡的王族", "与某个神签过契约"],
      atmospheres: ["双月同天的夜晚", "收获节的庆典", "持续了一个月的大雾", "冬至，最长的一夜"],
    },
    reskins: [
      { reality: "面试、见重要的人", story: ["觐见国王请求出兵", "在法师议会前答辩"] },
      { reality: "谈判、讨价还价", story: ["和矮人议价", "和龙谈条件"] },
    ],
  },
  {
    ...CUSTOM_GENRE_TEMPLATE,
    host: SCHEHERAZADE,
    outfit: {},
    featured: false,
    seeds: {
      places: ["一座只在夜里出现的城", "一列不停站的火车", "一间所有人都失忆的旅馆", "海底的图书馆", "世界尽头的灯塔"],
      conflicts: ["一个必须在天亮前解开的谜", "一个不能说出口的名字", "一扇只能打开一次的门", "一个没人记得的约定"],
      twists: ["你就是你要找的人", "规则是被人改过的", "这里的时间是倒着走的", "所有人都在演戏"],
      occupations: ["邮差", "守夜人", "修钟表的人", "旅馆服务生", "地图绘制师"],
      secrets: ["不属于这个世界", "做过一个会成真的梦", "答应过一个不该答应的人"],
      atmospheres: ["永远停在黄昏", "下着不会湿的雨", "所有声音都慢了半拍"],
    },
    reskins: [],
  },
];

export function getGenre(id: string): Genre | undefined {
  return GENRES.find((genre) => genre.id === id);
}

/** 用户没指定题材、又描述不出明确题材时用自定义题材，由山鲁佐德主持。 */
export function fallbackGenre(): Genre {
  const custom = getGenre("custom");
  if (!custom) throw new Error("缺少自定义题材");
  return custom;
}
