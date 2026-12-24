/* ===== Sofy template library 2.0: finished layouts the model fills, sorted by what the card asks the person to do =====
   A template writes the same vocabulary the model writes, so its output goes through the same engine.
   It is split into four regions (head, lead, body, foot); the model may rewrite any one of them. */
const SofyT=(()=>{
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const s=(v,n=40)=>{const t=[...String(v??"").replace(/\s+/g," ").trim()];let w=0,i=0;for(;i<t.length;i++){w+=/[\u2E80-\uFFFF]/.test(t[i])?1:.55;if(w>n)break}return esc(i<t.length?t.slice(0,Math.max(1,i-1)).join("")+"…":t.join(""))};
const arr=(v,n)=>(Array.isArray(v)?v:[]).filter(x=>x!=null&&x!=="").slice(0,n);
const num=(v,d=0)=>{const x=parseFloat(String(v??"").replace(/[^\d.\-]/g,""));return isFinite(x)?x:d};
const idx=(v,n)=>Math.max(0,Math.min(n-1,Math.round(num(v,0))));
const ev=(f,style)=>f&&f.find&&f.q?`<img data-find="${s(f.find,12)}" data-q="${s(f.q,60)}" style="${style}">`:"";
const js=v=>JSON.stringify(v).replace(/</g,"\\u003c");
const col=(gap,inner,extra="")=>`<div style="display:flex;flex-direction:column;gap:${gap}px${extra?";"+extra:""}">${inner}</div>`;
/* one line of the diagram outline: the outline's own marks are taken out of what the model wrote */
const line=v=>String(v??"").replace(/->|--|→|—/g," ").replace(/[\n\r|｜!！>@=]/g," ").replace(/\s+/g," ").trim().slice(0,24);
/* a diagram card: the outline goes to the diagram engine (界面系统 0.6), the svg comes back trusted and lands where the token is */
const dg=(x,src,head=true)=>{const d=typeof SofyD!=="undefined"?SofyD.draw(src,329):{svg:""};
 return {head:head&&x.title?`<div class="t-title">${s(x.title,22)}</div>`:"",
  lead:`<div class="bg-k-soft bleed" style="padding:20px 8px;display:flex;justify-content:center">⟦dg0⟧</div>`,
  foot:x.say?`<p class="t-body">${s(x.say,48)}</p>`:"",dg:[d.svg],src}};

const CATS=[
 {id:"do",zh:"去做",say:"到点要动身、要开始、要拿给别人看的一件事。重心是时间和动作。"},
 {id:"pick",zh:"挑一个",say:"几样真东西摆在一起让人选。重心是并排，和被推荐的那一样。"},
 {id:"see",zh:"看懂",say:"一个数、一段变化、一层关系。重心是让形状替人理解。"},
 {id:"play",zh:"玩一下",say:"动手比读懂更快的时候。重心是第一下就能玩。"},
 {id:"keep",zh:"留着",say:"值得记住、收好或庆祝的。重心是安静，和一点点得意。"}];

const T={
/* ---------------- 去做 ---------------- */
poster:{cat:"do",zh:"到点海报",vol:"loud",when:"到点马上要出发或开始的一件事",
 slots:"label 什么时候, time 时间, what 做什么, say 一句理由, mark? 一个字的水印(去、跑、读)",
 ex:{kind:"move",object:"plane",acts:["定好了","晚点"],slots:{label:"明早",time:"6:40",what:"出门去关西机场",say:"南海特急 7:02 发车，提前二十分钟到站刚好。",mark:"去"}},
 r:x=>({head:(x.mark?`<span class="t-wm">${s(x.mark,1)}</span>`:"")+col(4,`<div class="t-label">${s(x.label,12)}</div><div class="t-title">${s(x.what,18)}</div>`),
  lead:`<div class="t-display">${s(x.time,8)}</div>`,
  body:x.say?`<p class="t-body" style="margin-top:auto">${s(x.say,60)}</p>`:""})},

habit:{cat:"do",zh:"打卡",when:"每天或每周都做的一件事到点了：读书、跑步、早睡、背单词，带上这周做了几天",
 slots:"kick 什么时候做什么(如 今晚读书), time 时间, sub 一句现状(如 已经连续 4 天), mark 一个字(读、跑、睡), title 这次做什么(16字内), meta 多久、从哪开始(16字内), week:[七个 0 或 1，周一开始], today 今天是第几天(周一是 0)",
 ex:{kind:"study",acts:["开始读","晚 30 分钟"],slots:{kick:"今晚读书",time:"21:30",sub:"已经连续 4 天",mark:"读",title:"读完《人类简史》第 4 章",meta:"约 25 分钟 · 从第 96 页开始",week:[1,1,1,1,0,0,0],today:4}},
 r:x=>{const wk=arr(x.week,7),td=idx(x.today,7);
  return {lead:`<div class="grad-k bleed" style="margin-top:-8px;padding:20px 20px 16px;display:flex;flex-direction:column;gap:4px;min-height:188px">${x.mark?`<span class="t-wm">${s(x.mark,1)}</span>`:""}<div class="t-label">${s(x.kick,14)}</div><div class="t-display">${s(x.time,8)}</div><div class="t-note" style="margin-top:auto">${s(x.sub,20)}</div></div>`,
   body:col(4,`<div class="t-title">${s(x.title,18)}</div>${x.meta?`<div class="t-note">${s(x.meta,22)}</div>`:""}`),
   foot:`<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px">${[..."一二三四五六日"].map((d,i)=>`<div style="display:flex;flex-direction:column;align-items:center;gap:4px"><i class="${num(wk[i])>0?"bg-k":"bg-k-soft"}${i===td?" now":""}" style="display:block;width:100%;aspect-ratio:1;border-radius:12px"></i><span class="t-label c-mute">${d}</span></div>`).join("")}</div>`}}},

countdown:{cat:"do",zh:"倒推",when:"为了赶一个时间，从它往前排好几步",
 slots:"label, time 关键时间, what 关键那步, steps:[{t 时间(短，如 6:10),label 做什么(10字内)}] 3-5 步, at 关键那步的序号",
 ex:{kind:"move",slots:{label:"明早去关西机场",time:"6:40",what:"出门",at:1,steps:[{t:"6:10",label:"起床，不洗头"},{t:"6:40",label:"出门"},{t:"7:02",label:"南海特急 Rapi:t"},{t:"7:40",label:"值机，托运一件"}]}},
 r:x=>{const st=arr(x.steps,5),at=idx(x.at,st.length||1);
  return {head:`<div class="t-label c-mute">${s(x.label,24)}</div>`,
   lead:col(0,`<div class="t-display c-k">${s(x.time,8)}</div><div class="t-h">${s(x.what,12)}</div>`),
   body:`<div style="display:grid;grid-template-columns:12px auto 1fr;gap:12px 12px;align-items:center;margin-top:12px">${st.map((p,i)=>`<svg width="12" height="12" viewBox="0 0 12 12"><circle cx="6" cy="6" r="${i===at?6:4}" fill="${i===at?"k":i<at?"mute":"hair"}"/></svg><span class="t-num-s${i===at?" c-k":i<at?" c-mute":""}" style="white-space:nowrap">${s(p.t,8)}</span><span class="${i===at?"t-title":"t-body"}${i<at?" c-mute":""}">${s(p.label,16)}</span>`).join("")}</div>`}}},

date:{cat:"do",zh:"某一天",when:"约好的某天要做的事，看它落在这一周的哪天",
 slots:"when 哪天(口语), what, note 要带什么或注意, days:[七个日期数字，周一开始], pick 那天在七天里的序号, photo?:{find,q}",
 ex:{kind:"life",slots:{when:"下周三",what:"带年糕打第二针疫苗",note:"带上疫苗本，打完别洗澡",days:["27","28","29","30","31","1","2"],pick:2,photo:{find:"species",q:"三花猫"}}},
 r:(x,c)=>{const d=arr(x.days,7),p=idx(x.pick,7),W=["一","二","三","四","五","六","日"];
  return {head:x.photo&&c.has(x.photo)?ev(x.photo,"width:100%;height:168px"):"",
   lead:`<div class="t-display c-k">${s(x.when,6)}</div>`,
   body:d.length===7?`<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">${d.map((n,i)=>`<div class="${i===p?"bg-k":""}" style="display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 0;border-radius:12px"><span class="t-label${i===p?" c-white":" c-mute"}">${W[i]}</span><span class="t-num-s${i===p?" c-white":""}">${s(n,2)}</span></div>`).join("")}</div>`:"",
   foot:col(4,`<div class="t-title">${s(x.what,18)}</div>${x.note?`<div class="t-note">${s(x.note,30)}</div>`:""}`)}}},

timer:{cat:"do",zh:"计时环",when:"现在就开始、要专心一段时间的事",
 slots:"minutes 分钟数, task 做什么, note 一句",
 ex:{kind:"study",acts:["写完了"],slots:{minutes:25,task:"把申请书写完",note:"一次只做这一件，铃响再停。"}},
 r:x=>{const m=Math.max(1,Math.min(180,Math.round(num(x.minutes,25))));
  return {head:col(4,`<div class="t-label c-mute">专注</div><div class="t-h">${s(x.task,14)}</div>`),
   foot:x.note?`<p class="t-note">${s(x.note,40)}</p>`:"",
   play:{height:256,html:`<button id="b" aria-label="开始或暂停计时"><svg viewBox="0 0 240 240" width="240" height="240" aria-hidden="true"><circle cx="120" cy="120" r="100" fill="none" style="stroke:var(--k-soft)" stroke-width="18"/><circle id="a" cx="120" cy="120" r="100" fill="none" style="stroke:var(--k)" stroke-width="18" stroke-linecap="round" stroke-dasharray="628.3" stroke-dashoffset="0" transform="rotate(-90 120 120)"/></svg><span id="t"></span><small id="s">点圆开始</small></button>`,
    css:`body{display:grid;place-items:center}button{all:unset;position:relative;width:240px;height:240px;display:grid;place-items:center;cursor:pointer}svg{position:absolute;inset:0}#t{font:800 52px/1 var(--serif);letter-spacing:-.03em;font-variant-numeric:tabular-nums;color:var(--ink)}#s{position:absolute;top:152px;font:600 15px var(--sans);color:var(--mute)}button:focus-visible{outline:2px solid var(--k);outline-offset:4px;border-radius:50%}`,
    js:`const T=${m}*60;let left=T,run=false,last=0;const a=document.getElementById("a"),t=document.getElementById("t"),st=document.getElementById("s");
function draw(){t.textContent=String(Math.floor(left/60)).padStart(2,"0")+":"+String(Math.floor(left%60)).padStart(2,"0");a.setAttribute("stroke-dashoffset",(628.3*(1-left/T)).toFixed(1))}
function tick(ts){if(!run)return;if(last)left=Math.max(0,left-(ts-last)/1000);last=ts;draw();if(left<=0){run=false;st.textContent="完成";return}requestAnimationFrame(tick)}
document.getElementById("b").onclick=()=>{run=!run;st.textContent=run?"点圆暂停":"已暂停";if(run){last=0;requestAnimationFrame(tick)}};draw();`}}}},

steps:{cat:"do",zh:"按顺序",when:"要按先后做的几件事，或者「从哪开始」",
 slots:"label, items:[{label 做什么,note 怎么做}] 最多4条, now 现在该做第几条",
 ex:{kind:"move",acts:["做完了"],slots:{label:"练腹肌，从这三件开始",now:0,items:[{label:"平板支撑 60 秒",note:"撑不住换跪姿，一样算数"},{label:"卷腹 15 个",note:"下背贴地，慢放"},{label:"少喝一杯含糖饮料",note:"腹肌一半在厨房"}]}},
 r:x=>{const it=arr(x.items,4),n=idx(x.now,it.length||1),cur=it[n]||{};
  return {head:`<div class="t-label c-mute">${s(x.label,24)}</div>`,
   lead:col(8,`<div class="t-display c-k">${s(cur.label,12)}</div>${cur.note?`<div class="t-body">${s(cur.note,30)}</div>`:""}`),
   body:it.length>1?`<div style="display:grid;grid-template-columns:28px 1fr;gap:12px 8px;align-items:baseline;margin-top:20px">${it.map((p,i)=>i===n?"":`<span class="t-num-s c-mute">${i+1}</span>${col(0,`<span class="t-body">${s(p.label,16)}</span>${p.note?`<span class="t-note">${s(p.note,24)}</span>`:""}`)}`).join("")}</div>`:""}}},

phrase:{cat:"do",zh:"拿给别人看",when:"要把一句话拿给店员、司机、医生看",
 slots:"to 给谁(用对方的语言), lines:[对方语言的要点，每条一个词或短句] 最多4条, big 最要紧的一句(对方语言，8字内), note 给他自己看的一句提醒(用「用户说」那句的语言)",
 ex:{kind:"study",slots:{to:"店員さんへ",lines:["ピーナッツ","ごま","えび"],big:"食べられません",note:"芝麻油、汤底里也常有，点单第一句就说。"}},
 r:x=>({head:`<div class="m-paper lift" style="padding:32px 20px 52px;display:flex;flex-direction:column;gap:12px;transform:rotate(-1.5deg)"><div class="t-label c-mute">${s(x.to,16)}</div>${col(8,arr(x.lines,4).map(l=>`<div class="${arr(x.lines,4).some(v=>[...String(v)].length>9)?"t-title":"t-h"}">${s(l,30)}</div>`).join(""))}</div>`,
  lead:`<div style="position:relative;padding:0 12px;margin-top:-32px"><div class="${[...String(x.big||"")].length>14?"t-h":"t-display"} c-k">${s(x.big,30)}</div></div>`,
  foot:x.note?`<p class="t-note" style="padding:0 12px">${s(x.note,40)}</p>`:""})},

/* ---------------- 挑一个 ---------------- */
shelf:{cat:"pick",zh:"一摞封面",when:"推荐几本书、几部电影或剧，挑一本先看",
 slots:"title, items:[{find:\"book|film\",q 原名加作者,name,by}] 3个, pick 先看哪个的序号, why 为什么先看它",
 ex:{kind:"study",acts:["加进书架"],slots:{title:"学到 N3，可以读这三本原版",pick:1,why:"句子短，词汇日常，一个暑假的故事。读完会想接着读下一本。",items:[{find:"book",q:"博士の愛した数式 小川洋子",name:"博士の愛した数式",by:"小川洋子"},{find:"book",q:"西の魔女が死んだ 梨木香歩",name:"西の魔女が死んだ",by:"梨木香歩"},{find:"book",q:"ノルウェイの森 村上春樹",name:"ノルウェイの森",by:"村上春樹"}]}},
 r:(x,c)=>{const it=arr(x.items,3),p=idx(x.pick,it.length||1),cur=it[p]||{};
  const order=it.length===3?[it[(p+1)%3],cur,it[(p+2)%3]]:it,all=it.length&&it.every(i=>c.has(i));
  const books=all?order.map(i=>{const mid=i===cur;return `<div style="position:relative;z-index:${mid?2:1};width:${mid?128:96}px;margin:0 ${mid?-12:0}px;transform:rotate(${mid?0:(i===order[0]?-5:5)}deg)">${ev(i,"width:100%")}</div>`}).join("")
   :order.map((i,j)=>{const mid=i===cur;return `<div class="m-spine${mid?"":j?" paper":" ink"}" style="width:${mid?64:52}px;height:${mid?212:[184,0,196][j]}px"><span class="t-title t-vert">${s(i.name,8)}</span></div>`}).join("");
  return {head:`<div class="t-label c-mute">${s(x.title,24)}</div>`,
   lead:`<div style="display:flex;align-items:flex-end;justify-content:center;gap:${all?0:8}px;padding:20px 0 8px">${books}</div>`,
   body:col(4,`<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="t-h c-k">${s(cur.name,12)}</span><span class="t-note">${s(cur.by,12)}</span></div>${x.why?`<p class="t-body">${s(x.why,40)}</p>`:""}`)}}},

grid:{cat:"pick",zh:"四宫格",when:"推荐四张专辑、四个 App、四部片，并排比",
 slots:"title, items:[{find:\"music|app|film|book\",q,name,note}] 4个, pick 最推荐的序号, say 一句",
 ex:{kind:"study",slots:{title:"背单词，这四个最好用",pick:0,say:"Anki 最难上手，也最难放弃：间隔重复是真有用。",items:[{find:"app",q:"AnkiMobile Flashcards",name:"AnkiMobile",note:"自己做卡，最狠"},{find:"app",q:"Duolingo",name:"Duolingo",note:"每天五分钟"},{find:"app",q:"Memrise",name:"Memrise",note:"真人视频"},{find:"app",q:"LingoDeer",name:"LingoDeer",note:"日语语法清楚"}]}},
 r:(x,c)=>{const it=arr(x.items,4),p=idx(x.pick,it.length||1);
  return {head:`<div class="t-label c-mute">${s(x.title,24)}</div>`,
   lead:`<div style="display:grid;grid-template-columns:1fr 1fr;gap:20px 20px">${it.map((i,j)=>col(8,`${c.has(i)?ev(i,"width:100%"):`<div class="${j===p?"bg-k":"bg-k-soft"}" style="aspect-ratio:1;display:flex;align-items:flex-end;padding:12px;border-radius:12px"><span class="t-h${j===p?" c-white":""}">${s(i.name,8)}</span></div>`}${col(0,`<span class="t-label${j===p?" c-k":""}">${s(i.name,16)}</span>${i.note?`<span class="t-note">${s(i.note,16)}</span>`:""}`)}`)).join("")}</div>`,
   foot:x.say?`<p class="t-body">${s(x.say,40)}</p>`:""}}},

photos:{cat:"pick",zh:"照片挑选",when:"推荐几个地方、几道菜、几种动物，长相就是理由",
 slots:"title, items:[{find:\"place|dish|species|product\",q 当地语言的名字,name,note}] 3个, pick 最推荐的序号",
 ex:{kind:"move",slots:{title:"在京都想安静待一会儿",pick:0,items:[{find:"place",q:"天龍寺",name:"天龙寺",note:"坐在方丈廊下看曹源池"},{find:"place",q:"金閣寺",name:"金阁寺",note:"上午顺光"},{find:"place",q:"清水寺",name:"清水寺",note:"清早人最少"}]}},
 r:(x,c)=>{const it=arr(x.items,3),p=idx(x.pick,it.length||1),cur=it[p]||{},rest=it.filter((_,j)=>j!==p),pics=rest.length&&rest.every(i=>c.has(i));
  /* the photo is the reason to pick: without it the name gets the space, and the small ones show photos only if all of them have one */
  return {head:`<div class="t-label c-mute">${s(x.title,24)}</div>`,
   lead:col(8,c.has(cur)?`${ev(cur,"width:100%;height:200px")}<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap"><span class="t-h c-k">${s(cur.name,10)}</span><span class="t-note">${s(cur.note,20)}</span></div>`:`<div class="t-display c-k">${s(cur.name,8)}</div><span class="t-body">${s(cur.note,24)}</span>`),
   body:rest.length?`<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:8px">${rest.map(i=>col(4,`${pics?ev(i,"width:100%;height:112px"):""}<span class="t-title">${s(i.name,8)}</span>${i.note?`<span class="t-note">${s(i.note,12)}</span>`:""}`)).join("")}</div>`:""}}},

versus:{cat:"pick",zh:"二选一票根",when:"两个选项比一比，选一个",
 slots:"title, a:{name,num 关键数字(短，如 2h30 ¥14,720),note}, b:{name,num,note}, pick 0或1, say 一句结论",
 ex:{kind:"move",slots:{title:"东京 → 大阪",pick:0,say:"赶时间也选新干线：市中心到市中心，不用提前去机场。",a:{name:"新干线",num:"2h30",note:"东京站到新大阪，¥14,720"},b:{name:"飞机",num:"3h",note:"含去机场和安检 · ¥12,000 起"}}},
 r:x=>{const p=idx(x.pick,2),t=(o,on)=>`<div class="m-ticket${on?"":" ink"}" style="padding:16px 20px 14px;display:flex;flex-direction:column;height:136px"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:0 12px;line-height:1.2"><span class="t-h">${s(o&&o.name,12)}</span><span class="t-num" style="white-space:nowrap">${s(o&&o.num,12)}</span></div><span class="t-note" style="margin-top:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${s(o&&o.note,22)}</span></div>`;
  return {head:`<div class="t-title">${s(x.title,18)}</div>`,
   lead:col(12,p?t(x.b,1)+t(x.a,0):t(x.a,1)+t(x.b,0)),
   foot:x.say?`<p class="t-body">${s(x.say,44)}</p>`:""}}},

rank:{cat:"pick",zh:"比高低",when:"几样东西按一个数比高低：评分、价格、时长",
 slots:"title, unit 单位, items:[{label,n 数值,note}] 3-5个, lead 最该看的序号",
 ex:{kind:"life",slots:{title:"四条乌丸附近的牙医评分",unit:"分",lead:0,items:[{label:"四条烏丸デンタル",n:4.6,note:"周六也开，会说英语"},{label:"京都駅前歯科",n:4.3,note:"离车站近"},{label:"からすま歯科",n:3.9,note:"等的人多"}]}},
 r:x=>{const it=arr(x.items,5),l=idx(x.lead,it.length||1),cur=it[l]||{},mx=Math.max(...it.map(i=>num(i.n,0)),0)||1;
  return {head:`<div class="t-label c-mute">${s(x.title,26)}</div>`,
   lead:col(0,`<div class="t-display c-k">${s(cur.n,6)}${x.unit?" "+s(x.unit,4):""}</div><div class="t-title">${s(cur.label,16)}</div>`),
   body:col(12,it.map((i,j)=>col(4,`<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><span class="${j===l?"t-title":"t-body"}">${s(i.label,16)}</span><span class="t-num-s${j===l?" c-k":" c-mute"}">${s(i.n,6)}</span></div><svg width="289" height="8" viewBox="0 0 289 8" preserveAspectRatio="none"><rect x="0" y="0" width="289" height="8" rx="4" fill="hair"/><rect x="0" y="0" width="${Math.max(8,num(i.n,0)/mx*289).toFixed(0)}" height="8" rx="4" fill="${j===l?"k":"mute"}"/></svg>${i.note?`<span class="t-note">${s(i.note,24)}</span>`:""}`)).join(""),"margin-top:12px")}}},

/* ---------------- 看懂 ---------------- */
news:{cat:"see",zh:"一条消息",when:"外面发生了一件他在意的事：一次发布、一场比赛的结果、一条新规定、一项研究。主角是发生了什么，不是里面的某个数",
 slots:"source 出处(谁发的、在哪看到的，12字内), url? 原文网址(查到的那条后面「原文」跟着的网址，原样抄过来，点出处就打开它；手边没有就不写，不要自己拼), when 什么时候(如 昨晚、10月27日), head 发生了什么(一句话，16字内，写变了什么), points:[一句话的要点，20字内] 最多3条, why 对他意味着什么、接下来是什么(一句话，36字内，卡上称他为「你」), item? 这件事的主角是一样真东西时({find,q,name}：一个 App、一本书、一部片、一个人、一个地方)；讲的就是查到的那篇文章时写 {find:page,q:原文网址,name:出处}，画那篇文章自己的配图",
 ex:{kind:"study",slots:{source:"日本国际交流基金",when:"10月20日",head:"N3 听力改成先看图再听",points:["12 月这次考试就开始","题量不变，每题只放一遍"],why:"每天的跟读照旧，周末做真题时改成先看图、只听一遍。"}},
 r:(x,c)=>{const it=x.item,pic=c.has(it),photo=pic&&c.kind(it)==="photo",p=arr(x.points,3),h=String(x.head||""),big=/[\u3040-\u9fff]/.test(h)||[...h].length<=12;
  /* the source opens the page the news came from; the arrow after it is how you can tell, and the tap reaches a little above and below the line.
     Source and date sit together on the left: the top right corner is where the card's object sticks on */
  const url=String(x.url||"").trim(),link=/^https?:\/\/[^\s"'<>]+$/i.test(url),src=s(x.source||(link?"原文":""),14);
  const from=link?`<a class="t-label" href="${esc(url)}" style="padding:12px 0;margin:-12px 0">${src}<span class="c-mute"> ↗</span></a>`:`<span class="t-label">${src}</span>`;
  /* the headline is the lead; a Latin sentence can't be one line of display type, so it drops to a heading.
     It is a sentence, not a number with a unit: the inner span keeps the engine from making its digits big and the rest small.
     Short words between spaces (T1, 2:1, 击败) never break in the middle, so a mixed headline wraps at its spaces */
  const word=w=>[...w].length<=6?`<span style="display:inline-block">${w}</span>`:w;
  return {head:(photo?ev(it,"width:100%;height:168px"):"")+`<div style="display:flex;align-items:center;gap:12px">${pic&&!photo?ev(it,"width:44px"):""}${from}${x.when?`<span class="t-label c-mute" style="white-space:nowrap">${s(x.when,8)}</span>`:""}</div>`,
   lead:`<div class="${big?"t-display":"t-h"} c-k"><span>${s(h,big?18:40).split(" ").map(word).join(" ")}</span></div>`,
   body:p.length?`<div style="display:grid;grid-template-columns:8px 1fr;gap:8px 12px">${p.map(t=>`<i class="bg-k" style="display:block;width:8px;height:8px;border-radius:999px;margin-top:8px"></i><span class="t-body">${s(t,24)}</span>`).join("")}</div>`:"",
   foot:x.why?`<p class="t-body bg-k-soft" style="padding:12px 20px;border-radius:20px">${s(x.why,40)}</p>`:""}}},

number:{cat:"see",zh:"一个数",when:"他要的答案本身就是一个数（睡了多久、比分、花了多少、还差几天），旁边两三个数帮它站住。版本号、日期、编号不是这种数",
 slots:"label, value 那个数(带单位), say 一句意思, facts:[{v,label}] 最多3个",
 ex:{kind:"move",object:"shoe",slots:{label:"全马配速 5:30",value:"3:52",say:"32 公里以后不掉速，才算练够。",facts:[{v:"5:00",label:"配速 → 3:31"},{v:"6:00",label:"配速 → 4:13"},{v:"32 km",label:"最长一次跑过"}]}},
 r:x=>{const f=arr(x.facts,3);
  return {head:`<div class="t-label c-mute">${s(x.label,24)}</div>`,
   lead:`<div class="t-display c-k">${s(x.value,10)}</div>`,
   body:x.say?`<p class="t-body">${s(x.say,40)}</p>`:"",
   foot:f.length?`<div style="display:grid;grid-template-columns:repeat(${f.length},1fr);gap:12px;margin-top:20px">${f.map(i=>col(0,`<span class="t-num-s">${s(i.v,8)}</span><span class="t-label c-mute">${s(i.label,10)}</span>`)).join("")}</div>`:""}}},

trend:{cat:"see",zh:"起伏",when:"一段时间里怎么变：这周睡眠、每月花销、体重",
 slots:"label, value 总结的数(带单位，如 6h42 ¥4,820), unit_note 这个数是什么, bars:[{label 短,n 数值}] 3-12个, lead 要指出的那一根, say 一句",
 ex:{kind:"rest",slots:{label:"这周睡得怎么样",value:"6h42",unit_note:"每晚平均",lead:4,say:"比上周少 24 分钟。周五睡得最长，因为早上没有课。",bars:[{label:"一",n:6.5},{label:"二",n:6.3},{label:"三",n:7},{label:"四",n:6.4},{label:"五",n:7.9},{label:"六",n:7.4},{label:"日",n:6.1}]}},
 r:x=>{const b=arr(x.bars,12),l=idx(x.lead,b.length||1),n=b.length||1,g=n>8?6:12,w=(289-g*(n-1))/n,mx=Math.max(...b.map(i=>num(i.n,0)),0)||1,mn=Math.min(...b.map(i=>num(i.n,0)));
  const base=mn>mx*.5?mn*.8:0,h=i=>Math.max(8,(num(i.n,0)-base)/(mx-base||1)*96);
  return {head:`<div class="t-label c-mute">${s(x.label,24)}</div>`,
   lead:col(0,`<div class="t-display c-k">${s(x.value,12)}</div>${x.unit_note?`<div class="t-note">${s(x.unit_note,16)}</div>`:""}`),
   body:col(8,`<svg width="289" height="104" viewBox="0 0 289 104">${b.map((i,j)=>`<rect x="${(j*(w+g)).toFixed(1)}" y="${(104-h(i)).toFixed(1)}" width="${w.toFixed(1)}" height="${h(i).toFixed(1)}" rx="${Math.min(6,w/3).toFixed(1)}" fill="${j===l?"k":"k-soft"}"/>`).join("")}</svg><div style="display:grid;grid-template-columns:repeat(${n},1fr);gap:${g}px">${b.map((i,j)=>`<span class="t-label${j===l?" c-k":" c-mute"}" style="text-align:center">${s(i.label,3)}</span>`).join("")}</div>`,"margin-top:12px"),
   foot:x.say?`<p class="t-body">${s(x.say,44)}</p>`:""}}},

part:{cat:"see",zh:"部分和整体",when:"一个整体分成几份：钱花在哪、时间用在哪",
 slots:"label, total 总数(带单位), parts:[{label,n 数值,v 显示的值}] 2-5份, lead 要指出的那一份, say 一句",
 ex:{kind:"life",slots:{label:"十月花了多少",total:"¥4,820",lead:0,say:"吃饭占了一半，其中外卖 1,140。",parts:[{label:"吃饭",n:2410,v:"2,410"},{label:"交通",n:980,v:"980"},{label:"书",n:760,v:"760"},{label:"其他",n:670,v:"670"}]}},
 r:x=>{const p=arr(x.parts,5),l=idx(x.lead,p.length||1),tot=p.reduce((a,i)=>a+Math.max(0,num(i.n,0)),0)||1,gap=4,avail=289-gap*(p.length-1);let at=0,si=0;const sh=["ink","mute","hair","k-soft"];
  const segs=p.map((i,j)=>{const w=Math.max(6,Math.max(0,num(i.n,0))/tot*avail),r=`<rect x="${at.toFixed(1)}" y="0" width="${w.toFixed(1)}" height="28" rx="6" fill="${j===l?"k":sh[si++%4]}"/>`;at+=w+gap;return r}).join("");
  return {head:`<div class="t-label c-mute">${s(x.label,24)}</div>`,
   lead:`<div class="t-display">${s(x.total,10)}</div>`,
   body:col(12,`<svg width="289" height="28" viewBox="0 0 ${Math.ceil(at-gap)} 28" preserveAspectRatio="none">${segs}</svg><div style="display:grid;grid-template-columns:repeat(${Math.min(4,p.length)},1fr);gap:12px">${p.slice(0,4).map((i,j)=>col(0,`<span class="t-num-s${j===l?" c-k":""}">${s(i.v||i.n,8)}</span><span class="t-label c-mute">${s(i.label,6)}</span>`)).join("")}</div>`,"margin-top:12px"),
   foot:x.say?`<p class="t-body">${s(x.say,40)}</p>`:""}}},

network:{cat:"see",zh:"一圈关系",when:"一个中心和周围几个相关的：人物、概念、词族、一件事的各方",
 slots:"title 主题或问题, center 中心(最多4字), note 中心的一句注(10字内), items:[{label 最多4字,note 最多10字}] 3-6个, ties?:[[label,label]] 周围之间也有关系时才给, say 一句",
 ex:{kind:"study",acts:["换个看法","存到近期"],slots:{title:"带「気」的词",center:"気",note:"读き，意思是气",say:"都读「き」，前面那个字决定意思。",items:[{label:"天気",note:"てんき · 天气"},{label:"元気",note:"げんき · 精神"},{label:"人気",note:"にんき · 受欢迎"},{label:"電気",note:"でんき · 电、电灯"},{label:"空気",note:"くうき · 空气"}]}},
 r:x=>{const it=arr(x.items,6),c=line(x.center)||"?";
  return dg(x,[`关系 ${line(x.title)}`,`${c}${x.note?" | "+line(x.note):""} !`,...it.map(i=>`${line(i.label)}${i.note?" | "+line(i.note):""}`),...it.map(i=>`${c} -- ${line(i.label)}`),
   ...arr(x.ties,6).filter(t=>Array.isArray(t)&&t.length===2).map(t=>`${line(t[0])} -- ${line(t[1])}`)].join("\n"))}},

tree:{cat:"see",zh:"一棵树",when:"一个主题分成几支，每支下面几项：备考计划、一本书的结构、一个决定要考虑的几面",
 slots:"title 主题(最多10字), branches:[{label 最多6字, items:[{label 最多8字, note 最多12字}] 1-3项}] 2-4支, focus 最要紧那一项的 label, say 一句",
 ex:{kind:"study",acts:["换个看法","存到近期"],slots:{title:"日语 N3 备考",focus:"每日跟读",say:"离考试还有 9 周，听力最弱，先补听力。",branches:[{label:"词汇",items:[{label:"核心 3000 词",note:"每天 60 个"},{label:"汉字读音",note:"音读训读分开"}]},{label:"语法",items:[{label:"N3 句型",note:"120 个，已学 74"},{label:"易混句型",note:"做成对照表"}]},{label:"听力",items:[{label:"每日跟读",note:"15 分钟"},{label:"真题音频",note:"每周两套"}]},{label:"阅读",items:[{label:"短文",note:"每天一篇"}]}]}},
 r:x=>{const f=line(x.focus),out=[`导图 ${line(x.title)}`];
  arr(x.branches,4).forEach(b=>{out.push(line(b.label));arr(b.items,3).forEach(i=>out.push(`  ${line(i.label)}${i.note?" | "+line(i.note):""}${f&&line(i.label)===f?" !":""}`))});
  return dg(x,out.join("\n"),false)}},

flow:{cat:"see",zh:"一条流程",when:"一件事要经过的几步，看懂顺序和哪一步最费劲：办签证、搬家、申请学校",
 slots:"title, steps:[{label 最多8字, note 最多14字}] 3-6步, at 最要紧那步的序号(从 0 开始), say",
 ex:{kind:"move",acts:["换个看法","存到近期"],slots:{title:"申请日本旅游签证",at:0,say:"一共五步，准备材料最花时间，留出一周。",steps:[{label:"准备材料",note:"护照、照片、在职证明、流水"},{label:"填写申请表",note:"网上填好后打印"},{label:"预约递交",note:"选最近的送签点"},{label:"递交材料",note:"本人或旅行社代办"},{label:"取签",note:"一般 5 个工作日"}]}},
 r:x=>{const st=arr(x.steps,6),at=idx(x.at,st.length||1);
  return dg(x,["结构 "+line(x.title),...st.map((p,i)=>`${line(p.label)}${p.note?" | "+line(p.note):""}${i===at?" !":""}`)].join("\n"))}},

quad:{cat:"see",zh:"两个维度",when:"几件事按两个标准摆开，看先做哪件或选哪个：急不急和重不重要、价格和口碑",
 slots:"title, x:[左端,右端] 横轴两头(各4字内), y:[下端,上端], items:[{label 最多6字, x 0到1, y 0到1}] 4-8个, focus 最该先看的那一项的 label, say",
 ex:{kind:"study",acts:["换个看法","存到近期"],slots:{title:"这周的八件事",x:["不急","急"],y:["不重要","重要"],focus:"面试准备",say:"先做右上角那两件，左下角的可以放掉。",items:[{label:"面试准备",x:.86,y:.9},{label:"交房租",x:.72,y:.68},{label:"读完第 4 章",x:.3,y:.78},{label:"跑步三次",x:.4,y:.6},{label:"回邮件",x:.74,y:.3},{label:"买猫粮",x:.6,y:.42},{label:"整理相册",x:.16,y:.22},{label:"看新番",x:.3,y:.1}]}},
 r:x=>{const X=arr(x.x,2),Y=arr(x.y,2),f=line(x.focus),c=v=>Math.max(0,Math.min(1,num(v,.5))).toFixed(2);
  return dg(x,["象限 "+line(x.title),`x ${line(X[0])||"低"} → ${line(X[1])||"高"}`,`y ${line(Y[0])||"低"} → ${line(Y[1])||"高"}`,
   ...arr(x.items,8).map(i=>`${line(i.label)} @ ${c(i.x)}, ${c(i.y)}${f&&line(i.label)===f?" !":""}`)].join("\n"))}},

thing:{cat:"see",zh:"一件真东西",when:"讲清楚一样具体的东西：一个品种、一个地方、一本书、一道菜、一件作品",
 slots:"item:{find,q,name}, facts:[{v,label}] 最多3个, say 一句",
 ex:{kind:"life",slots:{item:{find:"species",q:"布偶猫",name:"布偶猫"},say:"安静，不太叫，适合公寓；毛长，每周梳两三次。",facts:[{v:"4–9 kg",label:"成年体重"},{v:"很少",label:"叫声"},{v:"多",label:"掉毛"}]}},
 r:(x,c)=>{const i=x.item||{},f=arr(x.facts,3),photo=c.has(i),cover=photo&&c.kind(i)!=="photo";
  /* a work of art is shown whole, as large as its shape allows; covers, icons and faces stay small */
  const art=photo&&c.kind(i)==="art"&&i.find!=="music",aw=art?Math.floor(Math.min(313,240*Math.max(.45,num(c.ratio&&c.ratio(i),1)))):0;
  return {head:photo?(art?ev(i,`width:${aw}px`):cover?`<div style="display:flex;justify-content:center;padding-top:12px">${ev(i,"width:150px")}</div>`:ev(i,"width:100%;height:220px")):"",
   lead:`<div class="t-display c-k">${s(i.name,10)}</div>`,
   body:x.say?`<p class="t-body">${s(x.say,44)}</p>`:"",
   foot:f.length?`<div style="display:grid;grid-template-columns:repeat(${f.length},1fr);gap:12px;margin-top:8px">${f.map(v=>col(0,`<span class="t-num-s">${s(v.v,8)}</span><span class="t-label c-mute">${s(v.label,8)}</span>`)).join("")}</div>`:""}}},

gallery:{cat:"see",zh:"看样子",tall:220,when:"要他看几样东西长什么样，样子本身就是要说的：几种风格、几件作品（画、海报、设计、地图）、几座建筑、几个人",
 slots:"title, items:[{find:\"art|style|place|person|product|species\",q 维基上的条目名(西方的用英文原名),name 显示的名字,note 看点(20字内)}] 2-4个, say 一句",
 ex:{kind:"study",slots:{title:"三种把信息排清楚的做法",say:"三个都在做同一件事：读者只给三秒，你安排他这三秒看什么。",items:[{find:"style",q:"International Typographic Style",name:"瑞士国际主义",note:"网格定版面，字号拉开层级"},{find:"style",q:"Isotype (picture language)",name:"Isotype",note:"一个图形是一个单位，数量靠重复"},{find:"art",q:"Tube map",name:"伦敦地铁图",note:"扔掉地理，只留换乘"}]}},
 r:(x,c)=>{const it=arr(x.items,4),pic=it.filter(i=>c.has(i)),plain=it.filter(i=>!c.has(i)),W=313,G=12;
  /* the pictures hang like a wall: one or two to a row, a row at one height, each as wide as its own shape asks. what has no picture is named below, never given a stand-in */
  const R=i=>Math.max(.45,Math.min(2.4,num(c.ratio&&c.ratio(i),1)));
  const rows=pic.length===3?[[pic[0]],[pic[1],pic[2]]]:pic.length===4?[[pic[0],pic[1]],[pic[2],pic[3]]]:pic.length?[pic]:[];
  const row=r=>{const one=r.length===1,h=Math.min(one?220:150,(W-G*(r.length-1))/r.reduce((a,i)=>a+R(i),0));
   return `<div style="display:flex;gap:${G}px;align-items:flex-start">${r.map(i=>{const w=Math.floor(h*R(i));return col(8,`${ev(i,`width:${w}px`)}${col(0,`<span class="${one?"t-title":"t-label"}">${s(i.name,one?16:12)}</span>${i.note?`<span class="t-note">${s(i.note,one?24:20)}</span>`:""}`)}`,`width:${w}px;flex-shrink:0`)}).join("")}</div>`};
  return {head:`<div class="t-label c-mute">${s(x.title,24)}</div>`,
   lead:rows.length?col(20,rows.map(row).join("")):"",
   body:plain.length?col(12,plain.map(i=>col(0,`<span class="t-title">${s(i.name,16)}</span>${i.note?`<span class="t-note">${s(i.note,24)}</span>`:""}`)).join(""),rows.length?"margin-top:8px":""):"",
   foot:x.say?`<p class="t-body">${s(x.say,44)}</p>`:""}}},

/* ---------------- 玩一下 ---------------- */
quiz:{cat:"play",zh:"认一认",when:"认字、认词、认假名：点一下就知道对不对",
 slots:"title, items:[{q 题面,a 答案}] 3-10个, note",
 ex:{kind:"study",slots:{title:"さ行，点出读音",note:"し 读 shi，不是 si。",items:[{q:"さ",a:"sa"},{q:"し",a:"shi"},{q:"す",a:"su"},{q:"せ",a:"se"},{q:"そ",a:"so"}]}},
 r:x=>{const it=arr(x.items,10).map(i=>({q:String(i.q||"").slice(0,6),a:String(i.a||"").slice(0,10)})).filter(i=>i.q&&i.a);
  return {head:`<div class="t-h">${s(x.title,16)}</div>`,
   foot:x.note?`<p class="t-note">${s(x.note,40)}</p>`:"",
   play:it.length>=2?{height:300,html:`<div id="d"></div><div id="q"></div><div id="o"></div>`,
    css:`body{display:flex;flex-direction:column;align-items:center;padding:8px 20px 0;gap:12px}#d{display:flex;gap:6px}#d i{width:8px;height:8px;border-radius:50%;background:var(--k-soft)}#d i.on{background:var(--k)}#q{font:900 120px/1 var(--zh);color:var(--ink);height:132px;display:grid;place-items:center;transition:color .2s}#q.ok{color:var(--k)}#o{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;width:100%}button{all:unset;height:52px;border-radius:20px;background:var(--k-soft);display:grid;place-items:center;font:800 19px var(--serif);color:var(--ink);cursor:pointer}button.no{background:var(--hair);color:var(--mute);animation:sh .3s}button:focus-visible{outline:2px solid var(--k)}@keyframes sh{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}`,
    js:`const I=${js(it)};let n=0;const d=document.getElementById("d"),q=document.getElementById("q"),o=document.getElementById("o");
d.innerHTML=I.map(()=>"<i></i>").join("");
function show(){const it=I[n%I.length];q.className="";q.textContent=it.q;const pool=[...new Set(I.map(x=>x.a))].filter(a=>a!==it.a).sort(()=>Math.random()-.5).slice(0,2);const opts=[it.a,...pool].sort(()=>Math.random()-.5);
o.innerHTML="";opts.forEach(a=>{const b=document.createElement("button");b.textContent=a;b.onclick=()=>{if(a===it.a){q.className="ok";d.children[n%I.length].className="on";n++;setTimeout(show,520)}else{b.className="no"}};o.appendChild(b)})}
show();`}:null}}},

adjust:{cat:"play",zh:"拖一拖",when:"一个数改了另一个数跟着变：换算、配速和完赛时间",
 slots:"label, value 起始值, min, max, step, in 输入的单位(人读到的，如 /公里), rate 输出=输入×rate, out 输出的单位, out_label 输出叫什么, in_fmt \"num\"|\"ms\"(输入是秒，显示成 分:秒), out_fmt \"num\"|\"hm\"(输出是分钟，显示成 时:分), note。配速、时长这类时间一定用 in_fmt/out_fmt，人读到的是 5:30 和 3:52，不是 330 和 232",
 ex:{kind:"life",slots:{label:"日元换人民币",value:4800,min:0,max:50000,step:100,in:"円",rate:0.048,out:"元",out_label:"约合",fmt:"num",note:"按今天的汇率 0.048，刷卡另加 1–2%。"}},
 r:x=>{const c={v:num(x.value,100),min:num(x.min,0),max:num(x.max,num(x.value,100)*4||100),step:Math.max(.01,num(x.step,1)),rate:num(x.rate,1),inu:String(x.in||"").slice(0,6),outu:String(x.out||"").slice(0,6),ol:String(x.out_label||"").slice(0,8),inf:x.in_fmt==="ms"||x.fmt==="ms"?"ms":"num",outf:x.out_fmt==="hm"||x.fmt==="hm"||x.fmt==="ms"?"hm":"num"};
  if(c.inf==="ms")c.inu=c.inu.replace(/^(秒|sec|s)\s*(?=\/)/i,"");
  return {head:`<div class="t-h">${s(x.label,16)}</div>`,
   foot:x.note?`<p class="t-note">${s(x.note,44)}</p>`:"",
   play:{height:220,html:`<div id="s" tabindex="0" role="slider" aria-label="${s(x.label,16)}"><span id="v"></span><small id="iu"></small></div><div id="hint">左右拖动数字</div><div id="out"><small id="ol"></small><b id="o"></b><small id="ou"></small></div>`,
    css:`body{padding:8px 20px 0;display:flex;flex-direction:column;gap:12px}#s{cursor:ew-resize;display:flex;align-items:baseline;gap:6px;touch-action:none;outline:none}#v{font:800 72px/1 var(--serif);letter-spacing:-.04em;color:var(--ink);font-variant-numeric:tabular-nums;border-bottom:3px dotted var(--k-soft)}#s:focus-visible #v{border-bottom-color:var(--k)}small{font:900 17px var(--zh);color:var(--mute);white-space:nowrap}#hint{font:600 14px var(--sans);color:var(--mute)}#out{display:flex;align-items:baseline;gap:8px;margin-top:8px}#o{font:800 52px/1 var(--serif);letter-spacing:-.03em;color:var(--k-t);font-variant-numeric:tabular-nums}`,
    js:`const C=${js(c)};let v=C.v,x0=null,v0=0;const s=document.getElementById("s");
const ms=t=>Math.floor(t/60)+":"+String(Math.round(t%60)).padStart(2,"0"),hm=t=>Math.floor(t/60)+":"+String(Math.round(t%60)).padStart(2,"0");
const f=(n,k)=>k==="ms"?ms(n):k==="hm"?hm(n):(Math.abs(n)>=1000?Math.round(n).toLocaleString("en-US"):(+n.toFixed(n<10?2:1)).toString());
document.getElementById("iu").textContent=C.inu;document.getElementById("ou").textContent=C.outu;document.getElementById("ol").textContent=C.ol;
function set(n){v=Math.max(C.min,Math.min(C.max,Math.round(n/C.step)*C.step));document.getElementById("v").textContent=f(v,C.inf);document.getElementById("o").textContent=f(v*C.rate,C.outf);s.setAttribute("aria-valuenow",v)}
s.addEventListener("pointerdown",e=>{x0=e.clientX;v0=v;s.setPointerCapture(e.pointerId)});
s.addEventListener("pointermove",e=>{if(x0==null)return;const d=e.clientX-x0;set(v0+Math.sign(d)*Math.pow(Math.abs(d),1.3)*C.step*.6)});
s.addEventListener("pointerup",()=>x0=null);
s.addEventListener("keydown",e=>{if(/Right|Up/.test(e.key)){set(v+C.step);e.preventDefault()}if(/Left|Down/.test(e.key)){set(v-C.step);e.preventDefault()}});set(v);`}}}},

split:{cat:"play",zh:"分一分",when:"一笔钱或一件事按人分，每个人的份可以调",
 slots:"label, total 总数(纯数字), unit 货币符号, people:[{name,w 权重,默认1}] 2-6个, note",
 ex:{kind:"life",slots:{label:"四人合租的月租",total:12000,unit:"¥",note:"按房间大小加减，点 + − 调，总数不变。",people:[{name:"朝南大间",w:1.3},{name:"带阳台",w:1.1},{name:"小间",w:0.8},{name:"小间",w:0.8}]}},
 r:x=>{const c={total:num(x.total,0),u:String(x.unit||"").slice(0,3),p:arr(x.people,6).map(i=>({n:String(i.name||"").slice(0,8),w:Math.max(.2,num(i.w,1))}))};
  return {head:col(4,`<div class="t-label c-mute">${s(x.label,20)}</div><div class="t-num">${s(c.u,3)}${Math.round(c.total).toLocaleString("en-US")}</div>`),
   foot:x.note?`<p class="t-note">${s(x.note,40)}</p>`:"",
   play:c.p.length>=2?{height:Math.min(380,44+c.p.length*56),html:`<svg id="bar" width="289" height="20" aria-hidden="true"></svg><div id="rows"></div>`,
    css:`body{padding:4px 20px 0}#bar{display:block;margin-bottom:12px}.r{display:grid;grid-template-columns:1fr auto 92px;align-items:center;height:56px;gap:12px}.n{font:600 17px var(--sans);color:var(--ink)}.b{display:flex;gap:4px}.b button{all:unset;width:36px;height:36px;border-radius:12px;background:var(--k-soft);display:grid;place-items:center;font:700 20px var(--sans);color:var(--k-t);cursor:pointer}.b button:focus-visible{outline:2px solid var(--k)}.v{font:800 24px/1 var(--serif);text-align:right;font-variant-numeric:tabular-nums;color:var(--ink)}.r.top .v{color:var(--k-t)}`,
    js:`const C=${js(c)};const rows=document.getElementById("rows"),bar=document.getElementById("bar");
function draw(){const W=C.p.reduce((a,p)=>a+p.w,0),mx=Math.max(...C.p.map(p=>p.w));let x=0,sv="";
C.p.forEach((p,i)=>{const w=p.w/W*(289-4*(C.p.length-1));sv+='<rect x="'+x.toFixed(1)+'" width="'+w.toFixed(1)+'" height="20" rx="6" style="fill:'+(p.w===mx?"var(--k)":i%2?"var(--hair)":"var(--k-soft)")+'"/>';x+=w+4});bar.innerHTML=sv;
rows.querySelectorAll(".r").forEach((r,i)=>{const p=C.p[i];r.className="r"+(p.w===mx?" top":"");r.querySelector(".v").textContent=C.u+(Math.round(C.total*p.w/W/10)*10).toLocaleString("en-US")})}
C.p.forEach((p,i)=>{const r=document.createElement("div");r.className="r";r.innerHTML='<span class="n"></span><span class="b"><button aria-label="少一点">−</button><button aria-label="多一点">+</button></span><span class="v"></span>';r.querySelector(".n").textContent=p.n;
const [m,a]=r.querySelectorAll("button");m.onclick=()=>{p.w=Math.max(.2,+(p.w-.1).toFixed(1));draw()};a.onclick=()=>{p.w=Math.min(3,+(p.w+.1).toFixed(1));draw()};rows.appendChild(r)});draw();`}:null}}},

/* ---------------- 留着 ---------------- */
streak:{cat:"keep",zh:"连续",vol:"celebrate",when:"连续做成一件事的里程碑",
 slots:"n 连续几次, unit 天|次|周, what 做的是什么, of 一共画几格(n 到 14), say 一句",
 ex:{kind:"done",slots:{n:7,unit:"天",what:"连续背单词",of:7,say:"一天没落下。明天开始第二周，词会换成 N3 的。"}},
 r:x=>{const n=Math.max(1,Math.min(99,Math.round(num(x.n,1)))),of=Math.max(Math.min(n,14),Math.min(14,Math.round(num(x.of,n)))),g=of>7?(289-8*13)/14+8:289/7,r=Math.min(14,(g-8)/2);
  return {head:`<div class="t-title">${s(x.what,16)}</div>`,
   lead:`<div class="t-display c-k">${n} ${s(x.unit||"天",2)}</div>`,
   body:`<svg width="289" height="${2*r+4}" viewBox="0 0 289 ${2*r+4}">${Array.from({length:of},(_,i)=>`<circle cx="${(r+2+i*g).toFixed(1)}" cy="${r+2}" r="${(i===Math.min(n,of)-1?r:r*.72).toFixed(1)}" fill="${i<n?"k":"hair"}"/>`).join("")}</svg>`,
   foot:x.say?`<p class="t-body">${s(x.say,40)}</p>`:""}}},

verse:{cat:"keep",zh:"一句诗",when:"一句诗、俳句、名言，值得慢慢看",
 slots:"lines:[原文分行] 最多4行, kigo 要点亮的那个词(原文里有的), by 作者, trans 意思(用「用户说」那句的语言), note 一句背景",
 ex:{kind:"study",slots:{lines:["古池や","蛙飛び込む","水の音"],kigo:"蛙",by:"松尾芭蕉，1686 年",trans:"老池塘，青蛙跳进去，水的声音。",note:"季语是「蛙」，春天。"}},
 r:x=>{const k=String(x.kigo||"").trim();const L=arr(x.lines,4).map(l=>{const t=s(l,10);return k&&t.includes(esc(k))?t.replace(esc(k),`<span class="c-k">${esc(k)}</span>`):t});
  return {lead:`<div class="m-paper lift" style="padding:32px 20px;display:flex;flex-direction:row-reverse;justify-content:center;align-items:flex-start;gap:20px;min-height:220px;transform:rotate(-1deg)">${L.map(l=>`<div class="t-h t-vert">${l}</div>`).join("")}</div>`,
   body:col(4,`${x.trans?`<p class="t-body">${s(x.trans,40)}</p>`:""}<span class="t-label c-mute">${s(x.by,16)}</span>`,"margin-top:12px"),
   foot:x.note?`<p class="t-note">${s(x.note,30)}</p>`:""}}},

code:{cat:"keep",zh:"一串号码",when:"要记住、到时候要出示的一串号码：取件码、柜号、预约号",
 slots:"label 是什么号, code 号码, where 在哪用, note 期限或提醒",
 ex:{kind:"life",slots:{label:"取件码",code:"A-1047",where:"7-Eleven 四条乌丸店",note:"10 月 25 日前取，带护照"}},
 r:x=>({lead:`<div class="m-ticket" style="padding:20px 20px 12px;display:flex;flex-direction:column;gap:4px;height:204px"><div class="t-label">${s(x.label,12)}</div><div class="t-display t-code">${s(x.code,12)}</div><div class="t-note" style="margin-top:auto">${s(x.where,22)}</div></div>`,
  foot:x.note?`<p class="t-body">${s(x.note,40)}</p>`:""})},

/* not in the catalogue: a card straight from an outline, for the page's playground and for free layouts */
outline:{cat:"_",zh:"大纲图",when:"",slots:"src 一段图语言大纲",ex:{kind:"study",slots:{}},
 r:x=>{const src=String(x.src||"");const m=typeof SofyD!=="undefined"?SofyD.parse(src):{};const v=m.view||(typeof SofyD!=="undefined"?SofyD.infer(m):"");
  return dg({title:v==="tree"?"":m.title,say:x.say},src,v!=="tree")}},

empty:{cat:"keep",zh:"空了",when:"今天的事都做完了，或者这里还没有东西",
 slots:"object 物件库里的一件, title 一句, say 下一步可以做什么",
 ex:{kind:"rest",slots:{object:"moon",title:"今天的事都做完了",say:"十一点半关灯，明早七点叫你。"}},
 r:x=>({lead:`<div style="display:flex;justify-content:center;padding:20px 0 0"><img data-obj="${s(x.object,12)}" style="width:168px"></div>`,
  body:col(4,`<div class="t-h" style="text-align:center">${s(x.title,14)}</div>${x.say?`<p class="t-note" style="text-align:center">${s(x.say,30)}</p>`:""}`,"padding-bottom:12px")})}
};
Object.entries(T).forEach(([id,t])=>t.id=id);

/* the catalogue the model reads: one line per template, grouped */
function catalogue(){return CATS.map(c=>`${c.zh}\n`+Object.values(T).filter(t=>t.cat===c.id).map(t=>`  ${t.id}：${t.when} · {${t.slots}}`).join("\n")).join("\n")}

/* every {find,q} anywhere in the slots: the pipeline resolves them all */
function finds(v,out=[]){if(Array.isArray(v))v.forEach(x=>finds(x,out));else if(v&&typeof v==="object"){if(v.find&&v.q)out.push({find:String(v.find),q:String(v.q),name:v.name||v.q});Object.values(v).forEach(x=>finds(x,out))}return out}

const REGIONS=["head","lead","body","foot"];
function build(id,slots,ctx){const t=T[id];if(!t)return null;let out;try{out=t.r(slots||{},ctx)||{}}catch(e){out={}}return out}

if(typeof module!=="undefined")module.exports={T,CATS,catalogue,finds,REGIONS,build};
return {T,CATS,catalogue,finds,REGIONS,build}})();
