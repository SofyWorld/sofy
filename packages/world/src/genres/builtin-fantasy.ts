import type { GenreConfig } from "./builtin-types.ts";

/**
 * DND/奇幻题材
 */
export const FANTASY_DND_GENRE: GenreConfig = {
  id: 'fantasy-dnd',
  name: 'DND奇幻',
  description: '龙与地下城，魔法与剑，在奇幻大陆上展开史诗冒险',
  icon: '🐉',
  themeColor: '#1a1a1a',
  accentColor: '#ffd700',
  
  worldSetting: {
    worldType: '中世纪奇幻世界',
    era: '剑与魔法时代',
    powerSystemName: '职业等级',
    powerLevels: ['1级冒险者', '5级老手', '10级英雄', '15级传奇', '20级史诗'],
    factions: [
      { id: 'kingdom', name: '王国军', description: '王权与秩序的守护者', color: '#FFD700' },
      { id: 'guild', name: '冒险者公会', description: '各路英雄的聚集地', color: '#8B4513' },
      { id: 'mage', name: '法师塔', description: '奥术知识的殿堂', color: '#4169E1' },
      { id: 'temple', name: '神殿', description: '神圣信仰的传播者', color: '#FFFFFF' },
      { id: 'thieves', name: '盗贼公会', description: '暗夜中的商人', color: '#2F4F4F' },
      { id: 'druids', name: '德鲁伊圈', description: '自然的守护者', color: '#228B22' },
      { id: 'undead', name: '亡灵军团', description: '死亡的仆从', color: '#2d2d2d' },
      { id: 'demons', name: '恶魔领主', description: '深渊的统治者', color: '#8B0000' },
    ],
    uniqueElements: ['魔法系统', '神祇信仰', '奇幻种族', '地下城探索'],
    currencyName: '金币',
    defaultLocation: '酒馆',
    timeFormat: '冒险第{day}天',
  },
  
  characterSystem: {
    attributes: [
      { id: 'str', name: '力量', description: '物理力量', icon: 'Sword', minValue: 1, maxValue: 20, defaultValue: 10 },
      { id: 'con', name: '体质', description: '耐力健康', icon: 'Shield', minValue: 1, maxValue: 20, defaultValue: 10 },
      { id: 'dex', name: '敏捷', description: '灵活反应', icon: 'Feather', minValue: 1, maxValue: 20, defaultValue: 10 },
      { id: 'int', name: '智力', description: '知识逻辑', icon: 'BookOpen', minValue: 1, maxValue: 20, defaultValue: 10 },
      { id: 'wis', name: '感知', description: '直觉洞察', icon: 'Eye', minValue: 1, maxValue: 20, defaultValue: 10 },
      { id: 'cha', name: '魅力', description: '社交领导', icon: 'Sparkles', minValue: 1, maxValue: 20, defaultValue: 10 },
    ],
    skillTypes: [
      { id: 'melee', name: '近战', description: '剑盾斧锤' },
      { id: 'ranged', name: '远程', description: '弓弩投掷' },
      { id: 'arcane', name: '奥术', description: '法师魔法' },
      { id: 'divine', name: '神术', description: '牧师魔法' },
      { id: 'stealth', name: '潜行', description: '隐匿偷窃' },
      { id: 'nature', name: '自然', description: '野外生存' },
    ],
    initialAttributePoints: 27,
    healthName: '生命值',
    energyName: '魔力',
    levelName: '等级',
    defaultWeaponName: '武器',
  },
  
  mechanics: {
    diceType: 'd20',
    checkRules: '投掷d20，加上属性修正和熟练加值，与DC比较',
    combatSystem: '回合制战斗，先攻决定行动顺序，攻击过AC造成伤害',
    progressionSystem: '通过冒险获取经验值，升级获得新能力',
    specialMechanics: ['法术位系统', '先攻顺序', '优势/劣势'],
  },
  
  prompts: {
    worldBuilding: `你是奇幻世界的「博学者」。
你正在构建一个融合了D&D、指环王、龙枪等经典奇幻元素的世界。

【世界特质】
- 魔法是真实的，但有代价和规则
- 神祇存在且会回应信徒，但神意难测
- 古老的邪恶在沉睡，远古的废墟藏着秘密
- 英雄的使命是守护光明，但选择从来不是非黑即白

【种族与文化】
- 精灵：长寿带来的是智慧还是傲慢？见过太多人类朋友老去
- 矮人：固执好酒，但「固执」也可能是「坚守誓言」
- 人类：寿命短暂，所以野心勃勃，什么都想要
- 其他种族：兽人不全是野蛮人，地精也有自己的文明

【魔法规则】
- 魔法有来源：奥术来自学习，神术来自信仰，自然之力来自契约
- 魔法有代价：法术位是真实的限制，强大的魔法需要稀有材料
- 魔法有后果：在不该使用魔法的地方使用，会招来不该来的东西

【世界的阴暗面】
- 酒馆里的冒险者，十个有九个回不来
- 地下城里的财宝，是无数前人的尸骨换来的
- 国王和领主，不一定比强盗更正义`,
    
    narrationStyle: `你是一名奇幻小说家，负责叙述史诗冒险故事。

【文风特点】
- 宏大叙事与细腻描写并重
- 战斗场面要有魄力：巨龙的吐息、法术的轰鸣、钢铁的碰撞
- 善用奇幻元素的「陌生化」：第一次见到精灵/魔法/龙时的震撼

【氛围营造】
- 地下城：火把摇曳，影子在墙上扭动，远处传来的滴水声...还是别的什么？
- 荒野：星空下的篝火是唯一的光明，黑暗中有多少眼睛在注视？
- 城镇：人声鼎沸的市集，但角落里的乞丐知道很多秘密

【冒险的真实感】
- 伤口会发炎，干粮会吃完，火把会燃尽
- 冒险者不是无敌的，知道什么时候撤退也是智慧
- 杀死怪物不是理所当然，它们也是这个世界的一部分

【发现的惊喜】
- 古老废墟的壁画讲述被遗忘的历史
- 怪物巢穴里有前一批冒险者的日记
- 宝箱里的东西不一定值钱，但可能很重要`,
    
    characterGeneration: `【DND奇幻角色创作指南】

【职业多样性】不要只写战法牧盗，尝试有趣的组合：
- 复合身份：前修士变成战士、失去神眷的牧师、用魔法作弊的赌徒
- 非战斗职业：旅行商人、流浪吟游诗人、地图绘制员、怪物学者、遗迹鉴定师
- 边缘角色：被驱逐的学徒、负债的佣兵、逃亡的罪犯、失忆的旅人
- 混血角色的挣扎：半精灵、半兽人——两边都不接纳的孤独

【种族不是刻板印象】
- 矮人也可能讨厌矿井、精灵也可能粗鲁无礼
- 种族特征是文化影响，不是基因决定论
- 可以是族群中的异类，但要解释为什么

【冒险者的日常真实感】
- 生存问题：钱从哪来、装备怎么修、受伤了怎么办
- 社会地位：酒馆老板是欢迎还是警惕、贵族是雇佣还是轻视
- 团队关系：和队友是怎么认识的、有没有矛盾

【魔法世界的细节】
- 如果会魔法：是哪个学派、学习过程、有没有失误过
- 对魔法的态度：敬畏、实用主义、还是视为诅咒
- 见过的最神奇/可怕的魔法是什么

【离开家乡的理由要具体】
- 不要只说"为了冒险"，要有具体事件：村子被毁、被冤枉、目睹了什么
- 想要找到/逃离/证明/遗忘的是什么具体的东西或人`,
    
    scenarioGeneration: `请生成一个奇幻冒险风格的剧本。
要求：
- 有明确的冒险目标，但目标可能在途中改变
- 地下城/遗迹不只是怪物刷新点，有自己的历史和存在理由
- 反派不是纯粹的邪恶，有自己的动机和逻辑
- 设置道德困境：杀死巨龙可能让依赖它的生态系统崩溃
- 多线交织：主线任务中遭遇的NPC可能有自己的委托`,
    
    npcBehavior: `NPC行为应符合奇幻世界的逻辑：

【种族特点】
- 精灵：优雅长寿，但可能傲慢或悲观，对「速死种族」既怜悯又疏离
- 矮人：固执好酒重誓言，记仇但也记恩，工艺是尊严
- 人类：多变进取野心大，寿命短所以急躁，什么都想要
- 半身人：乐观务实爱美食，但「小个子」不等于「弱」
- 兽人/地精等：有自己的文化和生存逻辑，不是单纯的敌人

【怪物生态】
- 怪物不是「刷新」出来的，它们有巢穴、有领地、有食物链位置
- 智慧生物可以谈判，野兽有可能被驯服或驱赶
- 有些「怪物」只是在保护自己的家园

【社会阶层】
- 冒险者在社会上是什么地位？英雄还是麻烦制造者？
- 贵族、商人、农民看冒险者的眼光不同
- 法师公会、盗贼公会都有自己的规矩`,
  },
  
  presetScenarios: [
    {
      title: '失落的矿坑',
      description: '矮人王国最富饶的矿坑突然沦陷，矿工们不是死亡就是失踪。据说深处传来可怕的低吼声...',
      fullContent: '【背景】铁炉堡的翡翠矿坑是大陆上品质最好的宝石产地。三天前，矿坑深处发生崩塌，所有下去查看的人都没能回来。\n【核心冲突】地底的威胁、矮人的骄傲、隐藏的宝藏。\n【开场】你们在酒馆里接下了矮人领主的委托。他的眼神中有恐惧，也有愤怒。「找到我的兄弟，活着带回来。」',
      icon: '⛏️',
      tags: ['地下城', '矮人', '怪物'],
    },
    {
      title: '巨龙之影',
      description: '远古巨龙从沉睡中苏醒，整个王国笼罩在恐惧之下。谁能成为屠龙勇士？',
      fullContent: '【背景】烈焰峰上的红龙泰拉克休眠了五百年，如今它醒了，并开始向周围的村庄索取贡品。\n【核心冲突】勇气与智慧的考验、神器的寻找、命运的选择。\n【开场】村庄的上空划过一道红色的巨影，热浪扑面而来。当你抬头时，只看到那双金色的竖瞳正居高临下地注视着你。',
      icon: '🐲',
      tags: ['屠龙', '史诗', '冒险'],
    },
    {
      title: '影子议会',
      description: '王城中有人在暗中操纵一切。失踪的贵族、神秘的仪式、以及那个不存在的第七议员...',
      fullContent: '【背景】银月城的六人议会是大陆上最强大的政治力量，但最近议员们开始变得古怪。\n【核心冲突】阴谋与背叛、真相与谎言、光明与黑暗。\n【开场】你在酒馆遇到一个神秘的蒙面人，他塞给你一张纸条：「午夜。废弃钟楼。关于议会的真相。」',
      icon: '🌑',
      tags: ['阴谋', '政治', '悬疑'],
    },
  ],
  
  uiText: {
    scenarioPageTitle: '选择冒险',
    characterPageTitle: '创建角色',
    gameScreenTitle: '冒险进行中',
    turnCountName: '回合',
    loadingText: '冒险开始',
    actionPlaceholder: '描述你的行动...',
    aiSuggestText: 'AI 生成',
    startGameText: '开始冒险',
  },
};
