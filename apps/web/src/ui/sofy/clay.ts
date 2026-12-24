/**
 * Sofy 的黏土光影：照 apps/apple/Sofy/Character/SofyClay.swift 和 SofyClay.metal（顶栏、大图、开屏、图标都走它）。
 * 不建 3D 模型，把扁平的画糊开当成高度，从坡度算出每一点朝哪，再按黏土那套三色色阶、左上主光、右后方轮廓光、
 * 缎面光和极细的颗粒上色；眼睛成了微微鼓起的白珠子（身体是浅色时是墨色珠子），四周压下去一圈。
 *
 * iPhone 上是 SwiftUI 的 layerEffect，这里用 WebGL2，步骤一样：
 * 1. draw.ts 的 drawClayMasks 在 2D 画布上画出位置图（红：身形，绿：眼睛，蓝：挖掉眼睛的身体），传上来；
 * 2. 身形糊开 9、眼睛糊开 2（单位和 SofyRig 一致，身体宽约 144），身形再糊开到 26 当中间的大隆起；
 * 3. 逐像素按 SofyClay.metal 上色。参数都按 CSS 像素（iPhone 上的点）换算，所以顶栏的小胶囊和大图的光影一个样。
 * 糊开的图只要每单位一个格子（大隆起三个单位一格），和画布多大无关，所以大图也不贵。
 *
 * 一页上所有 Sofy 共用一个看不见的 WebGL 画布：画好一只就由调用方贴回它自己的画布上（drawImage），同时有几只也只占一个上下文。
 */
import type { ViewBox } from "@sofy/client/sofy/rig";

export interface ClayJob {
  /** drawClayMasks 画好的位置图，和输出一样大。 */
  masks: TexImageSource;
  /** 输出的像素宽高。 */
  width: number;
  height: number;
  box: ViewBox;
  /** 一个 CSS 像素几个物理像素。 */
  dpr: number;
  /** 身体的颜色，0…1 的 sRGB。 */
  ink: readonly [number, number, number];
  /** 身体是浅色（深色模式的墨色）时，白眼睛会看不见，改成墨色的珠子。 */
  darkEyes: boolean;
}

/** 糊开的半径（标准差），单位和 SofyRig 一致。 */
const bodyBlur = 9;
const eyeBlur = 2;
const domeBlur = 26;
/** 位置图比取景框四周多留的边：身形糊开以后会漫出取景框，边上不能当成到头了。 */
const margin = 32;

const vertex = `#version 300 es
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

const header = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;
`;

/** 第一遍：从位置图横着糊开，红（身形）和绿（眼睛）各用各的半径，顺便缩到每单位一个格子。取景框外面算空的。 */
const rowsFromMasks = `${header}
uniform sampler2D u_masks;
uniform vec4 u_box;
uniform vec2 u_origin;
uniform float u_density;
uniform vec2 u_sigma;
uniform int u_radius;

vec2 masksAt(vec2 at) {
  vec2 uv = (at - u_box.xy) / u_box.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec2(0.0);
  return texture(u_masks, uv).rg;
}

void main() {
  vec2 at = u_origin + gl_FragCoord.xy / u_density;
  vec2 inverse = 1.0 / max(u_sigma * u_sigma, vec2(1e-4));
  vec2 sum = vec2(0.0);
  vec2 total = vec2(0.0);
  for (int i = -u_radius; i <= u_radius; i++) {
    float d = float(i);
    vec2 w = exp(-0.5 * d * d * inverse);
    sum += w * masksAt(at + vec2(d / u_density, 0.0));
    total += w;
  }
  outColor = vec4(sum / total, 0.0, 1.0);
}`;

/** 竖着糊开（同样大小的两张图之间），红、绿各用各的半径。 */
const columns = `${header}
uniform sampler2D u_source;
uniform vec2 u_sigma;
uniform int u_radius;

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int rows = textureSize(u_source, 0).y;
  vec2 inverse = 1.0 / max(u_sigma * u_sigma, vec2(1e-4));
  vec2 sum = vec2(0.0);
  vec2 total = vec2(0.0);
  for (int i = -u_radius; i <= u_radius; i++) {
    float d = float(i);
    vec2 w = exp(-0.5 * d * d * inverse);
    int y = at.y + i;
    if (y >= 0 && y < rows) sum += w * texelFetch(u_source, ivec2(at.x, y), 0).rg;
    total += w;
  }
  outColor = vec4(sum / total, 0.0, 1.0);
}`;

/** 大隆起：在已经糊开 9 的身形上再横着糊开，缩到三个单位一格（两次高斯叠起来等于一次 26）。 */
const domeRows = `${header}
uniform sampler2D u_source;
uniform vec2 u_origin;
uniform vec2 u_sourceSize;
uniform float u_density;
uniform float u_sigma;
uniform int u_radius;

void main() {
  vec2 at = u_origin + gl_FragCoord.xy / u_density;
  float inverse = 1.0 / max(u_sigma * u_sigma, 1e-4);
  float sum = 0.0;
  float total = 0.0;
  for (int i = -u_radius; i <= u_radius; i++) {
    float d = float(i);
    float w = exp(-0.5 * d * d * inverse);
    vec2 uv = (at + vec2(d / u_density, 0.0) - u_origin) / u_sourceSize;
    if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) sum += w * texture(u_source, uv).r;
    total += w;
  }
  outColor = vec4(sum / total, 0.0, 0.0, 1.0);
}`;

/** 上色：逐行照 SofyClay.metal 的 sofyClay。position 是 CSS 像素（iPhone 上的点），y 向下。 */
const shade = `${header}
uniform sampler2D u_masks;
uniform sampler2D u_near;
uniform sampler2D u_dome;
uniform vec2 u_size;
uniform vec4 u_box;
uniform float u_scale;
uniform vec2 u_offset;
uniform vec2 u_origin;
uniform vec2 u_nearSize;
uniform vec2 u_domeSize;
uniform float u_dpr;
uniform vec3 u_ink;
uniform float u_darkEyes;

vec3 clayLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }

float clayHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

// 高度：身体糊开后开个根号（边上圆滚滚地落下去），再叠一个糊得更开的大隆起（中间也有起伏），眼睛再鼓一点点。
float clayHeight(vec2 at) {
  vec2 near = texture(u_near, (at - u_origin) / u_nearSize).rg;
  float wide = texture(u_dome, (at - u_origin) / u_domeSize).r;
  return sqrt(clamp(near.r, 0.0, 1.0)) * 0.6 + smoothstep(0.0, 0.9, wide) * 0.26 + smoothstep(0.0, 1.0, near.g) * 0.14;
}

// 每个颜色的三色色阶（sRGB）：亮面往暖奶油色提，暗面压暗并且更饱和、更暖。
struct Ramp { vec3 base; vec3 light; vec3 deep; };

Ramp clayRamp(vec3 drawn) {
  vec3 cream = vec3(1.0, 0.97, 0.92);
  float luma = dot(drawn, vec3(0.299, 0.587, 0.114));
  Ramp ramp;
  ramp.base = drawn + (cream - drawn) * 0.07 * (1.0 - luma);
  ramp.light = ramp.base + (cream - ramp.base) * 0.26;
  vec3 deep = ramp.base * mix(0.22, 0.74, smoothstep(0.1, 0.95, luma));
  float gray = dot(deep, vec3(0.299, 0.587, 0.114));
  ramp.deep = clamp(mix(vec3(gray), deep, 1.2) * vec3(1.0, 0.985, 0.955), 0.0, 1.0);
  return ramp;
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  vec3 masks = texture(u_masks, pixel / u_size).rgb;
  float bodyAlpha = masks.b;
  float eyeAlpha = masks.g;
  float alpha = eyeAlpha + bodyAlpha * (1.0 - eyeAlpha);
  if (alpha < 0.003) {
    outColor = vec4(0.0);
    return;
  }

  // 一个单位多少点。求坡度的步长取 1.6 个单位（太小时至少一个点）。
  vec2 position = pixel / u_dpr;
  float unit = u_scale / u_dpr;
  float stepPoints = max(1.6 * unit, 1.0);
  float stepUnits = stepPoints / unit;
  vec2 at = u_box.xy + (pixel - u_offset) / u_scale;
  float hc = clayHeight(at);
  float hr = clayHeight(at + vec2(stepUnits, 0.0));
  float hl = clayHeight(at - vec2(stepUnits, 0.0));
  float hd = clayHeight(at + vec2(0.0, stepUnits));
  float hu = clayHeight(at - vec2(0.0, stepUnits));
  // 换算到每单位的坡度；屏幕 y 朝下，法线的 y 朝上。顶栏那么小的时候再鼓一点，不然几个像素看不出起伏。
  float strength = mix(110.0, 80.0, smoothstep(0.25, 1.0, unit));
  float slope = strength * unit / (2.0 * stepPoints);
  vec3 n = normalize(vec3(-(hr - hl) * slope, (hd - hu) * slope, 1.0));
  // 曲率：凸起的棱是负数。
  float curve = (hr + hl + hd + hu - 4.0 * hc) / (stepPoints * stepPoints) * unit * unit;

  vec2 near = texture(u_near, (at - u_origin) / u_nearSize).rg;
  float blurredBody = near.r;
  float blurredEye = near.g;
  vec3 key = normalize(vec3(-0.6, 0.85, 0.5));
  vec3 rimDir = normalize(vec3(0.75, 0.35, -0.55));
  float lit = clamp((dot(n, key) + 0.2) / 1.2, 0.0, 1.0);
  lit *= mix(0.4, 1.0, smoothstep(0.1, 0.8, blurredBody));
  // 眼睛四周压下去一圈：靠眼睛的那一侧最深，往外慢慢回来。
  float crease = smoothstep(0.02, 0.5, blurredEye) * (1.0 - smoothstep(0.0, 0.6, eyeAlpha));
  lit *= 1.0 - 0.32 * crease;

  Ramp body = clayRamp(u_ink);
  Ramp eye;
  if (u_darkEyes > 0.5) {
    eye.base = vec3(0.137, 0.137, 0.149); eye.light = vec3(0.32, 0.31, 0.30); eye.deep = vec3(0.035, 0.035, 0.045);
  } else {
    eye.base = vec3(0.953, 0.937, 0.906); eye.light = vec3(1.0); eye.deep = vec3(0.70, 0.67, 0.62);
  }
  float eyeShare = eyeAlpha / alpha;
  vec3 base = clayLinear(mix(body.base, eye.base, eyeShare));
  vec3 light = clayLinear(mix(body.light, eye.light, eyeShare));
  vec3 deep = clayLinear(mix(body.deep, eye.deep, eyeShare));

  vec3 color = mix(deep, base, smoothstep(0.05, 0.55, lit));
  color = mix(color, light, smoothstep(0.5, 1.0, lit));
  color += base * (1.0 - lit) * 0.07;
  // 缎面：左上一片很宽很淡的光泽，不是塑料的亮点。
  float sheen = pow(clamp(dot(n, normalize(key + vec3(0.0, 0.0, 1.0))), 0.0, 1.0), 6.0);
  color += vec3(1.0, 0.96, 0.88) * sheen * 0.06 * smoothstep(0.3, 0.9, blurredBody);
  // 轮廓光：右后方一道，把外形从背景里勾出来。
  float facing = 1.0 - n.z;
  color += mix(light, vec3(1.0), 0.5) * facing * facing * clamp(dot(n, rimDir) + 0.25, 0.0, 1.0) * 0.6;
  // 凸起的棱亮一点，像手捏出来的边。
  color *= 1.0 + 0.5 * clamp(-curve * 6.0 - 0.05, 0.0, 0.6) * (0.4 + 0.6 * lit);
  // 手捏的颗粒：大约一个点一粒。
  float grain = clayHash(floor(position * 1.5)) * 0.6 + clayHash(floor(position * 4.0)) * 0.4;
  color *= 1.0 + (grain - 0.5) * 0.05;

  color = pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2));
  outColor = vec4(color * alpha, alpha);
}`;

interface Program {
  program: WebGLProgram;
  locations: Map<string, WebGLUniformLocation | null>;
}

interface Target {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}

interface Resources {
  rows: Program;
  columns: Program;
  domeRows: Program;
  shade: Program;
  vao: WebGLVertexArrayObject;
  masks: WebGLTexture;
  nearRows: Target;
  near: Target;
  domeRowsTarget: Target;
  dome: Target;
}

export class ClayRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private resources: Resources | null = null;
  /** 糊开的图用半精度浮点：8 位的高度图求坡度会出一圈圈波纹。不支持就退回 8 位（iPhone 上也是 8 位）。 */
  private float: boolean;

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    this.float = gl.getExtension("EXT_color_buffer_float") !== null;
    this.resources = this.build();
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.resources = null;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.float = gl.getExtension("EXT_color_buffer_float") !== null;
      this.resources = this.tryBuild();
    });
  }

  static create(): ClayRenderer | null {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      // 画完一只马上被 drawImage 读走；留着缓冲，读的时机不受浏览器合成的影响。
      preserveDrawingBuffer: true,
      powerPreference: "low-power",
      // 没有显卡、用软件模拟 WebGL 时（虚拟机、远程桌面、显卡被浏览器拉黑），一帧要几百毫秒，整页跟着卡；这时直接退回扁平画法。
      failIfMajorPerformanceCaveat: true,
    });
    if (!gl) return null;
    if (softwareRenderer(gl)) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return null;
    }
    try {
      return new ClayRenderer(canvas, gl);
    } catch (error) {
      if (import.meta.env?.DEV) console.warn("Sofy 的黏土光影用不了，退回扁平画法", error);
      return null;
    }
  }

  /** 现在能不能画（上下文丢了、还没恢复时不能）。 */
  get ready(): boolean {
    return this.resources !== null && !this.gl.isContextLost();
  }

  /**
   * 画一帧，结果在 this.canvas 左下角 width×height 那块（drawImage 的源区域是 0, canvas.height - height）。
   * 画不了返回 false，调用方退回扁平画法。
   */
  render(job: ClayJob): boolean {
    const gl = this.gl;
    const r = this.resources;
    if (!r || gl.isContextLost()) return false;
    const { width, height, box } = job;
    if (this.canvas.width < width || this.canvas.height < height) {
      this.canvas.width = Math.max(this.canvas.width, width);
      this.canvas.height = Math.max(this.canvas.height, height);
    }

    gl.bindVertexArray(r.vao);
    this.sample(0, r.masks);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, job.masks);

    // 一个单位几个像素，和 draw.ts 的 placeViewBox 一致（等比、居中）。
    const scale = Math.min(width / box.width, height / box.height);
    const offsetX = (width - box.width * scale) / 2;
    const offsetY = (height - box.height * scale) / 2;
    const density = Math.min(1, scale);
    const domeDensity = density / 3;
    const originX = box.x - margin;
    const originY = box.y - margin;
    const regionWidth = box.width + margin * 2;
    const regionHeight = box.height + margin * 2;
    const nearWidth = Math.ceil(regionWidth * density);
    const nearHeight = Math.ceil(regionHeight * density);
    const domeWidth = Math.ceil(regionWidth * domeDensity);
    const domeHeight = Math.ceil(regionHeight * domeDensity);
    const nearSigma = [bodyBlur * density, eyeBlur * density] as const;
    const nearRadius = Math.ceil(3 * nearSigma[0]);
    // 两次高斯叠起来，标准差按平方加：9 再糊开这么多就是 26。
    const domeSigma = Math.sqrt(domeBlur * domeBlur - bodyBlur * bodyBlur) * domeDensity;
    const domeRadius = Math.ceil(3 * domeSigma);

    this.bind(r.nearRows, nearWidth, nearHeight);
    this.use(r.rows, (set) => {
      set.int("u_masks", 0);
      set.vec4("u_box", box.x, box.y, box.width, box.height);
      set.vec2("u_origin", originX, originY);
      set.float("u_density", density);
      set.vec2("u_sigma", nearSigma[0], nearSigma[1]);
      set.int("u_radius", nearRadius);
    });

    this.bind(r.near, nearWidth, nearHeight);
    this.sample(1, r.nearRows.texture);
    this.use(r.columns, (set) => {
      set.int("u_source", 1);
      set.vec2("u_sigma", nearSigma[0], nearSigma[1]);
      set.int("u_radius", nearRadius);
    });

    this.bind(r.domeRowsTarget, domeWidth, domeHeight);
    this.sample(1, r.near.texture);
    this.use(r.domeRows, (set) => {
      set.int("u_source", 1);
      set.vec2("u_origin", originX, originY);
      set.vec2("u_sourceSize", nearWidth / density, nearHeight / density);
      set.float("u_density", domeDensity);
      set.float("u_sigma", domeSigma);
      set.int("u_radius", domeRadius);
    });

    this.bind(r.dome, domeWidth, domeHeight);
    this.sample(1, r.domeRowsTarget.texture);
    this.use(r.columns, (set) => {
      set.int("u_source", 1);
      set.vec2("u_sigma", domeSigma, domeSigma);
      set.int("u_radius", domeRadius);
    });

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    this.sample(1, r.near.texture);
    this.sample(2, r.dome.texture);
    const [red, green, blue] = job.ink;
    this.use(r.shade, (set) => {
      set.int("u_masks", 0);
      set.int("u_near", 1);
      set.int("u_dome", 2);
      set.vec2("u_size", width, height);
      set.vec4("u_box", box.x, box.y, box.width, box.height);
      set.float("u_scale", scale);
      set.vec2("u_offset", offsetX, offsetY);
      set.vec2("u_origin", originX, originY);
      set.vec2("u_nearSize", nearWidth / density, nearHeight / density);
      set.vec2("u_domeSize", domeWidth / domeDensity, domeHeight / domeDensity);
      set.float("u_dpr", job.dpr);
      set.vec3("u_ink", red, green, blue);
      set.float("u_darkEyes", job.darkEyes ? 1 : 0);
    });
    gl.bindVertexArray(null);
    return true;
  }

  private tryBuild(): Resources | null {
    try {
      return this.build();
    } catch {
      return null;
    }
  }

  private build(): Resources {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    const masks = this.texture();
    if (!vao) throw new Error("WebGL2 没有顶点数组");
    const resources: Resources = {
      rows: this.program(rowsFromMasks),
      columns: this.program(columns),
      domeRows: this.program(domeRows),
      shade: this.program(shade),
      vao,
      masks,
      nearRows: this.target(),
      near: this.target(),
      domeRowsTarget: this.target(),
      dome: this.target(),
    };
    // 半精度浮点的帧缓冲不齐全时退回 8 位。
    this.bind(resources.near, 4, 4);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      if (!this.float) throw new Error("帧缓冲不可用");
      this.float = false;
      resources.near.width = 0;
      this.bind(resources.near, 4, 4);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("帧缓冲不可用");
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return resources;
  }

  private texture(): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture();
    if (!texture) throw new Error("建不了纹理");
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  private target(): Target {
    const gl = this.gl;
    const texture = this.texture();
    const framebuffer = gl.createFramebuffer();
    if (!framebuffer) throw new Error("建不了帧缓冲");
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, framebuffer, width: 0, height: 0 };
  }

  /** 把纹理放到第几号采样单元上。 */
  private sample(unit: number, texture: WebGLTexture): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
  }

  /** 画到这张图上；尺寸变了先重新分配（只在取景框或缩放变了时发生）。 */
  private bind(target: Target, width: number, height: number): void {
    const gl = this.gl;
    if (target.width !== width || target.height !== height) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      if (this.float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      target.width = width;
      target.height = height;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, width, height);
  }

  private use(program: Program, configure: (set: UniformSetter) => void): void {
    const gl = this.gl;
    gl.useProgram(program.program);
    const at = (name: string): WebGLUniformLocation | null => {
      if (!program.locations.has(name)) program.locations.set(name, gl.getUniformLocation(program.program, name));
      return program.locations.get(name) ?? null;
    };
    configure({
      int: (name, value) => gl.uniform1i(at(name), value),
      float: (name, value) => gl.uniform1f(at(name), value),
      vec2: (name, x, y) => gl.uniform2f(at(name), x, y),
      vec3: (name, x, y, z) => gl.uniform3f(at(name), x, y, z),
      vec4: (name, x, y, z, w) => gl.uniform4f(at(name), x, y, z, w),
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private program(fragment: string): Program {
    const gl = this.gl;
    const compile = (type: number, source: string): WebGLShader => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("建不了着色器");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(gl.getShaderInfoLog(shader) ?? "着色器编译失败");
      }
      return shader;
    };
    const program = gl.createProgram();
    if (!program) throw new Error("建不了着色程序");
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getProgramInfoLog(program) ?? "着色程序链接失败");
    }
    return { program, locations: new Map() };
  }
}

interface UniformSetter {
  int(name: string, value: number): void;
  float(name: string, value: number): void;
  vec2(name: string, x: number, y: number): void;
  vec3(name: string, x: number, y: number, z: number): void;
  vec4(name: string, x: number, y: number, z: number, w: number): void;
}

/**
 * 软件模拟的 WebGL（SwiftShader、llvmpipe、WARP）：上面的 failIfMajorPerformanceCaveat 不是每个浏览器都认，
 * 无头 Chrome 就照样给 SwiftShader 的上下文，九只 Sofy 一帧半秒多。认出来就不用黏土。
 * Firefox 的 RENDERER 直接是显卡名；Chrome、Safari 只给 "WebKit WebGL"，要从调试扩展里取。
 */
function softwareRenderer(gl: WebGL2RenderingContext): boolean {
  let renderer = String(gl.getParameter(gl.RENDERER) ?? "");
  if (/^webkit webgl$/i.test(renderer)) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? "");
  }
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
}

let shared: ClayRenderer | null | undefined;

/** 一页共用的那一个；没有 WebGL2、或者上下文丢了还没恢复时是 null。 */
export function sharedClay(): ClayRenderer | null {
  if (shared === undefined) shared = ClayRenderer.create();
  return shared?.ready ? shared : null;
}
