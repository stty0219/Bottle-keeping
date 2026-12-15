// 啟動測試：用 jsdom 載入完整的 index.html 與所有 css／js，確認啟動沒有錯誤、不會停在「載入中」，
// 總覽、明細、設定三個分頁都能 render。
// 外部資源（Firebase SDK、Google Fonts）一律回傳空內容：App 會以「僅存於此裝置」模式啟動，不需要網路。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole, requestInterceptor } = require('jsdom');
const { TODAY, ROOT } = require('./helpers/load-core');
const L = require('./helpers/ledger');

const ORIGIN = 'http://localhost:8000';
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

// 示範帳本：花費型（歸零、留到下個月）、儲蓄型（含目標）、超支墊付、轉移、撥款設定
function sampleLedger() {
  return L.ledger({
    buckets: [
      L.spend('day', '日常', 24000, { coverBy: 'sav' }),
      L.keep('trip', '旅遊', 1000),
      L.save('sav', '儲蓄', 20000, { goal: 100000 }),
      L.save('inv', '投資', 0),
    ],
    excessTo: 'sav', sweepTo: 'sav',
    jarPlan: { J: L.plan('2026-10', [{ m: '2026-10', amt: 1000, src: 'day', coverBy: 'day' }]) },
    txns: [
      L.inc('2026-10-01', 45000), L.exp('2026-10-08', 25500, 'day'), L.exp('2026-10-20', 300, 'trip'),
      L.inc('2026-11-01', 45000), L.exp('2026-11-03', 1200, 'day'), L.xfer('2026-11-05', 5000, 'sav', 'inv'),
    ],
  });
}

// local：其他要預先放進這台裝置 localStorage 的值（例如 v49 的 fenguan-hideinc）
async function boot(seed, local) {
  const problems = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('error', (...a) => problems.push('console.error: ' + a.join(' ')));
  virtualConsole.on('jsdomError', e => {
    // jsdom 尚未支援的瀏覽器功能（例如 scrollTo）與 CSS 解析的限制，不是 App 的錯誤
    if (e.type === 'not-implemented' || e.type === 'css-parsing') return;
    problems.push(`jsdom ${e.type}: ${e.message} ${e.cause ? e.cause.stack || e.cause : ''}`);
  });

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const dom = new JSDOM(html, {
    url: ORIGIN + '/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole,
    resources: {
      interceptors: [requestInterceptor(request => {
        const u = new URL(request.url);
        if (u.origin !== ORIGIN) return new Response('', { status: 200, headers: { 'Content-Type': 'text/plain' } });
        const file = path.join(ROOT, decodeURIComponent(u.pathname));
        if (!file.startsWith(ROOT) || !fs.existsSync(file)) return new Response('not found', { status: 404 });
        return new Response(fs.readFileSync(file), { headers: { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' } });
      })],
    },
    beforeParse(window) {
      // 固定「今天」
      const [y, m, d] = TODAY.split('-').map(Number);
      window.eval(`(()=>{const R=Date,T=new R(${y},${m - 1},${d},12,0,0).getTime();
        class D extends R{constructor(...a){super(...(a.length?a:[T]))}static now(){return T}}window.Date=D;})()`);
      window.addEventListener('error', e => problems.push(`window error: ${e.message} (${e.filename}:${e.lineno})`));
      if (seed) window.localStorage.setItem('fenguan-ledger-v1', JSON.stringify(seed));
      for (const [k, v] of Object.entries(local || {})) window.localStorage.setItem(k, v);
    },
  });
  const { window } = dom;
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('index.html 在 10 秒內沒有載入完成')), 10000);
    window.addEventListener('load', () => { clearTimeout(t); resolve(); });
  });
  return { window, problems };
}

// App 自己的錯誤紀錄（config.js 記錄 error／unhandledrejection 與載入失敗的檔案）
const errlog = w => JSON.parse(w.localStorage.getItem('fenguan-errlog') || '[]');
const view = w => w.document.getElementById('view');
const clickTab = (w, t) => w.document.querySelector(`nav.tabs [data-tab="${t}"]`).click();

async function checkBoot(seed, jarCount) {
  const { window: w, problems } = await boot(seed);
  try {
    const doc = w.document;
    assert.equal(doc.getElementById('sync').textContent, '僅存於此裝置', '右上角不應停在「載入中」');
    assert.equal(w.eval('S.buckets.length'), jarCount, '狀態 S 應已建立');

    // 總覽
    assert.equal(doc.querySelectorAll('#view .shelf .jarcol').length, jarCount, '總覽應列出每個罐子');
    assert.equal(doc.querySelector('nav.tabs [data-tab="home"]').getAttribute('aria-current'), 'page');

    // 明細
    clickTab(w, 'list');
    assert.equal(doc.querySelector('nav.tabs [data-tab="list"]').getAttribute('aria-current'), 'page');
    assert.ok(view(w).querySelector('#listResults'), '明細頁應 render');

    // 設定
    clickTab(w, 'settings');
    assert.equal(doc.querySelector('nav.tabs [data-tab="settings"]').getAttribute('aria-current'), 'page');
    assert.ok(view(w).querySelectorAll('.sec').length > 0, '設定頁應 render');

    // 回到總覽
    clickTab(w, 'home');
    assert.equal(doc.querySelectorAll('#view .shelf .jarcol').length, jarCount);

    assert.deepEqual(problems, [], '啟動與切換分頁時不應有錯誤');
    assert.deepEqual(errlog(w), [], 'App 的錯誤紀錄應為空');
  } finally {
    w.close();
  }
}

test('第一次使用（沒有任何資料）：啟動成功，三個分頁都能顯示', async () => {
  await checkBoot(null, 3);                                            // defaults()：投資、日常、彈性
});

test('有資料的帳本：啟動成功，三個分頁都能顯示', async () => {
  await checkBoot(sampleLedger(), 4);
});

// v47 固定收支：啟動時自動記帳、待確認的確認、刪除後不再產生、記帳表單「設為固定收支」補上中間的月份、設定頁新增與暫停
test('固定收支：自動記帳、確認、刪除後不再產生、設為固定收支、設定頁新增與暫停', async () => {
  const seed = sampleLedger();
  seed.categories = [{ id: 'c_rent', emoji: '🏠', name: '居住', bucketId: 'day' }];
  seed.recurring = [
    { id: 'r1', type: 'expense', amount: 800, note: '房租', catId: 'c_rent', bucketId: 'day', day: 5, startMonth: '2026-10', endMonth: null, how: 'auto', paused: false, pauses: [] },
    { id: 'r2', type: 'income', amount: 3000, note: '獎金', mode: 'pct', day: 1, startMonth: '2026-11', endMonth: null, how: 'confirm', paused: false, pauses: [] },
  ];
  seed.recurringSkips = [];
  const { window: w, problems } = await boot(seed);
  const doc = w.document, ids = () => w.eval('S.txns.map(t=>t.id)');
  const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
  const go = () => doc.getElementById('kpGo').click();
  try {
    // 啟動時自動記入 10、11 月；confirm 類型只出現在待確認
    assert.ok(ids().includes('rec_r1_2026-10') && ids().includes('rec_r1_2026-11'));
    assert.ok(!ids().some(id => id.startsWith('rec_r2_')));
    assert.match(doc.querySelector('#view .recpend h3').textContent, /待確認的固定收支（1）/);
    assert.ok(doc.querySelector('#view .rtag'), '紀錄列標示「固定」');
    assert.ok(doc.getElementById('bell').classList.contains('has'));

    // 確認：打開表單並帶入設定，儲存時使用固定格式的 id
    doc.querySelector('#view [data-action="recok"]').click();
    assert.match(doc.querySelector('#sheetBody h2').textContent, /確認固定收支/);
    await new Promise(r => setTimeout(r, 0)); // 表單打開後，提示與「記下」按鈕由 MutationObserver 更新
    go();
    assert.ok(ids().includes('rec_r2_2026-11'));
    assert.equal(doc.querySelector('#view .recpend'), null);

    // 刪除自動產生的紀錄：加入 recurringSkips，再檢查也不會產生
    w.eval("removeTxn('rec_r1_2026-11')");
    assert.deepEqual(JSON.parse(w.eval('JSON.stringify(S.recurringSkips)')), ['r1_2026-11']);
    await w.eval('recurringCheck()');
    assert.ok(!ids().includes('rec_r1_2026-11'));

    // 記一筆 9/10 的支出並勾選「設為固定收支」：每月幾號跟著日期，儲存後補上 10、11 月
    w.eval("openAdd('expense');draft.catId='c_rent';draft.expr='500';syncAmount()");
    const on = doc.getElementById('recOn'); on.checked = true; fire(on, 'change');
    const date = doc.getElementById('date'); date.value = '2026-09-10'; fire(date, 'change');
    assert.equal(doc.getElementById('recDay').value, '10');
    assert.match(doc.getElementById('recHint').textContent, /一併補上10 月、11 月/);
    go();
    const rid = w.eval('S.recurring[2].id');
    assert.deepEqual(w.eval('S.recurring[2].startMonth'), '2026-09');
    for (const mk of ['2026-09', '2026-10', '2026-11']) assert.ok(ids().includes(`rec_${rid}_${mk}`), mk);

    // 設定頁新增：沒有填每月幾號時是 1 號；暫停會記下暫停期間
    clickTab(w, 'settings');
    w.eval('openRecNew()');
    w.eval("draft.catId='c_rent';draft.expr='300';syncAmount()");
    assert.match(doc.getElementById('recHint').textContent, /立刻記入11 月/);
    go();
    const r4 = w.eval('JSON.stringify(S.recurring[3])');
    assert.equal(JSON.parse(r4).day, 1);
    w.eval('openRecEdit(S.recurring[3].id)');
    doc.querySelector('#sheetBody [data-action="recpause"]').click();
    assert.equal(w.eval('S.recurring[3].paused'), true);
    assert.equal(w.eval('S.recurring[3].pauses[0].to'), null);
    assert.ok(view(w).querySelector('.rec-item'), '設定頁列出固定收支');

    assert.deepEqual(problems, [], '不應有錯誤');
    assert.deepEqual(errlog(w), [], 'App 的錯誤紀錄應為空');
  } finally {
    w.close();
  }
});

test('明細的日曆（v48）：切換、點日期、搜尋時暫時切回列表、換月份、設定日曆顏色', async () => {
  const seed = sampleLedger();
  seed.txns.push(L.exp('2026-11-15', 350, 'trip'), L.exp('2026-11-20', 800, 'day')); // 今天、未來
  const { window: w, problems } = await boot(seed);
  const doc = w.document;
  const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
  const cell = d => doc.querySelector(`.cal-d[data-d="${d}"]`);
  try {
    clickTab(w, 'list');
    assert.ok(doc.querySelector('#view .pie'), '預設是列表：有圓餅圖');
    doc.querySelector('.vseg [data-v="cal"]').click();
    assert.equal(w.localStorage.getItem('fenguan-listview'), 'cal', '記住日曆');
    assert.ok(doc.querySelector('#view .cal'), '顯示日曆');
    assert.equal(doc.querySelector('#view .pie'), null, '日曆取代圓餅圖');
    assert.equal(doc.querySelectorAll('#view .cal-d').length, 30, '11 月有 30 天');
    assert.equal(doc.querySelectorAll('#view .cal-pad').length, 0, '2026-11-01 是星期日，從第一格開始');

    // 每格：金額簡寫、無障礙標籤；今天預設選取；未來留白
    assert.equal(cell('2026-11-03').getAttribute('aria-label'), '11 月 3 日，支出 $1,200');
    assert.equal(cell('2026-11-03').querySelector('.cal-v').textContent, '1.2k');
    assert.ok(cell('2026-11-03').getAttribute('style').includes('rgba('), '有支出的日子有底色');
    assert.ok(cell('2026-11-04').classList.contains('none'), '沒有支出的日子');
    assert.ok(cell('2026-11-15').classList.contains('today') && cell('2026-11-15').classList.contains('sel'), '當月預設選取今天');
    assert.ok(cell('2026-11-20').classList.contains('fut') && !cell('2026-11-20').querySelector('.cal-v'), '未來的日子留白');
    assert.ok(doc.getElementById('calDay').textContent.includes('支出 $350'));

    // 點日期：顯示當天的紀錄（可以點開編輯、左滑刪除）
    cell('2026-11-03').click();
    assert.ok(cell('2026-11-03').classList.contains('sel') && !cell('2026-11-15').classList.contains('sel'));
    const day = doc.getElementById('calDay');
    assert.ok(day.textContent.includes('支出 $1,200'));
    assert.equal(day.querySelectorAll('li.swipe .tx[data-action="tx"]').length, 1);

    // 搜尋：暫時切回列表，清除後回到日曆
    const q = doc.getElementById('lq');
    q.value = '午餐'; fire(q, 'input');
    assert.equal(doc.querySelector('#view .cal'), null, '搜尋時是列表');
    assert.equal(doc.querySelector('.vseg [data-v="list"]').getAttribute('aria-pressed'), 'true');
    assert.equal(w.localStorage.getItem('fenguan-listview'), 'cal', '記住的值不變');
    doc.querySelector('[data-action="qclear"]').click();
    assert.ok(doc.querySelector('#view .cal'), '清除搜尋後回到日曆');

    // 其他月份：不預設選取
    const m = doc.getElementById('mpick');
    m.value = '2026-10'; fire(m, 'change');
    assert.equal(doc.querySelector('.cal-d.sel'), null);
    assert.ok(doc.getElementById('calDay').textContent.includes('點選日期查看紀錄'));
    assert.equal(doc.querySelectorAll('#view .cal-pad').length, 4, '2026-10-01 是星期四');

    // 篩選罐子：使用該罐子的顏色（日常 #1F7A80 → rgba(31,122,128,…)）
    doc.querySelector('.chip[data-b="day"]').click();
    assert.ok(cell('2026-10-08').getAttribute('style').includes('rgba(31,122,128,'));

    // 設定頁：日曆顏色
    clickTab(w, 'settings');
    doc.querySelector('[data-action="colorpick"][data-cal="1"]').click();
    assert.equal(doc.querySelectorAll('#sheet .cal-prev .cal-sw').length, 4, '預覽是四格深淺範例');
    doc.querySelector('#sheet [data-action="cset"][data-c="#3D6FB6"]').click();
    assert.equal(w.eval('S.calColor'), '#3D6FB6');

    assert.deepEqual(problems, []);
    assert.deepEqual(errlog(w), []);
  } finally {
    w.close();
  }
});

test('隱藏收入金額（v49）：切換、重新啟動後維持、日曆與搜尋、編輯時顯示真實金額、支出與總覽不受影響', async () => {
  const seed = sampleLedger();
  seed.txns[3].note = '十一月薪水'; // 2026-11-01 的收入 45,000
  const MASK = '＊＊＊＊';
  const incRow = doc => [...doc.querySelectorAll('#view .tx[data-action="tx"]')].find(b => b.textContent.includes('十一月薪水'));
  const eye = doc => doc.querySelector('#view [data-action="hideinc"]');
  let { window: w, problems } = await boot(seed);
  let doc = w.document;
  try {
    clickTab(w, 'home');
    const homeBefore = view(w).innerHTML;
    clickTab(w, 'list');
    // 預設顯示
    assert.equal(w.localStorage.getItem('fenguan-hideinc'), null);
    assert.equal(eye(doc).getAttribute('aria-label'), '隱藏收入金額');
    assert.ok(incRow(doc).querySelector('.amt').textContent.includes('+$45,000'));
    const totalBefore = doc.querySelector('#view .total').textContent;
    assert.ok(totalBefore.includes('收入 $45,000'));

    // 隱藏：收入列的金額與分配明細、合計列的收入都變成＊＊＊＊；名稱、罐子照常顯示
    eye(doc).click();
    assert.equal(w.localStorage.getItem('fenguan-hideinc'), '1');
    assert.equal(eye(doc).getAttribute('aria-label'), '顯示收入金額');
    assert.equal(doc.activeElement, eye(doc), '焦點留在眼睛按鈕');
    const row = incRow(doc);
    assert.equal(row.querySelector('.amt').textContent, MASK);
    assert.ok(!row.textContent.includes('$'), '收入列不露出任何金額（含分配明細）');
    assert.ok(row.querySelector('.t2').textContent.includes('日常 ' + MASK), '罐子名稱照常顯示');
    assert.equal(row.querySelector('.mask').getAttribute('aria-label'), '金額已隱藏');
    const total = doc.querySelector('#view .total').textContent;
    assert.ok(total.includes('收入 ' + MASK) && !total.includes('45,000'));
    // 支出、轉移不受影響
    assert.equal(total, totalBefore.replace('收入 $45,000', '收入 ' + MASK), '合計列只有收入被隱藏，支出照常顯示');
    assert.ok(view(w).textContent.includes('−$1,200'), '支出金額照常顯示');
    assert.ok(view(w).textContent.includes('$5,000'), '轉移金額照常顯示');

    // 篩選個人罐子：合計列的收入（分到這個罐子的部分）也隱藏
    doc.querySelector('.chip[data-b="day"]').click();
    assert.ok(doc.querySelector('#view .total').textContent.includes('收入 ' + MASK));
    doc.querySelector('.chip[data-b="all"]').click();

    // 搜尋結果也隱藏
    const q = doc.getElementById('lq');
    q.value = '薪水'; q.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.equal(incRow(doc).querySelector('.amt').textContent, MASK);
    assert.ok(eye(doc), '搜尋時也有眼睛按鈕');
    doc.querySelector('[data-action="qclear"]').click();

    // 點開隱藏中的收入：編輯表單顯示真實金額
    incRow(doc).click();
    assert.match(doc.getElementById('amtBox').textContent, /45,?000/);
    w.eval('closeSheet()');

    // 日曆下方的當日紀錄也隱藏
    doc.querySelector('.vseg [data-v="cal"]').click();
    doc.querySelector('.cal-d[data-d="2026-11-01"]').click();
    assert.equal(incRow(doc).querySelector('.amt').textContent, MASK);
    assert.ok(eye(doc), '日曆檢視也有眼睛按鈕');
    doc.querySelector('.vseg [data-v="list"]').click();

    // 總覽不受影響
    clickTab(w, 'home');
    assert.equal(view(w).innerHTML, homeBefore);
    assert.deepEqual(problems, []);
    assert.deepEqual(errlog(w), []);
  } finally {
    w.close();
  }

  // 重新啟動：維持隱藏；再點一次恢復顯示
  ({ window: w, problems } = await boot(seed, { 'fenguan-hideinc': '1' }));
  doc = w.document;
  try {
    clickTab(w, 'list');
    assert.equal(incRow(doc).querySelector('.amt').textContent, MASK, '重新啟動後維持隱藏');
    eye(doc).click();
    assert.equal(w.localStorage.getItem('fenguan-hideinc'), '0');
    assert.ok(incRow(doc).querySelector('.amt').textContent.includes('+$45,000'));
    assert.equal(doc.querySelector('#view .mask'), null);
    assert.deepEqual(problems, []);
    assert.deepEqual(errlog(w), []);
  } finally {
    w.close();
  }
});

// v50 支出分類的子分類：記帳時展開子分類、「全部」面板、紀錄列表、圓餅圖展開與返回、搜尋子分類名稱、設定頁新增與刪除、月結算
test('支出分類的子分類（v50）：記帳、圓餅圖展開、搜尋、設定頁、月結算', async () => {
  const seed = sampleLedger();
  seed.categories = [
    { id: 'food', emoji: '🍱', name: '餐飲', bucketId: 'day' },
    { id: 'lunch', emoji: '', name: '午餐', bucketId: 'day', parentId: 'food' },
    { id: 'dinner', emoji: '🍜', name: '晚餐', bucketId: 'day', parentId: 'food' },
    { id: 'bus', emoji: '🚌', name: '交通', bucketId: 'day' },
  ];
  const ex = (id, date, amount, catId) => ({ id, ts: 0, type: 'expense', catId, bucketId: 'day', amount, date, note: '' });
  seed.txns.push(ex('e1', '2026-10-10', 120, 'lunch'), ex('e2', '2026-10-11', 50, 'food'),
    ex('e3', '2026-11-06', 100, 'lunch'), ex('e4', '2026-11-07', 200, 'dinner'), ex('e5', '2026-11-08', 30, 'food'), ex('e6', '2026-11-09', 40, 'bus'));
  const { window: w, problems } = await boot(seed);
  const doc = w.document, $ = s => doc.querySelector(s);
  const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
  try {
    // 記帳：常用列顯示「餐飲・午餐」；點餐飲展開子分類，點午餐記在午餐；再點一次午餐回到餐飲
    w.eval("openAdd('expense')");
    assert.ok([...doc.querySelectorAll('.catchip[data-action="cat"]')].some(b => b.textContent.includes('餐飲・午餐')));
    assert.equal($('#subrow').hidden, true, '還沒選分類時不展開');
    $('.catchip[data-action="cat"][data-id="food"]').click();
    assert.equal($('#subrow').hidden, false);
    assert.deepEqual([...doc.querySelectorAll('#subrow [data-action="subcat"]')].map(b => b.dataset.id), ['lunch', 'dinner']);
    $('#subrow [data-id="dinner"]').click();
    assert.equal(w.eval('draft.catId'), 'dinner');
    assert.equal($('#subrow [data-id="dinner"]').getAttribute('aria-pressed'), 'true');
    $('#subrow [data-id="dinner"]').click();
    assert.equal(w.eval('draft.catId'), 'food', '再點一次回到主分類');
    $('#subrow [data-id="lunch"]').click();
    assert.match($('#hint').textContent, /從「日常」扣除/, '子分類沿用主分類的罐子');
    w.eval("draft.expr='90';syncAmount()");
    await new Promise(r => setTimeout(r, 0));
    doc.getElementById('kpGo').click();
    const saved = JSON.parse(w.eval('JSON.stringify(S.txns[S.txns.length-1])'));
    assert.equal(saved.catId, 'lunch');
    assert.equal(saved.bucketId, 'day');

    // 「全部」面板：餐飲和它的子分類一組
    w.eval("openAdd('expense')");
    $('[data-action="catall"]').click();
    const fam = $('#sheetBody .catfam');
    assert.ok(fam);
    assert.deepEqual([...fam.querySelectorAll('[data-action="catpick"]')].map(b => b.dataset.id), ['food', 'lunch', 'dinner']);
    w.eval('closeSheet()');

    // 紀錄列表：標題是子分類，副標題標示主分類；emoji 沿用主分類
    clickTab(w, 'list');
    $('.chip[data-b="day"]').click();
    const row = [...doc.querySelectorAll('#view .tx[data-action="tx"]')].find(b => b.dataset.id === 'e3');
    assert.equal(row.querySelector('.t1').textContent, '午餐');
    assert.match(row.querySelector('.t2').textContent, /日常・餐飲/);
    assert.equal(row.querySelector('.ic').textContent, '🍱');

    // 圓餅圖：依主分類（餐飲 = 100 + 90 + 200 + 30 = 420）；點餐飲展開子分類（含未細分），可以返回
    const legend = () => [...doc.querySelectorAll('#view .legend .lg')].map(b => b.querySelector('.nm').textContent.trim() + ' ' + b.querySelector('.vl').firstChild.textContent);
    assert.ok(legend().includes('🍱 餐飲› $420'), legend().join('|'));
    $('#view .lg[data-key="food"]').click();
    assert.equal(w.eval('listCatRoot'), 'food');
    assert.deepEqual(legend().sort(), ['🍜 晚餐 $200', '🍱 午餐 $190', '未細分 $30'].sort());
    assert.equal(doc.querySelectorAll('#view .txs .tx').length, 4, '列表只顯示餐飲的紀錄');
    $('#view .lg[data-key="food"]').click(); // 未細分
    assert.equal(doc.querySelectorAll('#view .txs .tx').length, 1);
    assert.match($('#view .catfilter').textContent, /餐飲・未細分/);
    $('#view .pieback').click();
    assert.equal(w.eval('listCatRoot'), null);
    assert.equal(w.eval('listCat'), null);

    // 搜尋：子分類的名稱也找得到（沒有備註的紀錄）
    const q = doc.getElementById('lq');
    q.value = '晚餐'; fire(q, 'input');
    assert.deepEqual([...doc.querySelectorAll('#view .tx[data-action="tx"]')].map(b => b.dataset.id), ['e4']);
    $('[data-action="qclear"]').click();

    // 設定頁：交通新增子分類；刪除餐飲時詢問，選「改為獨立的主分類」
    clickTab(w, 'settings');
    assert.equal($('#view .crow.sc [data-edit="cbucket"]'), null, '子分類沒有扣款罐子選單');
    assert.match($('#view .crow.sc .sc-note').textContent, /沿用主分類的罐子/);
    $('#view [data-action="addsc"][data-id="bus"]').click();
    assert.equal(w.eval("catSubs('bus').length"), 1);
    assert.equal($('[data-k="p:bus"]').getAttribute('aria-expanded'), 'true', '新增後展開');
    $('#view [data-action="delc"][data-id="food"]').click();
    assert.ok($('#sheetBody [data-action="delcx"][data-m="all"]'));
    $('#sheetBody [data-action="delcx"][data-m="promote"]').click();
    assert.equal(w.eval("catById('food')"), undefined);
    assert.equal(w.eval("catById('lunch').parentId"), undefined);
    assert.equal(w.eval("catById('lunch').emoji"), '🍱');

    // 月結算：依主分類排行，展開後先列子分類的金額
    w.eval("catById('lunch').parentId='food';S.categories.unshift({id:'food',emoji:'🍱',name:'餐飲',bucketId:'day'})");
    w.eval("openSummary('2026-10')");
    $('#summary [data-action="catx"][data-k="food"]').click();
    const subs = [...doc.querySelectorAll('#summary .csubs .csr')].map(r => r.textContent.replace(/\s+/g, ''));
    assert.equal(subs.length, 2);
    assert.match(subs[0], /^午餐\$120/);
    assert.match(subs[1], /^未細分\$50/);
    w.eval('closeSummary()');

    assert.deepEqual(problems, [], '不應有錯誤');
    assert.deepEqual(errlog(w), [], 'App 的錯誤紀錄應為空');
  } finally {
    w.close();
  }
});

// v51 月份切換（#55）：總覽與明細共用同一個月份選擇器、左右滑動切換月份、排除區域、回到本月、月份範圍
// 觸控事件用一般 Event 加上 touches／changedTouches（App 只讀 clientX／clientY）
function swipe(w, el, x0, y0, x1, y1) {
  assert.ok(el, '滑動的起點元素應存在');
  const send = (type, touches, changed) => {
    const e = new w.Event(type, { bubbles: true });
    Object.defineProperty(e, 'touches', { value: touches });
    Object.defineProperty(e, 'changedTouches', { value: changed });
    el.dispatchEvent(e);
  };
  const a = [{ clientX: x0, clientY: y0 }], b = [{ clientX: x1, clientY: y1 }];
  send('touchstart', a, a); send('touchmove', b, b); send('touchend', [], b);
}

test('月份切換（v51）：共用的月份選擇器、滑動切換、排除區域、回到本月、月份範圍', async () => {
  const { window: w, problems } = await boot(sampleLedger());
  try {
    const doc = w.document, $ = s => doc.querySelector(s);
    const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
    const label = () => $('#view .mnav .mtxt').textContent.trim();
    const month = () => w.eval('listMonth');
    const body = () => $('#view .mbody .total');

    // 總覽：這個月不顯示「回到本月」；這個月就是最遠的月份，下個月的箭頭停用
    assert.equal(label(), '2026 年 11 月');
    assert.equal($('#view .mnow'), null);
    assert.equal($('#view [data-action="mshift"][data-d="1"]').disabled, true);

    // 已經在最遠的月份：往左滑不切換
    swipe(w, body(), 300, 400, 150, 410);
    assert.equal(month(), '2026-11');

    // 往右滑：上一個月，顯示「回到本月」
    swipe(w, body(), 100, 400, 250, 420);
    assert.equal(month(), '2026-10');
    assert.equal(label(), '2026 年 10 月');
    assert.ok($('#view .mnow'));

    // 不切換：水平距離不足、偏向垂直、從左側邊緣開始、從罐子列或紀錄列開始
    swipe(w, body(), 100, 400, 150, 400);
    swipe(w, body(), 100, 400, 200, 480);
    swipe(w, body(), 10, 400, 200, 400);
    swipe(w, $('#view .shelf .jarcol'), 300, 200, 100, 200);
    swipe(w, $('#view li.swipe .tx'), 300, 500, 100, 500);
    assert.equal(month(), '2026-10');

    // 往左滑：下一個月；「回到本月」消失
    swipe(w, body(), 300, 400, 150, 400);
    assert.equal(month(), '2026-11');
    assert.equal($('#view .mnow'), null);

    // 箭頭
    $('#view [data-action="mshift"][data-d="-1"]').click();
    assert.equal(month(), '2026-10');

    // 明細：維持同一個月份，使用同一個月份選擇器（原本的另一套已移除）
    clickTab(w, 'list');
    assert.equal(month(), '2026-10');
    assert.equal(label(), '2026 年 10 月');
    assert.equal(doc.querySelectorAll('#view .mnav').length, 1);
    assert.equal($('#lm'), null);
    assert.ok($('#view .mnow'));

    // 明細的排除區域：紀錄列、圓餅圖
    swipe(w, $('#listResults li.swipe .tx'), 300, 500, 100, 500);
    swipe(w, $('#pieSvg'), 300, 300, 100, 300);
    assert.equal(month(), '2026-10');

    // 開著底部表單時不切換
    $('.fab[data-action="open-add"]').click();
    assert.ok(doc.documentElement.classList.contains('lock'));
    swipe(w, $('#listResults'), 300, 300, 100, 300);
    assert.equal(month(), '2026-10');
    w.eval('closeSheet()');

    // 明細的其他地方可以滑
    swipe(w, $('#listResults'), 300, 300, 100, 300);
    assert.equal(month(), '2026-11');

    // 日曆檢視上可以滑
    $('.vseg [data-v="cal"]').click();
    swipe(w, $('#view .cal-d'), 100, 300, 300, 300);
    assert.equal(month(), '2026-10');
    assert.ok($('#view .cal'));

    // 回到本月
    $('#view .mnow').click();
    assert.equal(month(), '2026-11');
    assert.equal($('#view .mnow'), null);

    // 原生月份選擇器：最遠到可切換的最遠月份，選到更遠的月份時改成最遠的月份
    assert.equal($('#mpick').getAttribute('max'), '2026-11');
    let p = $('#mpick'); p.value = '2026-09'; fire(p, 'change');
    assert.equal(month(), '2026-09');
    p = $('#mpick'); p.value = '2027-05'; fire(p, 'change');
    assert.equal(month(), '2026-11');

    // 搜尋所有月份時：結果和月份無關，不切換
    $('.vseg [data-v="list"]').click();
    const q = $('#lq'); q.value = '午餐'; fire(q, 'input');
    $('[data-action="qall"]').click();
    swipe(w, $('#listResults'), 100, 300, 300, 300);
    assert.equal(month(), '2026-11');
    $('[data-action="qall"]').click();
    $('[data-action="qclear"]').click();
    swipe(w, $('#listResults'), 100, 300, 300, 300);
    assert.equal(month(), '2026-10', '關掉搜尋後可以滑');

    // 設定頁不切換
    clickTab(w, 'settings');
    swipe(w, $('#view .sec'), 100, 300, 300, 300);
    assert.equal(month(), '2026-10');

    assert.deepEqual(problems, [], '不應有錯誤');
    assert.deepEqual(errlog(w), [], 'App 的錯誤紀錄應為空');
  } finally {
    w.close();
  }
});
