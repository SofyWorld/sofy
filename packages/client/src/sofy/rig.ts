/**
 * Sofy 的骨架：照 apps/apple/Sofy/Character/SofyRig.swift 移植，两边对不上时以 iPhone 那份为准。
 * 五种基础状态的身体、眼睛和线，以及逐帧往目标状态插值、叠上呼吸、眨眼、东张西望的 SofyRig。
 * 坐标单位和原型一致：原点在身体中心附近，y 向下，地面在 y = 60。
 * 这里不碰 DOM，测试直接跑；画法在 draw.ts，黏土光影在 clay.ts。
 */

export type SofyMood = "idle" | "listen" | "think" | "speak" | "happy";

export const sofyMoods: readonly SofyMood[] = ["idle", "listen", "think", "speak", "happy"];

export interface Point {
  x: number;
  y: number;
}

export interface EyeParams {
  separation: number;
  y: number;
  rx: number;
  ry: number;
  smile: number;
  lookX: number;
  lookY: number;
}

/** 软团子的轮廓：上下两半各用一个超椭圆指数（顶部圆、底部平，像坐在地上），整体上窄下宽。 */
export interface Pebble {
  a: number;
  b: number;
  centerY: number;
  topExponent: number;
  bottomExponent: number;
  taper: number;
}

function smoothstep(lo: number, hi: number, x: number): number {
  const t = Math.min(Math.max((x - lo) / (hi - lo), 0), 1);
  return t * t * (3 - 2 * t);
}

export function pebbleContains(pebble: Pebble, x: number, y: number): boolean {
  const yy = y - pebble.centerY;
  const aa = pebble.a * (1 + (pebble.taper * yy) / pebble.b);
  if (!(aa > 0)) return false;
  // 上下两个指数在腰部平滑过渡，硬切会在两侧留下折角。
  const blend = smoothstep(-0.4, 0.4, yy / pebble.b);
  const n = pebble.topExponent + (pebble.bottomExponent - pebble.topExponent) * blend;
  return Math.abs(x / aa) ** n + Math.abs(yy / pebble.b) ** n <= 1;
}

/** 从原点向外等角发射射线，二分找到每个方向的边界点。第一个点在正上方，顺时针排。 */
export function pebbleOutline(pebble: Pebble, samples: number): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < samples; i++) {
    const angle = -Math.PI / 2 + (i / samples) * 2 * Math.PI;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let lo = 0;
    let hi = 300;
    for (let k = 0; k < 20; k++) {
      const mid = (lo + hi) / 2;
      if (pebbleContains(pebble, dx * mid, dy * mid)) lo = mid;
      else hi = mid;
    }
    points.push({ x: dx * lo, y: dy * lo });
  }
  return points;
}

/** 身体的基础形状（待机时的轮廓和眼睛位置）。五种状态都在它上面做相对变化，换一个形状整套动作跟着走。 */
export interface SofyShape {
  a: number;
  b: number;
  topExponent: number;
  bottomExponent: number;
  taper: number;
  /** 待机时眼睛中心的 y。 */
  eyeY: number;
  eyeScale: number;
}

/** 定稿的「圆顶坐垫」（从六种轮廓里选的：顶部圆、往下略宽、底部坐平）。 */
export const domeShape: SofyShape = { a: 72, b: 58, topExponent: 2.1, bottomExponent: 3.8, taper: 0.14, eyeY: -4, eyeScale: 1 };

/** 图标会缩到很小，眼睛按界面里的比例会糊掉，所以放大并略往下挪（SofyShape.forIcon）。 */
export function iconShape(shape: SofyShape = domeShape): SofyShape {
  return { ...shape, eyeScale: shape.eyeScale * 1.4, eyeY: shape.eyeY + 4 };
}

/** 地面的 y：身体底边始终贴着它，影子也画在这里。 */
export const ground = 60;
const bodySamples = 180;
const tailSamples = 80;
const tailAnchor: Point = { x: 50, y: 36 };

/** 一个状态的静态描述：身体轮廓、整体倾斜、眼睛、线的走向，以及会不会说话、蹦跳。 */
export interface SofyPoseSpec {
  body: Pebble;
  tilt: number;
  eyes: EyeParams;
  talks: boolean;
  hops: boolean;
  tail: (u: number, t: number) => Point;
  /** 线伸出身体的比例。基础状态都收着（0），开门、拿道具这类时刻再沿走向长出来。 */
  tailReveal: number;
}

/** 某个形状在某个状态下的身体：宽高按比例伸缩，底边始终贴着地面。 */
function body(shape: SofyShape, width: number, height: number, roundness = 1): Pebble {
  const b = shape.b * height;
  return {
    a: shape.a * width,
    b,
    centerY: ground - b,
    topExponent: shape.topExponent * roundness,
    bottomExponent: shape.bottomExponent * roundness,
    taper: shape.taper,
  };
}

interface EyeSpec {
  dy: number;
  rx: number;
  ry: number;
  separation: number;
  smile?: number;
  lookX?: number;
  lookY?: number;
}

function eyes(shape: SofyShape, spec: EyeSpec): EyeParams {
  const k = shape.eyeScale;
  return {
    separation: (spec.separation * shape.a) / 74,
    y: shape.eyeY + spec.dy,
    rx: spec.rx * k,
    ry: spec.ry * k,
    smile: spec.smile ?? 0,
    lookX: spec.lookX ?? 0,
    lookY: spec.lookY ?? 0,
  };
}

export function poseSpec(mood: SofyMood, shape: SofyShape = domeShape): SofyPoseSpec {
  const ax = tailAnchor.x;
  const ay = tailAnchor.y;
  switch (mood) {
    case "idle":
      return {
        body: body(shape, 1, 1),
        tilt: 0,
        eyes: eyes(shape, { dy: 0, rx: 9, ry: 13, separation: 25 }),
        talks: false,
        hops: false,
        tail: (u, t) => ({ x: ax + 58 * u, y: ay - 40 * u * u + 5 * u * Math.sin(t * 1.8 + u * 4) }),
        tailReveal: 0,
      };
    case "listen":
      return {
        body: body(shape, 0.95, 1.07, 0.96),
        tilt: -4,
        eyes: eyes(shape, { dy: -4, rx: 11, ry: 16, separation: 24 }),
        talks: false,
        hops: false,
        tail: (u, t) => ({ x: ax + 46 * u, y: ay - 62 * u * u + 3 * u * Math.sin(t * 3 + u * 5) }),
        tailReveal: 0,
      };
    case "think":
      return {
        body: body(shape, 0.9, 1.1, 0.85),
        tilt: -9,
        eyes: eyes(shape, { dy: -8, rx: 8, ry: 10, separation: 21, lookX: -7, lookY: -8 }),
        talks: false,
        hops: false,
        tail: (u, t) => {
          const r = 36 * (1 - u) + 4;
          const phase = u * 3.6 * Math.PI + 0.3 * Math.sin(t * 1.2);
          return { x: ax + 36 - r * Math.cos(phase), y: ay - 12 - r * Math.sin(phase) * 0.9 };
        },
        tailReveal: 0,
      };
    case "speak":
      return {
        body: body(shape, 1, 1),
        tilt: 0,
        eyes: eyes(shape, { dy: -1, rx: 9, ry: 12, separation: 25 }),
        talks: true,
        hops: false,
        tail: (u, t) => ({ x: ax + 56 * u, y: ay - 36 * u * u + 7 * u * Math.sin(t * 4 + u * 4) }),
        tailReveal: 0,
      };
    case "happy":
      return {
        body: body(shape, 0.97, 1.03, 0.96),
        tilt: 0,
        eyes: eyes(shape, { dy: -2, rx: 10, ry: 10, separation: 24, smile: 1 }),
        talks: false,
        hops: true,
        tail: (u, t) => {
          const swing = 0.5 * Math.sin(t * 9);
          const x = 56 * u;
          const y = -44 * u * u;
          const c = Math.cos(swing * u);
          const s = Math.sin(swing * u);
          return { x: ax + x * c - y * s, y: ay + x * s + y * c };
        },
        tailReveal: 0,
      };
  }
}

const outlineCache = new WeakMap<SofyShape, Record<SofyMood, Point[]>>();

/** 五种状态的身体轮廓。二分要算一阵，一个形状只算一次。 */
export function moodOutlines(shape: SofyShape = domeShape): Readonly<Record<SofyMood, readonly Point[]>> {
  let outlines = outlineCache.get(shape);
  if (!outlines) {
    const entries = sofyMoods.map((mood) => [mood, pebbleOutline(poseSpec(mood, shape).body, bodySamples)] as const);
    outlines = Object.fromEntries(entries) as Record<SofyMood, Point[]>;
    outlineCache.set(shape, outlines);
  }
  return outlines;
}

/** 某一帧要画的全部几何，画布只负责把它画出来。 */
export interface SofyFrame {
  body: Point[];
  /** 只含已经伸出来的那一段；收起时为空。 */
  tail: Point[];
  eyes: EyeParams;
  /** 眼睛睁开的比例：1 是睁着，眨眼时短暂落到 0.06。 */
  blink: number;
  /** 整体倾斜，角度。 */
  tilt: number;
  scaleX: number;
  scaleY: number;
  /** 蹦起来的高度，往上是负数。 */
  hop: number;
  /** 动画时间（秒），减弱动态时为 0。 */
  time: number;
}

export interface SofyRigOptions {
  shape?: SofyShape;
  mood?: SofyMood;
  /** 0…1 的随机数，测试里换成固定的。 */
  random?: () => number;
}

/** 原型里每帧固定走 k 的比例（按 60 fps）；换算成与帧率无关的形式。 */
function ease(perFrame: number, dt: number): number {
  return 1 - (1 - perFrame) ** (dt * 60);
}

const copy = (points: readonly Point[]): Point[] => points.map((p) => ({ x: p.x, y: p.y }));

/**
 * 逐帧把当前形态往目标状态插值，并叠加呼吸、眨眼、东张西望这些"活着"的细节。
 * 插值系数按帧时长换算，所以 60 Hz 和 120 Hz 屏幕上速度一样；两帧之间最多按 0.1 秒算，切回来的标签页不会一下跳过去。
 */
export class SofyRig {
  readonly shape: SofyShape;
  private readonly outlines: Readonly<Record<SofyMood, readonly Point[]>>;
  private readonly random: () => number;
  private currentMood: SofyMood;
  private body: Point[];
  private tail: Point[];
  private eyes: EyeParams;
  private tilt: number;
  private tailReveal: number;
  private hop = 0;
  private lastTime: number | null = null;
  private blinkAt: number | null = null;
  private blinkStart: number | null = null;
  private glanceAt: number | null = null;
  private glance: Point = { x: 0, y: 0 };

  constructor(options: SofyRigOptions = {}) {
    this.shape = options.shape ?? domeShape;
    this.currentMood = options.mood ?? "idle";
    this.random = options.random ?? Math.random;
    this.outlines = moodOutlines(this.shape);
    const spec = poseSpec(this.currentMood, this.shape);
    this.body = copy(this.outlines[this.currentMood]);
    this.tail = Array.from({ length: tailSamples }, (_, i) => spec.tail(i / (tailSamples - 1), 0));
    this.eyes = { ...spec.eyes };
    this.tilt = spec.tilt;
    this.tailReveal = spec.tailReveal;
  }

  get mood(): SofyMood {
    return this.currentMood;
  }

  setMood(mood: SofyMood): void {
    this.currentMood = mood;
  }

  /** 马上眨一下眼（开屏落地、他点了一下时用），之后照常隔几秒眨一次。 */
  blinkNow(): void {
    this.blinkStart = null;
    this.blinkAt = Number.NEGATIVE_INFINITY;
  }

  /** now 是秒。减弱动态时没有呼吸、眨眼、张望，换状态直接到位。 */
  advance(now: number, reduceMotion: boolean): SofyFrame {
    const dt = Math.min(Math.max(now - (this.lastTime ?? now), 0), 0.1);
    this.lastTime = now;
    const mood = this.currentMood;
    const spec = poseSpec(mood, this.shape);
    const t = reduceMotion ? 0 : now;
    const k = reduceMotion ? 1 : ease(0.12, dt);
    const eyeK = reduceMotion ? 1 : ease(0.16, dt);

    const target = this.outlines[mood];
    this.body.forEach((p, i) => {
      const goal = target[i] ?? p;
      p.x += (goal.x - p.x) * k;
      p.y += (goal.y - p.y) * k;
    });
    const last = tailSamples - 1;
    this.tail.forEach((p, i) => {
      const goal = spec.tail(i / last, t);
      p.x += (goal.x - p.x) * k;
      p.y += (goal.y - p.y) * k;
    });
    this.tilt += (spec.tilt - this.tilt) * k;
    this.tailReveal += (spec.tailReveal - this.tailReveal) * k;

    let sx = 1;
    let sy = 1;
    let hopTarget = 0;
    if (!reduceMotion) {
      const breath = Math.sin(t * 1.7) * 0.018;
      sy = 1 + breath;
      sx = 1 - breath * 0.6;
      if (spec.talks) {
        const q = Math.abs(Math.sin(t * 7.5)) * (0.6 + 0.4 * Math.sin(t * 2.3));
        sy *= 1 - 0.05 * q;
        sx *= 1 + 0.035 * q;
      }
      if (spec.hops) {
        const phase = (t * 1.6) % 1;
        if (phase < 0.62) {
          hopTarget = -Math.sin((phase / 0.62) * Math.PI) * 20;
        } else {
          const squash = Math.sin(((phase - 0.62) / 0.38) * Math.PI);
          sy *= 1 - 0.1 * squash;
          sx *= 1 + 0.07 * squash;
        }
      }
    }
    this.hop += (hopTarget - this.hop) * (reduceMotion ? 1 : ease(0.5, dt));

    if (!reduceMotion && mood === "idle") {
      if (this.glanceAt === null) this.glanceAt = now + 3;
      if (now > this.glanceAt) {
        this.glance =
          this.random() < 0.45 ? { x: 0, y: 0 } : { x: -8 + 16 * this.random(), y: -4 + 8 * this.random() };
        this.glanceAt = now + 1.8 + 2.6 * this.random();
      }
    }
    const look = mood === "idle" ? this.glance : { x: 0, y: 0 };
    const goal = spec.eyes;
    const eye = this.eyes;
    eye.separation += (goal.separation - eye.separation) * eyeK;
    eye.y += (goal.y - eye.y) * eyeK;
    eye.rx += (goal.rx - eye.rx) * eyeK;
    eye.ry += (goal.ry - eye.ry) * eyeK;
    eye.smile += (goal.smile - eye.smile) * eyeK;
    eye.lookX += (goal.lookX + look.x - eye.lookX) * eyeK;
    eye.lookY += (goal.lookY + look.y - eye.lookY) * eyeK;

    let blink = 1;
    if (!reduceMotion) {
      if (this.blinkAt === null) this.blinkAt = now + 1.8;
      if (this.blinkStart === null && now > this.blinkAt) this.blinkStart = now;
      if (this.blinkStart !== null) {
        const p = (now - this.blinkStart) / 0.17;
        if (p < 1) {
          blink = Math.max(0.06, Math.abs(1 - 2 * p));
        } else {
          this.blinkStart = null;
          this.blinkAt = now + 2.3 + 3 * this.random();
        }
      }
    }

    const revealed = Math.round(this.tailReveal * this.tail.length);
    return {
      body: copy(this.body),
      tail: copy(this.tail.slice(0, revealed > 1 ? revealed : 0)),
      eyes: { ...eye },
      blink,
      tilt: this.tilt,
      scaleX: sx,
      scaleY: sy,
      hop: this.hop,
      time: t,
    };
  }
}

/** 静止的一帧（和 iPhone 的 SofyStill 一样按减弱动态走一帧）：不跑动画的地方用。 */
export function stillFrame(mood: SofyMood = "idle", shape: SofyShape = domeShape): SofyFrame {
  return new SofyRig({ shape, mood }).advance(0, true);
}

/** 图标里的眼神：定稿是瞟向右上，像被什么吸引了（正视太像证件照）。 */
export const iconPose = { look: { x: 12, y: -9 }, tilt: 0, eyeDrop: 0, separation: 1 } as const;

/** App 图标那一帧（SofyIcon.still）：放大的眼睛加上图标自己的眼神。网页的 favicon 也用它。 */
export function iconFrame(shape: SofyShape = domeShape): SofyFrame {
  const frame = stillFrame("idle", iconShape(shape));
  frame.eyes.lookX += iconPose.look.x;
  frame.eyes.lookY += iconPose.look.y;
  frame.eyes.y += iconPose.eyeDrop;
  frame.eyes.separation *= iconPose.separation;
  frame.tilt += iconPose.tilt;
  return frame;
}

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SofyStyle {
  /** 取景框，单位与 SofyRig 的坐标一致。 */
  viewBox: ViewBox;
  tailWidth: number;
  showsShadow: boolean;
}

export const sofyStyles = {
  /** 胶囊里的小尺寸：线条加粗，缩小后依然清楚。取景框收紧到身体（身体占宽度约 86%），顶上只留开心时蹦起来的高度。 */
  badge: { viewBox: { x: -84, y: -76, width: 168, height: 138 }, tailWidth: 13, showsShadow: false },
  /** 戴帽子的角色在胶囊里：头顶要给帽子让地方，用宽松的框。 */
  badgeWithHat: { viewBox: { x: -96, y: -90, width: 192, height: 162 }, tailWidth: 13, showsShadow: false },
  /** App 图标：正方形取景框收紧到身体（身体约占宽度 79%）；中心略往下，因为身体下宽上窄，视觉重心偏低。 */
  icon: { viewBox: { x: -91, y: -86, width: 182, height: 182 }, tailWidth: 8, showsShadow: false },
  /** 大图：欢迎页、个人页。身体底下有影子。 */
  portrait: { viewBox: { x: -115, y: -105, width: 230, height: 180 }, tailWidth: 8, showsShadow: true },
} as const satisfies Record<string, SofyStyle>;

/** 画路径的那几个方法：CanvasRenderingContext2D 本身就满足，也可以拼成 SVG 的 d。 */
export interface PathSink {
  moveTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  closePath(): void;
}

/**
 * 把身体的采样点连成光滑的闭合曲线：采样点之间用二次曲线过渡（以相邻两点的中点为端点、采样点为控制点），
 * 放大到图标尺寸也看不到折线。
 */
export function smoothClosed(points: readonly Point[], sink: PathSink): void {
  const count = points.length;
  if (count <= 2) return;
  const first = points[0]!;
  const last = points[count - 1]!;
  sink.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
  for (let i = 0; i < count; i++) {
    const p = points[i]!;
    const next = points[(i + 1) % count]!;
    sink.quadraticCurveTo(p.x, p.y, (p.x + next.x) / 2, (p.y + next.y) / 2);
  }
  sink.closePath();
}
