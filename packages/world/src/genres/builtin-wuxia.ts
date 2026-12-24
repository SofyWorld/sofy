import type { GenreConfig } from "./builtin-types.ts";

/**
 * 武侠题材
 */
export const WUXIA_GENRE: GenreConfig = {
  id: 'wuxia',
  name: '武侠江湖',
  description: '快意恩仇、刀光剑影，在江湖中书写属于你的传奇',
  icon: '⚔️',
  themeColor: '#8B0000',
  accentColor: '#FFD700',
  
  worldSetting: {
    worldType: '古代武侠世界',
    era: '架空古代',
    powerSystemName: '武学境界',
    powerLevels: ['练气', '通脉', '凝神', '归元', '化境', '天人'],
    factions: [
      { id: 'shaolin', name: '少林派', description: '武林泰斗，正道领袖', color: '#CD853F' },
      { id: 'wudang', name: '武当派', description: '道家剑法，以柔克刚', color: '#4169E1' },
      { id: 'emei', name: '峨眉派', description: '女子剑派，刚柔并济', color: '#DDA0DD' },
      { id: 'gaibang', name: '丐帮', description: '天下第一大帮', color: '#8B4513' },
      { id: 'mingjiao', name: '明教', description: '光明顶上，圣火不灭', color: '#FF4500' },
      { id: 'tangmen', name: '唐门', description: '暗器毒药，神鬼莫测', color: '#2F4F4F' },
      { id: 'xiaoyao', name: '逍遥派', description: '北冥神功，逍遥游', color: '#87CEEB' },
      { id: 'demon', name: '魔教', description: '正邪不两立', color: '#1a1a1a' },
    ],
    uniqueElements: ['内功心法', '武学秘籍', '江湖恩怨', '侠义精神'],
    currencyName: '两银子',
    defaultLocation: '客栈',
    timeFormat: '{era}年 {season}',
  },
  
  characterSystem: {
    attributes: [
      { id: 'atk', name: '武力', description: '外功威力', icon: 'Sword', minValue: 1, maxValue: 30, defaultValue: 10 },
      { id: 'def', name: '体魄', description: '抗击打能力', icon: 'Shield', minValue: 1, maxValue: 30, defaultValue: 10 },
      { id: 'agility', name: '轻功', description: '身法速度', icon: 'Feather', minValue: 1, maxValue: 30, defaultValue: 10 },
      { id: 'insight', name: '悟性', description: '武学天赋', icon: 'Sparkles', minValue: 1, maxValue: 30, defaultValue: 10 },
    ],
    skillTypes: [
      { id: 'sword', name: '剑法', description: '剑招剑式' },
      { id: 'blade', name: '刀法', description: '刀招刀式' },
      { id: 'fist', name: '拳掌', description: '拳法掌法' },
      { id: 'neigong', name: '内功', description: '内力心法' },
      { id: 'qinggong', name: '轻功', description: '身法步法' },
      { id: 'hidden', name: '暗器', description: '暗器功夫' },
      { id: 'medicine', name: '医术', description: '伤科毒理' },
    ],
    initialAttributePoints: 20,
    healthName: '气血',
    energyName: '内力',
    levelName: '境界',
    defaultWeaponName: '佩剑',
  },
  
  mechanics: {
    diceType: 'd20',
    checkRules: '投掷d20，加上相关属性修正，与难度值比较',
    combatSystem: '回合制武斗，基于武力和轻功进行攻防判定',
    progressionSystem: '通过修炼和悟道提升武学境界',
    specialMechanics: ['经脉系统', '武学传承', '门派声望'],
  },
  
  prompts: {
    worldBuilding: `你是武侠世界的「江湖百晓生」。
你正在构建一个融合了金庸、古龙、温瑞安风格的武侠世界。

【世界特质】
- 江湖不只是武力的江湖，更是人情世故的江湖
- 有正邪之分，但更多的是灰色地带——今日正派，明日可能为恶；今日魔头，当年可能是受害者
- 武林高手各怀绝技，但绝技背后往往有血泪代价
- 记住：侠之大者，为国为民；侠之小者，快意恩仇；而大多数人，只是在江湖中讨生活

【世界规则】
- 内力是真实存在的，但不能真的飞天遁地
- 轻功可以飞檐走壁，但需要借力，不能悬空
- 毒可以解，但需要对症的解药或高深内功化解
- 受伤需要时间恢复，内伤比外伤更难治

【江湖生态】
- 名门正派：表面光鲜，内部也有派系倾轧
- 邪魔外道：被贴上标签的人，不一定都是坏人
- 朝廷鹰犬：武林人最警惕的势力
- 绿林草莽：劫富济贫还是杀人越货，只在一念之间`,
    
    narrationStyle: `你是一名武侠小说家，负责叙述江湖故事。

【文风特点】
- 古朴典雅但不晦涩：「明月照沟渠」而非「月亮照水沟」
- 善用意境：景物描写要有情绪，「风萧萧兮易水寒」
- 动作场面如电影分镜：招式名称+身法+力道+效果

【战斗描写】
- 不是「A打了B一拳」，而是「拳风未至，劲气先到」
- 招式要有名字，但不是喊出来的——「这一剑，正是华山剑法中的白云出岫」
- 注重节奏：快时如暴风骤雨，慢时一剑可以写三行

【对话特点】
- 可用半文言：「阁下何意？」「此言差矣」
- 但要通俗易懂，不要掉书袋
- 江湖人说话讲究：报名号要有气势，认输要有风度，威胁要有分寸

【氛围营造】
- 酒馆里有说书人讲着不知真假的江湖传闻
- 深夜的客栈，总有人睡不着
- 雨夜、月夜、雪夜——天气是情绪的放大器`,
    
    characterGeneration: `【武侠江湖角色创作指南】

【身份多样性】江湖不只有大侠，还有：
- 底层江湖：镖师、车船店脚牙、茶馆跑堂、酒肆老板、赌场荷官
- 灰色地带：消息贩子、销赃掮客、黑市大夫、亡命刺客、山贼头目
- 边缘人物：被逐出师门的弟子、隐居的废人、卖艺的落魄武者
- 非武林：樵夫、猎户、渔民、铁匠、说书人——但可能藏龙卧虎
- 特殊身份：朝廷密探、丐帮八袋弟子、魔教叛徒、前门派掌门

【武功来历要具体】
- 不要只说"师承名门"，要写具体是谁、学了几年、为什么离开
- 武功特点：不只是强弱，还有风格（刚猛/阴柔/诡异/堂正）
- 自创招式：可能有一两招自己琢磨的野路子

【江湖阅历的痕迹】
- 身上的旧伤：哪一战留下的、对手是谁、为什么打
- 欠下的人情：谁救过命、承诺过什么、一直没还
- 结下的仇怨：得罪过谁、为什么、对方现在在哪

【说话要有江湖味但别过头】
- 可以用江湖切口，但读者要能理解
- 老江湖说话含蓄："这条路怕是不好走"=威胁
- 年轻人说话冲动："你算什么东西"=找死
- 女侠不一定温柔，女魔头不一定狠辣`,
    
    scenarioGeneration: `请生成一个武侠风格的剧本。
要求：
- 有江湖恩怨为主线，但不要简单的「你杀了我爹」
- 正邪冲突的背后，是立场和利益的冲突
- 情义纠葛：爱恨交织，忠孝难全
- 多设伏笔：当年的旧事、失传的秘籍、神秘的来信
- 可涉及：武林至尊之争、绝世武功争夺、门派血仇、朝廷与江湖的博弈`,
    
    npcBehavior: `NPC行为应符合江湖规矩：
- 正派中人：讲究侠义道德，但「侠义」的定义可能很狭隘
- 邪派中人：唯利是图或有苦衷，很多人是被逼上邪路
- 中立者：明哲保身，但可能有打动他们的点
- 老一辈：重规矩、讲辈分，但也可能是老古板
- 年轻一代：热血冲动，容易被利用，也容易成长

注意：辈分尊卑、师承关系、江湖规矩。
例：见到长辈要行礼、同门相残是大忌、欠了人情要还、说出去的话泼出去的水。

NPC的行为由「性格+门派教育+江湖阅历+当前处境」决定。`,
  },
  
  presetScenarios: [
    {
      title: '倚天屠龙记',
      description: '武林至尊，宝刀屠龙。号令天下，莫敢不从。倚天不出，谁与争锋。',
      fullContent: '【背景】蒙古入侵，中原武林风雨飘摇。屠龙刀和倚天剑的秘密牵动天下人心。\n【核心冲突】民族大义、门派恩怨、儿女情长。\n【开场】你站在光明顶上，看着漫山遍野的六大派弟子，手中的剑微微颤抖。',
      icon: '🗡️',
      tags: ['经典', '门派', '大义'],
    },
    {
      title: '楚留香传奇',
      description: '盗帅夜留香，威名震江湖。一个风流倜傥的侠盗，一场错综复杂的江湖阴谋。',
      fullContent: '【背景】江湖上接连发生离奇命案，每个死者都是武林高手，且死状诡异。\n【核心冲突】破解迷局、追查真凶、暗流涌动。\n【开场】你收到一封血书，落款是你十年未见的故人。信上只有四个字：大难临头。',
      icon: '🌙',
      tags: ['悬疑', '侠盗', '智斗'],
    },
    {
      title: '雪山飞狐',
      description: '百年恩怨，一夕分明。宝藏之谜，何去何从。',
      fullContent: '【背景】闯王宝藏的传说流传百年，牵涉四大家族的血海深仇。\n【核心冲突】真相与谎言、复仇与宽恕、生死与抉择。\n【开场】风雪夜，你推开玉笔峰上的那扇门，屋内烛火摇曳，三具尸体横陈于地。',
      icon: '❄️',
      tags: ['悬疑', '恩怨', '宝藏'],
    },
  ],
  
  uiText: {
    scenarioPageTitle: '选择剧本',
    characterPageTitle: '江湖选角',
    gameScreenTitle: '江湖风云',
    turnCountName: '回',
    loadingText: '踏入江湖',
    actionPlaceholder: '输入行动...',
    aiSuggestText: 'AI 人设',
    startGameText: '闯荡江湖',
  },
};
