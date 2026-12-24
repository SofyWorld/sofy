/* ===== Sofy diagram engine 2.0, from 界面系统 0.6 =====
   The model writes an indented outline; the engine owns every coordinate. Five layouts: tree, ring of relations,
   flow, bars, quadrant. One method for all of them: a single lead in the kind colour with a glow of its own colour,
   everything else a supporting object on the card colour with a soft neutral shadow, thin ink lines, no boxes. */
const SofyD=(()=>{
const SANS="-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans', 'Noto Sans SC', system-ui, sans-serif";
const SERIF="'New York', 'Newsreader', 'Noto Serif SC', 'Songti SC', serif";
const PAL=['var(--c1)','var(--c2)','var(--c3)','var(--c4)'];
const cx=typeof document!=='undefined'?document.createElement('canvas').getContext('2d'):{font:'',measureText:t=>({width:[...String(t)].length*9})};
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function tw(t,size,w,fam){cx.font=`${w||400} ${size}px ${fam||SANS}`;return cx.measureText(t).width;}
function wrap(t,size,w,maxW,maxL,fam){
  const ch=[...String(t||'')];const lines=[];let cur='';let i=0;
  for(;i<ch.length;i++){if(cur&&tw(cur+ch[i],size,w,fam)>maxW){lines.push(cur);cur='';if(lines.length===maxL)break;}cur+=ch[i];}
  if(lines.length<maxL){if(cur)lines.push(cur);}
  else if(i<ch.length){let l=lines[maxL-1];while(l&&tw(l+'…',size,w,fam)>maxW)l=l.slice(0,-1);lines[maxL-1]=l+'…';}
  return lines;
}
const curve=(x1,y1,x2,y2)=>{const dx=(x2-x1)/2;return `M${x1.toFixed(1)} ${y1.toFixed(1)} C${(x1+dx).toFixed(1)} ${y1.toFixed(1)} ${(x2-dx).toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;};
let UID=0;
function Box(){const b={x0:1e9,y0:1e9,x1:-1e9,y1:-1e9,add(a,b2,c,d){this.x0=Math.min(this.x0,a);this.y0=Math.min(this.y0,b2);this.x1=Math.max(this.x1,c);this.y1=Math.max(this.y1,d);}};return b;}
function svgWrap(box,inner,pad){pad=pad||10;const w=box.x1-box.x0+pad*2,h=box.y1-box.y0+pad*2;
  return `<svg viewBox="${(box.x0-pad).toFixed(1)} ${(box.y0-pad).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" role="img">${inner}</svg>`;}
const T=(x,y,s,o)=>`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" style="font:${o.w||400} ${o.size}px ${o.fam||SANS};fill:${o.fill||'var(--ink)'}" text-anchor="${o.anchor||'start'}"${o.cls?` class="${o.cls}"`:''}>${esc(s)}</text>`;

/* ---------- parser ---------- */
const VIEWS={'导图':'tree','思维导图':'tree','关系':'net','结构':'flow','流程':'flow','时间':'flow','数值':'bars','象限':'quad'};
function parse(src){
  const m={view:null,title:'',lede:'',items:[],rels:[],nodes:new Map(),vals:[],pts:[],axes:{},target:null,skipped:0};
  const lines=src.replace(/\t/g,'  ').split('\n');let first=true;const stack=[];
  const node=(name)=>{let place=false;name=name.trim();if(/^\[.*\]$/.test(name)){place=true;name=name.slice(1,-1).trim();}
    if(!m.nodes.has(name))m.nodes.set(name,{label:name,note:'',focus:false,place});else if(place)m.nodes.get(name).place=true;return m.nodes.get(name);};
  for(let raw of lines){
    if(!raw.trim())continue;
    const ind=raw.match(/^ */)[0].length;let s=raw.trim().replace(/^[-•·]\s+/,'');
    if(first){first=false;const mm=s.match(/^(\S+)\s+(.+)$/);if(mm&&VIEWS[mm[1]]){m.view=VIEWS[mm[1]];m.title=mm[2].trim();continue;}
      if(VIEWS[s]){m.view=VIEWS[s];continue;}}
    if(s.startsWith('>')){m.lede=s.slice(1).trim();continue;}
    let focus=false;if(/[!！]\s*$/.test(s)){focus=true;s=s.replace(/\s*[!！]\s*$/,'');}
    let r;
    if((r=s.match(/^目标\s*([\d.]+)/))){m.target=+r[1];continue;}
    if((r=s.match(/^([xy])\s+(.+?)\s*(?:→|->)\s*(.+)$/i))){m.axes[r[1].toLowerCase()]=[r[2],r[3]];continue;}
    if((r=s.match(/^(.+?)\s*@\s*([\d.]+)\s*[,，]\s*([\d.]+)/))){m.pts.push({label:r[1].trim(),x:+r[2],y:+r[3],focus});continue;}
    if((r=s.match(/^(.+?)\s*=\s*([\d.]+)\s*(.*)$/))){m.vals.push({label:r[1].trim(),v:+r[2],unit:r[3].trim(),focus});continue;}
    if((r=s.match(/^(.+?)\s*(->|→|--|—)\s*(.+?)(?:\s*[:：]\s*(.+))?$/))){const a=node(r[1]),b=node(r[3]);m.rels.push({a:a.label,b:b.label,dir:r[2]==='->'||r[2]==='→',label:(r[4]||'').trim()});continue;}
    const parts=s.split(/\s*[|｜]\s*/);const label=parts[0].trim();const note=(parts[1]||'').trim();
    if(!label){m.skipped++;continue;}
    const it={label,note,focus,children:[],depth:Math.floor(ind/2)};
    while(stack.length&&stack[stack.length-1].depth>=it.depth)stack.pop();
    if(stack.length)stack[stack.length-1].children.push(it);else m.items.push(it);
    stack.push(it);
  }
  return m;
}
function infer(m){if(m.rels.length)return 'net';if(m.pts.length)return 'quad';if(m.vals.length)return 'bars';if(m.items.some(i=>i.children.length))return 'tree';return 'flow';}
const flat=a=>a.flatMap(x=>[x,...flat(x.children)]);

/* ---------- tree ---------- */
/* One method for every engine: one lead (accent disc / accent text, colored shadow), everything else
   neutral (card-colored discs with a soft shadow, ink text), relations are thin ink lines, no boxes or pills. */
const LN='stroke:var(--ink);stroke-opacity:.16;stroke-width:1.5;fill:none';
const LNF='stroke:var(--c1);stroke-opacity:.55;stroke-width:2;fill:none';
function tree(m,W){
  const narrow=W<520;const box=Box();let out='';
  const title=m.title||'未命名';const ttw=tw(title,17,700,SERIF);
  const rMax=narrow?(ttw>64?Math.ceil(ttw/2)+3:64):170;
  /* a two-line root breaks at a space when it has one, so "N3" stays whole */
  const sp=[...title.matchAll(/ /g)].map(x=>x.index);const best=sp.length&&ttw>rMax?sp.reduce((a,b)=>Math.abs(b-title.length/2)<Math.abs(a-title.length/2)?b:a):-1;
  const rl=best>0?[title.slice(0,best),title.slice(best+1)]:wrap(title,17,700,rMax,2,SERIF);const rtw=Math.max(...rl.map(l=>tw(l,17,700,SERIF)));
  const rw=rtw+32,rh=rl.length*22+20;
  const rootG=(x,y)=>`<g class="nd" data-k="root"><rect class="dz" x="${x}" y="${y}" width="${rw}" height="${rh}" rx="${Math.min(rh/2,20)}" style="fill:var(--ink)"/>${rl.map((l,i)=>T(x+rw/2,y+25+i*22,l,{size:17,w:700,fam:SERIF,fill:'var(--card)',anchor:'middle',cls:'r'})).join('')}</g>`;
  const B=m.items.map(b=>({...b,bw:tw(b.label,15,700),kids:flat(b.children)}));
  if(!B.length)return svgWrap({x0:0,y0:0,x1:rw,y1:rh},rootG(0,0));
  const measure=(list,lw)=>list.forEach(b=>{b.kids.forEach(k=>{k.labs=wrap(k.label,15,600,lw,narrow?2:1);if(!k.labs.length)k.labs=[''];k.lab=k.labs[0];k.lines=k.note?wrap(k.note,14,400,lw,2):[];k.h=k.labs.length*20+k.lines.length*18;});
    b.h=Math.max(28,b.kids.reduce((s,k)=>s+k.h,0)+Math.max(0,b.kids.length-1)*12);});
  const place=(list)=>{const H=list.reduce((s,b)=>s+b.h,0)+Math.max(0,list.length-1)*20;let y=-H/2;
    list.forEach(b=>{b.cy=y+b.h/2;const kh=b.kids.reduce((s,k)=>s+k.h,0)+Math.max(0,b.kids.length-1)*12;let ky=b.cy-kh/2;b.kids.forEach(k=>{k.y=ky;k.cy=ky+10;ky+=k.h+12;});y+=b.h+20;});};
  let sides;
  if(narrow){const mbw=Math.max(...B.map(b=>b.bw));const bx=rw+20,lx=bx+mbw+24;measure(B,Math.max(60,W-lx-4));place(B);
    sides=[{list:B,dir:1,bx,lx,rootEdge:rw}];box.add(0,-rh/2,rw,rh/2);out+=rootG(0,-rh/2);}
  else{measure(B,190);const tot=B.reduce((s,b)=>s+b.h,0);const R=[],L=[];let acc=0;B.forEach(b=>{if(acc<tot/2||B.length<2){R.push(b);acc+=b.h;}else L.push(b);});
    place(R);place(L);
    const mR=Math.max(0,...R.map(b=>b.bw)),mL=Math.max(0,...L.map(b=>b.bw));
    sides=[{list:R,dir:1,bx:rw/2+52,lx:rw/2+52+mR+32,rootEdge:rw/2},{list:L,dir:-1,bx:-(rw/2+52),lx:-(rw/2+52)-mL-32,rootEdge:-rw/2}];
    box.add(-rw/2,-rh/2,rw/2,rh/2);out+=rootG(-rw/2,-rh/2);}
  let edges='',nodes='';
  sides.forEach(sd=>{const d=sd.dir;sd.list.forEach(b=>{
    const bx0=d>0?sd.bx:sd.bx-b.bw, bx1=d>0?sd.bx+b.bw:sd.bx;const hot=b.kids.some(k=>k.focus);
    edges+=`<path d="${curve(sd.rootEdge,0,d>0?bx0-8:bx1+8,b.cy)}" style="${hot?LNF:LN}"/>`;
    nodes+=`<g class="nd" data-k="b:${esc(b.label)}">${T(d>0?bx0:bx1,b.cy+5,b.label,{size:15,w:700,anchor:d>0?'start':'end'})}</g>`;
    box.add(bx0,b.cy-12,bx1,b.cy+12);
    b.kids.forEach(k=>{const anchor=d>0?'start':'end';const tx=sd.lx;const f=k.focus;
      const nw=Math.max(...k.labs.map(l=>tw(l,15,600)),...k.lines.map(l=>tw(l,14)));const dx=d>0?tx-12:tx+12;
      edges+=`<path d="${curve(d>0?bx1+8:bx0-8,b.cy,dx,k.cy)}" style="${f?LNF:LN}"/>`;
      let kg=f?`<circle class="fz" cx="${dx.toFixed(1)}" cy="${k.cy.toFixed(1)}" r="5" style="fill:var(--c1)"/>`:`<circle cx="${dx.toFixed(1)}" cy="${k.cy.toFixed(1)}" r="3" style="fill:var(--ink);fill-opacity:.35"/>`;
      k.labs.forEach((l,i)=>{kg+=T(tx,k.y+15+i*20,l,{size:15,w:f?700:600,fill:f?'var(--c1t)':0,anchor});});
      k.lines.forEach((l,i)=>{kg+=T(tx,k.y+15+k.labs.length*20+i*18,l,{size:14,fill:'var(--mute)',anchor});});
      box.add(d>0?tx-16:tx-nw,k.y,d>0?tx+nw:tx+16,k.y+k.h);
      nodes+=`<g class="nd" data-k="k:${esc(b.label)}:${esc(k.label)}">${kg}</g>`;});
  });});
  return svgWrap(box,out+edges+nodes,16);
}

/* ---------- network ---------- */
function net(m,W){
  const narrow=W<520;const box=Box();
  m.items.forEach(it=>{let name=it.label,place=false;if(/^\[.*\]$/.test(name)){place=true;name=name.slice(1,-1);}
    if(!m.nodes.has(name))m.nodes.set(name,{label:name,note:'',focus:false,place});const nd=m.nodes.get(name);nd.note=it.note||nd.note;nd.focus=nd.focus||it.focus;nd.place=nd.place||place;});
  const N=[...m.nodes.values()];if(!N.length)return '';
  const deg=new Map(N.map(n=>[n.label,0]));m.rels.forEach(r=>{deg.set(r.a,deg.get(r.a)+1);deg.set(r.b,deg.get(r.b)+1);});
  const focus=N.find(n=>n.focus)||N.slice().sort((a,b)=>deg.get(b.label)-deg.get(a.label))[0];
  const adj=new Map(N.map(n=>[n.label,[]]));m.rels.forEach(r=>{adj.get(r.a).push(r.b);adj.get(r.b).push(r.a);});
  const order=[];const seen=new Set([focus.label]);const q=[focus.label];
  while(q.length){const c=q.shift();adj.get(c).forEach(x=>{if(!seen.has(x)){seen.add(x);order.push(x);q.push(x);}});}
  N.forEach(n=>{if(!seen.has(n.label))order.push(n.label);});
  const pos=new Map();pos.set(focus.label,{x:0,y:0});
  const n=order.length;const rx=narrow?Math.max(100,Math.min(120,W/2-52)):150,ry=rx;
  const st=-Math.PI/2+(n%2===0?Math.PI/n:0);
  order.forEach((l,i)=>{const a=st+2*Math.PI*i/n;pos.set(l,{x:Math.cos(a)*rx,y:Math.sin(a)*ry});});
  /* the relation to the lead is written under each person, so lines carry no labels */
  const rel=new Map();m.rels.forEach(r=>{if(r.label){if(r.a===focus.label&&!rel.has(r.b))rel.set(r.b,r.label);else if(r.b===focus.label&&!rel.has(r.a))rel.set(r.a,r.label);}});
  const R=nd=>nd===focus?30:22;
  /* orbit: a faint ring carries the cast; spokes to the lead fade out from it; ties between others bow outward along the ring */
  let edges=`<ellipse cx="0" cy="0" rx="${rx}" ry="${ry}" style="fill:none;stroke:var(--ink);stroke-opacity:.06;stroke-width:1"/>`,defs='',nodes='';
  m.rels.forEach(r=>{const A=pos.get(r.a),Bp=pos.get(r.b);const f=r.a===focus.label||r.b===focus.label;const k=`data-k="e:${esc(r.a)}:${esc(r.b)}"`;
    if(f){const o=r.a===focus.label?Bp:A;const L=Math.hypot(o.x,o.y)||1;const ux=o.x/L,uy=o.y/L;const id='sg'+(++UID);
      const x1=ux*38,y1=uy*38,x2=o.x-ux*28,y2=o.y-uy*28;
      defs+=`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"><stop offset="0" style="stop-color:var(--c1);stop-opacity:.7"/><stop offset="1" style="stop-color:var(--c1);stop-opacity:.06"/></linearGradient>`;
      edges+=`<g class="nd" ${k}><path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}" style="stroke:url(#${id});stroke-width:2.5;stroke-linecap:round;fill:none"/></g>`;}
    else{const ma=Math.atan2(A.y/ry,A.x/rx),mb=Math.atan2(Bp.y/ry,Bp.x/rx);let d=mb-ma;while(d>Math.PI)d-=2*Math.PI;while(d<-Math.PI)d+=2*Math.PI;
      const g=26/Math.max(rx,ry),a0=ma+Math.sign(d)*g*1.2,a1=mb-Math.sign(d)*g*1.2;const S=1,steps=32;let path='';
      for(let i=0;i<=steps;i++){const t=a0+(a1-a0)*i/steps;path+=(i?'L':'M')+(Math.cos(t)*rx*S).toFixed(1)+' '+(Math.sin(t)*ry*S).toFixed(1);}
      edges+=`<g class="nd" ${k}><path d="${path}" style="stroke:var(--ink);stroke-opacity:.28;stroke-width:2;stroke-linecap:round;fill:none"/></g>`;}});
  edges=`<defs>${defs}</defs>`+edges;
  N.forEach(nd=>{const p=pos.get(nd.label);const f=nd===focus;const r=R(nd);let g='';
    if(f)g+=`<circle class="fz" cx="${p.x}" cy="${p.y}" r="${r}" style="fill:var(--c1)"/>`+T(p.x,p.y+8,[...nd.label][0],{size:22,w:700,fam:SERIF,fill:'var(--on-c1)',anchor:'middle',cls:'r'});
    else if(nd.place)g+=`<rect class="dz" x="${p.x-r}" y="${p.y-r}" width="${2*r}" height="${2*r}" rx="12" style="fill:var(--card)"/>`+T(p.x,p.y+6,[...nd.label][0],{size:17,w:700,fam:SERIF,anchor:'middle'});
    else g+=`<circle class="dz" cx="${p.x}" cy="${p.y}" r="${r}" style="fill:var(--card)"/>`+T(p.x,p.y+6,[...nd.label][0],{size:17,w:700,fam:SERIF,anchor:'middle'});
    const sub=[nd.note,rel.get(nd.label)].filter(Boolean).join('，');
    const nl=sub?wrap(sub,14,400,narrow?104:150,f?1:2):[];const up=!f&&p.y<-1;
    const nm=f?{size:18,w:700,fam:SERIF}:{size:15,w:600};const lh=18;
    const ny=up?p.y-r-14-nl.length*lh:p.y+r+(f?26:22);
    const solo=[...nd.label].length===1;/* a one-character name is already in the disc */
    if(!solo)g+=T(p.x,ny,nd.label,{...nm,anchor:'middle'});
    nl.forEach((l,j)=>{g+=T(p.x,(solo?ny-2:ny+lh)+j*lh,l,{size:14,fill:'var(--mute)',anchor:'middle'});});
    const ww=Math.max(r+6,tw(nd.label,nm.size,nm.w,nm.fam)/2,...nl.map(l=>tw(l,14)/2));
    box.add(p.x-ww,Math.min(p.y-r-6,ny-16),p.x+ww,Math.max(p.y+r+6,ny+6+nl.length*lh));
    nodes+=`<g class="nd" data-k="n:${esc(nd.label)}">${g}</g>`;});
  return svgWrap(box,edges+nodes,16);
}

/* ---------- flow ---------- */
function flow(m,W){
  const S=m.items;const box=Box();if(!S.length)return '';
  const wide=W>=560&&S.length<=6;let out='',nodes='';
  const kidsText=s=>s.children.map(c=>c.label).join('、');
  const disc=(x,y,i,f)=>f?`<circle class="fz" cx="${x}" cy="${y}" r="18" style="fill:var(--c1)"/>`+T(x,y+6,String(i+1),{size:16,w:700,fam:SERIF,anchor:'middle',fill:'var(--on-c1)',cls:'r'})
    :`<circle class="dz" cx="${x}" cy="${y}" r="16" style="fill:var(--card)"/>`+T(x,y+5,String(i+1),{size:15,w:700,fam:SERIF,anchor:'middle'});
  if(wide){const cw=Math.min(210,(W-10)/S.length);const x0=cw/2,x1=cw/2+(S.length-1)*cw;
    out+=`<line x1="${x0}" y1="0" x2="${x1}" y2="0" style="${LN}"/>`;
    S.forEach((s,i)=>{const x=cw/2+i*cw;const f=s.focus;let g=disc(x,0,i,f);
      let y=48;wrap(s.label,15,700,cw-24,2).forEach(l=>{g+=T(x,y,l,{size:15,w:700,anchor:'middle',fill:f?'var(--c1t)':0});y+=21;});
      (s.note?wrap(s.note,14,400,cw-28,3):[]).forEach(l=>{g+=T(x,y,l,{size:14,fill:'var(--mute)',anchor:'middle'});y+=18;});
      if(s.children.length){y+=6;wrap(kidsText(s),14,600,cw-24,2).forEach(l=>{g+=T(x,y,l,{size:14,w:600,fill:'var(--ink2)',anchor:'middle'});y+=18;});}
      box.add(x-cw/2+4,-20,x+cw/2-4,y);nodes+=`<g class="nd" data-k="s:${esc(s.label)}">${g}</g>`;});
  }else{let y=0;const tx=48,lw=W-54;const ys=[];
    S.forEach((s,i)=>{const f=s.focus;let g=disc(18,y,i,f);ys.push(y);
      let yy=y+5;wrap(s.label,15,700,lw,2).forEach(l=>{g+=T(tx,yy,l,{size:15,w:700,fill:f?'var(--c1t)':0});yy+=21;});
      (s.note?wrap(s.note,14,400,lw,2):[]).forEach(l=>{g+=T(tx,yy,l,{size:14,fill:'var(--mute)'});yy+=18;});
      if(s.children.length){yy+=2;g+=T(tx,yy,wrap(kidsText(s),14,600,lw,1)[0],{size:14,w:600,fill:'var(--ink2)'});yy+=18;}
      box.add(0,y-20,tx+lw,yy);nodes+=`<g class="nd" data-k="s:${esc(s.label)}">${g}</g>`;y=yy+20;});
    out+=`<line x1="18" y1="${ys[0]}" x2="18" y2="${ys[ys.length-1]}" style="${LN}"/>`;}
  return svgWrap(box,out+nodes,12);
}

/* ---------- bars ---------- */
function bars(m,W){
  const V=m.vals;if(!V.length)return '';const box=Box();
  const lw=Math.max(...V.map(v=>tw(v.label,14,600)))+16;const vw=52;const bmax=Math.max(80,Math.min(W,620)-lw-vw);
  const max=Math.max(...V.map(v=>v.v))*1.04;let nodes='';
  V.forEach((v,i)=>{const y=i*34;const w=Math.max(20,v.v/max*bmax);const f=v.focus;let g='';
    g+=T(lw-14,y+21,v.label,{size:14,w:600,fill:f?'var(--ink)':'var(--ink2)',anchor:'end'});
    g+=`<rect class="${f?'fz':'dz'}" x="${lw}" y="${y+6}" width="${w.toFixed(1)}" height="20" rx="10" style="fill:${f?'var(--c1)':'var(--card)'}"/>`;
    g+=T(lw+w+10,y+22,String(v.v),{size:15,w:700,fam:SERIF,fill:f?'var(--c1t)':'var(--ink2)'});
    nodes+=`<g class="nd" data-k="v:${esc(v.label)}">${g}</g>`;});
  box.add(0,0,lw+bmax+vw,V.length*34);
  return svgWrap(box,nodes,10);
}

/* ---------- quadrant ---------- */
function quad(m,W){
  const P=m.pts;const S=Math.min(W-24,460);const box=Box();let out='',nodes='';
  const ax=m.axes.x||['低','高'],ay=m.axes.y||['低','高'];
  out+=`<line x1="${S/2}" y1="0" x2="${S/2}" y2="${S}" style="${LN}"/><line x1="0" y1="${S/2}" x2="${S}" y2="${S/2}" style="${LN}"/>`;
  out+=T(0,S/2+22,ax[0],{size:14,fill:'var(--mute)'})+T(S,S/2+22,ax[1]+' →',{size:14,w:600,fill:'var(--ink2)',anchor:'end'});
  out+=T(S/2,-12,'↑ '+ay[1],{size:14,w:600,fill:'var(--ink2)',anchor:'middle'})+T(S/2,S+24,ay[0],{size:14,fill:'var(--mute)',anchor:'middle'});
  const placed=[{y:S/2+22,x0:0,x1:tw(ax[0],14)+6},{y:S/2+22,x0:S-tw(ax[1]+' →',14,600)-6,x1:S}];
  P.slice().sort((a,b)=>b.y-a.y).forEach(p=>{const x=p.x*S,y=(1-p.y)*S;const right=x<S*.66;const f=p.focus;const fs=f?15:14;const lw=tw(p.label,fs,f?700:600);const gap=f?18:14;
    let ly=y+5;for(const q of placed){if(Math.abs(q.y-ly)<18&&!(q.x1<(right?x+gap:x-gap-lw)||q.x0>(right?x+gap+lw:x-gap))){ly=q.y+18;}}
    placed.push({y:ly,x0:right?x+gap:x-gap-lw,x1:right?x+gap+lw:x-gap});
    let g=f?`<circle class="fz" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" style="fill:var(--c1)"/>`:`<circle class="dz" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" style="fill:var(--card)"/>`;
    g+=T(right?x+gap:x-gap,ly,p.label,{size:fs,w:f?700:600,anchor:right?'start':'end',fill:f?'var(--c1t)':'var(--ink2)'});
    nodes+=`<g class="nd" data-k="p:${esc(p.label)}">${g}</g>`;});
  box.add(0,-28,S,S+28);
  return svgWrap(box,out+nodes,10);
}

const ENG={tree,net,flow,bars,quad};
/* ---------- specimen ---------- */
const I='var(--ink)',A='var(--c1)',Ln='var(--line)';
const mini={
 num:`<text x="4" y="62" style="font:900 56px ${SERIF};fill:${I}">12</text><rect x="74" y="50" width="42" height="6" rx="3" style="fill:${Ln}"/><rect x="74" y="50" width="26" height="6" rx="3" style="fill:${A}"/>`,
 cmp:`<line x1="10" y1="76" x2="110" y2="76" style="stroke:${I};stroke-width:1.2"/><rect x="30" y="18" width="24" height="58" rx="4" style="fill:${A}"/><rect x="66" y="44" width="24" height="32" rx="4" style="fill:${Ln}"/>`,
 rank:[96,74,52,32].map((w,i)=>`<rect x="10" y="${12+i*17}" width="${w}" height="10" rx="5" style="fill:${i?Ln:A}"/>`).join(''),
 part:`<circle cx="60" cy="42" r="28" style="fill:none;stroke:${Ln};stroke-width:12"/><circle cx="60" cy="42" r="28" transform="rotate(-90 60 42)" style="fill:none;stroke:${A};stroke-width:12;stroke-dasharray:62 176"/>`,
 time:`<line x1="8" y1="42" x2="112" y2="42" style="stroke:${I};stroke-width:1.2"/>`+[18,42,70,100].map((x,i)=>`<circle cx="${x}" cy="42" r="${i===2?6:4}" style="fill:${i===2?A:I}"/><line x1="${x}" y1="${i%2?48:24}" x2="${x}" y2="${i%2?60:36}" style="stroke:${Ln};stroke-width:6;stroke-linecap:round"/>`).join(''),
 flow:[6,46,86].map((x,i)=>`<rect x="${x}" y="32" width="28" height="20" rx="6" style="fill:${i===2?A:'none'};stroke:${i===2?A:I};stroke-width:1.2"/>`).join('')+`<path d="M36 42h8M76 42h8" style="stroke:${I};stroke-width:1.2"/><path d="M41 38l4 4-4 4M81 38l4 4-4 4" style="fill:none;stroke:${I};stroke-width:1.2"/>`,
 cycle:`<circle cx="60" cy="42" r="28" style="fill:none;stroke:${I};stroke-width:1.2;stroke-dasharray:4 4"/>`+[0,1,2,3].map(i=>{const a=-Math.PI/2+i*Math.PI/2;return `<circle cx="${(60+Math.cos(a)*28).toFixed(1)}" cy="${(42+Math.sin(a)*28).toFixed(1)}" r="${i?5:7}" style="fill:${i?I:A}"/>`;}).join(''),
 tree:`<path d="${curve(22,42,58,22)} M22 42 C40 42 40 62 58 62 M62 22 C80 22 80 12 98 12 M62 22 C80 22 80 32 98 32 M62 62 C80 62 80 52 98 52 M62 62 C80 62 80 72 98 72" style="fill:none;stroke:${I};stroke-width:1.2"/><circle cx="18" cy="42" r="8" style="fill:${A}"/>`+[[60,22],[60,62]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="4.5" style="fill:${I}"/>`).join('')+[12,32,52,72].map(y=>`<rect x="100" y="${y-3}" width="16" height="6" rx="3" style="fill:${Ln}"/>`).join(''),
 net:`<path d="M60 44L28 20M60 44L94 18M60 44L20 68M60 44L100 66M28 20L94 18M20 68L28 20" style="stroke:${I};stroke-width:1.2;fill:none"/>`+[[28,20],[94,18],[20,68],[100,66]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="6" style="fill:${I}"/>`).join('')+`<circle cx="60" cy="44" r="10" style="fill:${A}"/>`,
 quad:`<rect x="62" y="4" width="52" height="38" style="fill:${A};fill-opacity:.1"/><path d="M60 4V80M8 42H112" style="stroke:${I};stroke-width:1.2"/><circle cx="96" cy="16" r="6" style="fill:${A}"/><circle cx="30" cy="22" r="4" style="fill:${I}"/><circle cx="80" cy="60" r="4" style="fill:${I}"/><circle cx="24" cy="66" r="4" style="fill:${I}"/>`,
 map:`<path d="M12 60 C10 30 34 12 58 18 C80 8 112 22 106 48 C112 70 80 80 56 74 C36 82 14 76 12 60Z" style="fill:${Ln};stroke:none"/><path d="M70 22c-7 0-12 5-12 12 0 9 12 20 12 20s12-11 12-20c0-7-5-12-12-12z" style="fill:${A}"/><circle cx="70" cy="34" r="4" style="fill:var(--card)"/><circle cx="34" cy="56" r="3" style="fill:${I}"/>`,
 venn:`<circle cx="46" cy="42" r="28" style="fill:${A};fill-opacity:.22;stroke:${A};stroke-width:1.2"/><circle cx="74" cy="42" r="28" style="fill:none;stroke:${I};stroke-width:1.2"/>`
};

const KIND={tree:['导图','tree'],net:['关系','net'],flow:['流程','flow'],bars:['数值','rank'],quad:['象限','quad']};
const XI='<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 1h4v4M5 11H1V7M11 1L7 5M1 11l4-4"/></svg>';
function countOf(m,v){return v==='tree'?flat(m.items).length+1:v==='net'?m.nodes.size:v==='flow'?m.items.length:v==='bars'?m.vals.length:m.pts.length;}
function info(src){const m=parse(src);return {m,v:m.view||infer(m)};}
function iconOf(v){return `<svg viewBox="0 0 120 84" aria-hidden="true">${mini[KIND[v][1]]}</svg>`;}
function keyOf(m,v){
  if(v==='bars'){const f=m.vals.find(x=>x.focus)||m.vals[0];const ot=m.vals.filter(x=>x!==f);const avg=ot.reduce((a,b)=>a+b.v,0)/(ot.length||1);const d=f.v-avg;return {big:f.v,unit:f.unit,text:f.label,delta:ot.length?`比其他天${d<0?'少':'多'} ${Math.abs(d).toFixed(1)}`:'',short:f.v+' '+f.unit};}
  if(v==='quad'){const f=m.pts.find(x=>x.focus)||m.pts[0];return {text:'先做：'+f.label,short:f.label};}
  if(v==='net'){const f=m.items.find(i=>i.focus)||m.items[0];const d=m.rels.filter(r=>r.a===f.label||r.b===f.label).length;return {text:`连着 ${d} 个词`,short:f.label};}
  if(v==='tree')return {text:`${m.items.length} 个分支，${flat(m.items).length} 项`,short:m.items.length+' 枝'};
  const f=m.items.find(i=>i.focus)||m.items[0];return {text:`${m.items.length} 步，重点是${f.label}`,short:m.items.length+' 步'};
}
const simpl=src=>src.split('\n').map(l=>/->|--|→|—/.test(l)?l:l.replace(/\s*[|｜][^!！]*/,'')).join('\n');
function thumb(src,v){return draw(src,thumbW(v)).svg;}
function tileD(src,fp){const {m,v}=info(src);const sm=(v==='tree'||v==='flow')?`<svg viewBox="0 0 120 84" aria-hidden="true">${mini[KIND[v][1]]}</svg>`:thumb(src,v);const k=keyOf(m,v);const ic=iconOf(v),nm=KIND[v][0],tt=esc(m.title);
  if(fp==='s')return `<div class="tl tl-s"><div class="tl-thumb">${sm}</div><div class="tl-title">${tt}</div><div class="tl-eye">${ic}${nm}</div></div>`;
  if(fp==='m')return `<div class="tl tl-m"><div class="tl-thumb">${sm}</div><div class="tl-col"><div class="tl-eye">${ic}${nm}</div><div class="tl-title">${tt}</div><div class="tl-key">${k.big!=null?`<div class="tl-kv"><b>${k.big}</b><span>${esc(k.unit)}</span></div><p>${esc(k.text)}${k.delta?` · <em>${esc(k.delta)}</em>`:''}</p>`:`<p>${esc(k.text)}</p>`}</div></div></div>`;
  if(fp==='l')return `<div class="tl tl-l"><div class="tl-eye">${ic}${nm}，${countOf(m,v)} 项</div><div class="tl-title">${tt}</div><div class="tl-thumb">${draw(simpl(src),329).svg}</div></div>`;
  return `<div class="tl-g"><span class="tl-gi">${ic}</span>${tt}<span class="tl-gv">${esc(k.short||'')}</span></div>`;}
function tileE(o,fp){
  if(fp==='s')return `<div class="tl tl-s tl-ev" style="--fc:${o.fc}"><span class="tl-wm">${o.wm}</span><div class="tl-ek">${o.kick}</div><div class="tl-et">${o.time}</div><div class="tl-en">${o.title}</div></div>`;
  if(fp==='m')return `<div class="tl tl-m tl-ev" style="--fc:${o.fc}"><span class="tl-wm">${o.wm}</span><div style="display:flex;flex-direction:column;flex:none;position:relative"><div class="tl-ek">${o.kick}</div><div class="tl-et">${o.time}</div><div class="tl-ek" style="margin-top:auto">${o.sub}</div></div><div class="tl-col" style="position:relative"><div class="tl-en" style="margin-top:0;font-size:16px">${o.title}</div><div class="tl-dots">${[0,1,2,3,4,5,6].map(i=>`<i class="${i<o.on?'on':''}"></i>`).join('')}</div><button type="button" class="tl-btn">${o.acts[0]}</button></div></div>`;
  if(fp==='l')return `<div class="tl tl-l tl-ev" style="--fc:${o.fc};padding:20px;gap:12px"><span class="tl-wm" style="font-size:220px;bottom:-56px">${o.wm}</span><div class="tl-ek">${o.kick}</div><div class="tl-et" style="font-size:72px;margin-top:4px">${o.time}</div><div class="tl-ek">${o.sub}</div><div class="tl-en" style="font:700 20px/1.35 var(--serif)">${o.title}</div><div style="display:flex;gap:6px;position:relative">${[0,1,2,3,4,5,6].map(i=>`<i style="width:28px;height:28px;border-radius:8px;background:${i<o.on?'#fff':'rgba(255,255,255,.25)'}"></i>`).join('')}</div><button type="button" class="tl-btn" style="height:44px;padding:0 20px;font-size:15px;position:relative">${o.acts[0]}</button></div>`;
  if(fp==='g')return `<div class="tl-g"><span class="tl-gi" style="background:${o.fc};color:#fff;font:900 14px var(--serif)">${o.wm}</span>${o.time}<span style="opacity:.75">${o.short}</span></div>`;
  return '';}
function draw(src,W){const m=parse(src);const v=m.view||infer(m);let svg='';try{svg=ENG[v](m,W-16);}catch(e){svg='';}return {m,v,svg};}
const thumbW=v=>(v==='tree'||v==='flow')?600:320;
/* the card engine calls this: outline in, trusted svg out (every label went through esc) */
function svgOf(src,W,view){let t=String(src||'');if(view&&!/^\S+\s/.test(t.split('\n')[0]||''))t=view+' \n'+t;const d=draw(t,W||304);return d;}
if(typeof module!=='undefined')module.exports={parse,infer,draw,svgOf,mini,KIND,countOf,keyOf,tileD,tileE,flat};
return {parse,infer,draw,svgOf,mini,KIND,countOf,keyOf,tileD,tileE,flat,esc};
})();
