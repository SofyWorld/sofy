/* ===== Sofy layout engine 2.0: templates first, the model composes when they don't fit, the engine holds the craft.
   Diagram templates hand their outline to the diagram engine (SofyD) and get trusted svg back. ===== */
const Sofy=(()=>{
/* every object the app ships a picture of (CardAssets/obj); the calendar has "24" printed on it, so the prompts leave it out */
const OBJ={shoe:"跑鞋",ramen:"拉面",cards:"单词卡",moon:"月亮",clock:"闹钟",plane:"纸飞机",pencil:"铅笔",cup:"咖啡",book:"书",dumbbell:"哑铃",ticket:"票",umbrella:"雨伞",plant:"盆栽",gift:"礼物",camera:"相机",headphones:"耳机",
 bulb:"灯泡",checklist:"清单",coins:"硬币",document:"简历",envelope:"信封",folder:"文件夹",globe:"地球仪",heart:"心",phone:"电话",photos:"照片",pin:"地图定位",calendar:"日历",gradcap:"毕业帽",gamepad:"游戏手柄",football:"足球",guitar:"吉他",clapper:"场记板",trophy:"奖杯",house:"小房子",bottle:"运动水壶",apple:"苹果",yogamat:"瑜伽垫",piggy:"存钱罐",wallet:"钱包",calculator:"计算器",barchart:"上涨的柱子",safe:"保险箱",briefcase:"公文包",easel:"汇报画架"};
const KINDS={study:{c:"ai",zh:"学习",name:"克莱因蓝",hex:["#1840C4","#002FA7","#00237E"],t:"#002FA7",soft:"#E8ECF8"},move:{c:"shu",zh:"出门和运动",name:"镉朱",hex:["#EA4E22","#D63A16","#B42C0E"],t:"#C83012",soft:"#FBEAE4"},rest:{c:"kik",zh:"作息",name:"群青紫",hex:["#6E3FCC","#5B2BB5","#45208E"],t:"#5B2BB5",soft:"#EFEAF8"},life:{c:"yam",zh:"生活",name:"铬黄",hex:["#FFC81A","#F5B800","#E0A500"],t:"#1A1917",soft:"#FFF6DA"},done:{c:"wak",zh:"完成和连续",name:"翡翠",hex:["#12A06C","#00875A","#006B47"],t:"#007A52",soft:"#E2F3EC"}};
const INK="#1A1917",MUTE="#76736B",HAIR="#E6E2DA",PAPER="#FFFFFF",GROUND="#FAF9F6";
const SPACE=[0,4,8,12,20,32,52],RADII=[0,12,20,32,999];
const TAGS=new Set(["div","span","p","b","i","em","small","br","a","img","svg","g","rect","circle","ellipse","line","polyline","polygon","path","text","tspan"]);
const SVG_ATTR=new Set(["viewBox","x","y","x1","y1","x2","y2","cx","cy","r","rx","ry","width","height","points","d","transform","fill","stroke","stroke-width","stroke-linecap","stroke-linejoin","stroke-dasharray","opacity","text-anchor","dominant-baseline","font-size","font-weight","preserveAspectRatio"]);
const CLASSES=new Set(["t-display","t-code","t-h","t-title","t-num","t-num-s","t-body","t-note","t-label","t-vert","c-k","c-ink","c-mute","c-white","bg-k","bg-k-soft","grad-k","bg-ink","bg-paper","bg-ground","bleed","lift","m-paper","m-sticker","m-ticket","m-spine","ink","paper","t-wm","now","lead","sup"]);
const PROPS=new Set(["display","flex","flex-direction","flex-wrap","flex-grow","flex-shrink","flex-basis","align-items","align-self","align-content","justify-content","justify-items","place-items","gap","row-gap","column-gap","grid-template-columns","grid-template-rows","grid-column","grid-row","grid-auto-flow","width","height","min-width","min-height","max-width","max-height","aspect-ratio","position","top","left","right","bottom","inset","z-index","transform","transform-origin","writing-mode","text-align","vertical-align","overflow","padding","padding-top","padding-bottom","padding-left","padding-right","padding-block","padding-inline","margin","margin-top","margin-bottom","margin-left","margin-right","border-radius","opacity","white-space","text-overflow","line-height","letter-spacing","object-fit"]);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const str=(v,n)=>String(v??"").replace(/\s+/g," ").trim().slice(0,n);
const CJK=/[぀-ヿ㐀-鿿豈-﫿]/;
const snap=(v,set)=>set.reduce((a,b)=>Math.abs(b-v)<Math.abs(a-v)?b:a);

function paint(name,k){return {k:k.hex[1],"k-l":k.hex[0],"k-d":k.hex[2],"k-t":k.t,"k-soft":k.soft,ink:INK,mute:MUTE,hair:HAIR,paper:PAPER,ground:GROUND,none:"none",currentColor:"currentColor",white:"#FFFFFF"}[name]}

/* ---------- 1. keep only the craft vocabulary ---------- */
function cleanStyle(css,notes){
  const out=[];
  String(css||"").split(";").forEach(d=>{const i=d.indexOf(":");if(i<0)return;
    const p=d.slice(0,i).trim().toLowerCase();let v=d.slice(i+1).trim();
    if(!PROPS.has(p)){if(/color|font|border|shadow|background/.test(p))notes.add("去掉了自己写的颜色、字体或边框，统一用手艺里的");return}
    if(/url\(|expression|javascript/i.test(v))return;
    if(/^(gap|row-gap|column-gap|padding|margin)/.test(p))v=v.replace(/-?\d+(\.\d+)?px/g,m=>{const n=parseFloat(m),s=snap(Math.abs(n),SPACE);if(s!==Math.abs(n))notes.add("间距对齐到 4 8 12 20 32 52");return (n<0?-s:s)+"px"});
    if(p==="border-radius")v=v.replace(/\d+(\.\d+)?px/g,m=>snap(parseFloat(m),RADII)+"px");
    out.push(p+":"+v)});
  return out.join(";")}

const findKey=(t,q)=>String(t||"").trim()+"|"+String(q||"").trim();
const WEB=/^https?:\/\/[^\s"'<>]+$/i;
function sanitize(html,k,notes,assets){
  const AS={};(assets||[]).forEach(a=>{if(a&&a.key&&a.src)AS[a.key]=a});
  const doc=new DOMParser().parseFromString(`<div id="r">${html||""}</div>`,"text/html");
  const walk=el=>{[...el.children].forEach(c=>{
    const tag=c.tagName.toLowerCase();
    if(!TAGS.has(tag)){if(["script","style","iframe","object","embed","link","meta"].includes(tag)){c.remove();return}
      const frag=document.createDocumentFragment();while(c.firstChild)frag.appendChild(c.firstChild);c.replaceWith(frag);walk(el);return}
    const inSvg=!!c.closest("svg");
    [...c.attributes].forEach(a=>{const n=a.name;
      if(n==="class"){const kept=a.value.split(/\s+/).filter(x=>CLASSES.has(x));if(kept.length<a.value.split(/\s+/).filter(Boolean).length)notes.add("不认识的 class 去掉了");c.setAttribute("class",kept.join(" "));return}
      if(n==="style"){c.setAttribute("style",cleanStyle(a.value,notes));return}
      if((n==="data-obj"||n==="data-find"||n==="data-q")&&tag==="img")return;
      /* a link may only point at a web page (the App hands it to the browser); anything else and it is plain words */
      if(n==="href"&&tag==="a"&&!inSvg&&WEB.test(a.value.trim())){c.setAttribute("href",a.value.trim());return}
      if(inSvg&&SVG_ATTR.has(n)){
        if(n==="fill"||n==="stroke"){const col=paint(a.value.trim(),k);if(col)c.setAttribute(n,col);else{c.setAttribute(n,n==="fill"?INK:HAIR);notes.add("图里的颜色换成了手艺里的")}}
        if(n==="font-size"&&parseFloat(a.value)<14)c.setAttribute(n,"14");
        return}
      c.removeAttribute(n)});
    if(tag==="img"&&c.hasAttribute("data-find")){const a=AS[findKey(c.getAttribute("data-find"),c.getAttribute("data-q"))];
      if(!a){c.remove();notes.add(`没取到「${c.getAttribute("data-q")||"它"}」的图，退回名字`);return}
      /* evidence gets the treatment of its kind: a cover is a book, a photo is graded, a face is round, a logo sits on a white tile */
      const w=document.createElement("span");w.className="ev ev-"+a.kind;w.setAttribute("style",c.getAttribute("style")||"");
      if(!/width/.test(w.getAttribute("style")))w.style.width="100%";
      if(a.kind!=="photo"){w.style.height="";w.style.maxHeight=""}
      if(a.kind!=="photo"||!/height/.test(w.getAttribute("style")))w.style.aspectRatio=a.kind==="avatar"||a.kind==="icon"||a.kind==="logo"?"1":String(a.ratio||1);
      w.style.maxWidth="100%";
      c.removeAttribute("style");c.setAttribute("src",a.src);c.setAttribute("alt",a.name||"");w.appendChild(c.cloneNode());c.replaceWith(w);return}
    if(tag==="img"){const key=c.getAttribute("data-obj");if(!OBJ[key]){c.remove();notes.add("物件库里没有这件，不放");return}c.setAttribute("src",`obj/${key}.webp`);c.setAttribute("alt","");c.classList.add("m-obj")}
    if(tag==="text"&&!c.getAttribute("font-size"))c.setAttribute("font-size","15");
    if(tag==="text"&&!c.getAttribute("fill"))c.setAttribute("fill",INK);
    walk(c)})};
  const root=doc.getElementById("r");walk(root);return root.innerHTML}

/* ---------- 2. read what the model wrote: a template filled, a template with one region rewritten, your own template, or a free layout ---------- */
function clean(sp,assets,shelf){
  sp=sp&&typeof sp==="object"?sp:{};
  const notes=new Set();
  const AS={};(assets||[]).forEach(a=>{if(a&&a.key&&a.src)AS[a.key]=a});
  const ctx={has:f=>!!(f&&f.find&&AS[findKey(f.find,f.q)]),kind:f=>(f&&AS[findKey(f.find,f.q)]||{}).kind,ratio:f=>(f&&AS[findKey(f.find,f.q)]||{}).ratio};
  const TL=typeof SofyT!=="undefined"?SofyT:null,tpl=TL&&TL.T[sp.t],mine=(shelf||[]).find(u=>u.id===sp.t&&u.type==="skel");
  let html,mode="从零",over=[],tplPlay=null,trusted=[],vol=sp.volume,kind=sp.kind;
  if(tpl){const out=TL.build(sp.t,sp.slots,ctx),R=sp.regions&&typeof sp.regions==="object"?sp.regions:{};
    over=TL.REGIONS.filter(r=>typeof R[r]==="string"&&R[r].trim());
    html=TL.REGIONS.map(r=>over.includes(r)?R[r]:(out[r]||"")).join("");tplPlay=out.play||null;trusted=Array.isArray(out.dg)?out.dg:[];mode=over.length?"改":"套";
    vol=["loud","celebrate"].includes(vol)?vol:(tpl.vol||"normal");if(!KINDS[kind])kind=tpl.ex&&tpl.ex.kind}
  else if(mine){html=fill(mine,sp.slots||{});mode="你的";vol=["loud","normal","celebrate"].includes(vol)?vol:mine.volume;if(!KINDS[kind])kind=mine.kind}
  else html=String(sp.html||"");
  if(!KINDS[kind])kind="life";const k=KINDS[kind];
  const o={kind,k,volume:["loud","normal","celebrate"].includes(vol)?vol:"normal",
    object:OBJ[sp.object]?sp.object:null,t:tpl||mine?sp.t:null,tpl:tpl||null,mode,over,
    tags:(Array.isArray(sp.tags)?sp.tags:[]).map(x=>str(x,8)).filter(Boolean).slice(0,3),
    acts:(Array.isArray(sp.acts)?sp.acts:[]).map(a=>str(typeof a==="object"&&a?(a.label||a.text||a.title||""):a,7)).filter(Boolean),
    think:sp.think&&typeof sp.think==="object"?sp.think:{},notes};
  if(o.acts.length>2){o.acts=o.acts.slice(0,2);notes.add("按钮超过两个，只留前两个")}
  o.assets=assets||[];o.src=html.slice(0,8000);o.html=sanitize(o.src,k,notes,o.assets).replace(/⟦dg(\d)⟧/g,(m,i)=>trusted[+i]||"");
  const p=sp.play&&typeof sp.play==="object"&&(sp.play.js||sp.play.html)?sp.play:tplPlay;
  if(p)o.play={height:Math.min(380,Math.max(160,+p.height||280)),html:String(p.html||"").slice(0,4000),css:String(p.css||"").slice(0,4000),js:String(p.js||"").slice(0,8000)};
  o.ownPlay=!!(p&&p!==tplPlay);
  return o}

/* ---------- 2b. your own templates: a card someone liked becomes a template with blanks ---------- */
const ROLE={"t-display":"主角","t-title":"标题","t-h":"小标题","t-num":"数字","t-num-s":"小数字","t-body":"正文","t-note":"注释","t-label":"标签"};
function distill(o,meta){
  meta=meta||{};const base={cat:meta.cat||str(o.think.cat,6)||(o.tpl&&o.tpl.cat)||"",tags:o.tags,kind:o.kind,volume:o.volume,object:o.object,from:meta.ask||"",score:2,uses:0};
  /* a library template liked as it is: remember the preference, not a copy */
  if(o.mode==="套")return {...base,type:"pref",base:o.t};
  if(o.mode==="你的")return null;
  const slots=[];let n=0,f=0,g=0;
  /* a link belongs to the page it came from, not to the template */
  let h=o.src.replace(/<a\b([^>]*)>/gi,(m,at)=>"<span"+at.replace(/\s+href\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi,"")+">").replace(/<\/a>/gi,"</span>").replace(/⟦dg\d⟧/g,"").replace(/<svg[\s\S]*?<\/svg>/gi,m=>{g++;slots.push({id:"g"+g,role:"图",ex:(m.match(/<text[^>]*>([^<]*)</g)||[]).map(t=>t.replace(/<[^>]*>|</g,"")).slice(0,4).join("、")||"一张图"});return `{{g${g}}}`});
  h=h.replace(/<img\b[^>]*data-find="([^"]*)"[^>]*>/gi,(m,kd)=>{f++;const q=(m.match(/data-q="([^"]*)"/)||[])[1]||"",st=(m.match(/style="([^"]*)"/)||[])[1]||"";slots.push({id:"f"+f,role:"真图 "+kd,ex:q});return `<img data-f="f${f}" style="${st}">`});
  h=h.replace(/>([^<]+)</g,(m,t,at,all)=>{if(!t.trim()||/^\{\{g\d+\}\}$/.test(t.trim()))return m;n++;const open=(all.slice(0,at+1).match(/<[a-z][^>]*>$/i)||[""])[0],cls=(open.match(/class="([^"]*)"/)||[])[1]||"",r=cls.split(/\s+/).map(c=>ROLE[c]).find(Boolean)||"字";
    slots.push({id:"s"+n,role:r,ex:t.trim().replace(/&amp;/g,"&").slice(0,18)});return `>{{s${n}}}<`});
  if(!n&&!f)return null;
  return {...base,type:"skel",skel:h,slots,play:o.play&&o.ownPlay?"原来有一段自己写的可玩":""}}
function fill(u,sl){
  return String(u.skel||"").replace(/\{\{(s\d+)\}\}/g,(m,id)=>esc(str(sl[id],60)))
    .replace(/\{\{(g\d+)\}\}/g,(m,id)=>typeof sl[id]==="string"?sl[id]:"")
    .replace(/<img data-f="(f\d+)" style="([^"]*)">/g,(m,id,st)=>{const v=sl[id];return v&&v.find&&v.q?`<img data-find="${esc(str(v.find,12))}" data-q="${esc(str(v.q,60))}" style="${st}">`:""})}
/* what the model reads about this person's shelf: the closest few, as one line each */
function shelfLines(shelf,q){
  const sc=u=>u.score+(u.tags||[]).concat(u.from||"").reduce((a,t)=>a+[...String(t)].filter(ch=>CJK.test(ch)&&String(q||"").includes(ch)).length*.6,0);
  const top=(shelf||[]).filter(u=>u.score>0).sort((a,b)=>sc(b)-sc(a)).slice(0,3);
  return top.map(u=>u.type==="pref"?`偏好：看「${(u.tags||[]).join("、")||u.cat}」时喜欢模板 ${u.base}`:u.type==="avoid"?`少用：模板 ${u.base}（这个人说过不要这样）`
    :`${u.id}（${u.cat}${u.tags&&u.tags.length?" · "+u.tags.join("、"):""}，${u.kind}）：${u.slots.map(x=>x.id[0]==="g"?`${x.id} 图（按新内容重画 svg，原来画的是 ${x.ex}）`:`${x.id} ${x.role}「${x.ex}」`).join(" ")}`).join("\n")}

/* ---------- 3. draw ---------- */
function playDoc(o){
  const k=o.k,fg=o.volume==="loud"?(o.kind==="life"?INK:"#FFFFFF"):INK;
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@900&family=Newsreader:opsz,wght@6..72,800&display=swap"><style>
:root{--k:${k.hex[1]};--k-l:${k.hex[0]};--k-d:${k.hex[2]};--k-t:${k.t};--k-soft:${k.soft};--ink:${INK};--mute:${MUTE};--hair:${HAIR};--paper:${PAPER};--ground:${GROUND};
${o.volume==="loud"&&o.kind!=="life"?"--ink:#FFFFFF;--mute:rgba(255,255,255,.78);--hair:rgba(255,255,255,.3);--k-soft:rgba(255,255,255,.18);--k:#FFFFFF;--k-t:#FFFFFF;":o.volume==="loud"?"--k:#1A1917;--k-t:#1A1917;--k-soft:rgba(26,25,23,.12);":""}
--zh:"Noto Serif SC","Songti SC",serif;--serif:"New York","Newsreader",Georgia,serif;--sans:-apple-system,BlinkMacSystemFont,"PingFang SC","Noto Sans SC",system-ui,sans-serif}
*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:transparent;color:${fg};font:17px/1.5 var(--sans);-webkit-user-select:none;user-select:none;touch-action:none}
${o.play.css.replace(/<\/style/gi,"")}</style></head><body>${o.play.html.replace(/<script[\s\S]*?<\/script>/gi,"")}
<script>window.alert=window.confirm=window.prompt=()=>{};window.fetch=window.XMLHttpRequest=undefined;
addEventListener("error",e=>parent.postMessage({sofyPlay:"error",msg:String(e.message)},"*"));
try{${o.play.js.replace(/<\/script/gi,"")}}catch(e){parent.postMessage({sofyPlay:"error",msg:String(e.message)},"*")}
setTimeout(()=>{let min=99;document.querySelectorAll("body *").forEach(n=>{if(n.childNodes.length&&[...n.childNodes].some(t=>t.nodeType===3&&t.textContent.trim())){const s=parseFloat(getComputedStyle(n).fontSize);if(s<min)min=s}});parent.postMessage({sofyPlay:"ok",minFont:min},"*")},600);
<\/script></body></html>`}

function render(o){
  const k=o.k,loud=o.volume==="loud",cele=o.volume==="celebrate";
  const surface=loud?`card s2 poster grad f-${k.c}`:cele?"card s2 cele":"card s2";
  const acts=o.acts.length?`<div class="acts">${o.acts.map((a,i)=>`<span class="${loud?(i?"sec":"pri"):(i?"b-soft":"b-ink")}">${esc(a)}</span>`).join("")}</div>`:"";
  const play=o.play?`<iframe class="play" sandbox="allow-scripts" title="可玩" style="height:${o.play.height}px"></iframe>`:"";
  const stk=o.object?`<img class="stk" src="obj/${o.object}.webp" alt="" style="width:${loud?112:96}px;right:-18px;top:-34px;transform:rotate(8deg)">`:"";
  const style=`--k:${k.hex[1]};--k-l:${k.hex[0]};--k-d:${k.hex[2]};--k-t:${k.t};--k-soft:${k.soft};--on-k:${o.kind==="life"?INK:"#FFFFFF"};--c1:${k.hex[1]};--c1t:${k.t};--on-c1:${o.kind==="life"?INK:"#FFFFFF"}`;
  return `<div class="s gcard has-stk"><div class="${surface}" style="${style}"><div class="in">${o.html}${play}</div>${acts}</div>${stk}</div>`}

/* ---------- 4. after it is on screen: measure, fix, report ---------- */
const lum=h=>{const v=[1,3,5].map(i=>parseInt(h.substr(i,2),16)/255).map(c=>c<=.03928?c/12.92:Math.pow((c+.055)/1.055,2.4));return .2126*v[0]+.7152*v[1]+.0722*v[2]};
const ratio=(a,b)=>{const x=lum(a),y=lum(b);return +((Math.max(x,y)+.05)/(Math.min(x,y)+.05)).toFixed(1)};
function contentW(el){const cs=getComputedStyle(el);return el.clientWidth-parseFloat(cs.paddingLeft)-parseFloat(cs.paddingRight)}
/* the width the lead may take: its parent's width, less whatever shares its line (a grid row, a flex row).
   A lead put in one cell of a table row fits that cell, it never pushes its neighbours off the card. */
function slotW(el,box){
  const p=el.parentElement,cs=getComputedStyle(p);
  if(!/grid/.test(cs.display)&&!(/flex/.test(cs.display)&&!/column/.test(cs.flexDirection)))return box;
  const keep=el.style.fontSize;el.style.fontSize="1px";
  const r=el.getBoundingClientRect(),gap=parseFloat(cs.columnGap)||0;
  const line=[...p.children].filter(c=>c!==el&&!c.hidden).map(c=>c.getBoundingClientRect()).filter(b=>b.width&&b.top<r.bottom+1&&b.bottom>r.top-1);
  let slot=box-line.reduce((a,b)=>a+Math.min(b.width,box*.45)+gap,0);
  /* in a grid the cell is the slot (the item stretches to it); next to a neighbour it keeps a gutter so the numbers do not touch */
  if(/grid/.test(cs.display)&&r.width>2)slot=Math.min(slot,r.width);
  if(line.length)slot-=Math.max(0,12-gap);
  el.style.fontSize=keep;return Math.max(48,slot)}
const textW=el=>{const rg=document.createRange();rg.selectNodeContents(el);return rg.getBoundingClientRect().width};
/* Chinese and Japanese may break between any two characters, so a lead could end a line in the middle of a word
   (公开／课, 今／夜, 2026-10-28). The words become pieces that do not break. The dictionary leaves some words in single
   characters (公开|课, 十一|点|半, 雅|思), so a single character joins the word before it, or the one after when it starts
   the run: 公开课, 十一点半, 雅思, 第四轮, 東京タワーが. A piece stops growing at six characters */
function keepWords(el){
  if(el.dataset.words||typeof Intl==="undefined"||!Intl.Segmenter)return;el.dataset.words="1";
  const seg=new Intl.Segmenter(/[\u3040-\u30ff]/.test(el.textContent)?"ja":"zh",{granularity:"word"}),len=t=>[...t].length;
  const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),texts=[];while(walk.nextNode())texts.push(walk.currentNode);
  texts.forEach(t=>{
    const pieces=[];let cur=null;
    for(const p of seg.segment(t.textContent)){
      if(!p.isWordLike||!CJK.test(p.segment)){pieces.push({t:p.segment});cur=null;continue}
      if(cur&&(len(p.segment)===1||len(cur.t)===1)&&len(cur.t)+len(p.segment)<=6){cur.t+=p.segment;continue}
      cur={t:p.segment,keep:true};pieces.push(cur)}
    if(!pieces.some(x=>x.keep&&len(x.t)>1))return;
    const frag=document.createDocumentFragment();
    pieces.forEach(x=>{if(!x.keep||len(x.t)<2){frag.appendChild(document.createTextNode(x.t));return}
      const w=document.createElement("span");w.style.display="inline-block";w.textContent=x.t;frag.appendChild(w)});
    t.replaceWith(frag)})}
function fitDisplay(el,max,stk){
  el.style.maxWidth="";
  let box=contentW(el.parentElement)||289;
  /* a lead that starts beside the corner object ends before it */
  const P=stk&&corner(el.closest(".gcard"));
  if(P){const r=el.getBoundingClientRect(),low=bottomOf(P),x=r.top<low+GAP&&reach(P,r.top-GAP,low+GAP);
    if(x&&x[0]-GAP-r.left<box)box=Math.max(x[0]-GAP-r.left,box*.5)}
  box=slotW(el,box);
  /* the units of a number (分钟, 秒先说结论) are small type and do not make the lead long */
  const txt=el.textContent.trim(),zh=CJK.test(txt),n=[...txt].length-[...el.querySelectorAll(".u")].reduce((a,u)=>a+[...u.textContent.trim()].length,0);
  if(!zh)el.classList.add("lat");
  /* a long Chinese or Japanese lead breaks into two even lines (three past 14 characters), and only between words:
     it takes the largest size at which its words, kept whole, still make that many lines inside its slot */
  if(zh&&n>7){
    keepWords(el);
    const lines=n<=14?2:3;
    /* it stays out of a narrower slot, and out from under the corner object when it starts beside it */
    if(box<contentW(el.parentElement)-1)el.style.maxWidth=box+"px";
    const ok=()=>{const lh=parseFloat(getComputedStyle(el).lineHeight)||parseFloat(el.style.fontSize)*1.2;
      return Math.round(el.getBoundingClientRect().height/lh)<=lines&&!(el.clientWidth&&el.scrollWidth>el.clientWidth+1)};
    let lo=30,hi=64;
    for(let i=0;i<8;i++){const m=(lo+hi)/2;el.style.fontSize=m+"px";if(ok())lo=m;else hi=m}
    el.style.fontSize=Math.floor(lo)+"px";return Math.floor(lo)}
  el.style.whiteSpace="nowrap";
  /* it fits when its words fit the slot and do not spill out of its own box (a grid cell, a flex item) */
  const fits=()=>textW(el)<=box-6&&!(el.clientWidth&&el.scrollWidth>el.clientWidth+1);
  let lo=14,hi=max;
  for(let i=0;i<14;i++){const m=(lo+hi)/2;el.style.fontSize=m+"px";if(fits())lo=m;else hi=m}
  el.style.fontSize=Math.floor(lo)+"px";return Math.floor(lo)}

/* the corner object never covers words. Where it sits: the four corners of its picture, turned as it is drawn.
   Before the picture has loaded its height is not known: count it as tall as the tallest object (the pagoda, 1.52 times its width);
   once it loads, everything is measured again */
const GAP=8;
function corner(g){
  const s=g&&g.querySelector(".stk");if(!s||!s.offsetParent)return null;
  const p=s.offsetParent.getBoundingClientRect(),w=s.offsetWidth||parseFloat(s.style.width)||96;
  const h=s.naturalWidth?w*s.naturalHeight/s.naturalWidth:w*1.52,a=(parseFloat((/rotate\(([-\d.]+)deg\)/.exec(s.style.transform)||[])[1])||0)*Math.PI/180;
  const cx=p.left+s.offsetLeft+w/2,cy=p.top+s.offsetTop+h/2,c=Math.cos(a),n=Math.sin(a);
  return [[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]].map(([x,y])=>[cx+x*c-y*n,cy+x*n+y*c])}
/* how far left and right the object reaches between two heights: a turned picture reaches further in at its bottom than at its top */
function reach(P,y0,y1){
  const xs=[];
  P.forEach((p,i)=>{const q=P[(i+1)%P.length];if(p[1]>=y0&&p[1]<=y1)xs.push(p[0]);
    for(const y of [y0,y1])if((p[1]-y)*(q[1]-y)<0)xs.push(p[0]+(q[0]-p[0])*(y-p[1])/(q[1]-p[1]))});
  return xs.length?[Math.min(...xs),Math.max(...xs)]:null}
const bottomOf=P=>Math.max(...P.map(p=>p[1]));
/* the boxes a row's words actually take, line by line (not the row's own box, which is as wide as the card) */
function textRects(el){
  const out=[],walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let t;
  while((t=walk.nextNode())){if(!t.textContent.trim()||t.parentElement.closest("svg,.t-wm,[hidden]"))continue;const r=document.createRange();r.selectNodeContents(t);out.push(...r.getClientRects())}
  return out}
const under=(r,P)=>{if(!r.width||!r.height)return false;const x=reach(P,r.top-GAP,r.bottom+GAP);return !!x&&r.right>x[0]-GAP&&r.left<x[1]+GAP};
/* a row whose words run under the object makes room on its right: as far in as the object reaches anywhere beside the row */
function clearCorner(root){
  const P=corner(root.querySelector(".gcard"));if(!P)return;
  const low=bottomOf(P);
  for(const row of root.querySelectorAll(".s2 .in>*")){
    if(row.hidden||row.classList.contains("t-wm")||getComputedStyle(row).position==="absolute")continue;
    const b=row.getBoundingClientRect();if(b.top>low+GAP)break;
    if(!textRects(row).some(r=>under(r,P)))continue;
    const x=reach(P,b.top-GAP,low+GAP),pad=x?b.right-(x[0]-GAP):0;
    if(pad>(parseFloat(getComputedStyle(row).paddingRight)||0)){row.dataset.stk=row.style.paddingRight;row.style.paddingRight=pad+"px"}}}
function unclear(root){root.querySelectorAll(".s2 .in>[data-stk]").forEach(x=>{x.style.paddingRight=x.dataset.stk;delete x.dataset.stk})}
function covered(root){const P=corner(root.querySelector(".gcard"));return P?textRects(root.querySelector(".s2 .in")).filter(r=>under(r,P)).length:0}

/* the last word on fit: nothing may stick out of the card or spill out of its own box.
   Whatever does shrinks (never below 14), and if it still does not fit it is allowed to wrap. */
function contain(card,notes){
  const cr=card.getBoundingClientRect();
  const words=n=>[...n.childNodes].some(t=>t.nodeType===3&&t.textContent.trim());
  const out=n=>{const b=n.getBoundingClientRect();return b.width&&(b.right>cr.right+1||b.left<cr.left-1)};
  const spill=n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1&&getComputedStyle(n).textOverflow!=="ellipsis";
  let fixed=0;
  for(let pass=0;pass<3;pass++){
    const bad=[...card.querySelectorAll(".in *:not(.t-wm)")].filter(n=>!n.closest("svg")&&!n.closest(".t-wm")&&words(n)&&(out(n)||spill(n)));
    if(!bad.length)break;
    bad.forEach(n=>{let s=parseFloat(getComputedStyle(n).fontSize);
      while((out(n)||spill(n))&&s>14){s=Math.max(14,Math.floor(s*.92));n.style.fontSize=s+"px"}
      if(out(n)||spill(n)){n.style.whiteSpace="normal";n.style.overflowWrap="anywhere"}
      fixed++})}
  if(fixed)notes.add("有字出了卡片或自己的格子，缩小或换行收进来了")}

/* any text that does not fit its own box shrinks, but never below 14 */
function fitText(card,notes){
  card.querySelectorAll(".in *:not(svg):not(svg *)").forEach(n=>{
    if(n.classList.contains("t-display")||n.classList.contains("t-wm")||![...n.childNodes].some(t=>t.nodeType===3&&t.textContent.trim()))return;
    let s=parseFloat(getComputedStyle(n).fontSize),shrunk=false;
    const tight=()=>n.clientWidth&&(n.scrollWidth>n.clientWidth+1||n.scrollHeight>n.clientHeight+2);
    while(tight()&&s>14){s-=1;n.style.fontSize=s+"px";shrunk=true}
    if(shrunk)notes.add("有字装不下自己的框，缩小了（最小 14）")})}


/* a number's unit is always small: 10 分钟, ¥4,820, 2h30, 7 天 */
function units(card){
  card.querySelectorAll(".t-display,.t-num,.t-num-s").forEach(el=>{
    if(el.children.length||el.classList.contains("t-code"))return;const t=el.textContent.trim();
    if(!/\d/.test(t)||[...t].length>16)return;
    /* a bare space between two numbers stays, or "1 2:1" would read as "12:1" */
    el.innerHTML=t.split(/(\d[\d,.:：]*)/).filter(x=>x!=="").map((x,i)=>/^\d/.test(x)?esc(x):(x.trim()?`<span class="u${i===0?" pre":""}">${esc(x.trim())}</span>`:" ")).join("")})}
/* a card says few things: past the budget, the tail folds away. a template whose pictures are the content (tall) gets their room on top */
function density(card,o,notes){
  const inn=card.querySelector(".in"),cap=(o.volume==="loud"?440:500)+(o.mode==="套"?60:0)+(o.tpl&&o.tpl.tall?o.tpl.tall:0);
  let box=inn;while(box.children.length===1&&box.firstElementChild.children.length>1)box=box.firstElementChild;
  const kids=[...box.children].filter(x=>!x.matches("iframe.play"));let hidden=0;
  while(inn.scrollHeight>cap&&kids.length>2){const x=kids.pop();x.hidden=true;hidden++}
  if(hidden){const m=document.createElement("div");m.className="more";m.textContent="还有 "+hidden+" 段，点开看";inn.appendChild(m);notes.add("一张卡说太多，后面 "+hidden+" 段收起来")}}

/* a shape must carry the thing it stands for: an empty coloured block says nothing, so it goes */
function mute(card,notes){
  let n=0;
  card.querySelectorAll(".in .bg-k,.in .grad-k,.in .bg-k-soft,.in .bg-ink,.in .bg-paper,.in .bg-ground,.in .lift,.in .m-paper,.in .m-sticker,.in .m-ticket").forEach(el=>{
    /* an <i> is a data mark (a day, a step, a share): its meaning is its position, not words */
    if(!el.isConnected||el.tagName==="I"||el.textContent.trim()||el.querySelector("img,svg,iframe"))return;
    let p=el.parentElement;el.remove();n++;
    while(p&&p!==card&&!p.classList.contains("in")&&!p.children.length&&!p.textContent.trim()){const q=p.parentElement;p.remove();p=q}});
  if(n)notes.add(`${n} 个色块上什么都没写，读不出意思，拿掉了`)}
function finish(root,o){
  const card=root.querySelector(".s2"),checks=[],notes=o.notes;
  const d=[...card.querySelectorAll(".t-display")];
  d.slice(1).forEach(x=>{x.classList.remove("t-display");x.classList.add("t-h")});
  if(d.length>1)notes.add(`主角写了 ${d.length} 个，只留第一个，其余降成小标题`);
  mute(card,notes);units(card);density(card,o,notes);fitText(card,notes);
  /* the lead glows in its own colour: any shape painted the kind colour is the lead */
  {const ks=[...card.querySelectorAll(".in svg circle,.in svg rect,.in svg path,.in svg ellipse,.in svg polygon")].filter(n=>String(n.getAttribute("fill")||"").toUpperCase()===o.k.hex[1].toUpperCase());
   const area=n=>{try{const b=n.getBBox();return b.width*b.height}catch(e){return 0}};
   if(ks.length)ks.reduce((a,b)=>area(b)>area(a)?b:a).classList.add("lead")}
  // materials: settled before the lead is sized, so a lead never makes room for an object that is then taken away
  const objs=[...card.querySelectorAll(".in img.m-obj")];
  if(objs.length>1){objs.slice(1).forEach(x=>x.remove());notes.add("物件只留一件")}
  if(objs.length&&o.object){o.object=null;root.querySelector(".stk")?.remove();notes.add("卡里已经有物件，卡角的那件拿掉")}
  const mats=()=>[o.volume==="loud"&&"海报",o.volume==="celebrate"&&"暖底",card.querySelector(".in svg")&&"图",card.querySelector(".in .grad-k,.in .bg-k")&&o.volume!=="loud"&&"色块",o.play&&"可玩",card.querySelector(".in .ev")&&"真素材",(root.querySelector(".stk")||card.querySelector(".in img.m-obj"))&&"贴纸"].filter(Boolean);
  if(mats().length>2){root.querySelector(".stk")?.remove();card.querySelectorAll(".in img.m-obj").forEach(x=>x.remove());o.object=null;if(objs.length||o.object===null)notes.add("表达超过两种，先拿掉物件")}
  if((root.querySelector(".stk")||card.querySelector(".in img.m-obj"))&&card.querySelector(".t-wm")){card.querySelectorAll(".t-wm").forEach(x=>x.remove());notes.add("有物件就不放水印字，一张卡只留一样点缀")}
  const m=mats();
  /* size the lead, keep everything inside the card, keep words out from under the corner object.
     Done again whenever the card changes size: the fonts arrive, the object's picture loads, a picture that failed is taken out */
  const max=o.volume==="loud"?150:(card.textContent.trim().length<40?220:170);
  let size=0;
  const settle=()=>{unclear(root);if(d[0])size=fitDisplay(d[0],max,!!o.object);contain(card,notes);clearCorner(root)};
  settle();
  if(document.fonts&&document.fonts.status!=="loaded")document.fonts.ready.then(settle);
  const stk=root.querySelector(".stk");
  if(stk){
    if(!stk.complete)stk.addEventListener("load",settle);
    if(typeof ResizeObserver!=="undefined"){const inn=card.querySelector(".in");let last=Math.round(inn.getBoundingClientRect().height);
      new ResizeObserver(()=>{const h=Math.round(inn.getBoundingClientRect().height);if(h!==last){last=h;settle();last=Math.round(inn.getBoundingClientRect().height)}}).observe(inn)}}
  /* a card that points at one page and has nothing else to press opens that page wherever it is tapped (one entry: the tap is the action) */
  const links=[...card.querySelectorAll(".in a[href]")];
  if(links.length===1&&!o.acts.length&&!o.play)card.addEventListener("click",e=>{if(!e.target.closest("a,.more"))links[0].click()});
  // smallest text, overflow
  let min=99,over=0;const cr=card.getBoundingClientRect();
  card.querySelectorAll(".in *:not(.t-wm)").forEach(n=>{if([...n.childNodes].some(t=>t.nodeType===3&&t.textContent.trim())){const s=parseFloat(getComputedStyle(n).fontSize);if(n.closest("svg")){const f=parseFloat(n.getAttribute("font-size")||15);if(f<min)min=f}else if(s<min)min=s}
    const r=n.getBoundingClientRect();if(r.width&&(r.right>cr.right+1||r.left<cr.left-1||(!n.closest('svg')&&[...n.childNodes].some(t=>t.nodeType===3&&t.textContent.trim())&&n.scrollWidth>n.clientWidth+2&&n.clientWidth&&getComputedStyle(n).textOverflow!=="ellipsis")))over++});
  if(size)checks.push(`主角 ${size}pt，引擎按它的长度算出来，撑满宽度`);
  checks.push(`表达 ${m.length} 种${m.length?`（${m.join("、")}）`:"（只有字）"}，上限 2 种`);
  if(min<99)checks.push((min<14?"!":"")+`最小的字 ${Math.round(min)}pt${min<14?"，低于 14":""}`);
  checks.push((over?"!":"")+(over?`${over} 个元素超出卡片`:"没有东西超出卡片"));
  if(stk){const c=covered(root);checks.push(c?`!卡角的物件压住了 ${c} 处字`:"卡角的物件没有压住字")}
  if(o.volume==="loud"){const ink=o.kind==="life"?INK:"#FFFFFF",r=ratio(ink,k(o).hex[1]);checks.push((r<4.5?"!":"")+`${o.kind==="life"?"墨字":"白字"}在${o.k.name}上，对比度 ${r}:1`)}
  else if(o.kind==="life"&&card.querySelector(".in .c-k,.in .bg-k,.in .m-ticket"))checks.push("铬黄只做底，不做字：类型色的字换成墨，黄底上的字也是墨");
  else if(card.querySelector(".in .c-k")){const r=ratio(o.k.t,PAPER);checks.push((r<4.5?"!":"")+`${o.k.name}色的字用加深的 ${o.k.t}，对比度 ${r}:1`)}
  // play sandbox
  const f=card.querySelector("iframe.play");
  if(f){f.srcdoc=playDoc(o);checks.push("可玩部分在沙盒里跑，不能联网，不能弹窗")}
  return {checks,notes:[...notes]}}
const k=o=>o.k;

const VOL={loud:"马上要去做：整张类型色海报",normal:"要看懂：白纸",celebrate:"值得庆祝：暖底"};
const RZ={head:"顶部",lead:"主角",body:"其余",foot:"底部"};
function answers(o){const t=o.think||{},T=o.tpl,why=str(t.why,60);
  const cat=str(t.cat,12)||(T&&typeof SofyT!=="undefined"?(SofyT.CATS.find(c=>c.id===T.cat)||{}).zh:"")||"—";
  const how=o.mode==="套"?`${T.zh}（${o.t}），只填空`:o.mode==="改"?`${T.zh}（${o.t}），重写了${o.over.map(r=>RZ[r]).join("、")}`:o.mode==="你的"?`你的模板 ${o.t}`:`从零排`;
  return [cat,str(t.lead,60)||"—",how+(why?`：${why}`:""),VOL[o.volume],o.k.zh+"："+o.k.name+(o.acts.length?"；"+o.acts.map(a=>"「"+a+"」").join(""):"")]}

return {clean,render,finish,answers,distill,fill,shelfLines,OBJ,KINDS,playDoc}})();
