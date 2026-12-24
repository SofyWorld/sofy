import { CARD_WIDTH, RUNTIME_CSS, RUNTIME_JS } from "./skill.generated.js";

/**
 * 在浏览器里把几张卡按 App 卡片容器的排法画出来（同一份引擎和样式，网页宽 = 卡宽 + 40，上留 40 给贴纸），
 * 画完量一遍：每张卡有哪些元素出了卡边、引擎自己的检查怎么说。量的结果写进 <pre id="out">，
 * 无头浏览器 --dump-dom 就能读回来。卡片测试和改版前后截图都用它。
 */
export interface PreviewCard {
  name: string;
  spec: unknown;
}

export interface CardMeasure {
  name: string;
  /** 超出卡边的元素：它的类名和字。 */
  overflow: string[];
  /** 引擎 finish 交回来的检查，开头是 ! 的是没过的。 */
  checks: string[];
  /** 卡上能点开的链接（清洗后留下的网址）。 */
  links?: string[];
  /** 被卡角的物件压住的字（给了物件图的目录、图加载完以后量）。 */
  covered?: string[];
  failed?: string;
}

export interface PreviewRuntime {
  js: string;
  css: string;
  cardWidth: number;
}

/**
 * runtime 不给就用当前同步好的那份（skill.generated.js）。
 * assets 是 App 里卡片素材的目录（apps/apple/CardAssets/，网址形式）：给了，卡角的物件图真的加载，等图都到了再量，
 * 还量哪些字被物件压住了（按物件图转过来以后的四个角算，不靠引擎自己的估计）。
 */
export function previewDocument(cards: PreviewCard[], runtime: PreviewRuntime = { js: RUNTIME_JS, css: RUNTIME_CSS, cardWidth: CARD_WIDTH }, assets?: string): string {
  const payload = JSON.stringify(cards).replace(/</g, "\\u003c");
  const js = runtime.js.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html><html><head><meta charset="utf-8">${assets ? `<base href="${assets}">` : ""}
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>${runtime.css}
html,body{margin:0;background:#FAF9F6}
.host{width:${runtime.cardWidth + 40}px;box-sizing:border-box;padding:40px 20px 32px}
.name{font:600 13px -apple-system,system-ui,sans-serif;color:#76736B;padding:12px 20px 0}
#out{display:none}
</style></head><body><div id="cards"></div><pre id="out"></pre>
<script>${js}
(function(){
  const cards=${payload},out=[],box=document.getElementById("cards"),done=[];
  /* the object's picture as drawn: its four corners through the transform it is drawn with */
  const outline=s=>{const m=new DOMMatrix(getComputedStyle(s).transform),g=s.offsetParent.getBoundingClientRect(),w=s.offsetWidth,h=s.offsetHeight,cx=g.left+s.offsetLeft+w/2,cy=g.top+s.offsetTop+h/2;
    return [[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]].map(([x,y])=>[cx+m.a*x+m.c*y+m.e,cy+m.b*x+m.d*y+m.f])};
  /* a box and a turned picture overlap unless one of their sides separates them */
  const meets=(r,P)=>{const R=[[r.left,r.top],[r.right,r.top],[r.right,r.bottom],[r.left,r.bottom]];
    const axes=[[1,0],[0,1],...P.map((p,i)=>{const q=P[(i+1)%4];return [q[1]-p[1],p[0]-q[0]]})];
    return axes.every(([ax,ay])=>{const a=R.map(([x,y])=>x*ax+y*ay),b=P.map(([x,y])=>x*ax+y*ay);return Math.max(...a)>Math.min(...b)&&Math.max(...b)>Math.min(...a)})};
  for(const c of cards){
    const label=document.createElement("div");label.className="name";label.textContent=c.name;box.appendChild(label);
    const host=document.createElement("div");host.className="host";box.appendChild(host);
    try{
      const o=Sofy.clean(c.spec,[],[]);host.innerHTML=Sofy.render(o);const r=Sofy.finish(host,o);
      done.push(()=>{
        const card=host.querySelector(".s2"),cr=card.getBoundingClientRect(),over=[];
        card.querySelectorAll(".in *").forEach(n=>{const b=n.getBoundingClientRect();
          if(b.width&&(b.right>cr.right+1||b.left<cr.left-1))over.push((n.getAttribute("class")||n.tagName.toLowerCase())+" "+n.textContent.trim().slice(0,12))});
        const s=host.querySelector(".stk"),covered=[];
        if(s&&s.naturalWidth){const P=outline(s),walk=document.createTreeWalker(card.querySelector(".in"),NodeFilter.SHOW_TEXT);let t;
          while((t=walk.nextNode())){if(!t.textContent.trim()||t.parentElement.closest("svg,[hidden]"))continue;const range=document.createRange();range.selectNodeContents(t);
            if([...range.getClientRects()].some(b=>b.width&&meets(b,P)))covered.push(t.textContent.trim().slice(0,16))}}
        out.push({name:c.name,overflow:over,checks:r.checks,links:[...card.querySelectorAll("a[href]")].map(a=>a.getAttribute("href")),...(s&&s.naturalWidth?{covered}:{})})});
    }catch(e){done.push(()=>out.push({name:c.name,overflow:[],checks:[],failed:String(e&&e.message||e)}))}
  }
  /* measured once the fonts and pictures are in and the engine has laid the cards out again for them, as the App waits.
     A timer, not animation frames: a headless --dump-dom run draws no frames */
  const imgs=[...document.images].map(i=>i.complete?null:new Promise(r=>{i.addEventListener("load",r);i.addEventListener("error",r)}));
  Promise.all([document.fonts?document.fonts.ready:null,...imgs]).then(()=>setTimeout(()=>{
    done.forEach(f=>f());document.getElementById("out").textContent=JSON.stringify(out)},50));
})();
</script></body></html>`;
}

/** 从 --dump-dom 的输出里读回量的结果。 */
export function readMeasures(dom: string): CardMeasure[] {
  const match = /<pre id="out">([\s\S]*?)<\/pre>/.exec(dom);
  if (!match?.[1]) throw new Error("页面没有写出量的结果，引擎可能没跑起来");
  const text = match[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  return JSON.parse(text) as CardMeasure[];
}
