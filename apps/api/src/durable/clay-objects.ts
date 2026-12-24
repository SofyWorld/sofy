import { DurableObject } from "cloudflare:workers";
import { lintObject, SHAPES } from "../domains/world/clay-lint.ts";
import { streamChat, type Usage } from "../platform/llm.ts";
import { runMigrations } from "@sofy/sql";
import { storageDb } from "../platform/migrations.ts";
import { OBJECT_LIBRARY_MIGRATIONS } from "./schemas.ts";
import { accountMeter } from "./spend-gate.ts";
import { log } from "../platform/log.ts";

/**
 * 黏土物件表。物件由代码渲染（App 里的 Goop.metal），模型只写几行描述；
 * 库里没有的东西第一次用到时让模型按模板写一件，存起来所有人共用，同一样东西只写一次。
 * 写法、模板和规矩，这里的提示词和它保持一致。全局一个实例。
 */

const PROMPT = `你给 App 写黏土物件。物件由代码渲染成哑光黏土贴纸：材质、光、白边、取景都由代码定，你只写形状。
只输出物件的描述行：第一行写「# 认得出靠：……」，列出这东西靠哪两三个特征被认出来，后面每个特征都要做出来。不要解释，不要代码块。

## 格式
一行一块形状，写错的一行会被跳过。整件东西大约放在 2 个单位见方的盒子里，y 朝上，z 朝向镜头。尺寸写全长（直径、全高）。
- box 宽 高 深 [round 圆角]：盒子、书、车身
- blob 宽 高 深：头、伞盖、面包、眼睛
- cylinder 直径 高 [round 圆角]：杯子、轮子、盘子（竖着）
- ring 直径 粗：蝴蝶结、杯沿、把手（平放）
- capsule 粗 长：腿、枝、杆（竖着）
- arc 直径 粗 角度：弯的把手、拱（拱形朝上）
- cone 底径 顶径 高 [round 圆角]：耳朵、花盆、帽子
可选：at x y z 位置；turn x y z 旋转（度，z 正数逆时针）；melt 和前面融多少（默认 0.08，0 是硬接）；carve 0.03 从前面挖掉。
开头可以写 pose x y z（整件怎么摆，扁的东西用 pose 40 0 0 斜着立起来）和 view 水平角 俯角（相机角度，默认 30 -20）。
颜色只有：red yellow blue purple green cream ink brown white。

## 模板（能套就套，第一行之后写一行 @模板 键=值，后面可以再加最多 3 行改动；套不上才从零写）
- @animal 动物的头，可带小身子：color；ears=pointy|round|floppy|long；earcolor；snout 嘴套色；nose；body=yes
- @vehicle 车：color；kind=car|bus|truck；windows；wheels；cargo
- @container 杯子碗花盆：color；kind=cup|mug|bowl|pot；band 杯沿色；fill=coffee|soup|plant|none 或一个颜色；saucer=no
- @stick 顶上一团底下一根杆（伞、蘑菇、棒棒糖、树、话筒）：top=canopy|dome|ball|cone；color；stick；hook=yes；dots 斑点色
- @box 礼物、快递：color；ribbon 带子色或 none；bow=no
- @slab 扁的东西斜着立（书、手机、卡片、画框）：kind=book|phone|card|frame；color；face；accent
- @stack 一层层叠的吃的（汉堡、蛋糕、三明治）：layers 从上到下的颜色逗号隔开；shape=bun|cake；candle=yes
- @plant 盆栽：kind=cactus|leafy|flower；pot；color；petal；center
- @person 人：hair=short|bun|long；haircolor；skin；shirt
- @device 电子产品小家电：kind=laptop|camera|lamp|speaker；color；face；trim

## 规矩
1. 一体：主体之间 melt 0.1 到 0.16，贴上去的点缀 0.01 到 0.03。
2. 胖：像手捏的玩具，头大腿短轮子大把手粗；长杆不细于 0.22。
3. 大块面，不细碎：从零写最多 6 块；最大一边不到 0.24 的小零件整件最多 4 个；芝麻、琴弦、纹理、刻度一律不做。最多三个颜色。
4. 少转：能对称摆就不转；必须转时只转 z，左右对称各转一次。
5. 正面朝 z：脸、车灯、书页朝镜头。

## 范例
# 认得出靠：圆脑袋、两只尖耳朵、白嘴套和两颗黑眼睛
blob 1.4 1.15 1.1 yellow
cone 0.42 0.04 0.5 round 0.06 at -0.42 0.55 0 turn 0 0 18 yellow melt 0.08
cone 0.42 0.04 0.5 round 0.06 at 0.42 0.55 0 turn 0 0 -18 yellow melt 0.08
blob 0.62 0.38 0.3 at 0 -0.16 0.44 cream melt 0.06
blob 0.13 0.16 0.08 at -0.27 0.1 0.5 ink melt 0.01
blob 0.13 0.16 0.08 at 0.27 0.1 0.5 ink melt 0.01

# 认得出靠：方盒子、十字带子、顶上的蝴蝶结
@box color=red ribbon=yellow

# 认得出靠：圆鼓鼓的伞盖、弯钩伞柄
@stick top=canopy color=red stick=cream hook=yes`;

/** 模型的回答里只留描述行，去掉代码块的围栏和空行。 */
function cleanSpec(answer: string): string {
  return answer
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("```"))
    .join("\n");
}

async function ask(env: Env, messages: { role: "system" | "user" | "assistant"; content: string }[], meter?: (usage: Usage) => void): Promise<string> {
  let answer = "";
  for await (const event of streamChat(env.SOFY_MODEL, env, { messages, noThinking: true, effort: "low", signal: AbortSignal.timeout(20_000), ...(meter ? { meter } : {}) })) {
    if (event.type === "text") answer += event.text;
  }
  return cleanSpec(answer);
}

/** 写一件：先写，代码检查有问题就回给它改一轮。 */
export async function writeObject(env: Env, name: string, hint?: string, meter?: (usage: Usage) => void): Promise<string> {
  const request = hint ? `写一件：${name}（${hint}）` : `写一件：${name}`;
  const messages: { role: "system" | "user" | "assistant"; content: string }[] = [
    { role: "system", content: PROMPT },
    { role: "user", content: request },
  ];
  const first = await ask(env, messages, meter);
  const issues = lintObject(first);
  if (issues.length === 0) return first;
  messages.push({ role: "assistant", content: first }, { role: "user", content: `检查出这些问题，改好后输出完整的描述行：\n- ${issues.join("\n- ")}` });
  const revised = await ask(env, messages, meter);
  return revised.split("\n").some((line) => line.startsWith("@") || SHAPES.has(line.split(" ")[0] ?? "")) ? revised : first;
}

/** 同时最多写几件：再多的这次先不给，挡一下子要几百件的刷法。 */
const MAX_WRITING = 4;

export class ObjectLibrary extends DurableObject<Env> {
  /** 正在写的：同一件东西几个人同时要，只写一次。 */
  private pending = new Map<string, Promise<string | null>>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    runMigrations(storageDb(ctx.storage), OBJECT_LIBRARY_MIGRATIONS);
  }

  /** 取一件；没有就让模型写一件存起来。写不出来返回 null，App 那边就不放物件。写的钱算在要它的这个人头上（userId），额度用完就不写。 */
  async object(name: string, userId: string, hint?: string): Promise<string | null> {
    const rows = this.ctx.storage.sql.exec<{ spec: string }>("SELECT spec FROM objects WHERE name = ?", name).toArray();
    if (rows[0]) return rows[0].spec;
    const running = this.pending.get(name);
    if (running) return running;
    if (this.pending.size >= MAX_WRITING) return null;
    const job = (async () => {
      try {
        const spec = await writeObject(this.env, name, hint, await accountMeter(this.env, "object", userId, (promise) => this.ctx.waitUntil(promise)));
        if (!spec) return null;
        this.ctx.storage.sql.exec(
          "INSERT OR REPLACE INTO objects (name, spec, hint, model, created_at) VALUES (?, ?, ?, ?, ?)",
          name,
          spec,
          hint ?? null,
          this.env.SOFY_MODEL,
          new Date().toISOString(),
        );
        return spec;
      } catch (error) {
        log.warn("objects.write_failed", { object: name }, error);
        return null;
      } finally {
        this.pending.delete(name);
      }
    })();
    this.pending.set(name, job);
    return job;
  }

  /** 设计上看着不好的，开发时直接改那几行（/admin/objects）。 */
  replace(name: string, spec: string): void {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO objects (name, spec, hint, model, created_at) VALUES (?, ?, NULL, 'hand', ?)",
      name,
      spec,
      new Date().toISOString(),
    );
  }

  list(): { name: string; spec: string; model: string; created_at: string }[] {
    return this.ctx.storage.sql.exec<{ name: string; spec: string; model: string; created_at: string }>("SELECT name, spec, model, created_at FROM objects ORDER BY created_at DESC").toArray();
  }
}
