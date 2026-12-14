// 明細頁：紀錄列、月初結算、圓餅圖、搜尋
// v49 隱藏收入金額：只影響明細頁的收入列與合計列的收入（總覽的紀錄不隱藏）；記在這台裝置，不跟著帳本同步，預設顯示
const HIDE_INC_KEY='fenguan-hideinc';
let hideInc=(()=>{try{return localStorage.getItem(HIDE_INC_KEY)==='1'}catch(e){return false}})();
function setHideInc(v){hideInc=!!v;try{localStorage.setItem(HIDE_INC_KEY,hideInc?'1':'0')}catch(e){}}
// mask：只有明細頁（列表、日曆）傳入 hideInc；總覽的「這個月的紀錄」共用 txRow，但不隱藏
const incAmt=(n,sign,mask)=>mask?'<em class="mask" role="img" aria-label="金額已隱藏">＊＊＊＊</em>':(sign||'')+money(n);
const EYE_OPEN='<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
const EYE_OFF=EYE_OPEN+'<path d="m3 3 18 18"/>';
function hideIncBtn(){
  return `<button class="eyebtn" data-action="hideinc" aria-label="${hideInc?'顯示收入金額':'隱藏收入金額'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${hideInc?EYE_OFF:EYE_OPEN}</svg></button>`;
}
// inAll: 全部 / the overview — a shared expense shows as 「美樂蒂・你記錄」 (full amount, display only)
const rowOf=(t,inAll,mask)=>t.sys?sysRow(t):t.jarSpend?jarSpendRow(t):t.jid?sharedRow(t,false,inAll):txRow(t,mask);
// my monthly contribution / overspending cover, shown as spending of the jar it comes from: title = shared jar name
function jarSpendRow(t,noTap){
  const b=bucketById(t.src),sub=t.kind==='contrib'?'每月撥款':'超支墊付';
  const inner=`<span class="ic">${t.kind==='contrib'?'🫙':'🩹'}</span><span class="mid"><div class="t1">${esc(jarName(t.jid))}</div>
    <div class="t2"><span class="dot" style="background:${b?b.color:'#999'}"></span>${esc(b?b.name:'—')}｜${sub}</div></span><span class="amt num">−${money(t.amount)}</span>`;
  return `<li>${noTap?`<div class="tx">${inner}</div>`:`<button class="tx" data-action="jsx" data-jid="${esc(t.jid)}" data-k="${t.kind}" data-m="${t.date.slice(0,7)}">${inner}</button>`}</li>`;
}
// carry-over and month-end settlement, shown on the 1st; display only (never counted in totals)
function sysItems(month,filter){
  const st=stats(null,month),rows=[],date=month+'-01',prev=shiftMonth(month,-1);
  const mlabel=mk=>mk===prev?'上月':(+mk.slice(5))+'月';
  const want=id=>filter==='all'||filter===id;
  const sw=sweepBucket();
  for(const b of S.buckets){
    const s=st[b.id];if(!s||!want(b.id))continue;
    if(carries(b)){
      const own=s.open-(sw&&sw.id===b.id?(s.sweep||0):0);
      if(own)rows.push({sys:true,id:'sys_c_'+b.id,date,ts:-1,amount:own,color:b.color,jar:b.name,label:own>0?'上月結轉':'上月超支'});
    }
    if(sw&&sw.id===b.id)for(const p of (s.sweepParts||[])){
      const src=bucketById(p.id);if(!src)continue;
      rows.push({sys:true,id:'sys_s_'+p.id,date,ts:-2,amount:p.amount,color:b.color,jar:b.name,label:mlabel(s.sweepMonth||prev)+src.name+(p.amount>0?'剩餘':'不足')});
    }
  }
  for(const j of jarsList()){
    if(!want(SJ+j.id))continue;
    const o=jarStats(j.id,month).open;
    if(o)rows.push({sys:true,shared:true,id:'sys_j_'+j.id,date,ts:-1,amount:o,color:j.color,jar:j.name+'（共用）',label:o>0?'上月結轉':'上月超支'});
  }
  return rows;
}
// 月初結算: collapsed to one net line, expand for the individual carry-overs and settlements
let coverOpen=false;
function coverItems(month,filter){ // this month's overspending: which jar covered which, and how much
  const rows=[],date=month+'-01';
  if(isSJ(filter)){ // a shared jar: what each member covered, and who still owes their share
    const jid=sjId(filter),j=Cloud.jars[jid];if(!j)return rows;
    const o=jarOver(jid,month),me=myUid(),nm=u=>u===me?'你':memberName(j,u);
    for(const t of (Cloud.jarTxns[jid]||[]))if(t.kind==='cover'&&t.date.slice(0,7)===month)
      rows.push({sys:true,id:'cov_'+t.id,ic:'🩹',date,amount:-t.amount,color:j.color,jar:t.src?`從${t.src}`:'',label:`${nm(t.by)}已墊付`});
    for(const x of o.unpaid)
      rows.push({sys:true,id:'cov_u_'+x.uid,date,amount:-x.amount,neg:true,color:j.color,jar:`每人份額 ${money(o.share)}`,label:`${nm(x.uid)}尚未墊付`});
    rows.total=o.over;
    return rows;
  }
  const st=stats(null,month);
  for(const cb of S.buckets){
    for(const p of ((st[cb.id]||{}).coverParts||[])){
      if(filter!=='all'&&filter!==cb.id&&filter!==p.id)continue;
      if(isSJ(p.id)){rows.push({sys:true,id:'cov_'+p.id,ic:'🩹',date,amount:-p.amount,color:cb.color,jar:`從${cb.name}`,label:`替${nameOf(p.id)}墊付`});continue}
      const b=bucketById(p.id);if(!b)continue;
      rows.push({sys:true,id:'cov_'+p.id,date,amount:-p.amount,color:b.color,jar:`由${cb.name}墊付`,label:`${b.name}超支`});
    }
  }
  return rows;
}
function coverHtml(rows){
  if(!rows.length)return '';
  const total=rows.total!=null?rows.total:rows.reduce((a,r)=>a-r.amount,0);
  return `<div class="settle ${coverOpen?'open':''}"><button class="settle-h" data-action="cover" aria-expanded="${coverOpen}">
      <span class="lbl">本月超支墊付</span><span class="net num">共 <b class="neg">${money(total)}</b><span class="chev">›</span></span></button>
    <ul class="txs settle-list">${rows.map(sysRow).join('')}</ul></div>`;
}
let settleOpen=false;
function settleHtml(rows){
  if(!rows.length)return '';
  const net=rows.filter(r=>listBucket!=='all'||!r.shared).reduce((a,r)=>a+r.amount,0);
  const sign=net>0?'+':net<0?'−':'';
  return `<div class="settle ${settleOpen?'open':''}"><button class="settle-h" data-action="settle" aria-expanded="${settleOpen}">
      <span class="lbl">月初結算</span><span class="net num">淨額 <b class="${net<0?'neg':''}">${sign}${money(Math.abs(net)).replace('−','')}</b><span class="chev">›</span></span></button>
    <ul class="txs settle-list">${rows.map(sysRow).join('')}</ul></div>`;
}
function sysRow(t){
  const pos=t.amount>0;
  return `<li><div class="tx sys" aria-label="${esc(t.label)} ${money(t.amount)}"><span class="ic">${t.ic||(t.id.startsWith('sys_s_')?(pos?'🪙':'⚠️'):(pos?'↩️':'⚠️'))}</span><span class="mid"><div class="t1${t.neg?' neg':''}">${esc(t.label)}</div>
    <div class="t2"><span class="dot" style="background:${t.color}"></span>${esc(t.jar)}</div></span><span class="amt num ${pos?'in':''}${t.neg?' neg':''}">${pos?'+':'−'}${money(Math.abs(t.amount))}</span></div></li>`;
}
const delAct=ref=>`<div class="del-act"><button data-action="swdel" data-ref="${esc(ref)}" tabindex="-1">刪除</button></div>`;
function sharedRow(t,noSwipe,inAll){
  const j=Cloud.jars[t.jid]||{};const me=myUid();
  let ic='🧾',t1='',sign='−',cls='';
  if(t.kind==='expense'){ic=t.emoji||'🧾';t1=t.catName||'支出'}
  else if(t.kind==='contrib'){ic='🫙';t1='每月撥款';sign='+';cls='in'}
  else if(t.kind==='cover'){ic='🩹';t1='超支墊付';sign='+';cls='in'}
  else if(t.kind==='in'){ic='💵';t1=t.note||'投入';sign='+';cls='in'}
  else{ic='🔁';t1='從共用罐轉出'}
  const who=t.by===me?'你':(t.byName||'成員');
  const extra=((t.kind==='in'||t.kind==='contrib'||t.kind==='cover')&&t.src?'從'+esc(t.src)+'・':'')+(t.kind==='withdraw'&&t.src?'到'+esc(t.src)+'・':'')+(t.note&&t.kind!=='in'?esc(t.note)+'・':'');
  // v45: any member can delete a shared expense; mirrored records only by their own writer
  const canDel=!noSwipe&&(t.kind==='expense'||(t.by===me&&(t.id||'').startsWith('m_')&&S.txns.some(x=>x.id===t.id.slice(2))));
  const ref=t.kind==='expense'?'s:'+t.jid+':'+t.id:'p:'+(t.id||'').slice(2);
  const t2=inAll&&t.kind==='expense'
    ?`${esc(j.name||'共用罐')}・${esc(byLine(t))}${t.note?'｜'+esc(t.note):''}`
    :`${esc(j.name||'共用罐')}（共用）・${extra}${t.kind==='expense'?esc(byLine(t))+'・你的份額 '+money(myShare(t)):esc(who)}`;
  return `<li${canDel?` class="swipe"`:''}>${canDel?delAct(ref):''}<button class="tx" data-action="stx" data-jid="${t.jid}" data-id="${esc(t.id)}"><span class="ic">${ic}</span><span class="mid"><div class="t1">${esc(t1)}</div>
    <div class="t2"><span class="dot" style="background:${j.color||'#999'}"></span>${t2}</div></span><span class="amt num ${cls}${isFx(t)?' fx':''}">${isFx(t)?fxAmtHtml(t,sign):sign+money(t.amount)}</span></button></li>`;
}
function sortTx(a,b){return a.date<b.date?1:a.date>b.date?-1:(b.ts||0)-(a.ts||0)}
function txRow(t,mask){
  let ic='💵',t1='',t2='',amt='',cls='';
  if(t.type==='expense'){const c=catById(t.catId),p=catParent(c);const b=bucketById(t.bucketId);ic=c?catEmoji(c):'🧾';t1=c?c.name:'已刪除分類'; // v50: a sub-category names its main category in the second line
    t2=`<span class="dot" style="background:${b?b.color:'#999'}"></span>${esc(b?b.name:'—')}${p?'・'+esc(p.name):''}${t.note?'｜'+esc(t.note):''}`;amt=isFx(t)?fxAmtHtml(t,'−'):'−'+money(t.amount);if(isFx(t))cls='fx'}
  else if(t.type==='income'){t1=t.note||'收入';t2=(t.mode==='one'?'全部放入・':'依計畫・')+Object.entries(incAlloc(t)).filter(([,v])=>v).map(([k,v])=>`${esc(nameOf(k))} ${incAmt(v,'',mask)}`).join('、');amt=incAmt(t.amount,'+',mask);cls='in'}
  else{ic='🔁';t1=`${nameOf(t.from)} → ${nameOf(t.to)}`;t2=t.note?esc(t.note):'罐子間轉移';amt=money(t.amount)}
  return `<li class="swipe">${delAct('p:'+t.id)}<button class="tx" data-action="tx" data-id="${t.id}"><span class="ic">${ic}</span><span class="mid"><div class="t1">${esc(t1)}${t.recurringId?'<span class="rtag">固定</span>':''}</div><div class="t2">${t2}</div></span><span class="amt num ${cls}">${amt}</span></button></li>`;
}
const CAT_COLORS=['#1F7A80','#D29A17','#8A4F7D','#3D6FB6','#5C8A3A','#C25B3A'];
// slices for the pie: 'all' = my spending per jar (a shared jar = what I put into it: contribution + cover);
// a personal jar = spending per category, each shared jar it pays into is one more category; a shared jar = its expenses (display only)
function pieData(){
  const m=listMonth;let slices=[],note='',kind;
  if(listBucket==='all'){
    kind='jar';
    for(const b of S.buckets){const v=S.txns.filter(t=>t.type==='expense'&&t.bucketId===b.id&&t.date.slice(0,7)===m).reduce((a,t)=>a+t.amount,0);
      if(v)slices.push({key:b.id,name:b.name,color:b.color,value:v})}
    for(const p of sharedSpend(m).parts)slices.push({key:p.id,name:jarName(sjId(p.id)),color:colorOf(p.id),value:p.amount,shared:true});
  }else{
    kind='cat';const g={};
    if(isSJ(listBucket)){
      for(const t of (Cloud.jarTxns[sjId(listBucket)]||[]))if(t.kind==='expense'&&t.date.slice(0,7)===m){
        const k=t.catKey||t.catName||'?';(g[k]=g[k]||{key:k,name:t.catName||'支出',emoji:t.emoji||'🧾',value:0,count:0});g[k].value+=t.amount;g[k].count++}
    }else{
      // v50: by main category (sub-categories add up into it); listCatRoot = one main category opened into its sub-categories,
      // where 「未細分」 (records with just the main category) uses the main category's own id as its key
      const own=S.txns.filter(t=>t.type==='expense'&&t.bucketId===listBucket&&t.date.slice(0,7)===m),roll=catRollup(own);
      if(listCatRoot){
        const r=roll[listCatRoot];
        if(r)for(const sk in r.subs){const c=sk===CAT_UNSPLIT?null:catById(sk),s=r.subs[sk];
          g[sk]={key:sk===CAT_UNSPLIT?listCatRoot:sk,name:sk===CAT_UNSPLIT?'未細分':c?c.name:'已刪除分類',emoji:sk===CAT_UNSPLIT?'':c?catEmoji(c):'🧾',value:s.value,count:s.count}}
      }else{
        for(const k in roll){const c=catById(k),r=roll[k];
          g[k]={key:k,name:c?c.name:'已刪除分類',emoji:c?catEmoji(c):'🧾',value:r.value,count:r.count,subs:catSubs(k).length>0}}
        for(const p of ((stats(null,m)[listBucket]||{}).jarParts||[]))if(p.amount)
          g[p.id]={key:p.id,name:jarName(sjId(p.id)),emoji:'🫙',value:p.amount,count:(p.contrib?1:0)+(p.cover?1:0)};
      }
    }
    if(isSJ(listBucket))note='共用罐的支出僅供參考，不計入你的支出';
    slices=Object.values(g);
  }
  slices.sort((a,b)=>b.value-a.value);
  if(slices.length>6){const rest=slices.slice(5);slices=slices.slice(0,5).concat([{key:null,name:`其他 ${rest.length} 項`,value:rest.reduce((a,s)=>a+s.value,0),count:rest.reduce((a,s)=>a+(s.count||0),0),other:true}])}
  slices.forEach((s,i)=>{if(!s.color)s.color=s.other?'#9AA5B1':CAT_COLORS[i%CAT_COLORS.length]});
  return {kind,slices,note,total:slices.reduce((a,s)=>a+s.value,0)};
}
let pieAngle=0,pieSpin=null,pieRAF=0;
function setPieAngle(a){pieAngle=((a%360)+360)%360;const g=document.getElementById('pieRing');if(g)g.setAttribute('transform',`rotate(${pieAngle} 60 60)`)}
function stopPieSpin(){if(pieRAF)cancelAnimationFrame(pieRAF);pieRAF=0}
function resetPie(){stopPieSpin();pieAngle=0;listCatRoot=null} // v50: also leaves a main category's sub-categories
(function(){
  const ang=(e,r)=>Math.atan2(e.clientY-(r.top+r.height/2),e.clientX-(r.left+r.width/2))*180/Math.PI;
  document.addEventListener('pointerdown',e=>{
    const svg=e.target.closest('#pieSvg');if(!svg||motionPref()==='off')return;
    stopPieSpin();
    const r=svg.getBoundingClientRect();
    pieSpin={r,last:ang(e,r),moved:0,v:0,t:performance.now()};
  });
  document.addEventListener('pointermove',e=>{
    if(!pieSpin)return;
    let a=ang(e,pieSpin.r),da=a-pieSpin.last;
    if(da>180)da-=360;if(da<-180)da+=360;
    const now=performance.now(),dt=Math.max(1,now-pieSpin.t);
    pieSpin.v=pieSpin.v*0.6+(da/dt)*0.4;pieSpin.last=a;pieSpin.t=now;pieSpin.moved+=Math.abs(da);
    if(pieSpin.moved>6)setPieAngle(pieAngle+da);
  });
  const end=()=>{
    if(!pieSpin)return;
    const s=pieSpin;pieSpin=null;
    if(s.moved<=6)return; // a tap: let the slice click through
    suppressClick=true;setTimeout(()=>suppressClick=false,400);
    if(motionPref()!=='standard'||performance.now()-s.t>80)return;
    let v=Math.max(-2.5,Math.min(2.5,s.v)),prev=performance.now();
    const step=now=>{
      const dt=Math.min(50,now-prev);prev=now;
      v*=Math.pow(0.9965,dt);setPieAngle(pieAngle+v*dt);
      if(Math.abs(v)>0.005&&document.getElementById('pieRing'))pieRAF=requestAnimationFrame(step);else pieRAF=0;
    };
    pieRAF=requestAnimationFrame(step);
  };
  document.addEventListener('pointerup',end);
  document.addEventListener('pointercancel',()=>{pieSpin=null});
})();
function pieHtml(){
  const {kind,slices,note,total}=pieData();
  // v50: inside one main category's sub-categories: a way back to the main categories
  const rc=listCatRoot&&catById(listCatRoot);
  const back=listCatRoot?`<button class="pieback" data-action="pieback">‹ ${esc(rc?rc.name:'返回')}<small>的子分類・回到全部分類</small></button>`:'';
  if(!total)return `${back}<div class="empty" style="padding:18px 0 4px">這個月沒有支出${note?`<div class="pienote">${note}</div>`:''}</div>`;
  const R=46,C=2*Math.PI*R;let acc=0;
  const segs=slices.map(s=>{const len=s.value/total*C,gap=slices.length>1?Math.min(1.2,len/3):0;
    const el=`<circle class="seg ${listCat&&listCat!==s.key?'dim':''}" cx="60" cy="60" r="${R}" fill="none" stroke="${s.color}" stroke-width="18"
      stroke-dasharray="${Math.max(0,len-gap)} ${C}" stroke-dashoffset="${-acc}" ${s.other?'':`data-action="pie" data-key="${esc(s.key)}"`}><title>${esc(s.name)} ${money(s.value)}</title></circle>`;
    acc+=len;return el}).join('');
  const legend=slices.map(s=>{const pct=Math.round(s.value/total*100);
    return `<button class="lg" ${s.other?'disabled':`data-action="pie" data-key="${esc(s.key)}"`} aria-pressed="${!!listCat&&listCat===s.key}">
      <span class="sw" style="background:${s.color}"></span><span class="nm">${s.emoji?esc(s.emoji)+' ':''}${esc(s.name)}${s.subs?'<span class="lg-sub">›</span>':''}</span>
      <span class="vl num">${money(s.value)}<small>${pct}%${s.count?`・${s.count} 筆`:''}</small></span></button>`}).join('');
  const center=kind==='jar'?'總支出':rc?rc.name:'支出';
  return `${back}<div class="pie"><svg viewBox="0 0 120 120" role="img" aria-label="支出比例圖" id="pieSvg"><g id="pieRing" transform="rotate(${pieAngle} 60 60)"><g transform="rotate(-90 60 60)">${segs}</g></g>
    <text x="60" y="56" text-anchor="middle" font-size="9" fill="var(--muted)">${esc(center.length>8?center.slice(0,7)+'…':center)}</text>
    <text x="60" y="71" text-anchor="middle" font-size="${money(total).length>8?10:13}" font-weight="600" fill="var(--ink)" font-family="Sora, sans-serif">${money(total)}</text></svg>
    <div class="legend">${legend}</div></div>${note?`<p class="pienote">${note}</p>`:''}
    ${kind==='jar'?'<p class="pienote">點罐子可以看它的分類比例</p>':''}${slices.some(s=>s.subs)?'<p class="pienote">點有 › 的分類可以看子分類的比例</p>':''}`;
}
const searchTerms=()=>listQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
const searching=()=>searchTerms().length>0;
// v50: the search matches the note and the category's name (a sub-category also matches its main category's name)
function searchText(t){
  const parts=[t.note||''];
  if(t.type==='expense'){const c=catById(t.catId),p=catParent(c);if(c)parts.push(c.name);if(p)parts.push(p.name)}
  else if(t.jid&&t.kind==='expense'&&t.catName)parts.push(t.catName);
  return parts.join('\n').toLowerCase();
}
function noteMatch(t,terms){const n=searchText(t);return terms.every(k=>n.includes(k))}
function listView(){
  const chips=[`<button class="chip" data-action="lb" data-b="all" aria-pressed="${listBucket==='all'}">全部</button>`]
    .concat(shelfIds().map(id=>{if(isSJ(id)){const j=Cloud.jars[sjId(id)];return `<button class="chip" data-action="lb" data-b="${id}" aria-pressed="${listBucket===id}"><span class="dot" style="background:${j.color}"></span>${esc(j.name)}<span class="pill">共用</span></button>`}
      const b=bucketById(id);return `<button class="chip" data-action="lb" data-b="${b.id}" aria-pressed="${listBucket===b.id}"><span class="dot" style="background:${b.color}"></span>${esc(b.name)}</button>`})).join('');
  if(isSJ(listBucket)&&!Cloud.jars[sjId(listBucket)])listBucket='all';
  return `${recPendingHtml()}<div style="display:grid;grid-template-columns:1fr;gap:12px">
    <input type="month" id="lm" value="${listMonth}" aria-label="選擇月份">
    ${viewSegHtml()}
    <div class="filters">${chips}</div>
    <div class="search"><div class="sbox ${listQuery?'':'empty'}" id="sbox">
        <svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="text" id="lq" value="${esc(listQuery)}" placeholder="搜尋備註或分類" autocomplete="off" enterkeyhint="search" aria-label="搜尋備註或分類">
        <button class="clr" data-action="qclear" aria-label="清除搜尋">✕</button></div>
      <button class="chip allm" data-action="qall" aria-pressed="${listAllMonths}">所有月份</button></div></div>
    <div id="listResults">${listResultsHtml()}</div>`;
}
function listResultsHtml(){
  const terms=searchTerms(),q=terms.length>0,all=q&&listAllMonths;
  let items=monthItems(all?null:listMonth,listBucket);
  const cal=calOn(); // v48 日曆：取代圓餅圖與紀錄列表（搜尋時一律是列表）
  if(listBucket==='all'||isSJ(listBucket)||cal)listCatRoot=null;
  if(listBucket==='all'||cal)listCat=null;
  const catOf=t=>t.jarSpend?SJ+t.jid:t.jid?(t.kind==='expense'?(t.catKey||t.catName||'?'):null):(t.type==='expense'?(t.catId||'?'):null);
  // v50: the pie's main category takes in its sub-categories; inside listCatRoot, a slice is the exact category (the main one = 未細分)
  const own=t=>!t.jid&&!t.jarSpend&&t.type==='expense';
  const rootOf=t=>own(t)?catRootId(catOf(t)):catOf(t);
  let shown=items;
  if(listCatRoot)shown=shown.filter(t=>own(t)&&rootOf(t)===listCatRoot);
  if(listCat)shown=shown.filter(t=>(listCatRoot?catOf(t):rootOf(t))===listCat);
  if(q)shown=shown.filter(t=>noteMatch(t,terms));
  const filtered=!!(listCat||listCatRoot);
  const sys=(!q&&!filtered)?sysItems(listMonth,listBucket):[];
  const covs=(!q&&!filtered)?coverItems(listMonth,listBucket):[];
  const inAll=listBucket==='all';
  let html='',last='',sumOut=0,sumIn=0,shOut=0,shMine=0,sumCov=0;const toJar={};
  for(const t of items){
    if(t.jarSpend){sumOut+=t.amount;toJar[t.jid]=(toJar[t.jid]||0)+t.amount} // my contribution / cover: spending of its source jar
    else if(t.jid&&inAll)continue; // 全部: shared expenses are shown at full amount but are not my spending
    else if(t.jid){ // viewing a shared jar: its records, display only
      if(t.kind==='expense'){shOut+=t.amount;shMine+=myShare(t)}
      else if(t.kind==='cover')sumCov+=t.amount;else if(jarIn(t))sumIn+=t.amount;
    }
    else{
      if(t.type==='expense')sumOut+=t.amount;
      if(t.type==='income')sumIn+=listBucket==='all'?t.amount:(incAlloc(t)[listBucket]||0);
    }
  }
  // 全部: my real spending = own expenses + money put into shared jars (the contribution / cover rows are not listed here)
  let fullNote='';
  if(inAll&&!q){
    const sm=sharedSpend(listMonth);
    for(const p of sm.parts){sumOut+=p.amount;toJar[sjId(p.id)]=p.amount}
    fullNote=sharedFullNote(items);
  }
  const jarNote=Object.keys(toJar).map(jid=>`${esc(jarName(jid))} ${money(toJar[jid])}`).join('・');
  const jarNoteLine=!jarNote?'':inAll?`<br><span class="note">個人 ${money(sumOut-Object.values(toJar).reduce((a,v)=>a+v,0))}＋${jarNote.replace(/・/g,'＋')}</span>`
    :`<br><span class="note">支出含${jarNote}</span>`;
  // daily spending: my own expenses + my contributions / covers (a shared jar: its expenses, display only).
  // 全部: shared expenses are added up per jar and shown apart, in a muted color
  const spendOf=t=>t.jarSpend?t.amount:t.jid?(t.kind==='expense'&&!inAll?t.amount:0):(t.type==='expense'?t.amount:0);
  const daySpend={},dayShared={},foundSh={};let found=0;
  for(const t of shown){const v=spendOf(t);found+=v;if(v)daySpend[t.date]=(daySpend[t.date]||0)+v;
    if(inAll&&t.jid&&t.kind==='expense'){const d=dayShared[t.date]||(dayShared[t.date]={});d[t.jid]=(d[t.jid]||0)+t.amount;foundSh[t.jid]=(foundSh[t.jid]||0)+t.amount}}
  const shText=g=>jarsList().filter(j=>g&&g[j.id]).map(j=>`${esc(j.name)} ${money(g[j.id])}`).join('・');
  for(const t of shown){
    if(t.date!==last){if(last)html+='</ul>';const d=new Date(t.date+'T00:00');const ds=daySpend[t.date],sh=shText(dayShared[t.date]);
      const yr=all?d.getFullYear()+'年':'';
      const sum=[ds?`支出 ${money(ds)}`:'',sh?`<span class="dsh">${sh}</span>`:''].filter(Boolean).join('・');
      html+=`<div class="day"><span>${yr}${d.getMonth()+1}月${d.getDate()}日 週${'日一二三四五六'[d.getDay()]}</span>${sum?`<span class="dsum num">${sum}</span>`:''}</div><ul class="txs">`;last=t.date}
    html+=rowOf(t,inAll,hideInc);
  }
  const foundShText=shText(foundSh);
  if(last)html+='</ul>';
  let catLabel='';
  if(listCat){const s=(pieData().slices.find(s=>s.key===listCat)||{});const c=resolveCat(listCat);catLabel=s.name||(c&&c.name)||'這個分類'}
  // v50: inside a main category: 「只看：餐飲」 (✕ goes back to all categories) or 「只看：餐飲・午餐」 (✕ goes back to 餐飲)
  const rc=listCatRoot&&catById(listCatRoot),rn=rc?rc.name:'這個分類';
  const chip=listCatRoot
    ?(listCat?`<button class="catfilter" data-action="pie" data-key="${esc(listCat)}">只看：${esc(rn)}・${esc(catLabel)}　✕</button>`
      :`<button class="catfilter" data-action="pieback">只看：${esc(rn)}　✕</button>`)
    :listCat?`<button class="catfilter" data-action="pie" data-key="${esc(listCat)}">只看：${esc(catLabel)}　✕</button>`:'';
  const eye=isSJ(listBucket)?'':hideIncBtn(); // v49：共用罐沒有個人收入，不顯示
  const totalLine=q
    ?`<div class="total"><span class="tl">${all?'所有月份':'這個月'}${eye}</span><span class="num" style="text-align:right">找到 <b>${shown.length}</b> 筆　支出 <b>${money(found)}</b>${foundShText?`・<span class="dsh">${foundShText}</span>`:''}</span></div>`
    :`<div class="total"><span class="tl">這個月${eye}</span><span class="num" style="text-align:right">${isSJ(listBucket)
      ?`共用支出 <b>${money(shOut)}</b>（你的份額 ${money(shMine)}）<br>撥入 <b>${money(sumIn)}</b>${sumCov?`・超支墊付 <b>${money(sumCov)}</b>`:''}`
      :`支出 <b>${money(sumOut)}</b>　收入 <b>${incAmt(sumIn,'',hideInc)}</b>${jarNoteLine}${fullNote}`}</span></div>`;
  const empty=q?`<div class="empty">${all?'所有月份':'這個月'}沒有符合「${esc(listQuery.trim())}」的紀錄。${all?'':'<br>可以切換到「所有月份」試試看。'}</div>`:'<div class="empty">這個月還沒有紀錄。</div>';
  if(cal)return `${settleHtml(sys)}${coverHtml(covs)}${totalLine}${calendarHtml()}`;
  return `${settleHtml(sys)}${coverHtml(covs)}${totalLine}
    ${q?'':pieHtml()}
    ${chip}
    ${html||empty}`;
}
// mark search terms inside the rendered rows (text only, never inside tags)
function highlightTerms(root){
  const terms=searchTerms();if(!terms.length||!root)return;
  const re=new RegExp('('+terms.map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')','gi');
  root.querySelectorAll('.tx .t1, .tx .t2').forEach(el=>{
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);const nodes=[];
    while(walker.nextNode())nodes.push(walker.currentNode);
    nodes.forEach(n=>{if(!re.test(n.nodeValue))return;re.lastIndex=0;
      const span=document.createElement('span');span.innerHTML=esc(n.nodeValue).replace(re,'<mark>$1</mark>');n.replaceWith(...span.childNodes)});
  });
}
function refreshResults(){const r=document.getElementById('listResults');if(r){r.innerHTML=listResultsHtml();highlightTerms(r)}syncViewSeg()}
