// 固定收支（v47，#43）：每月某一天的支出、收入、轉移，自動記帳或提醒確認
// 產生邏輯 recurringDue() 是純函式（不讀 S、不讀現在時間），方便測試；其餘是檢查流程、略過、待確認與畫面用的小工具。
/* ---------- 規則 ---------- */
const recId=(rid,mk)=>'rec_'+rid+'_'+mk;          // 產生的紀錄 id：同一筆設定的同一個月份只會有一筆
const recSkipKey=(rid,mk)=>rid+'_'+mk;            // recurringSkips 的內容
const recDaysIn=mk=>{const [y,m]=mk.split('-').map(Number);return new Date(y,m,0).getDate()};
// 該月的到期日：該月沒有這一天時，在月底那天
function recDate(r,mk){return mk+'-'+String(Math.min(Math.max(1,parseInt(r.day)||1),recDaysIn(mk))).padStart(2,'0')}
// 到期日落在任何一段暫停期間內（from ≤ 日期 < to；to 為 null 表示還在暫停）
function recPausedOn(r,date){return (r.pauses||[]).some(p=>p&&p.from&&date>=p.from&&(!p.to||date<p.to))}
const recIsConfirm=r=>r.how==='confirm';
// 紀錄內容（依類型）
function recBodyOf(r){
  if(r.type==='expense')return {catId:r.catId,bucketId:r.bucketId};
  if(r.type==='income')return r.mode==='one'?{mode:'one',target:r.target}:{mode:'pct'};
  return {from:r.from,to:r.to};
}
function recTxn(r,mk,date,auto){
  const t=Object.assign({id:recId(r.id,mk),ts:Date.now(),type:r.type,amount:Math.round(+r.amount),date,note:r.note||''},recBodyOf(r),{recurringId:r.id,recurringMonth:mk});
  if(auto)t.recAuto=true;
  return t;
}
/* 到期的固定收支：
   月份在 startMonth～endMonth 之間（最多到今天的月份）、到期日 ≤ 今天、不在暫停期間、不在 skips、還沒有對應 id 的紀錄。
   auto → create（要產生的紀錄）；confirm → pending（待確認項目，不寫入、不計入計算） */
function recurringDue(rules,existingIds,skips,todayStr){
  const have=new Set(existingIds||[]),skip=new Set(skips||[]),cur=todayStr.slice(0,7),create=[],pending=[];
  for(const r of rules||[]){
    if(!r||!r.id||!/^\d{4}-\d{2}$/.test(r.startMonth||'')||!(+r.amount>0))continue;
    const last=r.endMonth&&r.endMonth<cur?r.endMonth:cur;
    for(let mk=r.startMonth;mk<=last;mk=shiftMonth(mk,1)){
      const date=recDate(r,mk);
      if(date>todayStr||recPausedOn(r,date))continue;
      const id=recId(r.id,mk);
      if(have.has(id)||skip.has(recSkipKey(r.id,mk)))continue;
      if(recIsConfirm(r))pending.push({id,rid:r.id,month:mk,date,rule:r});
      else create.push(recTxn(r,mk,date,true));
    }
  }
  return {create,pending};
}

/* ---------- 帳本中的設定 ---------- */
function migrateRecurring(){
  let ch=false;
  if(!Array.isArray(S.recurring)){S.recurring=[];ch=true}
  if(!Array.isArray(S.recurringSkips)){S.recurringSkips=[];ch=true}
  return ch;
}
const recById=id=>(S.recurring||[]).find(r=>r.id===id);
// 設定用到的罐子或分類被刪除時不產生（設定頁標示「需要修改」）
function recValid(r){
  if(r.type==='expense'){const c=catById(r.catId);return !!(c&&!isSJ(catBucketId(c))&&bucketById(catBucketId(c)))} // v50: a sub-category uses its main category's jar
  if(r.type==='income')return r.mode!=='one'||!!bucketById(r.target);
  return !!(bucketById(r.from)&&bucketById(r.to)&&r.from!==r.to);
}
// 可以產生的設定；支出的罐子依分類目前所屬的罐子（和新記一筆時相同）
function recRules(){
  return (S.recurring||[]).filter(recValid).map(r=>r.type==='expense'?Object.assign({},r,{bucketId:catBucketId(catById(r.catId))}):r);
}
const recOpenPause=r=>(r.pauses||[]).find(p=>!p.to);
const recEnded=r=>!!(r.endMonth&&r.endMonth<curMonth());

/* ---------- 產生的時機與防重複 ----------
   本機模式直接產生；登入時要等帳本與紀錄都載入、紀錄快照來自伺服器（不是快取）、而且有網路，
   並用 transaction「不存在才建立」，不覆蓋其他裝置已建立或修改過的同 id 紀錄，也不產生其他裝置剛略過或刪除的月份。 */
function recMode(){
  if(!S)return null;
  if(!cloudConfigured()||!Cloud.ready)return 'local';
  if(!Cloud.authKnown)return null;
  if(!Cloud.user)return 'local';
  if(!cloudOn()||!Cloud.ledgerLoaded||!Cloud.txnsLoaded||!Cloud.txnsFresh||!navigator.onLine)return null;
  return 'cloud';
}
// 待確認項目可以顯示了嗎（只需要資料都載入，離線時也顯示）
function recSettled(){
  if(!S)return false;
  if(!cloudConfigured()||!Cloud.ready)return true;
  if(!Cloud.authKnown)return false;
  if(!Cloud.user)return true;
  return cloudOn()&&Cloud.ledgerLoaded&&Cloud.txnsLoaded;
}
let recBusy=false;
async function recurringCheck(){
  if(recBusy)return 0;
  const mode=recMode();if(!mode)return 0;
  const {create}=recurringDue(recRules(),S.txns.map(t=>t.id),S.recurringSkips,today());
  if(!create.length)return 0;
  recBusy=true;let n=0;
  try{
    if(mode==='local'){for(const t of create){S.txns.push(t);n++}saveLocal()}
    else{
      const ref=Cloud.ref;
      for(const t of create){
        if(Cloud.ref!==ref||!navigator.onLine)break;
        try{
          const ok=await Cloud.fs.runTransaction(async tx=>{
            const tr=ref.collection('txns').doc(t.id);
            const ts=await tx.get(tr);if(ts.exists)return false;                      // 已有同 id 的紀錄：不覆蓋
            const ls=await tx.get(ref);
            if(((ls.exists&&ls.data().recurringSkips)||[]).includes(recSkipKey(t.recurringId,t.recurringMonth)))return false; // 已略過或刪除
            const {id,...rest}=t;tx.set(tr,clean(rest));return true;
          });
          if(ok)n++;
        }catch(e){break} // 離線或連線中斷：下次再檢查
      }
    }
  }finally{recBusy=false}
  if(n){safeRender();updateBell()}
  return n;
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')recurringCheck()});
window.addEventListener('online',()=>recurringCheck());

/* ---------- 待確認與略過 ---------- */
function recPending(){return recSettled()?recurringDue(recRules(),S.txns.map(t=>t.id),S.recurringSkips,today()).pending:[]}
// 略過這個月：之後不再產生；只用 arrayUnion 寫入，不會蓋掉其他裝置同時加入的略過
function recSkip(rid,mk){
  const k=recSkipKey(rid,mk);
  if(!(S.recurringSkips||[]).includes(k))S.recurringSkips=(S.recurringSkips||[]).concat([k]);
  saveLocal();
  if(cloudOn())Cloud.ref.update({recurringSkips:firebase.firestore.FieldValue.arrayUnion(k)}).catch(e=>toast('雲端儲存失敗：'+(e.code||'')));
}

/* ---------- 鈴鐺：新自動記入的紀錄（看過後清除） ---------- */
const REC_SEEN_KEY='fenguan-recseen';
function recSeenAt(){try{return +localStorage.getItem(REC_SEEN_KEY)||0}catch(e){return 0}}
function recMarkSeen(){try{localStorage.setItem(REC_SEEN_KEY,String(Date.now()))}catch(e){}}
function recNew(){if(!S)return [];const s=recSeenAt();return S.txns.filter(t=>t.recAuto&&(+t.ts||0)>s)}

/* ---------- 顯示用 ---------- */
function recTitle(r){
  if(r.type==='expense'){const c=catById(r.catId);return {ic:c?catEmoji(c):'🧾',t:(c?catFullName(c):'已刪除分類')+(r.note?'・'+r.note:'')}}
  if(r.type==='income')return {ic:'💵',t:r.note||'收入'};
  return {ic:'🔁',t:`${nameOf(r.from)} → ${nameOf(r.to)}`+(r.note?'・'+r.note:'')};
}
const recAmtText=r=>(r.type==='expense'?'−':r.type==='income'?'+':'')+money(r.amount);
function recStatus(r){
  if(!recValid(r))return {t:'需要修改',neg:true};
  if(r.paused)return {t:'暫停中'};
  if(recEnded(r))return {t:'已結束'};
  if(r.startMonth>curMonth())return {t:`${+r.startMonth.slice(0,4)} 年 ${+r.startMonth.slice(5)} 月開始`};
  return {t:r.endMonth?`到 ${+r.endMonth.slice(0,4)} 年 ${+r.endMonth.slice(5)} 月`:'進行中'};
}
const recMonthLabel=mk=>`${+mk.slice(5)} 月`;
// 總覽與明細最上方的「待確認的固定收支（N）」
function recPendingHtml(){
  const l=recPending();if(!l.length)return '';
  const cy=curMonth().slice(0,4);
  return `<section class="recpend" aria-label="待確認的固定收支"><h3>待確認的固定收支（${l.length}）</h3><ul>${l.map(p=>{const x=recTitle(p.rule);
    const when=(p.month.slice(0,4)!==cy?p.month.slice(0,4)+' 年 ':'')+`${+p.date.slice(5,7)}/${+p.date.slice(8)}`;
    return `<li><div class="rp-top"><span class="ic">${esc(x.ic)}</span><span class="mid"><div class="t1">${esc(x.t)}</div><div class="t2">${when}・每月 ${+p.rule.day||1} 號</div></span><span class="amt num">${recAmtText(p.rule)}</span></div>
      <div class="rp-act"><button class="ghost" data-action="recskip" data-id="${esc(p.rid)}" data-m="${p.month}">略過這個月</button><button class="rp-ok" data-action="recok" data-id="${esc(p.rid)}" data-m="${p.month}">確認</button></div></li>`}).join('')}</ul></section>`;
}
// 設定頁「固定收支」分區
function recurringHtml(){
  const l=S.recurring||[];
  const rows=l.map(r=>{const x=recTitle(r),s=recStatus(r);
    return `<button class="rec-item" data-action="recedit" data-id="${esc(r.id)}"><span class="ic">${esc(x.ic)}</span>
      <span class="mid"><span class="t1">${esc(x.t)}</span><span class="t2">每月 ${+r.day||1} 號・${recIsConfirm(r)?'提醒確認':'自動記帳'}・<span class="${s.neg?'neg':''}">${esc(s.t)}</span></span></span>
      <span class="amt num">${recAmtText(r)}</span></button>`}).join('');
  return `<p class="note" style="margin-top:0">房租、訂閱費、薪水這類每月固定的收支，到了設定的日期會自動記帳，或提醒你確認。修改設定只影響之後才產生的紀錄；刪除設定時，過去的紀錄會保留。也可以在記一筆時勾選「設為固定收支」。</p>
  <div class="rec-list">${rows||'<p class="note">還沒有固定收支。</p>'}</div>
  <button class="ghost" style="margin-top:12px" data-action="recnew">新增固定收支</button>`;
}
