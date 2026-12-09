// 明細的日曆檢視（v48）：每日一般支出、四個深淺等級、日曆與選取日的紀錄
// 計算用的函式（calDaySpend、calLevels、calShort、calColorOf）不碰畫面，可以單獨測試
const CAL_COLOR_DEFAULT='#E07B39';
const CAL_ALPHA=[.12,.30,.55,.80]; // 第 1～4 級的透明度
const CAL_VIEW_KEY='fenguan-listview';

// 每一天的一般支出 {YYYY-MM-DD: 台幣}。只算一般支出：固定收支產生的紀錄、撥款、墊付、轉移、收入、系統紀錄都不算
// 全部：所有個人罐子（共用罐內的支出不算）；個人罐子：只算這個罐子；共用罐：罐內支出的全額
function calDaySpend(month,filter){
  filter=filter||'all';const out={};
  const add=(d,v)=>{v=+v||0;if(v>0)out[d]=(out[d]||0)+v};
  if(isSJ(filter)){
    const jid=sjId(filter);if(!Cloud.jars[jid])return out;
    for(const t of (Cloud.jarTxns[jid]||[]))if(t.kind==='expense'&&!t.recurringId&&(t.date||'').slice(0,7)===month)add(t.date,t.amount);
    return out;
  }
  for(const t of S.txns)
    if(t.type==='expense'&&!t.recurringId&&(t.date||'').slice(0,7)===month&&(filter==='all'||t.bucketId===filter))add(t.date,t.amount);
  return out;
}
// 四個等級 {日期: 1～4}：以有支出的日子的 25%、50%、75% 分位數為門檻；最大值一律是第 4 級
// （所以只有一天有支出、或每天金額相同時，都是第 4 級）
function calQuantile(s,p){const i=(s.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);return s[lo]+(s[hi]-s[lo])*(i-lo)}
function calLevels(map){
  const out={},vals=Object.values(map||{}).filter(v=>v>0).sort((a,b)=>a-b);
  if(!vals.length)return out;
  const max=vals[vals.length-1],q=[.25,.5,.75].map(p=>calQuantile(vals,p));
  for(const [d,v] of Object.entries(map))if(v>0)out[d]=v>=max?4:1+q.filter(x=>v>x).length;
  return out;
}
// 金額簡寫：350、1.2k、12k、1.5M
function calShort(n){
  n=Math.round(+n||0);
  const dec=x=>(x%1?x.toFixed(1):String(x));
  if(n<1000)return String(n);
  if(n<9950)return dec(Math.round(n/100)/10)+'k';
  if(n<999500)return Math.round(n/1000)+'k';
  return dec(Math.round(n/1e5)/10)+'M';
}
// 日曆的主色：篩選罐子時用該罐子的顏色（含共用罐），全部時用設定的日曆顏色
const calHex=c=>/^#[0-9a-f]{6}$/i.test(c||'');
function calColorOf(filter){
  filter=filter||'all';
  if(isSJ(filter)){const j=Cloud.jars[sjId(filter)];if(j&&calHex(j.color))return j.color}
  else if(filter!=='all'){const b=bucketById(filter);if(b&&calHex(b.color))return b.color}
  return calHex(S.calColor)?S.calColor:CAL_COLOR_DEFAULT;
}
const calRgb=h=>{const n=parseInt(h.slice(1),16);return [n>>16,(n>>8)&255,n&255]};
const calRgba=(h,a)=>`rgba(${calRgb(h).join(',')},${a})`;
// 主色依透明度疊在底色上的結果（用來決定黑字或白字）
function calMix(h,a,bg){
  const f=calRgb(h),b=calRgb(calHex(bg)?bg:'#F7F9FB');
  return '#'+f.map((v,i)=>Math.round(v*a+b[i]*(1-a)).toString(16).padStart(2,'0')).join('');
}
function calSurface(){ // 目前主題（淺色／深色）的 --surface
  try{const v=getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();if(calHex(v))return v}catch(e){}
  return '#F7F9FB';
}
const calCellStyle=(color,l,bg)=>{const a=CAL_ALPHA[l-1];return `background:${calRgba(color,a)};color:${textOn(calMix(color,a,bg))||'var(--ink)'}`};

/* ---------- 畫面 ---------- */
// 檢視方式記在這台裝置；搜尋時暫時顯示列表（不改記住的值）
const calOn=()=>listMode==='cal'&&!searching();
function setListMode(v){
  listMode=v==='cal'?'cal':'list';
  try{localStorage.setItem(CAL_VIEW_KEY,listMode)}catch(e){}
}
function viewSegHtml(){
  const on=calOn();
  return `<div class="vseg" role="group" aria-label="檢視方式">
    <button data-action="lview" data-v="list" aria-pressed="${!on}">列表</button>
    <button data-action="lview" data-v="cal" aria-pressed="${on}">日曆</button></div>`;
}
function syncViewSeg(){const on=calOn();document.querySelectorAll('.vseg button').forEach(b=>b.setAttribute('aria-pressed',(b.dataset.v==='cal')===on))}
// 四格深淺範例（日曆圖例、顏色面板的預覽）
function calSwatches(color,bg){
  return CAL_ALPHA.map((a,i)=>`<span class="cal-sw" style="${calCellStyle(color,i+1,bg)}"></span>`).join('');
}
function calendarHtml(){
  const m=listMonth,td=today();
  if(!calDay||calDay.slice(0,7)!==m)calDay=m===curMonth()?td:null; // 當月預設選今天，其他月份不選
  const all=calDaySpend(m,listBucket),past={};
  for(const d in all)if(d<=td)past[d]=all[d]; // 未來的日子留白，也不參與等級的劃分
  const lv=calLevels(past),color=calColorOf(listBucket),bg=calSurface();
  const [y,mo]=m.split('-').map(Number),first=new Date(y,mo-1,1).getDay(),n=new Date(y,mo,0).getDate();
  let cells='';
  for(let i=0;i<first;i++)cells+='<span class="cal-pad" aria-hidden="true"></span>';
  for(let d=1;d<=n;d++){
    const ds=m+'-'+String(d).padStart(2,'0'),fut=ds>td,v=fut?0:(past[ds]||0);
    let cls='cal-d',style='';
    if(fut)cls+=' fut';else if(!v)cls+=' none';else style=calCellStyle(color,lv[ds],bg);
    if(ds===td)cls+=' today';
    if(ds===calDay)cls+=' sel';
    const label=`${mo} 月 ${d} 日${fut?'':v?`，支出 ${money(v)}`:'，沒有支出'}${ds===td?'，今天':''}`;
    cells+=`<button class="${cls}" data-action="calday" data-d="${ds}"${style?` style="${style}"`:''} aria-label="${label}" aria-pressed="${ds===calDay}"><span class="cal-n">${d}</span>${v?`<span class="cal-v num">${calShort(v)}</span>`:''}</button>`;
  }
  const head=[...'日一二三四五六'].map(w=>`<span class="cal-w" aria-hidden="true">${w}</span>`).join('');
  return `<div class="cal"><div class="cal-grid" role="group" aria-label="${mo} 月每日支出">${head}${cells}</div>
    <div class="cal-leg" aria-hidden="true"><span>少</span>${calSwatches(color,bg)}<span>多</span></div></div>
    <div id="calDay">${calDayHtml()}</div>`;
}
// 選取那一天：支出合計（一般支出）＋ 當天所有紀錄（和明細列表相同的列，可以點開編輯、左滑刪除）
function calDayHtml(){
  if(!calDay)return '<div class="empty cal-hint">點選日期查看紀錄</div>';
  const items=monthItems(listMonth,listBucket).filter(t=>t.date===calDay);
  const v=calDaySpend(listMonth,listBucket)[calDay]||0,d=new Date(calDay+'T00:00');
  return `<div class="day"><span>${d.getMonth()+1}月${d.getDate()}日 週${'日一二三四五六'[d.getDay()]}</span>${v?`<span class="dsum num">支出 ${money(v)}</span>`:''}</div>
    ${items.length?`<ul class="txs">${items.map(t=>rowOf(t,listBucket==='all',hideInc)).join('')}</ul>`:'<div class="empty cal-hint">這一天沒有紀錄。</div>'}`;
}
// 點日期：只更新日曆與下方的紀錄，不重繪整頁（保留捲動位置）
function pickCalDay(d){
  calDay=d;
  document.querySelectorAll('.cal-d').forEach(b=>{const on=b.dataset.d===d;b.classList.toggle('sel',on);b.setAttribute('aria-pressed',on)});
  const el=document.getElementById('calDay');if(el)el.innerHTML=calDayHtml();else refreshResults();
}
