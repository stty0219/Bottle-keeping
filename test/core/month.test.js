// 月份切換（v51，#55）：滑動是否切換月份的判斷、月份範圍（不超過可切換的最遠月份 horizon()）
'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('../helpers/load-core');
const { spend, save, inc, exp, ledger } = require('../helpers/ledger');

const c = loadCore();
const dir = g => c.call('monthSwipeDir', g);

describe('滑動判斷 monthSwipeDir()', () => {
  test('符合條件時依方向切換：往左滑到下一個月，往右滑回上一個月', () => {
    assert.equal(dir({ x0: 300, dx: -100, dy: 10 }), 1);
    assert.equal(dir({ x0: 100, dx: 100, dy: 10 }), -1);
    assert.equal(dir({ x0: 100, dx: 80, dy: 0 }), -1);
  });
  test('水平距離不足：60px 以下不切換', () => {
    assert.equal(dir({ x0: 200, dx: 60, dy: 0 }), 0);
    assert.equal(dir({ x0: 200, dx: -60, dy: 0 }), 0);
    assert.equal(dir({ x0: 200, dx: 30, dy: 2 }), 0);
    assert.equal(dir({ x0: 200, dx: 61, dy: 0 }), -1, '超過 60px 才算');
  });
  test('偏向垂直：水平移動不到垂直的 1.5 倍時不切換（讓頁面上下捲動）', () => {
    assert.equal(dir({ x0: 200, dx: -100, dy: 80 }), 0);
    assert.equal(dir({ x0: 200, dx: 100, dy: -67 }), 0);
    assert.equal(dir({ x0: 200, dx: -20, dy: 300 }), 0);
    assert.equal(dir({ x0: 200, dx: -90, dy: 60 }), 1, '剛好 1.5 倍算是左右滑動');
  });
  test('從螢幕最左側 20px 內開始：保留 iPhone 的返回手勢，不切換', () => {
    assert.equal(dir({ x0: 0, dx: 200, dy: 0 }), 0);
    assert.equal(dir({ x0: 19, dx: 200, dy: 0 }), 0);
    assert.equal(dir({ x0: 10, dx: -200, dy: 0 }), 0);
    assert.equal(dir({ x0: 20, dx: 200, dy: 0 }), -1);
  });
  test('從排除區域開始（罐子列、紀錄列、圓餅圖、覆蓋畫面）：不切換', () => {
    assert.equal(dir({ x0: 200, dx: -150, dy: 0, blocked: true }), 0);
    assert.equal(dir({ x0: 200, dx: 150, dy: 0, blocked: true }), 0);
  });
});

describe('月份範圍：往後最多到可切換的最遠月份', () => {
  // 今天是 2026-11-15；最晚的紀錄在 2027-01，所以最遠可以看到 2027-01
  const base = txns => ledger({ buckets: [spend('day', '日常', 20000), save('sav', '儲蓄', 10000)], excessTo: 'sav', sweepTo: 'sav', txns });

  test('沒有未來的紀錄時，最遠是這個月：已在這個月就不能再往後', () => {
    c.setState(base([inc('2026-11-01', 30000)]));
    assert.equal(c.call('horizon'), '2026-11');
    assert.equal(c.call('monthStep', '2026-11', 1), null);
    assert.equal(c.call('monthStep', '2026-10', 1), '2026-11');
    assert.equal(c.call('monthStep', '2026-11', -1), '2026-10');
  });
  test('有未來的紀錄時，可以往後到那個月份為止；跨年', () => {
    c.setState(base([inc('2026-11-01', 30000), exp('2027-01-05', 500, 'day')]));
    assert.equal(c.call('horizon'), '2027-01');
    assert.equal(c.call('monthStep', '2026-12', 1), '2027-01');
    assert.equal(c.call('monthStep', '2027-01', 1), null);
    assert.equal(c.call('monthStep', '2027-01', -1), '2026-12');
    assert.equal(c.call('monthStep', '2026-01', -1), '2025-12', '往前沒有限制');
  });
  test('原生月份選擇器選到太遠的月份時，改成最遠的月份', () => {
    c.setState(base([inc('2026-11-01', 30000)]));
    assert.equal(c.call('monthClamp', '2027-05'), '2026-11');
    assert.equal(c.call('monthClamp', '2026-03'), '2026-03');
  });
});
