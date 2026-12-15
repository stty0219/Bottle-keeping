// 月份選擇（總覽與明細共用）與左右滑動切換月份（v51）
/* ---------- month nav ---------- */
const SWIPE_MIN=60,SWIPE_RATIO=1.5,SWIPE_EDGE=20;

// 純函式：上一個／下一個月份；超過可切換的最遠月份（horizon()）時回傳 null
function monthStep(mk,d,latest){const n=shiftMonth(mk,d);return n>(latest||horizon())?null:n}
// 原生月份選擇器選到太遠的月份時，改成最遠的月份
function monthClamp(mk,latest){const hz=latest||horizon();return mk>hz?hz:mk}
// 純函式：這次滑動要不要切換月份。g = {x0: 起點的 x, dx, dy: 放開時的位移, blocked: 從排除區域開始}
// 回傳 1 下一個月（往左滑）、-1 上一個月（往右滑）、0 不切換
function monthSwipeDir(g){
  if(!g||g.blocked||!(g.x0>=SWIPE_EDGE))return 0; // 螢幕最左側：保留 iPhone 的返回手勢
  const ax=Math.abs(g.dx),ay=Math.abs(g.dy);
  if(!(ax>SWIPE_MIN)||ax<SWIPE_RATIO*ay)return 0;
  return g.dx<0?1:-1;
}

// 從這些區域開始的滑動維持原本的操作：罐子列（左右捲動、長按排序）、紀錄列（左滑刪除）、圓餅圖（旋轉）、輸入框
const SWIPE_SKIP='.shelf,li.swipe,#pieSvg,input:not([type="month"]),textarea,select';
function swipeBlocked(target){
  if(tab!=='home'&&tab!=='list')return true;
  if(document.documentElement.classList.contains('lock'))return true; // 底部表單、面板、月結算、開發者選項
  if(typeof sortState!=='undefined'&&sortState)return true;
  if(tab==='list'&&listAllMonths&&searching())return true; // 搜尋所有月份：結果和月份無關
  return !!(target&&target.closest&&target.closest(SWIPE_SKIP));
}

function monthNav(){
  const [y,m]=listMonth.split('-').map(Number),latest=horizon();
  const now=listMonth!==curMonth()?'<button class="mnow" data-action="mnow">回到本月</button>':'';
  return `<div class="mnav"><button class="arr" data-action="mshift" data-d="-1" aria-label="上個月">‹</button>
    <div class="mlabel"><span class="mtxt">${y} 年 ${m} 月<input type="month" id="mpick" value="${listMonth}" max="${latest}" aria-label="選擇月份"></span>${now}</div>
    <button class="arr" data-action="mshift" data-d="1" aria-label="下個月" ${listMonth>=latest?'disabled':''}>›</button></div>`;
}

// 隨月份變動、要播放動畫的區塊：總覽是月份選擇器下方的內容，明細是紀錄區
const monthBody=()=>tab==='home'?document.querySelector('#view .mbody'):tab==='list'?document.getElementById('listResults'):null;
let monthOut=null; // 正在滑出的舊內容 {anim, done}
function monthFlush(){const o=monthOut;if(!o)return;monthOut=null;try{o.anim.cancel()}catch(_){}o.done()}
function goMonth(d){
  monthFlush();
  const n=monthStep(listMonth,d);
  if(n)setMonth(n,d);else monthBump(d);
}
function goMonthTo(mk){monthFlush();setMonth(mk,mk>listMonth?1:-1)}
// dir：1 = 往下一個月（舊內容往左滑出、新內容從右邊滑入），-1 相反
function setMonth(mk,dir){
  if(mk===listMonth){render();return}
  const apply=()=>{listMonth=mk;listCat=null;resetPie();render()};
  const mode=motionPref(),el=monthBody();
  if(mode==='off'||!el||!el.animate){apply();return}
  const std=mode==='standard',W=-dir*100;
  const anim=el.animate(std?[{transform:'translateX(0)',opacity:1},{transform:`translateX(${W}%)`,opacity:0}]:[{opacity:1},{opacity:0}],
    {duration:100,easing:'ease-in',fill:'forwards'});
  const done=()=>{
    apply();
    const nb=monthBody();if(!nb||!nb.animate)return;
    nb.animate(std?[{transform:`translateX(${-W}%)`,opacity:0},{transform:'translateX(0)',opacity:1}]:[{opacity:0},{opacity:1}],
      {duration:110,easing:'ease-out'});
  };
  monthOut={anim,done};
  anim.onfinish=()=>{if(monthOut&&monthOut.anim===anim){monthOut=null;done()}};
}
// 已經在最遠的月份：內容稍微回彈，不切換
function monthBump(d){
  const el=monthBody();if(motionPref()!=='standard'||!el||!el.animate)return;
  el.animate([{transform:'translateX(0)'},{transform:`translateX(${-d*16}px)`},{transform:'translateX(0)'}],{duration:240,easing:'ease-out'});
}

// 放開手指時才判斷，移動中不攔截，上下捲動照常
let monthSw=null;
document.addEventListener('touchstart',e=>{
  if(e.touches.length!==1){monthSw=null;return}
  const t=e.touches[0];monthSw={x0:t.clientX,y0:t.clientY,blocked:swipeBlocked(e.target)};
},{passive:true});
document.addEventListener('touchmove',e=>{if(monthSw&&e.touches.length>1)monthSw.blocked=true},{passive:true}); // 雙指
document.addEventListener('touchend',e=>{
  const g=monthSw;monthSw=null;if(!g)return;
  const t=e.changedTouches&&e.changedTouches[0];if(!t)return;
  const d=monthSwipeDir({x0:g.x0,dx:t.clientX-g.x0,dy:t.clientY-g.y0,blocked:g.blocked||swipeBlocked(null)});
  if(d)goMonth(d);
},{passive:true});
document.addEventListener('touchcancel',()=>{monthSw=null},{passive:true});
