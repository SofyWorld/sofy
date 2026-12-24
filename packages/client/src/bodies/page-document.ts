/**
 * Sofy 排的卡装进网页的那一页（照 iPhone 的 Design/PageCard.swift 里的 PageDocument）：
 * 后端 /cards/runtime 给的模板库、引擎和样式，加上这张卡的数据和装卡的脚本，拼成一整页，交给沙盒 iframe 的 srcdoc。
 * 和 iPhone 一字不差的地方：网页宽 = 卡宽 + 40、上留 40 给贴纸、下留 32 给投影，数据的键排好序，装卡脚本（清洗、绘制、量尺寸、
 * 按钮、第一次触碰、高度、展开、坏图、可玩出错）。不同的只有和外面说话的那一句：iPhone 是 webkit.messageHandlers，
 * 这里是 parent.postMessage；iPhone 由 WKWebView 自己接住的几件事（链接交给浏览器、长按菜单、要模板）在后面另加一段脚本。
 * 不碰 DOM，测试直接跑。
 */

export interface CardRuntimeScript {
  version: string;
  js: string;
  css: string;
  /** 卡的设计宽度（CSS 像素），老后端不给就是 360。 */
  cardWidth?: number;
}

/** 卡上面留给卡角贴纸的高度，下面留给投影的高度。 */
export const PAD_TOP = 40;
export const PAD_BOTTOM = 32;

/** 网页的 CSS 宽度：卡的设计宽度（模板库说了算），左右各留 20。 */
export function documentWidth(runtime: Pick<CardRuntimeScript, "cardWidth"> | null | undefined): number {
  return (runtime?.cardWidth ?? 360) + 40;
}

/** 键排好序的 JSON（每一层都排）：同一张卡每次拼出来的网页一字不差，界面刷新时才不会重新装一遍。 */
export function sortedJSON(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) sorted[key] = sortKeys((value as Record<string, unknown>)[key]);
    return sorted;
  }
  return value;
}

export interface PagePayload {
  ask: string;
  spec: Record<string, unknown>;
  assets?: Record<string, unknown>[];
  mine?: Record<string, unknown>;
  /** 卡上相对路径的图（covers/…、media/…）按它补全，结尾带 /。 */
  base: string;
  /** 卡里可玩的部分出错时替换它的那行小字（按界面语言给）。 */
  playFailed: string;
}

/**
 * 拼出整页。assetBase 是 <base href>：卡片样式里的宋体（NotoSerifSC-Black.otf）和物件贴纸（obj/*.webp）按它找，
 * 网页版放在自己的 /cards/ 下（iPhone 是 App 包的资源目录）。
 */
export function pageDocumentHTML(runtime: CardRuntimeScript, payload: PagePayload, options: { lang: string; assetBase: string }): string {
  const json = sortedJSON({
    ask: payload.ask,
    assets: payload.assets ?? [],
    base: payload.base,
    mine: payload.mine ?? null,
    playFailed: payload.playFailed,
    spec: payload.spec,
  });
  // 嵌进 <script> 的 JSON 不能出现 </script>：所有 < 都写成 <（和后端 preview.ts 一样，比只换 </ 更稳）。
  const safeJSON = json.replace(/</g, "\\u003c");
  const safeJS = runtime.js.replaceAll("</script", "<\\/script");
  const width = documentWidth(runtime);
  return `<!doctype html><html lang="${escapeAttribute(options.lang)}"><head><meta charset="utf-8">
<base href="${escapeAttribute(options.assetBase)}">
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
<style>${runtime.css}
html,body{margin:0;background:transparent;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%}
body{width:${Math.round(width)}px;box-sizing:border-box;padding:${PAD_TOP}px 20px ${PAD_BOTTOM}px;overflow:hidden}
.acts span{cursor:pointer}
</style></head><body><div id="host"></div>
<script>window.__page=${safeJSON};</script>
<script>${safeJS}
${MOUNT_SCRIPT}</script>
<script>${BRIDGE_SCRIPT}</script></body></html>`;
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** 装卡：清洗、绘制、量尺寸（引擎做），再接上按钮、第一次触碰、高度、可玩出错这几件事。和 iPhone 的 mountScript 只差 post 那一句。 */
export const MOUNT_SCRIPT = String.raw`(function(){
  const P=window.__page,host=document.getElementById("host");
  const post=m=>{try{parent.postMessage(Object.assign({sofyPage:1},m),"*")}catch(e){}};
  const assets=(P.assets||[]).map(a=>a&&a.src&&!/^https?:/.test(a.src)&&P.base?Object.assign({},a,{src:P.base+a.src}):a);
  let o;
  try{o=Sofy.clean(P.spec,assets,P.mine?[P.mine]:[]);host.innerHTML=Sofy.render(o);Sofy.finish(host,o)}
  catch(e){post({failed:String(e&&e.message||e)});return}
  window.sofyDistill=()=>{try{return Sofy.distill(o,{ask:P.ask})}catch(e){return null}};
  const report=()=>post({height:Math.ceil(document.body.getBoundingClientRect().height)});
  host.querySelectorAll(".ev img").forEach(img=>img.addEventListener("error",()=>{const ev=img.closest(".ev");if(ev)ev.remove();report()}));
  host.querySelectorAll(".acts span").forEach(b=>b.addEventListener("click",()=>post({act:b.textContent.trim()})));
  let touched=false;const first=()=>{if(touched)return;touched=true;post({touch:true})};
  document.addEventListener("click",first,{capture:true});
  host.querySelectorAll(".more").forEach(m=>m.addEventListener("click",()=>{host.querySelectorAll("[hidden]").forEach(x=>x.hidden=false);m.remove();report()}));
  addEventListener("blur",()=>{if(document.activeElement&&document.activeElement.tagName==="IFRAME")first()});
  addEventListener("message",e=>{const d=e.data;if(!d||d.sofyPlay!=="error")return;
    host.querySelectorAll("iframe.play").forEach(f=>{if(f.contentWindow===e.source){const n=document.createElement("p");n.className="t-note";n.textContent=P.playFailed;f.replaceWith(n);report()}})});
  new ResizeObserver(report).observe(document.body);
  if(document.fonts)document.fonts.ready.then(report);
  addEventListener("load",report);report();
  const imgs=[...document.images].map(i=>i.complete?Promise.resolve():new Promise(r=>{i.addEventListener("load",r);i.addEventListener("error",r);setTimeout(r,4000)}));
  Promise.all([document.fonts?document.fonts.ready:null,...imgs]).then(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{report();post({ready:true})})));
})();`;

/**
 * 网页版另加的一段：iPhone 上这几件由 WKWebView 自己接住。
 * 链接不在卡里跳走，交给外面用新标签页打开；右键、长按（手指按住 0.42 秒不动）把菜单（好看 / 不要这样）的位置报出去；
 * 外面要这张卡抽出来的模板时，回一份。
 */
export const BRIDGE_SCRIPT = String.raw`(function(){
  const post=m=>{try{parent.postMessage(Object.assign({sofyPage:1},m),"*")}catch(e){}};
  document.addEventListener("click",e=>{const a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a)return;e.preventDefault();
    if(!(a.getAttribute("href")||"").startsWith("#"))post({open:a.href})});
  let held=null,swallow=false,touchMenuAt=0;
  const menu=(x,y)=>post({menu:{x:x,y:y}});
  const drop=()=>{if(held){clearTimeout(held.t);held=null}};
  document.addEventListener("contextmenu",e=>{e.preventDefault();drop();if(Date.now()-touchMenuAt<1000)return;menu(e.clientX,e.clientY)});
  document.addEventListener("pointerdown",e=>{swallow=false;if(e.pointerType!=="touch")return;const x=e.clientX,y=e.clientY;
    held={x:x,y:y,t:setTimeout(()=>{held=null;swallow=true;touchMenuAt=Date.now();menu(x,y)},420)}});
  document.addEventListener("pointermove",e=>{if(held&&Math.hypot(e.clientX-held.x,e.clientY-held.y)>8)drop()});
  document.addEventListener("pointerup",drop);document.addEventListener("pointercancel",drop);
  window.addEventListener("click",e=>{if(swallow){swallow=false;e.preventDefault();e.stopPropagation()}},true);
  addEventListener("message",e=>{const d=e.data;if(e.source!==parent||!d||d.sofyDistill===undefined)return;
    let v=null;try{v=window.sofyDistill?window.sofyDistill():null}catch(err){v=null}
    post({distilled:v===undefined?null:v,request:d.sofyDistill})});
})();`;

/** 卡片网页报回来的一句话。认不出来的是 null。 */
export type PageMessage =
  | { kind: "height"; height: number }
  | { kind: "ready" }
  | { kind: "act"; text: string }
  | { kind: "touch" }
  | { kind: "failed"; reason: string }
  | { kind: "open"; href: string }
  | { kind: "menu"; x: number; y: number }
  | { kind: "distilled"; request: number; value: unknown };

export function readPageMessage(data: unknown): PageMessage | null {
  if (!data || typeof data !== "object" || (data as { sofyPage?: unknown }).sofyPage !== 1) return null;
  const message = data as Record<string, unknown>;
  if (typeof message.height === "number" && message.height > 0) return { kind: "height", height: message.height };
  if (message.ready !== undefined) return { kind: "ready" };
  if (typeof message.act === "string" && message.act !== "") return { kind: "act", text: message.act };
  if (message.touch !== undefined) return { kind: "touch" };
  if (typeof message.failed === "string") return { kind: "failed", reason: message.failed };
  if (typeof message.open === "string") return { kind: "open", href: message.open };
  const menu = message.menu as { x?: unknown; y?: unknown } | undefined;
  if (menu && typeof menu.x === "number" && typeof menu.y === "number") return { kind: "menu", x: menu.x, y: menu.y };
  if (typeof message.request === "number" && "distilled" in message) return { kind: "distilled", request: message.request, value: message.distilled };
  return null;
}

/** 卡里的链接只交给浏览器打开网页、邮件、电话。 */
export function openableLink(href: string): string | null {
  try {
    const url = new URL(href);
    return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
