

/**
 * 题材配置：包括类型和四个内置题材。
 * 这里的内容改动要谨慎，Sofy 自己加的东西放在 genres/index.ts 的扩展里。
 */

// ============================================
// 核心类型定义
// ============================================

/**
 * 题材配置 - 定义一个完整题材所需的所有配置项
 */
export interface GenreConfig {
  /** 题材唯一标识 */
  id: string;
  
  /** 题材显示名称 */
  name: string;
  
  /** 题材描述 */
  description: string;
  
  /** 题材图标（emoji 或图标名） */
  icon: string;
  
  /** 主题色 */
  themeColor: string;
  
  /** 次要色 */
  accentColor: string;
  
  /** 世界观设定 */
  worldSetting: WorldSettingConfig;
  
  /** 角色系统配置 */
  characterSystem: CharacterSystemConfig;
  
  /** 游戏机制配置 */
  mechanics: MechanicsConfig;
  
  /** AI提示词配置 */
  prompts: PromptConfig;
  
  /** 预设剧本列表 */
  presetScenarios: PresetScenario[];
  
  /** UI文本配置（用于界面显示） */
  uiText: UITextConfig;
  
  /** 扩展能力（如电话系统、社交媒体等） */
  extensions?: ExtensionConfig[];
}

/**
 * 世界观设定配置
 */
export interface WorldSettingConfig {
  /** 世界类型描述 */
  worldType: string;
  
  /** 时代背景 */
  era: string;
  
  /** 力量体系名称 */
  powerSystemName: string;
  
  /** 力量等级划分 */
  powerLevels: string[];
  
  /** 主要势力/阵营 */
  factions: FactionConfig[];
  
  /** 世界特色元素 */
  uniqueElements: string[];
  
  /** 货币单位 */
  currencyName: string;
  
  /** 初始地点名称 */
  defaultLocation: string;
  
  /** 世界时间格式 */
  timeFormat: string;
}

/**
 * 阵营/派系配置
 */
export interface FactionConfig {
  /** 阵营ID */
  id: string;
  
  /** 阵营名称 */
  name: string;
  
  /** 阵营描述 */
  description: string;
  
  /** 阵营代表色 */
  color: string;
  
  /** 阵营图标 */
  icon?: string;
}

/**
 * 角色系统配置
 */
export interface CharacterSystemConfig {
  /** 属性列表 */
  attributes: AttributeConfig[];
  
  /** 技能/能力类型 */
  skillTypes: SkillTypeConfig[];
  
  /** 初始属性点数 */
  initialAttributePoints: number;
  
  /** 生命值名称 */
  healthName: string;
  
  /** 能量值名称（如内力、魔力、精力等） */
  energyName: string;
  
  /** 等级/境界名称 */
  levelName: string;
  
  /** 默认武器/装备名称 */
  defaultWeaponName: string;
}

/**
 * 属性配置
 */
export interface AttributeConfig {
  id: string;
  name: string;
  description: string;
  icon: string;
  minValue: number;
  maxValue: number;
  defaultValue: number;
}

/**
 * 技能类型配置
 */
export interface SkillTypeConfig {
  id: string;
  name: string;
  description: string;
}

/**
 * 游戏机制配置
 */
export interface MechanicsConfig {
  /** 骰子类型（如 d20, d100, 3d6） */
  diceType: string;
  
  /** 判定规则描述 */
  checkRules: string;
  
  /** 战斗系统描述 */
  combatSystem: string;
  
  /** 成长系统描述 */
  progressionSystem: string;
  
  /** 特殊机制列表 */
  specialMechanics?: string[];
}

/**
 * AI提示词配置
 */
export interface PromptConfig {
  /** 世界构建提示词 */
  worldBuilding: string;
  
  /** 叙事风格提示词 */
  narrationStyle: string;
  
  /** 角色生成提示词 */
  characterGeneration: string;
  
  /** 剧本生成提示词 */
  scenarioGeneration: string;
  
  /** NPC行为提示词 */
  npcBehavior: string;
}

/**
 * 预设剧本
 */
export interface PresetScenario {
  title: string;
  description: string;
  fullContent: string;
  icon: string;
  tags?: string[];
}

/**
 * UI文本配置
 */
export interface UITextConfig {
  /** 剧本选择页面标题 */
  scenarioPageTitle: string;
  
  /** 角色创建页面标题 */
  characterPageTitle: string;
  
  /** 游戏主界面标题 */
  gameScreenTitle: string;
  
  /** 回合计数名称 */
  turnCountName: string;
  
  /** 加载提示文本 */
  loadingText: string;
  
  /** 行动输入提示 */
  actionPlaceholder: string;
  
  /** AI建议按钮文本 */
  aiSuggestText: string;
  
  /** 开始游戏按钮文本 */
  startGameText: string;
}

/**
 * 扩展能力配置
 */
export interface ExtensionConfig {
  /** 扩展ID */
  id: string;
  
  /** 扩展名称 */
  name: string;
  
  /** 扩展类型 */
  type: 'communication' | 'social' | 'inventory' | 'map' | 'custom';
  
  /** 扩展配置数据 */
  config: Record<string, any>;
  
  /** 是否默认启用 */
  enabledByDefault: boolean;
}

// ============================================
// 内置题材配置
// ============================================

/**
 * 自定义题材模板
 */
export const CUSTOM_GENRE_TEMPLATE: GenreConfig = {
  id: 'custom',
  name: '自定义题材',
  description: '完全自定义的世界观和规则，创造独属于你的TRPG体验',
  icon: '🎨',
  themeColor: '#0f0f0f',
  accentColor: '#d4af37',
  
  worldSetting: {
    worldType: '自定义世界',
    era: '自定义时代',
    powerSystemName: '能力体系',
    powerLevels: ['初级', '中级', '高级', '专家', '大师'],
    factions: [
      { id: 'faction1', name: '阵营一', description: '自定义阵营描述', color: '#4a90d9' },
      { id: 'faction2', name: '阵营二', description: '自定义阵营描述', color: '#d94a4a' },
      { id: 'faction3', name: '阵营三', description: '自定义阵营描述', color: '#4ad94a' },
    ],
    uniqueElements: ['自定义元素1', '自定义元素2'],
    currencyName: '货币',
    defaultLocation: '起始地点',
    timeFormat: '第{day}天',
  },
  
  characterSystem: {
    attributes: [
      { id: 'attr1', name: '属性一', description: '自定义属性', icon: 'Sword', minValue: 1, maxValue: 20, defaultValue: 10 },
      { id: 'attr2', name: '属性二', description: '自定义属性', icon: 'Shield', minValue: 1, maxValue: 20, defaultValue: 10 },
      { id: 'attr3', name: '属性三', description: '自定义属性', icon: 'Feather', minValue: 1, maxValue: 20, defaultValue: 10 },
      { id: 'attr4', name: '属性四', description: '自定义属性', icon: 'Sparkles', minValue: 1, maxValue: 20, defaultValue: 10 },
    ],
    skillTypes: [
      { id: 'skill1', name: '技能类型一', description: '自定义技能' },
      { id: 'skill2', name: '技能类型二', description: '自定义技能' },
    ],
    initialAttributePoints: 20,
    healthName: '生命',
    energyName: '能量',
    levelName: '等级',
    defaultWeaponName: '装备',
  },
  
  mechanics: {
    diceType: 'd20',
    checkRules: '自定义判定规则',
    combatSystem: '自定义战斗系统',
    progressionSystem: '自定义成长系统',
  },
  
  prompts: {
    worldBuilding: '你是一个通用的世界构建专家，请根据用户设定的题材背景进行创作。',
    narrationStyle: '你是一个通用的叙事者，请根据场景和角色进行适当的叙述。',
    characterGeneration: '请根据用户设定的世界观生成符合设定的角色。',
    scenarioGeneration: '请根据用户设定的世界观生成符合设定的剧本。',
    npcBehavior: 'NPC应符合世界观设定的行为逻辑。',
  },
  
  presetScenarios: [],
  
  uiText: {
    scenarioPageTitle: '设定剧本',
    characterPageTitle: '创建角色',
    gameScreenTitle: '游戏进行中',
    turnCountName: '回合',
    loadingText: '加载中',
    actionPlaceholder: '输入行动...',
    aiSuggestText: 'AI 生成',
    startGameText: '开始游戏',
  },
};
