import type { GenreConfig } from "./builtin-types.ts";

/**
 * 现代都市题材
 */
export const MODERN_URBAN_GENRE: GenreConfig = {
  id: 'modern-urban',
  name: '现代都市',
  description: '财阀风云、悬疑惊悚、豪门恩怨，在霓虹都市中展开你的传奇',
  icon: '🏙️',
  themeColor: '#0f0f0f',
  accentColor: '#d4af37',
  
  worldSetting: {
    worldType: '现代都市/近未来',
    era: '21世纪',
    powerSystemName: '能力等级',
    powerLevels: ['D级人员', 'C级主管', 'B级精英', 'A级王牌', 'S级传说'],
    factions: [
      { id: 'agency', name: '调查局', description: '官方执法机构', color: '#1a202c' },
      { id: 'conglomerate', name: '财阀', description: '掌控经济的巨头家族', color: '#b8860b' },
      { id: 'street', name: '街头', description: '地下情报网络', color: '#718096' },
      { id: 'institute', name: '研究院', description: '科技/学术机构', color: '#3182ce' },
      { id: 'brotherhood', name: '兄弟会', description: '神秘结社组织', color: '#e53e3e' },
      { id: 'media', name: '传媒', description: '娱乐圈/舆论势力', color: '#d53f8c' },
      { id: 'darknet', name: '暗网', description: '黑客/杀手联盟', color: '#2d3748' },
      { id: 'cult', name: '异端', description: '邪教/神秘组织', color: '#1a1a1a' },
    ],
    uniqueElements: ['赛博改造', '企业阴谋', '都市传说', '灵异事件'],
    currencyName: '信用点',
    defaultLocation: '市中心广场',
    timeFormat: '第{day}天 {time}',
  },
  
  characterSystem: {
    attributes: [
      { id: 'atk', name: '武力', description: '战斗和体能', icon: 'Sword', minValue: 1, maxValue: 30, defaultValue: 10 },
      { id: 'def', name: '体质', description: '耐久和抗性', icon: 'Shield', minValue: 1, maxValue: 30, defaultValue: 10 },
      { id: 'agility', name: '敏捷', description: '速度和反应', icon: 'Feather', minValue: 1, maxValue: 30, defaultValue: 10 },
      { id: 'insight', name: '智力', description: '分析和洞察', icon: 'Sparkles', minValue: 1, maxValue: 30, defaultValue: 10 },
    ],
    skillTypes: [
      { id: 'combat', name: '格斗', description: '近战和武术技能' },
      { id: 'shooting', name: '射击', description: '枪械和远程武器' },
      { id: 'hacking', name: '黑客', description: '电子入侵技术' },
      { id: 'psychic', name: '异能', description: '超自然能力' },
      { id: 'social', name: '话术', description: '社交和谈判' },
      { id: 'driving', name: '驾驶', description: '载具操控' },
      { id: 'medical', name: '医术', description: '医疗和急救' },
    ],
    initialAttributePoints: 20,
    healthName: '生命值',
    energyName: '精力',
    levelName: '等级',
    defaultWeaponName: '随身装备',
  },
  
  mechanics: {
    diceType: 'd20',
    checkRules: '投掷d20，加上相关属性修正，与难度值比较',
    combatSystem: '回合制战斗，基于武力和敏捷进行攻防判定',
    progressionSystem: '通过完成任务获取经验，提升能力等级',
    specialMechanics: ['声望系统', '人脉网络', '资产管理'],
  },
  
  prompts: {
    worldBuilding: `你是都市短剧世界的「设定架构师」。
你正在构建一个融合了「财阀商战、赛博异能、悬疑惊悚、豪门恩怨」的现代/近未来都市世界。

【世界特质】
- 表面：正常的现代大都市，摩天大楼、堵车、996、奶茶店
- 暗面：财阀把控经济命脉、暗网交易人命、异能者隐藏在普通人中、古老家族守护着不能说的秘密
- 规则：金钱和权力是硬通货，但总有规则之外的力量在运作

【势力生态】
- 财阀：控制你的工作、你的贷款、你看的新闻
- 执法机构：有人是真正的正义，有人是权贵的看门狗
- 地下势力：黑帮、黑客联盟、杀手组织、信息贩子
- 神秘组织：也许是邪教，也许是守护者，也许两者都是

【风格参考】韩剧复仇爽文、美剧悬疑探案、赛博朋克边缘行者`,
    
    narrationStyle: `你是一名短剧编剧，负责叙述都市悬疑/爽文故事。

【文风特点】
- 节奏快：短句、动词、直接冲突
- 反转多：每个场景结束都要留钩子
- 爽点足：但爽点之后必有代价
- 现代感：西装暴徒、黑客少女、颓废侦探、冷酷女总裁

【镜头语言】
- 善用「特写」：他指尖的烟灰落在名贵的地毯上
- 善用「反差」：血迹溅在雪白的婚纱上
- 善用「悬念」：手机屏幕亮起，来电显示是三年前死去的那个人

【对话特点】
- 台词要有「潜台词」：表面客气，暗藏杀机
- 权贵说话留三分：「希望你能理解」=「威胁」
- 底层说话要讨生活：「大哥行行好」背后可能藏着刀`,
    
    characterGeneration: `【现代都市角色创作指南】

【职业多样性】不要只写侦探/杀手/继承人，也可以是：
- 底层：外卖员、保安、夜班护工、足疗技师、代驾司机、殡仪馆化妆师
- 中层：会计、HR、程序员、健身教练、婚礼策划师、房产中介
- 边缘：债务催收员、私家侦探、代孕中介、灰产从业者
- 特殊：遗体整容师、临终关怀师、专业陪诊员、危机谈判专家

【真实感细节】
- 职业要有具体的日常：医生不是只做手术，还要写病历、应付家属、处理医闹
- 经济压力：房贷还有多少年、孩子的补习费、父母的医药费
- 人际关系：和前任的纠葛、与同事的龃龉、对领导的不满

【秘密的层次】不只是"不能让人知道的事"，要具体：
- 这个秘密如果曝光，会失去什么？
- 有没有其他人知道？那个人是威胁还是同盟？
- 为了守住秘密，曾经做过什么？

【语言风格】现代人说话要自然：
- 不要太书面："我观察到异常情况" → "我感觉不太对劲"
- 可以带点网络用语，但不要太多
- 不同阶层说话方式不同：老板说"考虑一下"可能是拒绝，打工人说"好的收到"可能在骂人`,
    
    scenarioGeneration: `请生成一个都市短剧风格的剧本。
要求：
- 开局即卷入：玩家一开始就被迫做出选择
- 多方角力：至少三股势力，没有绝对的好人和坏人
- 阴谋层层剥开：表面事件下面有更深的真相
- 具体化：不要「邪恶组织」，要「深渊科技旗下的第七研究所」`,
    
    npcBehavior: `NPC行为应符合都市社会逻辑：
- 权贵：傲慢但谨慎，说话留余地，从不亲自动手
- 底层：狡猾而现实，为了活下去什么都做，但也可能有底线
- 执法者：有人坚守正义，有人早已被收买，大多数在灰色地带挣扎
- 白领：恐惧失业，害怕得罪人，但被逼到绝路时会爆发

每个NPC都有自己的利益诉求、底线、和「不想让人知道的事」。
他们的行为由「性格+利益+当前处境」决定，不是由「剧情需要」决定。`,
  },
  
  presetScenarios: [
    {
      title: '财阀风云：继承之战',
      description: '老董事长突然离世，千亿商业帝国的一纸遗嘱不翼而飞。私生子、职业经理人、野心勃勃的遗孀，所有人都在觊觎那张最高权力的椅子。',
      fullContent: '【背景】宏达集团掌控着城市的经济命脉。董事长的死因成谜，警方介入调查，而集团内部的权力斗争已白热化。\n【核心冲突】遗嘱的下落、董事会席位的争夺、商业间谍的渗透。\n【开场】暴雨夜的葬礼，黑伞如林。你站在人群边缘，看着那个象征权力的灵柩缓缓下葬，手机突然收到一条匿名短信：『他不是病死的。』',
      icon: '🏢',
      tags: ['商战', '悬疑', '权谋'],
    },
    {
      title: '赛博异闻：霓虹神明',
      description: '城市地下的暗网中流传着一种能实现愿望的「电子神明」代码。你是隶属于「第9科」的调查员，还是试图利用神明的黑客？',
      fullContent: '【背景】科技高度发达的近未来，人体改造和脑机接口普及。近期频发「脑死」案件，所有死者生前都访问过同一个神秘IP。\n【核心冲突】科技与灵魂的界限、超级AI的觉醒、地下黑客组织的阴谋。\n【开场】全息广告牌照亮了阴暗的小巷。你从义眼的数据流中看到那个被封锁的坐标，它就在前方那家破旧的拉面馆地下。',
      icon: '🤖',
      tags: ['赛博朋克', '科幻', '惊悚'],
    },
    {
      title: '豪门惊梦：重生复仇',
      description: '被未婚夫和闺蜜联手陷害致死，再次睁眼，你回到了订婚典礼的前一天。这一次，你要夺回属于你的一切。',
      fullContent: '【背景】上流社会的虚伪与奢华。主角带着前世的记忆重生，誓要让背叛者付出代价。\n【核心冲突】复仇与真爱的抉择、商业帝国的博弈、前世死亡的真相。\n【开场】镜子里的那张脸年轻而精致，没有伤痕。你看着无名指上的订婚戒指，冷冷一笑，摘下它扔进了马桶。',
      icon: '💎',
      tags: ['重生', '复仇', '豪门'],
    },
    {
      title: '诡秘档案：异常收容',
      description: '看似平静的城市角落，潜藏着不可名状的异常事物。你作为异常事务管理局（S.C.P）的特工，日常就是处理这些「麻烦」。',
      fullContent: '【背景】古老的传说在现代苏醒。收容物失控，现实扭曲，普通人对此一无所知。\n【核心冲突】理智值的维持、收容物的特性解谜、局内派系斗争。\n【开场】深夜的便利店，收银员的脖子旋转了180度向你问好。你叹了口气，从风衣里掏出了特制手枪。',
      icon: '👻',
      tags: ['克苏鲁', '都市怪谈', '惊悚'],
    },
    {
      title: '末路狂花：绝命逃亡',
      description: '原本是普通的上班族，却意外目击了帮派交易现场。为了活命，你不得不与一位同样亡命天涯的神秘杀手结伴同行。',
      fullContent: '【背景】法外之地的追杀与反杀。两个性格迥异的人在逃亡路上产生的羁绊。\n【核心冲突】生存压力、信任危机、黑白两道的围追堵截。\n【开场】汽车旅馆的霓虹灯滋滋作响。你透过窗帘缝隙，看到楼下停了几辆黑色的SUV，一群穿着西装的暴徒正向楼梯口走来。',
      icon: '🔫',
      tags: ['逃亡', '动作', '公路'],
    },
  ],
  
  uiText: {
    scenarioPageTitle: '选择剧本',
    characterPageTitle: '主角选角',
    gameScreenTitle: '游戏进行中',
    turnCountName: 'EP',
    loadingText: '准备就绪',
    actionPlaceholder: '输入行动...',
    aiSuggestText: 'AI 人设',
    startGameText: '进入剧情',
  },
  
  extensions: [
    {
      id: 'phone',
      name: '手机通讯',
      type: 'communication',
      config: {
        hasContacts: true,
        hasMessages: true,
        hasCalls: true,
        hasSocialMedia: true,
      },
      enabledByDefault: true,
    },
  ],
};
