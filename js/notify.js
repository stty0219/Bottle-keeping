// 通知鈴鐺：目前版本的更新內容、新版本偵測、回報問題的新回報與新進度（js/report.js）
/* ---------- notifications (鈴鐺) ---------- */
const NOTICE_KEY='fenguan-notice',DAY=86400000;
function notice(){try{return JSON.parse(localStorage.getItem(NOTICE_KEY))||{}}catch(e){return {}}}
function setNotice(n){try{localStorage.setItem(NOTICE_KEY,JSON.stringify(n))}catch(e){}}
const unseen=()=>notice().v!==APP_VERSION;                       // updated but not opened yet
function notesVisible(){const n=notice();return n.v===APP_VERSION&&!n.cleared&&Date.now()-(n.seenAt||0)<DAY}
let newVer=null,lastCheck=0;
// v36 共用罐資料轉換的說明：存在帳本（每台裝置都看得到），各裝置清除通知後不再顯示
const MIG_KEY='fenguan-mignote';
function migNote(){const n=S&&S.jarOwnerNote;if(!n||!n.items||!n.items.length)return null;try{if(localStorage.getItem(MIG_KEY)===String(n.at))return null}catch(e){}return n}
function clearMigNote(){const n=S&&S.jarOwnerNote;if(n)try{localStorage.setItem(MIG_KEY,String(n.at))}catch(e){}}
function updateBell(){const b=document.getElementById('bell');if(b){const on=unseen()||!!newVer||!!migNote()||rptUnread()>0||rptNewsCount()>0||recNew().length>0||recPending().length>0;b.classList.toggle('has',on);b.setAttribute('aria-label',on?'通知（有新通知）':'通知')}}
const TAGS={new:'新功能',imp:'改善',fix:'修正'},TAG_ORDER=['new','imp','fix'];
// 一個版本的更新項目，依新功能、改善、修正排序（通知面板與開發者選項的更新紀錄共用）
function relList(items){
  const l=items.slice().sort((a,b)=>TAG_ORDER.indexOf(a.t)-TAG_ORDER.indexOf(b.t));
  return `<ul>${l.map(it=>`<li><span class="ntag ${it.t}">${TAGS[it.t]||'更新'}</span><span>${esc(it.s)}</span></li>`).join('')}</ul>`;
}
function noticeHtml(){
  const notes=notesVisible();
  let html=`<div class="ntop"><b>通知</b><button class="nclr" data-action="nclear" aria-label="清除通知並關閉">✕</button></div>`;
  if(newVer)html+=`<div class="upd"><div>有新版本 <b>${esc(newVer)}</b> 可以更新</div><button data-action="reloadapp">點此重新載入</button></div>`;
  const nu=rptUnread(),nn=rptNewsCount(); // 開發者：未讀的回報；回報者：自己的回報有新進度
  if(nu)html+=`<button class="nrpt" data-action="rptgodev"><span>有 ${nu} 則新回報</span><span>›</span></button>`;
  if(nn)html+=`<button class="nrpt" data-action="rptgomine"><span>你的回報有新進度</span><span>›</span></button>`;
  // v47 固定收支：新自動記入的紀錄（打開通知面板後清除）、待確認
  const rn=recNew(),rp=recPending().length,cm=curMonth();
  if(rn.length)html+=`<button class="nrpt" data-action="recgo" data-t="list"><span>${rn.every(t=>t.recurringMonth===cm)?'本月':''}已自動記入 ${rn.length} 筆固定收支</span><span>›</span></button>`;
  if(rp)html+=`<button class="nrpt" data-action="recgo" data-t="home"><span>有 ${rp} 筆固定收支待確認</span><span>›</span></button>`;
  const rel=CHANGELOG[0];
  const mn=migNote();
  if(mn)html+=`<div class="rel"><div class="rh"><b>共用罐設定已調整</b></div><ul>${mn.items.map(s=>`<li><span>${esc(s)}</span></li>`).join('')}</ul><p class="note" style="margin:6px 0 0">共用罐現在屬於你的某個罐子，每月撥款和超支時你的份額都從這個罐子扣。過去的月份維持原本的設定。</p></div>`;
  if(notes&&rel)html+=`<div class="rel"><div class="rh"><b>${esc(rel.v)} 更新內容</b><span>${esc(rel.date)}</span></div>${relList(rel.items)}</div>`;
  if(!notes&&!newVer&&!mn&&!nu&&!nn&&!rn.length&&!rp)html+='<div class="nempty">目前沒有通知</div>';
  return html;
}
function openNotice(){
  if(unseen())setNotice({v:APP_VERSION,seenAt:Date.now(),cleared:false}); // the 24-hour clock starts on first view
  openSheet(noticeHtml());recMarkSeen();updateBell(); // v47: the 已自動記入 notice is cleared once seen
}
// look for a newer deploy when the app comes back to the foreground (at most every 15 minutes)
async function checkUpdate(force){
  if(!navigator.onLine||(!force&&Date.now()-lastCheck<15*60000))return;
  lastCheck=Date.now();
  try{
    const r=await fetch('./js/config.js',{cache:'no-store'});if(!r.ok)return;
    const m=(await r.text()).match(/APP_VERSION='([^']+)'/);
    if(m&&m[1]!==APP_VERSION){newVer=m[1];updateBell()}
  }catch(e){}
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkUpdate()});
