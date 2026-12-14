// 支出分類的子分類（v50，#54）：主分類的合計、「未細分」、子分類沿用主分類的罐子、刪除主分類的兩種方式、只有一層
'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('../helpers/load-core');
const { spend, keep, save, inc, exp, ledger } = require('../helpers/ledger');

const c = loadCore();

// 日常：餐飲（早餐、午餐、晚餐）、交通（沒有子分類）；旅遊：住宿
const cats = () => [
  { id: 'food', emoji: '🍱', name: '餐飲', bucketId: 'day' },
  { id: 'bf', emoji: '🥐', name: '早餐', bucketId: 'day', parentId: 'food' },
  { id: 'lunch', emoji: '', name: '午餐', bucketId: 'day', parentId: 'food' },
  { id: 'dinner', emoji: '🍜', name: '晚餐', bucketId: 'day', parentId: 'food' },
  { id: 'bus', emoji: '🚌', name: '交通', bucketId: 'day' },
  { id: 'hotel', emoji: '🏨', name: '住宿', bucketId: 'trip' },
];
const ex = (date, amount, catId, bucketId = 'day', note = '') => ({ ...exp(date, amount, bucketId), catId, note });

// 11 月：早餐 60、午餐 120 + 80、晚餐 300、只選餐飲 50、交通 200
const setup = (o = {}) => c.setState(ledger({
  buckets: [spend('day', '日常', 24000, { coverBy: 'sav' }), keep('trip', '旅遊', 1000), save('sav', '儲蓄', 20000)],
  excessTo: 'sav', sweepTo: 'sav', categories: cats(),
  txns: [
    inc('2026-10-01', 45000),
    ex('2026-10-03', 60, 'bf'), ex('2026-10-05', 120, 'lunch'), ex('2026-10-06', 80, 'lunch'),
    ex('2026-10-07', 300, 'dinner'), ex('2026-10-08', 50, 'food', 'day', '市場'), ex('2026-10-09', 200, 'bus'),
  ],
  ...o,
}));
const cat = id => c.state().categories.find(x => x.id === id);

describe('主分類的統計金額', () => {
  test('餐飲 = 早餐 60 + 午餐 200 + 晚餐 300 + 只選餐飲 50 = 610', () => {
    setup();
    const r = c.run(`catRollup(S.txns.filter(t=>t.type==='expense'))`);
    const food = c.plain(r.food);
    assert.equal(food.value, 610);
    assert.equal(food.count, 5);
    assert.deepEqual(food.subs, {
      bf: { value: 60, count: 1 }, lunch: { value: 200, count: 2 }, dinner: { value: 300, count: 1 }, '~': { value: 50, count: 1 },
    });
    const subSum = Object.values(food.subs).reduce((a, s) => a + s.value, 0);
    assert.equal(subSum, food.value);
    // 沒有子分類的主分類：沒有 subs
    assert.deepEqual(c.plain(r.bus), { key: 'bus', value: 200, count: 1, subs: {} });
  });

  test('月結算的分類排行依主分類：餐飲 610 排第一，展開後依金額列出子分類與「未細分」', () => {
    setup();
    const d = c.call('monthData', '2026-10');
    assert.equal(d.spend, 810);
    assert.deepEqual(d.cats.map(x => [x.key, x.value, x.n]), [['food', 610, 5], ['bus', 200, 1]]);
    assert.deepEqual(d.cats[0].subs.map(s => [s.name, s.value, s.n]), [['晚餐', 300, 1], ['午餐', 200, 2], ['早餐', 60, 1], ['未細分', 50, 1]]);
    assert.deepEqual(d.cats[1].subs, []);
    // 每筆紀錄標示子分類，主分類的名稱與 emoji 是餐飲
    const lunch = d.exps.filter(e => e.sub === 'lunch');
    assert.equal(lunch.length, 2);
    assert.ok(lunch.every(e => e.key === 'food' && e.name === '餐飲' && e.emoji === '🍱' && e.subName === '午餐'));
  });

  test('子分類不影響罐子的餘額：日常 24,000 − 810', () => {
    setup();
    assert.equal(c.stats('2026-10').day.bal, 24000 - 810);
  });
});

describe('「未細分」', () => {
  test('只選主分類的紀錄才算「未細分」：只有子分類的紀錄時沒有「未細分」', () => {
    setup({ txns: [inc('2026-10-01', 45000), ex('2026-10-05', 120, 'lunch'), ex('2026-10-07', 300, 'dinner')] });
    const food = c.plain(c.run(`catRollup(S.txns.filter(t=>t.type==='expense'))`).food);
    assert.equal(food.value, 420);
    assert.equal(food.subs['~'], undefined);
    const d = c.call('monthData', '2026-10');
    assert.deepEqual(d.cats[0].subs.map(s => s.name), ['晚餐', '午餐']);
  });

  test('全部記在主分類：未細分 = 主分類的合計', () => {
    setup({ txns: [inc('2026-10-01', 45000), ex('2026-10-05', 150, 'food'), ex('2026-10-06', 250, 'food')] });
    const food = c.plain(c.run(`catRollup(S.txns.filter(t=>t.type==='expense'))`).food);
    assert.equal(food.value, 400);
    assert.deepEqual(food.subs, { '~': { value: 400, count: 2 } });
  });

  test('被刪除的子分類的紀錄：顯示「已刪除分類」，自己一組，不算進原本的主分類', () => {
    setup();
    c.run(`deleteCat('lunch')`);
    const r = c.plain(c.run(`catRollup(S.txns.filter(t=>t.type==='expense'))`));
    assert.equal(r.food.value, 410);
    assert.equal(r.lunch.value, 200);
    const d = c.call('monthData', '2026-10');
    assert.equal(d.cats.find(x => x.key === 'lunch').name, '已刪除分類');
  });
});

describe('子分類沿用主分類的罐子', () => {
  test('emoji 沒有設定時沿用主分類；名稱顯示為「餐飲・午餐」', () => {
    setup();
    assert.equal(c.run(`catEmoji(catById('lunch'))`), '🍱');
    assert.equal(c.run(`catEmoji(catById('dinner'))`), '🍜');
    assert.equal(c.run(`catFullName(catById('lunch'))`), '餐飲・午餐');
    assert.equal(c.run(`catFullName(catById('food'))`), '餐飲');
  });

  test('主分類改到旅遊：子分類跟著改，一起移到旅遊分組的最後', () => {
    setup();
    assert.equal(c.run(`setCatBucket('food','trip')`), true);
    for (const id of ['food', 'bf', 'lunch', 'dinner']) assert.equal(cat(id).bucketId, 'trip');
    assert.deepEqual(c.state().categories.map(x => x.id), ['bus', 'hotel', 'food', 'bf', 'lunch', 'dinner']);
    assert.equal(c.run(`catBucketId(catById('lunch'))`), 'trip');
    // 已經記下的紀錄維持原本的罐子
    assert.ok(c.state().txns.filter(t => t.catId === 'lunch').every(t => t.bucketId === 'day'));
  });

  test('子分類不能自己改罐子', () => {
    setup();
    assert.equal(c.run(`setCatBucket('lunch','trip')`), false);
    assert.equal(cat('lunch').bucketId, 'day');
  });

  test('舊版裝置只改了主分類的罐子：子分類一律看主分類的罐子', () => {
    setup();
    c.run(`catById('food').bucketId='trip'`);
    assert.equal(cat('lunch').bucketId, 'day');
    assert.equal(c.run(`catBucketId(catById('lunch'))`), 'trip');
  });

  test('固定收支用子分類：依主分類目前的罐子扣款', () => {
    setup({ recurring: [{ id: 'r1', type: 'expense', amount: 100, catId: 'lunch', bucketId: 'day', day: 1, startMonth: '2026-11', how: 'auto', note: '' }] });
    c.run(`catById('food').bucketId='trip'`);
    assert.equal(c.run(`recRules()[0].bucketId`), 'trip');
  });
});

describe('刪除有子分類的主分類', () => {
  test('一起刪除子分類', () => {
    setup();
    c.run(`deleteCat('food','all')`);
    assert.deepEqual(c.state().categories.map(x => x.id), ['bus', 'hotel']);
    // 紀錄保留，顯示「已刪除分類」
    assert.equal(c.state().txns.filter(t => t.type === 'expense').length, 6);
  });

  test('將子分類改為獨立的主分類：沿用原本的罐子，沒有 emoji 的沿用原本主分類的 emoji', () => {
    setup();
    c.run(`setCatBucket('food','trip')`);
    c.run(`deleteCat('food','promote')`);
    const cs = c.state().categories;
    assert.deepEqual(cs.map(x => x.id), ['bus', 'hotel', 'bf', 'lunch', 'dinner']);
    for (const id of ['bf', 'lunch', 'dinner']) {
      assert.equal(cat(id).parentId, undefined);
      assert.equal(cat(id).bucketId, 'trip');
    }
    assert.equal(cat('lunch').emoji, '🍱');
    assert.equal(cat('dinner').emoji, '🍜');
    // 改為主分類後，紀錄各自算在自己的分類
    const d = c.call('monthData', '2026-10');
    assert.deepEqual(d.cats.map(x => [x.key, x.value]), [['dinner', 300], ['lunch', 200], ['bus', 200], ['bf', 60], ['food', 50]]);
  });

  test('刪除子分類：只刪它自己', () => {
    setup();
    c.run(`deleteCat('bf')`);
    assert.deepEqual(c.state().categories.map(x => x.id), ['food', 'lunch', 'dinner', 'bus', 'hotel']);
  });
});

describe('只有一層：子分類底下不能再建立子分類', () => {
  test('在主分類底下新增：放在最後一個子分類之後，罐子和主分類相同', () => {
    setup();
    const n = c.plain(c.run(`addSubCat('food')`));
    assert.equal(n.parentId, 'food');
    assert.equal(n.bucketId, 'day');
    assert.equal(n.emoji, '');
    assert.deepEqual(c.state().categories.map(x => x.id).slice(0, 5), ['food', 'bf', 'lunch', 'dinner', n.id]);
    // 沒有子分類的主分類：放在主分類之後
    const m = c.plain(c.run(`addSubCat('bus')`));
    const ids = c.state().categories.map(x => x.id);
    assert.equal(ids[ids.indexOf('bus') + 1], m.id);
  });

  test('在子分類底下新增：不建立', () => {
    setup();
    assert.equal(c.run(`addSubCat('lunch')`), null);
    assert.equal(c.state().categories.length, 6);
  });

  test('parentId 找不到主分類（或指向子分類）時，當作主分類', () => {
    setup({ categories: [...cats(), { id: 'x', emoji: '❓', name: '孤兒', bucketId: 'day', parentId: 'gone' }, { id: 'y', emoji: '', name: '孫', bucketId: 'day', parentId: 'lunch' }] });
    assert.equal(c.run(`isSubCat(catById('x'))`), false);
    assert.equal(c.run(`isSubCat(catById('y'))`), false);
    assert.equal(c.run(`catRootId('y')`), 'y');
    assert.deepEqual(c.plain(c.run(`catRoots('day').map(c=>c.id)`)), ['food', 'bus', 'x', 'y']);
  });
});
