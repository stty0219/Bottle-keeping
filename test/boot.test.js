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
    const m = doc.getElementById('lm');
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
