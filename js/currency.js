// 外幣（v46）：匯率的取得與保存、換算、幣別名稱與符號
// 匯率來源：fawazahmed0/exchange-api（CC0，免費、不需要金鑰、允許瀏覽器直接呼叫）。
// 取 twd.min.json：1 台幣 = x 外幣，所以 1 外幣 = 1/x 台幣。主要網址失敗時改用備用網址。
// 紀錄的 amount 一律是台幣（整數），所有計算只看 amount；外幣紀錄另外保存 currency、origAmount、rate、rateDate、rateManual。
const FX_KEY='fenguan-fx';       // {date: 匯率日期, day: 這台裝置取得的日期, rates: {JPY: 1 單位外幣的台幣}, hist: {日期: {date, rates}}}
const FX_CUR_KEY='fenguan-cur';  // 這台裝置上次使用的幣別
const FX_HIST_FROM='2024-03-02'; // 服務最早的歷史匯率
const FX_HIST_MAX=30;            // 最多保留幾天份的歷史匯率
const FX_COMMON=['JPY','USD','KRW','EUR','CNY','HKD','THB','SGD','GBP','AUD','VND','MYR','PHP','IDR','CAD','NZD','CHF','MOP'];
const FX_SRC='https://github.com/fawazahmed0/exchange-api';
const fxUrls=d=>[
  `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${d}/v1/currencies/twd.min.json`,
  `https://${d}.currency-api.pages.dev/v1/currencies/twd.min.json`
];

/* ---------- 換算（純函式） ---------- */
// n 位有效數字
function fxSig(x,n){return x>0&&Number.isFinite(x)?+x.toPrecision(n||6):0}
// 外幣金額 × 匯率，四捨五入成台幣整數（先修掉浮點誤差，例如 250.49999999）
function fxConvert(orig,rate){return Math.round(+((+orig||0)*(+rate||0)).toFixed(6))}
// 手動修改台幣金額時，匯率 = 台幣 ÷ 外幣
function fxRateFromTwd(orig,twd){return +orig>0&&+twd>0?fxSig(twd/orig,6):0}
// 表單中的台幣金額：手動改過台幣金額時用那個數字，否則依匯率換算
function fxAmount(orig,fx){if(!fx)return 0;return fx.twd!=null?Math.round(+fx.twd):fx.rate?fxConvert(orig,fx.rate):0}
// 存進紀錄的外幣欄位
function fxFields(cur,orig,fx){return {currency:cur,origAmount:Math.round(orig*100)/100,rate:fx.rate,rateDate:fx.date||today(),rateManual:!!fx.manual}}
// 編輯既有的外幣紀錄：沿用保存的匯率；台幣金額先維持原值，修改外幣金額後才依保存的匯率重算
function fxFromTxn(t){return {cur:t.currency,orig:+t.origAmount||0,fx:{rate:+t.rate||0,date:t.rateDate||null,manual:!!t.rateManual,twd:t.amount,src:'saved'}}}
const isFx=t=>!!(t&&t.currency&&t.currency!=='TWD');

/* ---------- 名稱與顯示 ---------- */
function fxName(c){try{return new Intl.DisplayNames(['zh-TW'],{type:'currency'}).of(c)||c}catch(e){return c}}
function fxFmt(c,n){
  try{return new Intl.NumberFormat('zh-TW',{style:'currency',currency:c,minimumFractionDigits:0,maximumFractionDigits:2}).format(n).replace(/\s/g,' ')}
  catch(e){return c+' '+(+n).toLocaleString('zh-TW')}
}
function fxSym(c){
  try{const p=new Intl.NumberFormat('zh-TW',{style:'currency',currency:c}).formatToParts(1).find(x=>x.type==='currency');return p?p.value:c}
  catch(e){return c}
}
// 匯率顯示 4 位有效數字（小於 1 的匯率，例如韓元 0.02474，不會變成 0.0247 以外的數字）
function fxRateText(r){r=+r;if(!(r>0))return '—';return r>=1?String(+r.toFixed(2)):String(+r.toPrecision(4))}
const fxMD=d=>d?(+d.slice(5,7))+'/'+(+d.slice(8,10)):'';
// 紀錄列：外幣金額，下方小字為台幣
function fxAmtHtml(t,sign){return `${sign}${esc(fxFmt(t.currency,t.origAmount))}<small class="fxs">≈ ${money(t.amount)}</small>`}

/* ---------- 幣別清單 ---------- */
// 帳本的幣別清單（跟著帳本同步）；舊帳本沒有這個欄位時補上日幣。使用者刪光了就維持空清單
function migrateCurrencies(){
  if(Array.isArray(S.currencies))return false;
  S.currencies=['JPY'];return true;
}
function ledgerCurrencies(){return Array.isArray(S.currencies)?S.currencies:['JPY']}
// 可以新增的幣別：服務支援、而且是目前通行的法定貨幣（排除加密貨幣、貴金屬與已停用的貨幣）
function fxIsIso(c){
  try{if(Intl.supportedValuesOf)return Intl.supportedValuesOf('currency').includes(c)}catch(e){}
  return fxName(c)!==c;
}
function fxSupported(){
  const r=fxCache().rates;
  const list=r?Object.keys(r).filter(c=>c!=='TWD'&&fxIsIso(c)):FX_COMMON.slice();
  return list.sort();
}
function lastCur(){try{return localStorage.getItem(FX_CUR_KEY)||'TWD'}catch(e){return 'TWD'}}
function setLastCur(c){try{localStorage.setItem(FX_CUR_KEY,c||'TWD')}catch(e){}}

/* ---------- 匯率的取得與保存 ---------- */
function fxCache(){try{return JSON.parse(localStorage.getItem(FX_KEY))||{}}catch(e){return {}}}
function fxSave(c){try{localStorage.setItem(FX_KEY,JSON.stringify(c))}catch(e){}}
// {date, twd:{jpy: 4.83, …}} → {date, rates:{JPY: 0.206825, …}}
function fxParse(j){
  const src=j&&j.twd;if(!src||typeof j.date!=='string')return null;
  const rates={};
  for(const k in src){const v=+src[k];if(/^[a-z]{3}$/.test(k)&&k!=='twd'&&v>0)rates[k.toUpperCase()]=fxSig(1/v,6)}
  return {date:j.date,rates};
}
// d = 'latest' 或 'YYYY-MM-DD'
async function fxGet(d){
  if(typeof fetch!=='function')throw new Error('fetch unavailable');
  let err=null;
  for(const u of fxUrls(d)){
    try{
      const opt={cache:'no-store'};
      if(typeof AbortSignal!=='undefined'&&AbortSignal.timeout)opt.signal=AbortSignal.timeout(8000);
      const r=await fetch(u,opt);
      if(!r.ok)throw new Error('HTTP '+r.status);
      const p=fxParse(await r.json());if(p)return p;
      throw new Error('bad data');
    }catch(e){err=e}
  }
  throw err||new Error('fx failed');
}
// 每天最多取得一次；失敗或沒有網路時使用最近一次的匯率（回傳的 day 不是今天）
let fxBusy=null;
function fxRefresh(force){
  const c=fxCache();
  if(!force&&c.day===today()&&c.rates)return Promise.resolve(c);
  if(fxBusy)return fxBusy;
  fxBusy=fxGet('latest').then(p=>{const n=fxCache();n.date=p.date;n.day=today();n.rates=p.rates;fxSave(n);return n})
    .catch(()=>fxCache())
    .finally(()=>{fxBusy=null});
  return fxBusy;
}
// 過去日期的匯率：服務有提供時回傳 {rate, date}，沒有時回傳 null
async function fxHist(cur,d){
  if(!d||d<FX_HIST_FROM)return null;
  const c=fxCache(),h=(c.hist||{})[d];
  if(h&&h.rates&&h.rates[cur])return {rate:h.rates[cur],date:h.date};
  let p;try{p=await fxGet(d)}catch(e){return null}
  if(!p.rates[cur])return null;
  const keep=new Set(ledgerCurrencies().concat([cur])),rates={};
  for(const k of keep)if(p.rates[k])rates[k]=p.rates[k];
  const n=fxCache();n.hist=n.hist||{};n.hist[d]={date:p.date,rates};
  const ds=Object.keys(n.hist).sort();while(ds.length>FX_HIST_MAX)delete n.hist[ds.shift()];
  fxSave(n);
  return {rate:rates[cur],date:p.date};
}
// 一筆紀錄要用的匯率：日期早於最新匯率的日期時先找當天的匯率，找不到就用最新的匯率
// src: 'hist' 當天的匯率／'latest' 最新的匯率／'none' 從來沒取得過匯率
async function fxResolve(cur,date){
  const c=await fxRefresh();
  const ld=c.date||today(),past=!!date&&date<ld;
  if(past){const h=await fxHist(cur,date);if(h)return {rate:h.rate,date:h.date,src:'hist'}}
  const r=c.rates&&c.rates[cur];
  return r?{rate:r,date:c.date,src:'latest',past,stale:c.day!==today()}:{rate:null,date:null,src:'none'};
}
