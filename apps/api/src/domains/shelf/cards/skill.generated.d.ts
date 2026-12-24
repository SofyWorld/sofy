/* skill.generated.js 的类型：只写后端用到的那几样。接口变了这里跟着改。 */

/** 他的模板架上的一条：喜欢过的卡抽成的模板（skel）、对某个库模板的偏好（pref）或回避（avoid）。 */
export interface ShelfRecord {
  id: string;
  type: "skel" | "pref" | "avoid";
  base?: string;
  cat?: string;
  tags?: string[];
  kind?: string;
  volume?: string;
  object?: string | null;
  from?: string;
  score: number;
  uses: number;
  skel?: string;
  slots?: { id: string; role: string; ex: string }[];
  play?: string;
}

export interface FindRef {
  find: string;
  q: string;
  name: string;
}

export declare const SofyT: {
  T: Record<string, { id: string; cat: string; zh: string; when: string; slots: string }>;
  CATS: { id: string; zh: string; say: string }[];
  catalogue(): string;
  finds(value: unknown): FindRef[];
};

export declare const Sofy: {
  shelfLines(shelf: ShelfRecord[], q: string): string;
  /** 卡面画得出的物件：英文名到中文说法，App 带着它们的图。 */
  OBJ: Record<string, string>;
  /** 卡面的类型色。 */
  KINDS: Record<string, { zh: string }>;
};

/** today：他那边今天的日期（带星期），没有它模型不敢用带日期的模板。 */
export declare function SOFY_PROMPT(q: string, mine: string, today: string): string;

export declare const SKILL_VERSION: string;
export declare const RUNTIME_JS: string;
export declare const RUNTIME_CSS: string;
/** 卡片的设计宽度（pt）。 */
export declare const CARD_WIDTH: number;
