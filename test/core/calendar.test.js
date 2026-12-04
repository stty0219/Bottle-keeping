// 明細的日曆（v48，#46）：每日支出只計算一般支出、篩選全部／個人罐子／共用罐的差異、外幣用台幣、四個等級的劃分
'use strict';
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('../helpers/load-core');
const { spend, save, inc, incTo, exp, xfer, ledger, plan, jt, jar } = require('../helpers/ledger');

const c = loadCore();
const M = '2026-11';

// 日常（花費型）、旅遊（花費型）、儲蓄（儲蓄型）；共用罐 J 屬於日常，每月撥款 $1,000
function base(txns, o = {}) {
  return ledger({
    buckets: [spend('day', '日常', 20000, { coverBy: 'sav' }), spend('trip', '旅遊', 3000, { color: '#3D6FB6' }), save('sav', '儲蓄', 10000)],
    excessTo: 'sav', sweepTo: 'sav',
    jarPlan: { J: plan('2026-10', [{ m: '2026-10', amt: 1000, src: 'day', coverBy: 'day' }]) },
    txns, ...o,
  });
}
// 共用罐 J：兩位成員（me、p），罐內有兩人記的支出，以及撥款、墊付紀錄
function cloud() {
  return {
    user: { uid: 'me' },
    jars: { J: jar(['me', 'p'], { color: '#D35D7A' }) },
    jarTxns: { J: [
      jt('J', 'expense', 800, '2026-11-03', 'me'),
      jt('J', 'expense', 1200, '2026-11-03', 'p'),
      jt('J', 'expense', 500, '2026-11-09', 'p'),
      jt('J', 'contrib', 1000, '2026-11-01', 'me', { id: 'contrib_me_2026-11', src: '日常', srcId: 'day' }),
      jt('J', 'cover', 300, '2026-11-01', 'me', { id: 'cover_me_2026-11', src: '日常', srcId: 'day' }),
      jt('J', 'expense', 999, '2026-10-30', 'p'),                // 別的月份
    ] },
  };
}
const days = filter => c.call('calDaySpend', M, filter);

describe('每日支出只計算一般支出', () => {
  beforeEach(() => {
    const rent = { ...exp('2026-11-05', 15000, 'day'), id: 'rec_r1_2026-11', recurringId: 'r1', recurringMonth: M };
    c.setState(base([
      inc('2026-11-01', 30000),                 // 收入
      incTo('2026-11-02', 2000, 'trip'),        // 全部放入一罐的收入
      exp('2026-11-03', 300, 'day'),
      exp('2026-11-03', 150, 'trip'),
      rent,                                     // 固定收支產生的支出
      xfer('2026-11-06', 5000, 'sav', 'trip'),  // 轉移
      exp('2026-11-10', 420, 'day'),
      exp('2026-10-31', 999, 'day'),            // 上個月
    ]), cloud());
  });

  test('撥款、墊付、固定收支、轉移、收入都不計入', () => {
    assert.deepEqual(days('all'), { '2026-11-03': 450, '2026-11-10': 420 });
    // 對照：撥款與墊付確實存在，而且計入個人支出（#19），但不計入日曆
    const st = c.stats(M);
    assert.equal(st.day.monthJar, 1000);
    assert.equal(st.day.jarCover, 300);
    assert.equal(st.day.monthOut, 300 + 15000 + 420);
  });

  test('篩選「全部」：所有個人罐子的一般支出，共用罐內的支出不計入', () => {
    const d = days('all');
    assert.equal(d['2026-11-03'], 450);       // 不含共用罐的 $800、$1,200
    assert.equal(d['2026-11-09'], undefined); // 只有共用罐支出的日子沒有金額
  });

  test('篩選個人罐子：只計算該罐子的一般支出', () => {
    assert.deepEqual(days('day'), { '2026-11-03': 300, '2026-11-10': 420 }); // 不含房租（固定收支）與撥款、墊付
    assert.deepEqual(days('trip'), { '2026-11-03': 150 });                    // 不含轉入與收入
    assert.deepEqual(days('sav'), {});
  });

  test('篩選共用罐：罐內支出的全額（兩位成員記的都算），撥款與墊付不計入', () => {
    assert.deepEqual(days('sj:J'), { '2026-11-03': 2000, '2026-11-09': 500 });
  });

  test('不是成員的共用罐：沒有任何金額', () => {
    assert.deepEqual(days('sj:GONE'), {});
  });
});

test('外幣支出以台幣金額計算', () => {
  const fx = { ...exp('2026-11-07', 250, 'day'), currency: 'JPY', origAmount: 1200, rate: 0.2083, rateDate: '2026-11-07', rateManual: false };
  const cj = cloud();
  cj.jarTxns.J = [jt('J', 'expense', 500, '2026-11-07', 'p', { currency: 'JPY', origAmount: 2400, rate: 0.2083 })];
  c.setState(base([fx, exp('2026-11-07', 100, 'day')]), cj);
  assert.deepEqual(days('all'), { '2026-11-07': 350 });
  assert.deepEqual(days('sj:J'), { '2026-11-07': 500 });
});

describe('四個等級的劃分', () => {
  const lv = m => c.call('calLevels', m);

  test('四天金額不同：依四分位數分成 1～4 級', () => {
    assert.deepEqual(lv({ a: 100, b: 200, c: 300, d: 400 }), { a: 1, b: 2, c: 3, d: 4 });
  });

  test('門檻依這個月的分布，不是固定金額', () => {
    // 同樣是 $300：在小額的月份是最深，在大額的月份是最淺
    assert.equal(lv({ a: 50, b: 80, c: 120, d: 300 }).d, 4);
    assert.equal(lv({ a: 300, b: 3000, c: 5000, d: 8000 }).a, 1);
  });

  test('只有一天有支出：第 4 級', () => {
    assert.deepEqual(lv({ a: 350 }), { a: 4 });
  });

  test('所有天金額相同：都是第 4 級', () => {
    assert.deepEqual(lv({ a: 500, b: 500, c: 500 }), { a: 4, b: 4, c: 4 });
  });

  test('最大值有好幾天：都是第 4 級', () => {
    assert.deepEqual(lv({ a: 100, b: 300, c: 300, d: 300 }), { a: 1, b: 4, c: 4, d: 4 });
  });

  test('兩天：小的第 1 級、大的第 4 級', () => {
    assert.deepEqual(lv({ a: 100, b: 200 }), { a: 1, b: 4 });
  });

  test('沒有支出：沒有任何等級；金額為 0 的日子不分級', () => {
    assert.deepEqual(lv({}), {});
    assert.deepEqual(lv({ a: 0, b: 200 }), { b: 4 });
  });

  test('每天都有一個 1～4 的等級', () => {
    const m = {};
    for (let i = 1; i <= 30; i++) m['d' + i] = (i * 37) % 23 * 100 + 50;
    const r = lv(m);
    assert.equal(Object.keys(r).length, 30);
    for (const v of Object.values(r)) assert.ok(v >= 1 && v <= 4);
    for (const l of [1, 2, 3, 4]) assert.ok(Object.values(r).includes(l), `應該有第 ${l} 級`);
  });
});

test('金額簡寫', () => {
  const s = n => c.call('calShort', n);
  assert.equal(s(350), '350');
  assert.equal(s(999), '999');
  assert.equal(s(1000), '1k');
  assert.equal(s(1240), '1.2k');
  assert.equal(s(9940), '9.9k');
  assert.equal(s(9960), '10k');
  assert.equal(s(12000), '12k');
  assert.equal(s(12600), '13k');
  assert.equal(s(999999), '1M');
  assert.equal(s(1500000), '1.5M');
});

test('日曆顏色：全部用設定的顏色（預設橘色），篩選罐子時用該罐子的顏色', () => {
  c.setState(base([]), cloud());
  assert.equal(c.call('calColorOf', 'all'), '#E07B39');
  c.run("S.calColor='#2E8BC0'");
  assert.equal(c.call('calColorOf', 'all'), '#2E8BC0');
  assert.equal(c.call('calColorOf', 'trip'), '#3D6FB6');
  assert.equal(c.call('calColorOf', 'sj:J'), '#D35D7A');
});
