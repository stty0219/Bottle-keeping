// 記一筆／編輯：計算機鍵盤、分類列、存檔
function openAdd(type){
  const lc=lastCur(); // v46: the currency last used on this device, if it is still in the ledger's list
  draft={type:type||'expense',amount:'',expr:'',catId:null,date:today(),note:'',mode:'pct',target:S.buckets[0]?.id,from:S.buckets[0]?.id,to:S.buckets[1]?.id||S.buckets[0]?.id,
    cur:ledgerCurrencies().includes(lc)?lc:'TWD',recOn:false,rd:{day:+today().slice(8),startMonth:curMonth(),endMonth:'',how:'auto',dayTouched:false}};
  fxLoad(draft);
  openSheet(addHtml());
}
/* ---------- v46 外幣：幣別按鈕、換算結果、手動修改匯率或台幣金額 ---------- */
// the draft's foreign currency (only expenses can use one), or null for TWD
const dCur=d=>d&&d.type==='expense'&&d.cur&&d.cur!=='TWD'?d.cur:null;
// rate for a new record (or 重新取得匯率): shows the saved latest rate at once, then the date's rate when the service has it
function fxLoad(d){
  const cur=d.cur;if(!cur||cur==='TWD'){d.fx=null;return}
  const tok=d.fxTok=(d.fxTok||0)+1,c=fxCache(),r=c.rates&&c.rates[cur];
  d.fx={rate:r||null,date:r?c.date:null,manual:false,twd:null,src:r?'latest':'none',loading:true};
  fxResolve(cur,d.date||today()).then(x=>{
    if(draft!==d||d.fxTok!==tok)return; // the sheet was closed, or the rate was changed by hand meanwhile
    d.fx={rate:x.rate,date:x.date,manual:false,twd:null,src:x.src,past:!!x.past,stale:!!x.stale,loading:false};
    syncAmount();
  });
}
function curOptions(){
  const l=['TWD',...ledgerCurrencies()];
  if(draft&&draft.cur&&!l.includes(draft.cur))l.push(draft.cur); // editing a record whose currency was removed from the list
  return l;
}
function curBtnHtml(){
  const fc=dCur(draft);
  return `<button type="button" class="curbtn${fc?' fx':''}" data-action="cur" aria-label="幣別：${esc(fc?fxName(fc):'台幣')}，點選切換"><b>${esc(fc?fxSym(fc):'$')}</b><small>${esc(fc||'TWD')}</small></button>`;
}
function curPickerHtml(){
  const c=fxCache();
  return `<div class="pkhead"><button data-action="catback" aria-label="返回">‹ 返回</button><b>選擇幣別</b></div>
    <div class="curlist">${curOptions().map(k=>`<button class="curopt" data-action="curpick" data-c="${esc(k)}" aria-pressed="${(dCur(draft)||'TWD')===k}">
      <b>${esc(k==='TWD'?'$':fxSym(k))}</b><span>${esc(k==='TWD'?'台幣':fxName(k))}<small>${esc(k)}</small></span>
      <small class="r">${k==='TWD'?'':c.rates&&c.rates[k]?'1 = $'+fxRateText(c.rates[k]):'尚無匯率'}</small></button>`).join('')}</div>
    <p class="note">要使用其他幣別，到設定頁「幣別」新增。</p>`;
}
function curTap(){
  const l=curOptions();
  if(l.length<2){toast('到設定頁「幣別」新增外幣後，就可以記外幣支出');return}
  if(l.length===2){setCur(dCur(draft)?'TWD':l[1]);return}
  draft.view='cur';sheetRender();
}
function setCur(c){
  const d=draft;if(!d)return;
  d.cur=c||'TWD';d.view=null;d.fxEdit=false;
  fxLoad(d);sheetRender();syncAmount();
}
// switching away from 支出 with a foreign amount: carry over the TWD amount
function setType(t){
  const d=draft;
  if(t!=='expense'&&dCur(d)){d.expr=d.amount||'';d.cur='TWD';d.fx=null;d.fxEdit=false}
  d.type=t;d.view=null;sheetRender();
}
function fxSumHtml(){
  const d=draft,fc=dCur(d);if(!fc)return '';
  const f=d.fx||{},editing=d.editId||d.editShared;
  if(!f.rate)return `<button type="button" class="fxline warn" data-action="fxedit" aria-expanded="${!!d.fxEdit}">${f.loading?'取得匯率中…':'還沒有匯率，點這裡手動輸入'}</button>`;
  const amt=d.orig>0?fxAmount(d.orig,f):0;
  const notes=[];
  if(f.loading)notes.push('更新匯率中…');
  else if(f.src==='latest'&&f.past)notes.push('沒有這一天的匯率，先使用目前的匯率，可以點上方修改');
  else if(f.src==='latest'&&f.stale)notes.push(`目前無法取得新的匯率，使用 ${fxMD(f.date)} 的匯率`);
  return `<button type="button" class="fxline" data-action="fxedit" aria-expanded="${!!d.fxEdit}">≈ ${money(amt)}<span>（匯率 ${fxRateText(f.rate)}${f.date?'・'+fxMD(f.date):''}${f.manual?'・<b>手動</b>':''}）</span><i aria-hidden="true">✎</i></button>
    ${notes.length?`<p class="fxnote">${notes.join('<br>')}</p>`:''}${editing&&!f.loading?`<button type="button" class="fxre" data-action="fxre">重新取得匯率</button>`:''}`;
}
function fxEditHtml(){
  const d=draft,f=d.fx||{},fc=dCur(d);
  return `<div class="fxedit" id="fxEd"><label class="f">匯率（1 ${esc(fxName(fc))} = 幾台幣）<input type="text" inputmode="decimal" id="fxRate" value="${f.rate?f.rate:''}" placeholder="例如 0.2083" autocomplete="off"></label>
    <label class="f">台幣金額<input type="text" inputmode="numeric" id="fxTwd" value="${d.orig>0&&f.rate?fxAmount(d.orig,f):''}" placeholder="${d.orig>0?'':'先輸入外幣金額'}" autocomplete="off"></label>
    <p class="note">修改台幣金額時，匯率會依「台幣 ÷ 外幣」重新計算。手動修改的匯率會標示「手動」。</p></div>`;
}
function fxBoxHtml(){return dCur(draft)?`<div class="fxbox"><div id="fxSum">${fxSumHtml()}</div>${draft.fxEdit?fxEditHtml():''}</div>`:''}
// refresh the conversion line and whichever manual field isn't being typed in
function fxLineUpdate(){
  const s=document.getElementById('fxSum');if(s)s.innerHTML=fxSumHtml();
  const d=draft,f=d&&d.fx,a=document.activeElement;if(!f)return;
  const r=document.getElementById('fxRate'),t=document.getElementById('fxTwd');
  if(r&&a!==r)r.value=f.rate||'';
  if(t&&a!==t)t.value=d.orig>0&&f.rate?fxAmount(d.orig,f):'';
}
function fxMark(d){d.fxTok=(d.fxTok||0)+1;return Object.assign({},d.fx,{manual:true,src:'manual',loading:false,past:false,stale:false,date:d.date||today()})}
function fxSetRate(v){
  const d=draft,r=parseFloat(v);if(!d||!(r>0))return;
  d.fx=Object.assign(fxMark(d),{rate:fxSig(r,6),twd:null});syncAmount();
}
function fxSetTwd(v){
  const d=draft,n=Math.round(parseFloat(v));if(!d||!(n>0)||!(d.orig>0))return;
  d.fx=Object.assign(fxMark(d),{rate:fxRateFromTwd(d.orig,n),twd:n});syncAmount();
}
function focusAmount(){}
/* calculator: expression like "120+85×2", evaluated with × ÷ before + − */
const OPS='+−×÷';
const hasOp=x=>/[+−×÷]/.test(x.replace(/^−/,''));
function evalExpr(x){
  if(!x)return null;
  const toks=x.match(/\d+\.?\d*|\.\d+|[+−×÷]/g);if(!toks||toks.join('')!==x)return null;
  if(OPS.includes(toks[toks.length-1]))return null;
  const nums=[],ops=[];
  const ap=()=>{const b=nums.pop(),a=nums.pop(),o=ops.pop();nums.push(o==='+'?a+b:o==='−'?a-b:o==='×'?a*b:(b===0?NaN:a/b))};
  const pr=o=>o==='×'||o==='÷'?2:1;
  for(const t of toks){
    if(OPS.includes(t)){while(ops.length&&pr(ops[ops.length-1])>=pr(t))ap();ops.push(t)}
    else nums.push(parseFloat(t));
  }
  while(ops.length)ap();
  const r=nums[0];return Number.isFinite(r)?r:null;
}
const fmtNum=s=>{const [i,dec]=s.split('.');return (i?Number(i).toLocaleString('zh-TW'):'0')+(dec!==undefined?'.'+dec:'')};
const fmtExpr=x=>x.replace(/\d+\.?\d*|\.\d+/g,m=>fmtNum(m)).replace(/([+−×÷])/g,' $1 ');
function amountInner(){
  const x=draft.expr||'',r=evalExpr(x),fc=dCur(draft);
  const show=hasOp(x)?fmtExpr(x):'';
  let res;
  if(!x)res=`<div class="res num empty">${fc?esc(fxFmt(fc,0)):'$0'}</div>`;
  else if(r===null)res=`<div class="res num">${hasOp(x)?'—':esc(fc?fxSym(fc):'$')+fmtNum(x)}</div>`;
  else if(fc)res=`<div class="res num">${Math.round(r*100)/100!==r?'<small>≈</small>':''}${r<0?'−':''}${esc(fxFmt(fc,Math.abs(Math.round(r*100)/100)))}</div>`;
  else res=`<div class="res num">${Math.round(r)!==r?'<small>≈</small>':''}${r<0?'−':''}$${Math.abs(Math.round(r)).toLocaleString('zh-TW')}</div>`;
  return `<div class="expr num">${esc(show)}</div>${res}`;
}
function syncAmount(){
  if(!draft)return;
  const r=evalExpr(draft.expr||''),fc=dCur(draft);
  if(fc){ // the calculator holds the foreign amount; amount is always TWD
    draft.orig=r!==null&&r>0?Math.round(r*100)/100:0;
    const a=draft.orig?fxAmount(draft.orig,draft.fx):0;
    draft.amount=a>0?String(a):'';
  }else draft.amount=r!==null&&Math.round(r)>0?String(Math.round(r)):'';
  const a=document.getElementById('amtBox');if(a)a.innerHTML=amountInner();
  fxLineUpdate();
  updateHint();
}
function updateKeypad(){
  const g=document.getElementById('kpGo');if(!g||!draft)return;
  const x=draft.expr||'';
  if(hasOp(x)){g.textContent='＝';g.disabled=evalExpr(x)===null}
  else{g.textContent=goLabel();g.disabled=!draft.ok}
}
const goLabel=()=>draft&&draft.ruleEdit?'✓ 儲存':'✓ 記下';
function keypadHtml(){
  const k=(v,l,c)=>`<button type="button" class="${c||''}" data-action="kp" data-k="${v}" aria-label="${l||v}">${l||v}</button>`;
  return `<div class="keypad" id="kp">${k('AC','AC','fn')}${k('÷','÷','op')}${k('×','×','op')}${k('del','⌫','fn')}
    ${k('7')}${k('8')}${k('9')}${k('−','−','op')}
    ${k('4')}${k('5')}${k('6')}${k('+','+','op')}
    ${k('1')}${k('2')}${k('3')}<button type="button" class="go" id="kpGo" data-action="kp" data-k="go">${goLabel()}</button>
    ${k('00')}${k('0')}${k('.')}</div>`;
}
function pressKey(k){
  if(!draft)return;
  let x=draft.expr||'';
  const cur=(x.match(/(\d+\.?\d*|\.\d+)$/)||[''])[0];
  const last=x.slice(-1);
  if(k==='AC')x='';
  else if(k==='del')x=x.slice(0,-1);
  else if(k==='go'){
    if(hasOp(x)){const r=evalExpr(x);if(r===null)return;if(r<=0){toast('金額要大於 0');return}x=String(Math.round(r*100)/100)}
    else{if(draft.ok)saveDraft();return}
  }
  else if(OPS.includes(k)){
    if(!x)return;
    if(last==='.')x=x.slice(0,-1);
    if(OPS.includes(x.slice(-1)))x=x.slice(0,-1)+k;else x+=k;
  }
  else if(k==='.'){if(cur.includes('.'))return;x+=cur?'.':'0.'}
  else{ // digits and 00
    if(x.replace(/[^\d]/g,'').length>=15)return;
    if(cur==='0')x=x.slice(0,-1)+(k==='00'?'0':k);
    else if(!cur&&k==='00')x+='0';
    else x+=k;
  }
  // a new foreign amount is converted again with the kept rate (a TWD amount typed by hand only fits the old amount)
  if(draft.fx&&evalExpr(x)!==evalExpr(draft.expr||''))draft.fx.twd=null;
  draft.expr=x;syncAmount();
}
// category strip: most used first, plus whatever is selected, then 「全部」
function catOptions(){
  // v50: a sub-category carries its main category (parent) and shows as 「餐飲・午餐」 in the strip; its jar is always the parent's
  const list=S.categories.filter(c=>!isSJ(c.bucketId)||Cloud.jars[sjId(c.bucketId)]).map(c=>{const p=catParent(c),bid=catBucketId(c);
    return {key:c.id,emoji:catEmoji(c),name:c.name,full:catFullName(c),parent:p?p.id:null,color:colorOf(bid),group:bid}});
  for(const j of jarsList())for(const c of (j.categories||[]))list.push({key:'jc:'+j.id+':'+c.id,emoji:c.emoji,name:c.name,full:c.name,parent:null,color:j.color,group:SJ+j.id});
  const lock=lockedJar();
  if(draft&&(draft.ruleEdit||draft.recFix||draft.recOn))return list.filter(c=>!isSJ(c.group)); // v47: recurring entries use personal jars only
  return lock?list.filter(c=>c.group===SJ+lock):list;
}
// v45: someone else's shared expense keeps its recorder, so it can only move to another category of the same jar
function lockedJar(){const o=draft&&draft.editShared&&draft.editShared.orig;return o&&o.by!==myUid()?draft.editShared.jid:null}
function topCats(n){
  const cnt={},me=myUid();
  for(const t of S.txns)if(t.type==='expense'&&t.catId)cnt[t.catId]=(cnt[t.catId]||0)+1;
  for(const j of jarsList())for(const t of (Cloud.jarTxns[j.id]||[]))if(t.kind==='expense'&&t.by===me&&t.catKey)cnt[t.catKey]=(cnt[t.catKey]||0)+1;
  const all=catOptions();
  const top=all.map((c,i)=>({c,i,n:cnt[c.key]||0})).sort((a,b)=>b.n-a.n||a.i-b.i).slice(0,n).map(x=>x.c);
  const sel=draft.catId&&all.find(c=>c.key===draft.catId);
  if(sel&&!top.some(c=>c.key===sel.key)){top.pop();top.unshift(sel)}
  return top;
}
// v50: within a jar's group, a main category with sub-categories gets its own box: the main category, then its sub-categories
function catPickerHtml(){
  const opts=catOptions(),groups=[];
  for(const id of shelfIds()){const cs=opts.filter(c=>c.group===id);if(cs.length)groups.push([nameOf(id),cs])} // overview order; within a group, the settings order
  const btn=(c,sub)=>`<button class="cat${sub?' sub':''}" data-action="catpick" data-id="${esc(c.key)}" aria-pressed="${draft.catId===c.key}"><span class="e">${esc(c.emoji)}</span>${esc(c.name)}<span class="dot" style="background:${c.color};margin:2px 0 0"></span></button>`;
  const body=cs=>{
    let out='',plain=[];
    const flush=()=>{if(plain.length)out+=`<div class="cats">${plain.map(c=>btn(c)).join('')}</div>`;plain=[]};
    for(const c of cs){
      if(c.parent)continue;
      const subs=cs.filter(x=>x.parent===c.key);
      if(!subs.length){plain.push(c);continue}
      flush();out+=`<div class="catfam"><div class="cats">${btn(c)}${subs.map(x=>btn(x,true)).join('')}</div></div>`;
    }
    flush();return out;
  };
  return `<div class="pkhead"><button data-action="catback" aria-label="返回">‹ 返回</button><b>選擇分類</b></div>
    ${groups.map(([n,cs])=>`<div class="catgroup">${esc(n)}</div>${body(cs)}`).join('')}`;
}
// v50: under the strip, the selected main category's sub-categories (or the selected sub-category's siblings)
function subRowHtml(){
  const k=draft&&draft.catId,c=k&&catById(k);if(!c)return '';
  const root=catParent(c)||c,subs=catOptions().filter(x=>x.parent===root.id);if(!subs.length)return '';
  return `<span class="subrow-h">${esc(root.name)}・</span>${subs.map(x=>`<button class="catchip sub" data-action="subcat" data-id="${esc(x.key)}" aria-pressed="${k===x.key}"><span class="e">${esc(x.emoji)}</span>${esc(x.name)}</button>`).join('')}`;
}
// the strip chip shown as selected: the category itself, or its main category when the sub-category isn't in the strip
function chipPressed(key,keys){const k=draft.catId;if(!k)return false;if(key===k)return true;return !keys.includes(k)&&key===catRootId(k)}
function refreshCatUI(){
  const chips=[...document.querySelectorAll('.catchip[data-action=cat]')],keys=chips.map(c=>c.dataset.id);
  chips.forEach(c=>c.setAttribute('aria-pressed',chipPressed(c.dataset.id,keys)));
  const r=document.getElementById('subrow');if(r){const h=subRowHtml();r.innerHTML=h;r.hidden=!h}
  updateHint();
}
function sheetRender(){
  const b=document.getElementById('sheetBody');if(!b||!draft)return;
  b.innerHTML=draft.view==='cats'?catPickerHtml():draft.view==='cur'?curPickerHtml():addHtml();
  const sh=document.getElementById('sheet');sh.classList.toggle('haskp',!!document.getElementById('kp'));sh.classList.remove('kp-hide');
  if(!draft.view)updateHint();
}
// a category key is a personal category id, or 'jc:<jarId>:<catId>' for a shared jar's own category
function resolveCat(key){
  if(!key)return null;
  if(key.startsWith('jc:')){const [,jid,cid]=key.split(':');const j=Cloud.jars[jid];const c=j&&(j.categories||[]).find(x=>x.id===cid);
    return c?{key,emoji:c.emoji,name:c.name,shared:true,jid}:null}
  const c=catById(key);if(!c)return null;
  if(isSJ(c.bucketId))return Cloud.jars[sjId(c.bucketId)]?{key,emoji:c.emoji,name:c.name,shared:true,jid:sjId(c.bucketId)}:null;
  return {key,emoji:catEmoji(c),name:c.name,full:catFullName(c),shared:false,bucketId:catBucketId(c)};
}
function addHtml(){
  const d=draft;const editing=d.editId||d.editShared;
  if(d.expr===undefined)d.expr=d.amount?String(d.amount):'';
  const seg=[['expense','支出'],['income','收入'],['transfer','轉移']].map(([k,l])=>`<button data-action="type" data-t="${k}" aria-pressed="${d.type===k}">${l}</button>`).join('');
  // v36: shared jars can't be chosen any more; an old record that already uses one keeps it as an option while editing
  const keep=d.keepSJ||[];
  const jarOpts=sel=>[...new Set(keep)].filter(id=>id===sel).map(id=>`<option value="${id}" selected>${esc(nameOf(id))}</option>`).join('');
  const opts=sel=>S.buckets.map(b=>`<option value="${b.id}" ${b.id===sel?'selected':''}>${esc(b.name)}</option>`).join('')+jarOpts(sel);
  const catBtn=(key,emoji,name,color)=>`<button class="cat" data-action="cat" data-id="${esc(key)}" aria-pressed="${d.catId===key}"><span class="e">${esc(emoji)}</span>${esc(name)}<span class="dot" style="background:${color};margin:2px 0 0"></span></button>`;
  let body='';
  if(d.type==='expense'){
    const top=topCats(6),keys=top.map(c=>c.key),sub=subRowHtml();
    body=`<div class="catstrip">${top.map(c=>`<button class="catchip" data-action="cat" data-id="${esc(c.key)}" aria-pressed="${chipPressed(c.key,keys)}"><span class="e">${esc(c.emoji)}</span>${esc(c.full)}<span class="dot" style="background:${c.color};margin:0"></span></button>`).join('')}
      <button class="catchip all" data-action="catall">全部 ›</button></div>
      <div class="subrow" id="subrow" ${sub?'':'hidden'}>${sub}</div>`;
  }else if(d.type==='income'){
    body=`<div class="row2"><label class="f">分配方式<select id="mode"><option value="pct" ${d.mode==='pct'?'selected':''}>依每月計畫分配</option><option value="one" ${d.mode==='one'?'selected':''}>全部放入一罐</option></select></label>
    <label class="f ${d.mode==='one'?'':'hidden'}" id="tgtWrap">放入<select id="tgt">${opts(d.target)}</select></label></div>`;
  }else{
    body=`<div class="row2"><label class="f">從<select id="from">${opts(d.from)}</select></label><label class="f">到<select id="to">${opts(d.to)}</select></label></div>`;
  }
  const so=d.editShared&&d.editShared.orig;
  // v47: a recurring setting (設定頁) or confirming a pending one: TWD and personal jars only
  const title=d.ruleEdit?(d.ruleEdit==='new'?'新增固定收支':'修改固定收支'):d.recFix?`確認固定收支・${recMonthName(d.recFix.month)}`:editing?'編輯紀錄':'';
  return `${title?`<h2 style="margin:0 0 ${so?'4px':'12px'}">${esc(title)}</h2>`:''}${so?`<p class="note" style="margin:0 0 12px">${esc(byLine(so))}</p>`:''}${d.editShared||d.recFix?'':`<div class="seg">${seg}</div>`}
  ${d.type==='expense'&&!d.ruleEdit&&!d.recFix?`<div class="amtrow">${curBtnHtml()}<button type="button" class="amount" id="amtBox" data-action="kpshow" aria-label="金額">${amountInner()}</button></div>${fxBoxHtml()}`
    :`<button type="button" class="amount" id="amtBox" data-action="kpshow" aria-label="金額">${amountInner()}</button>`}
  ${body}
  <p class="hint" id="hint"></p>
  <div class="row2">${d.ruleEdit?'':`<label class="f">日期<input type="date" id="date" value="${d.date}"></label>`}<label class="f">${d.type==='income'?'來源':'備註'}<input type="text" id="note" value="${esc(d.note)}" placeholder="${d.type==='income'?'例如：薪水':d.ruleEdit?'例如：房租':'選填'}"></label></div>
  ${recFormHtml()}
  ${d.editId?`<button class="ghost danger" style="width:100%;margin-top:14px" data-action="deltx" data-id="${d.editId}">刪除這筆</button>`:''}${d.editShared?`<button class="ghost danger" style="width:100%;margin-top:14px" data-action="delstx" data-jid="${d.editShared.jid}" data-id="${esc(d.editShared.id)}">刪除這筆</button>`:''}
  ${keypadHtml()}`;
}
function updateHint(){
  const d=draft;if(!d)return;const h=document.getElementById('hint');const btn=document.getElementById('saveBtn');
  const amt=Math.round(+d.amount||0),mk=(d.date||today()).slice(0,7);let ok=amt>0,msg='';
  const exShared=d.editShared?d.editShared.id:undefined;
  if(d.ruleEdit){ // v47: a recurring setting: where the money goes each month
    if(d.type==='expense'){const c=resolveCat(d.catId);ok=ok&&!!c&&!c.shared;msg=c&&!c.shared?`每月從「<b>${esc(nameOf(c.bucketId))}</b>」扣除`:'選一個分類'}
    else if(d.type==='income')msg=d.mode==='one'?`每月全部放入「<b>${esc(nameOf(d.target))}</b>」`:'每月依計畫分配到各個罐子';
    else{ok=ok&&d.from!==d.to&&!!bucketById(d.from)&&!!bucketById(d.to);msg=d.from===d.to?'請選兩個不同的罐子':`每月從「${esc(nameOf(d.from))}」轉到「${esc(nameOf(d.to))}」`}
    if(d.rd.endMonth&&d.rd.endMonth<(d.rd.startMonth||curMonth()))ok=false;
    h.innerHTML=msg;d.ok=ok;updateKeypad();updateRecHint();return;
  }
  if(d.type==='expense'){
    const c=resolveCat(d.catId);ok=ok&&!!c;
    if(c){const id=c.shared?SJ+c.jid:c.bucketId;const after=(c.shared?jarStats(c.jid,mk,exShared).bal:balanceOf(id,mk,d.editId))-amt;
      const b=!c.shared&&bucketById(id),cv=b&&coverOf(b);
      // the jar's own balance before covering / being covered (what it covers for others doesn't trigger its own cover;
      // money put into shared jars is its own spending, so it stays deducted)
      let own=0;if(cv){const s=stats(d.editId,mk)[id]||{bal:0};own=Math.max(0,s.bal-(s.over||0)+(s.covered||0))}
      if(cv&&amt>own)
        msg=`「<b>${esc(b.name)}</b>」只剩 ${money(own)}，超出的 <span class="neg">${money(amt-own)}</span> 會由「<b>${esc(cv.name)}</b>」墊付`;
      else msg=`從「<b>${esc(nameOf(id))}</b>」扣除，扣完剩 <span class="${after<0?'neg':''}">${money(after)}</span>${after<0?'（會超支）':''}`}
    else msg='選一個分類';
    const fc=dCur(d); // v46: a foreign amount needs a rate, and must come to at least $1
    if(fc&&!(d.fx&&d.fx.rate)){ok=false;msg=d.fx&&d.fx.loading?'取得匯率中…':'還沒有匯率，請點上方的換算結果，手動輸入匯率'}
    else if(fc&&d.orig>0&&amt<1){ok=false;msg='換算成台幣後不到 $1，無法記下'}
  }else if(d.type==='income'){
    if(amt>0){
      let a;
      if(d.mode==='one')a=allocate(amt,'one',d.target);
      else{
        const T0=planTotals(d.editId)[mk]||0,a0=planAlloc(T0,mk),a1=planAlloc(T0+amt,mk);
        a={};for(const k in a1)a[k]=a1[k]-(a0[k]||0);
        if(S.allocMode==='amount'){
          const P=planSum(mk),T=T0+amt;
          const tail=P<=0?'還沒設定每月計畫金額，會全部放入「'+esc(excessBucket().name)+'」':T>=P?(T>P?`本月收入 ${money(T)}，超過計畫 ${money(T-P)}，多的放入「${esc(excessBucket().name)}」`:`本月收入剛好達到計畫 ${money(P)}`):`本月收入 ${money(T)}，還差 ${money(P-T)} 達到計畫，先依比例分配`;
          msg='<br>'+tail;
        }
      }
      msg=Object.entries(a).filter(([,v])=>v).map(([k,v])=>`${esc(nameOf(k))} <b>${v<0?'−':'+'}${money(Math.abs(v))}</b>`).join('　')+msg;
    }
    else msg='輸入金額後會顯示分配結果';
  }else{
    const both=isSJ(d.from)&&isSJ(d.to);
    ok=ok&&d.from!==d.to&&!both;
    msg=d.from===d.to?'請選兩個不同的罐子':both?'共用罐之間不能直接轉移，請經過自己的罐子':`「${esc(nameOf(d.from))}」目前有 ${money(balanceOf(d.from,mk,d.editId))}`;
    // v43: out of a savings jar into another personal jar: it comes out of the saved-up money (本月淨存 is unchanged)
    const fb=bucketById(d.from);
    if(ok&&fb&&isSave(fb)&&bucketById(d.to)){
      const s=stats(d.editId,mk)[fb.id]||{bal:0};
      msg+='，從累積的錢轉出';
      if(s.bal-amt<0)msg+=`<br><span class="neg">轉出後「${esc(fb.name)}」會變成負數</span>`;
    }
  }
  if(recOpt(d)){ // v47: 設為固定收支 — TWD and personal jars only
    const c=d.type==='expense'&&resolveCat(d.catId);
    if(dCur(d)){ok=false;msg='外幣支出不能設為固定收支，請改用台幣或取消勾選'}
    else if(c&&c.shared){ok=false;msg='共用罐的支出不能設為固定收支，請改選個人罐子的分類或取消勾選'}
    if(d.rd.endMonth&&d.rd.endMonth<mk)ok=false;
  }
  h.innerHTML=msg;d.ok=ok;updateKeypad();updateRecHint();
}
function jarTxnRef(jid,id){return Cloud.fs.collection('jars').doc(jid).collection('txns').doc(id)}
function saveDraft(){
  const d=draft;const amt=Math.round(+d.amount||0);if(amt<=0)return;
  if(d.ruleEdit){saveRule();return}
  let newRule=null; // v47: 設為固定收支
  const oldP=d.editId?S.txns.find(t=>t.id===d.editId):null,oldS=d.editShared||null;
  const date=d.date||today(),note=(d.note||'').trim();
  const c=d.type==='expense'?resolveCat(d.catId):null;
  if(d.type==='expense'&&!c)return;
  // v46: a foreign expense keeps the rate it was recorded with; amount stays the TWD amount used by every calculation
  const fc=dCur(d);if(fc&&!(d.fx&&d.fx.rate))return;
  const fxf=fc?fxFields(fc,d.orig,d.fx):null;
  if(d.type==='expense')setLastCur(fc||'TWD');
  if(c&&c.shared){ // goes into the shared jar
    if(recOpt(d)||d.recFix){toast('共用罐的支出不能設為固定收支');return}
    if(!cloudOn()){toast('需要登入才能記到共用罐');return}
    const me=myUid(),same=!!oldS&&oldS.jid===c.jid,o=oldS&&oldS.orig;
    if(o&&o.by!==me&&!same){toast('別人記的支出只能改成同一個共用罐的分類');return}
    const id=same?oldS.id:uid();
    const keepSplit=same&&oldS.split;
    const split=keepSplit||((Cloud.jars[c.jid]||{}).members||[]).length||1;
    let doc;
    if(o){ // v45: editing keeps the recorder; only the last edit is kept
      const f=[];
      const fxSame=(o.currency||'TWD')===(fc||'TWD')&&(!fxf||(o.origAmount===fxf.origAmount&&o.rate===fxf.rate&&!!o.rateManual===fxf.rateManual));
      if(o.amount!==amt||!fxSame)f.push('amount');
      if(!same||(o.catKey||'')!==c.key)f.push('cat');
      if(o.date!==date)f.push('date');
      if((o.note||'')!==note)f.push('note');
      if(!f.length){closeSheet();toast('沒有變更');return}
      const keepCat=same&&o.catKey===c.key; // same category: keep the saved name and emoji
      doc={kind:'expense',amount:amt,date,note,by:o.by,emoji:keepCat&&o.emoji?o.emoji:c.emoji,catName:keepCat&&o.catName?o.catName:c.name,catKey:c.key,split,ts:o.ts||Date.now(),
        editedBy:me,editedByName:myName(),editedAt:Date.now(),editedFields:f};
      if(o.byName!=null)doc.byName=o.byName;
      if(f.includes('amount'))doc.prevAmount=o.amount;
    }else doc={kind:'expense',amount:amt,date,note,by:me,byName:myName(),emoji:c.emoji,catName:c.name,catKey:c.key,split,ts:Date.now()};
    if(fxf)Object.assign(doc,fxf);
    jarTxnRef(c.jid,id).set(doc).catch(e=>toast('共用罐儲存失敗：'+(e.code||'')));
    if(oldS&&oldS.jid!==c.jid)jarTxnRef(oldS.jid,oldS.id).delete().catch(()=>{});
    if(oldP)removeTxn(oldP.id);
  }else{
    const base={id:oldP?oldP.id:uid(),ts:oldP?oldP.ts:Date.now(),type:d.type,amount:amt,date,note};
    if(d.type==='expense'){base.catId=c.key;base.bucketId=c.bucketId;if(fxf)Object.assign(base,fxf)}
    else if(d.type==='income'){base.mode=d.mode;if(d.mode==='one')base.target=d.target}
    else{if(d.from===d.to||(isSJ(d.from)&&isSJ(d.to)))return;base.from=d.from;base.to=d.to}
    if((isSJ(base.target)||isSJ(base.from)||isSJ(base.to))&&!cloudOn()){toast('需要登入才能使用共用罐');return}
    // v47: recurring records use the fixed id rec_{設定id}_{YYYY-MM}, so the same month is never made twice
    if(d.recFix){Object.assign(base,{id:recId(d.recFix.rid,d.recFix.month),recurringId:d.recFix.rid,recurringMonth:d.recFix.month})}
    else if(oldP&&oldP.recurringId){base.recurringId=oldP.recurringId;base.recurringMonth=oldP.recurringMonth;if(oldP.recAuto)base.recAuto=true}
    else if(recOpt(d)&&!oldP&&!oldS){
      if(fxf){toast('外幣支出不能設為固定收支');return}
      const mk=date.slice(0,7),end=d.rd.endMonth||null;
      if(end&&end<mk){toast('結束月份不能早於這筆紀錄的月份');return}
      newRule=Object.assign({id:'r'+uid(),type:d.type,amount:amt,note},recBodyOf(base),
        {day:recDayOf(d.rd),startMonth:mk,endMonth:end,how:d.rd.how==='confirm'?'confirm':'auto',paused:false,pauses:[],createdAt:Date.now()});
      Object.assign(base,{id:recId(newRule.id,mk),recurringId:newRule.id,recurringMonth:mk}); // this record is that month's entry
      S.recurring=(S.recurring||[]).concat([newRule]);
    }
    putTxn(base);
    if(newRule){persist();recurringCheck()} // fills in the months between this record and today
    if(oldS)jarTxnRef(oldS.jid,oldS.id).delete().catch(()=>{});
  }
  closeSheet();render();toast(newRule?'已記下，並設為固定收支':d.recFix?'已確認':oldP||oldS?'已儲存變更':'已記下');
}
/* ---------- v47 固定收支：表單中的設定欄位、設定頁的新增與修改、確認待確認項目 ---------- */
const recOpt=d=>!!(d&&d.recOn&&!d.editId&&!d.editShared&&!d.recFix&&!d.ruleEdit); // 記一筆時勾選「設為固定收支」
const recDayOf=rd=>Math.min(31,Math.max(1,parseInt(rd.day)||1)); // 沒有填 = 每月 1 號
const recMonthName=mk=>(mk.slice(0,4)!==curMonth().slice(0,4)?`${mk.slice(0,4)} 年 `:'')+`${+mk.slice(5)} 月`;
function recFieldsHtml(){
  const d=draft,rd=d.rd,r=d.ruleEdit&&d.ruleEdit!=='new'?recById(d.ruleEdit):null;
  return `<div class="recbox">
    <div class="row2"><label class="f">每月幾號<input type="number" inputmode="numeric" min="1" max="31" id="recDay" value="${esc(rd.day||'')}" placeholder="1"></label>
    <label class="f">記帳方式<select id="recHow"><option value="auto" ${rd.how!=='confirm'?'selected':''}>自動記帳</option><option value="confirm" ${rd.how==='confirm'?'selected':''}>提醒確認</option></select></label></div>
    <div class="row2">${d.ruleEdit?`<label class="f">開始月份<input type="month" id="recStart" value="${esc(rd.startMonth||'')}"></label>`:''}<label class="f">結束月份（選填）<input type="month" id="recEnd" value="${esc(rd.endMonth||'')}"></label></div>
    <p class="note">該月沒有這一天時（例如 31 號），在月底那天記帳。沒有結束月份就每個月持續記帳。提醒確認：到期時不會直接記帳，而是在總覽與明細的最上方請你確認。</p>
    <p class="hint" id="recHint"></p>
    ${r?`<div class="recbtns">${r.paused?`<button class="ghost" data-action="recresume" data-id="${esc(r.id)}">恢復</button>`:`<button class="ghost" data-action="recpause" data-id="${esc(r.id)}">暫停</button>`}
      <button class="ghost danger" data-action="recdel" data-id="${esc(r.id)}">刪除這筆固定收支</button></div>`:''}</div>`;
}
function recFormHtml(){
  const d=draft;
  if(d.editId){const t=S.txns.find(x=>x.id===d.editId);
    return t&&t.recurringId?`<p class="note recnote"><span class="rtag">固定</span>這筆是${esc(recMonthName(t.recurringMonth))}的固定收支${t.recAuto?'，由 App 自動記下':''}。修改或刪除只影響這一筆，不會改變固定收支的設定。</p>`:''}
  if(d.editShared)return '';
  if(d.recFix)return `<p class="note recnote">確認後會記下${esc(recMonthName(d.recFix.month))}的這一筆，可以先修改金額。</p>`;
  if(d.ruleEdit)return recFieldsHtml();
  return `<label class="reccheck"><input type="checkbox" id="recOn" ${d.recOn?'checked':''}>設為固定收支（每月記一次）</label>${d.recOn?recFieldsHtml():''}`;
}
// 儲存後會立刻產生（或出現在待確認）的月份；沒有的話顯示下一次記帳的日期
function recPreviewText(){
  const d=draft;if(!d||!(d.ruleEdit||recOpt(d)))return '';
  const rd=d.rd,start=d.ruleEdit?(rd.startMonth||curMonth()):(d.date||today()).slice(0,7),end=rd.endMonth||null;
  if(end&&end<start)return `<span class="neg">結束月份不能早於${d.ruleEdit?'開始月份':'這筆紀錄的月份'}</span>`;
  const old=d.ruleEdit&&d.ruleEdit!=='new'?recById(d.ruleEdit):null;
  if(old&&old.paused)return '暫停中，恢復前不會記帳。';
  const r={id:old?old.id:'_new',type:d.type,amount:1,day:recDayOf(rd),startMonth:start,endMonth:end,how:rd.how,pauses:old?old.pauses:[]};
  const ids=S.txns.map(t=>t.id);if(!d.ruleEdit)ids.push(recId(r.id,start)); // the record being saved is that month's entry
  const due=recurringDue([r],ids,old?S.recurringSkips:[],today()),conf=rd.how==='confirm';
  const ms=(conf?due.pending.map(p=>p.month):due.create.map(t=>t.recurringMonth)).map(recMonthName);
  if(ms.length){const l=ms.join('、');return d.ruleEdit?(conf?`儲存後，${l}會出現在待確認`:`儲存後會立刻記入${l}`):(conf?`儲存後，${l}會一併出現在待確認`:`儲存後會一併補上${l}`)}
  for(let mk=start<curMonth()?curMonth():start,i=0;i<14&&(!end||mk<=end);mk=shiftMonth(mk,1),i++){
    const dt=recDate(r,mk);if(dt>today())return `下一次${conf?'提醒確認':'記帳'}：${recMonthName(mk)} ${+dt.slice(8)} 日`;}
  return '之後沒有要記帳的月份';
}
function updateRecHint(){const e=document.getElementById('recHint');if(e)e.innerHTML=recPreviewText()}
// 從設定建立表單草稿
function recDraft(r,o){
  const b0=S.buckets[0]?.id,b1=S.buckets[1]?.id||b0;
  return Object.assign({type:r.type,amount:r.amount?String(r.amount):'',expr:r.amount?String(r.amount):'',catId:r.type==='expense'&&resolveCat(r.catId)?r.catId:null,note:r.note||'',date:today(),
    mode:r.mode||'pct',target:r.target||b0,from:r.from||b0,to:r.to||b1,cur:'TWD'},o);
}
function openRecNew(){draft=recDraft({type:'expense'},{ruleEdit:'new',rd:{day:'',startMonth:curMonth(),endMonth:'',how:'auto',dayTouched:true}});openSheet(addHtml())}
function openRecEdit(id){const r=recById(id);if(!r)return;
  draft=recDraft(r,{ruleEdit:r.id,rd:{day:r.day||1,startMonth:r.startMonth,endMonth:r.endMonth||'',how:r.how||'auto',dayTouched:true}});openSheet(addHtml())}
function openRecConfirm(rid,mk){const r=recById(rid);if(!r)return;
  draft=recDraft(r,{recFix:{rid,month:mk},date:recDate(r,mk)});openSheet(addHtml())}
function saveRule(){
  const d=draft,amt=Math.round(+d.amount||0);if(amt<=0)return;
  const body={type:d.type,amount:amt,note:(d.note||'').trim()};
  if(d.type==='expense'){const c=resolveCat(d.catId);if(!c||c.shared)return;body.catId=c.key;body.bucketId=c.bucketId}
  else if(d.type==='income'){body.mode=d.mode==='one'?'one':'pct';if(body.mode==='one')body.target=d.target}
  else{if(d.from===d.to||!bucketById(d.from)||!bucketById(d.to))return;body.from=d.from;body.to=d.to}
  const rd=d.rd,start=rd.startMonth||curMonth(),end=rd.endMonth||null;
  if(end&&end<start){toast('結束月份不能早於開始月份');return}
  Object.assign(body,{day:recDayOf(rd),startMonth:start,endMonth:end,how:rd.how==='confirm'?'confirm':'auto'});
  const old=d.ruleEdit!=='new'&&recById(d.ruleEdit);
  if(old){for(const k of ['catId','bucketId','mode','target','from','to'])delete old[k];Object.assign(old,body)} // already made records stay as they are
  else S.recurring=(S.recurring||[]).concat([Object.assign({id:'r'+uid()},body,{paused:false,pauses:[],createdAt:Date.now()})]);
  persist();closeSheet();render();toast(old?'已儲存，只影響之後才記下的紀錄':'已新增固定收支');
  recurringCheck();
}
function recPause(id){const r=recById(id);if(!r||r.paused)return;
  r.paused=true;r.pauses=(r.pauses||[]).concat([{from:today(),to:null}]);persist();closeSheet();render();toast('已暫停，恢復前不會記帳')}
function recResume(id){const r=recById(id);if(!r)return;
  r.paused=false;const p=recOpenPause(r);if(p)p.to=today();persist();closeSheet();render();toast('已恢復');recurringCheck()}
function recDelete(id){if(!confirm('刪除這筆固定收支？已記下的紀錄會保留。'))return;
  S.recurring=(S.recurring||[]).filter(r=>r.id!==id);persist();closeSheet();render();toast('已刪除，過去的紀錄會保留')}
// editing a foreign record: the calculator shows the foreign amount, and the saved rate is kept
function fxDraftFrom(d,t){
  if(!isFx(t))return;
  const f=fxFromTxn(t);d.cur=f.cur;d.orig=f.orig;d.fx=f.fx;d.expr=String(f.orig);
}
function openTx(id){
  const t=S.txns.find(x=>x.id===id);if(!t)return;
  const b0=S.buckets[0]?.id,b1=S.buckets[1]?.id||b0;
  draft={editId:t.id,type:t.type,amount:String(t.amount),date:t.date,note:t.note||'',
    catId:t.type==='expense'&&resolveCat(t.catId)?t.catId:null,
    mode:t.type==='income'?(t.mode||'pct'):'pct',target:(t.type==='income'&&t.target)||b0,
    from:t.from||b0,to:t.to||b1,keepSJ:[t.from,t.to,t.target].filter(isSJ),cur:'TWD'};
  fxDraftFrom(draft,t);
  openSheet(addHtml());
}
function openShared(jid,id){
  const t=(Cloud.jarTxns[jid]||[]).find(x=>x.id===id);if(!t)return;
  const me=myUid();
  if(t.by===me&&id.startsWith('m_')&&S.txns.find(x=>x.id===id.slice(2))){openTx(id.slice(2));return}
  if(t.kind==='expense'){ // v45: any member can edit a shared expense
    draft={editShared:{jid,id,ts:t.ts,split:t.split,orig:t},type:'expense',amount:String(t.amount),date:t.date,note:t.note||'',catId:resolveCat(t.catKey)?t.catKey:null,mode:'pct',cur:'TWD'};
    fxDraftFrom(draft,t);
    if(lockedJar()&&(resolveCat(draft.catId)||{}).jid!==jid)draft.catId=null;
    openSheet(addHtml());return;
  }
  // records written automatically by a member's own device: only that member can change them
  const n=esc(t.byName||'成員');
  const why=t.by!==me?(t.kind==='contrib'?`這是 ${n} 的每月撥款，由對方的裝置依撥款設定自動產生，只有 ${n} 本人可以修改。`
      :t.kind==='cover'?`這是 ${n} 分攤的超支份額，由對方的裝置自動產生，只有 ${n} 本人可以修改。`
      :`這筆由 ${n} 的帳本自動產生，只有 ${n} 本人可以修改。`)
    :t.kind==='contrib'||t.kind==='cover'?jarSpendWhy(t.kind,t.src||'')
    :'這筆由你的帳本自動產生。';
  openSheet(`<ul class="txs">${sharedRow(t,true)}</ul><p class="note">${t.date}</p><p class="note">${why}</p>
    <button class="ghost" style="width:100%;margin-top:10px" data-action="close">關閉</button>`);
}
function jarSpendWhy(kind,src){
  const s=src?`「${esc(src)}」`:'所屬的罐子';
  return kind==='contrib'?`這是你每月從${s}撥進共用罐的金額，算${s}的支出。要調整的話，到設定頁「罐子」修改這個共用罐的「每月撥款」或所屬罐子。`
    :`共用罐這個月超支，依人數平分後，這是你的份額，從${s}墊付，算${s}的支出。要調整的話，到設定頁「罐子」修改這個共用罐屬於哪個罐子。`;
}
// 個人罐子明細中的「撥款／墊付」支出列
function openJarSpend(jid,kind,mk){
  const st=stats(null,mk);let row=null;
  for(const b of S.buckets)for(const p of ((st[b.id]||{}).jarParts||[]))if(p.id===SJ+jid){
    const v=kind==='contrib'?p.contrib:p.cover;if(v)row={jarSpend:true,id:'js_'+kind+'_'+jid+'_'+b.id,date:mk+'-01',jid,kind,amount:v,src:b.id}}
  if(!row)return;
  openSheet(`<ul class="txs">${jarSpendRow(row,true)}</ul><p class="note">${row.date}</p><p class="note">${jarSpendWhy(kind,nameOf(row.src))}</p>
    <button class="ghost" style="width:100%;margin-top:10px" data-action="close">關閉</button>`);
}
