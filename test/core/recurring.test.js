// 固定收支（v47，#43）：產生邏輯 recurringDue()（純函式）與本機模式的 recurringCheck()、刪除後略過
// 測試中的「今天」是 2026-11-15（load-core.js）。
'use strict';
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('../helpers/load-core');
const { assertInvariant } = require('../helpers/invariant');
const { spend, save, inc, ledger } = require('../helpers/ledger');

const c = loadCore();
c.run('render=function(){};var updateBell=function(){}'); // 計算測試不載入畫面與通知：換成空函式

const TODAY = c.TODAY;
// 一筆設定（預設：支出、日常、$1,000、每月 5 號、自動記帳）
const rule = (o = {}) => ({ id: 'r1', type: 'expense', amount: 1000, note: '', catId: 'c_rent', bucketId: 'day', day: 5,
  startMonth: '2026-08', endMonth: null, how: 'auto', paused: false, pauses: [], ...o });
const due = (rules, ids = [], skips = [], today = TODAY) => c.call('recurringDue', rules, ids, skips, today);
const months = l => l.map(x => x.recurringMonth || x.month);
const dates = l => l.map(x => x.date);

describe('recurringDue()：要產生的紀錄與待確認項目', () => {
  test('每月 31 號：2 月、4 月在月底產生', () => {
    const r = due([rule({ day: 31, startMonth: '2026-01' })]);
    assert.deepEqual(dates(r.create), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31',
      '2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31']); // 11/30 還沒到
    // 閏年的 2 月
    assert.deepEqual(dates(due([rule({ day: 31, startMonth: '2028-02' })], [], [], '2028-03-01').create), ['2028-02-29']);
  });

  test('產生的紀錄就是一般紀錄，加上 recurringId、recurringMonth，id 為固定格式', () => {
    const [t] = due([rule({ startMonth: '2026-11', note: '房租' })]).create;
    assert.equal(t.id, 'rec_r1_2026-11');
    assert.equal(t.recurringId, 'r1');
    assert.equal(t.recurringMonth, '2026-11');
    assert.equal(t.recAuto, true);
    assert.deepEqual([t.type, t.amount, t.date, t.note, t.catId, t.bucketId], ['expense', 1000, '2026-11-05', '房租', 'c_rent', 'day']);
    const [i] = due([rule({ type: 'income', mode: 'one', target: 'sav', startMonth: '2026-11' })]).create;
    assert.deepEqual([i.type, i.mode, i.target, i.catId], ['income', 'one', 'sav', undefined]);
    const [x] = due([rule({ type: 'transfer', from: 'day', to: 'sav', startMonth: '2026-11' })]).create;
    assert.deepEqual([x.type, x.from, x.to], ['transfer', 'day', 'sav']);
  });

  test('三個月沒打開 App：補上三個月', () => {
    const r = due([rule()], ['rec_r1_2026-08']); // 8 月已經記過，之後沒打開
    assert.deepEqual(months(r.create), ['2026-09', '2026-10', '2026-11']);
  });

  test('有結束月份時，之後不再產生', () => {
    assert.deepEqual(months(due([rule({ endMonth: '2026-09' })]).create), ['2026-08', '2026-09']);
    assert.deepEqual(due([rule({ endMonth: '2026-07' })]).create, []); // 結束月份早於開始月份
  });

  test('暫停期間不補，恢復後從恢復後的到期日開始', () => {
    // 9/1 暫停、10/10 恢復：9/5、10/5 都在暫停期間；10 月的到期日在恢復之前，所以從 11/5 開始
    assert.deepEqual(months(due([rule({ pauses: [{ from: '2026-09-01', to: '2026-10-10' }] })]).create), ['2026-08', '2026-11']);
    // 10/3 恢復：10/5 在恢復之後，照常產生
    assert.deepEqual(months(due([rule({ pauses: [{ from: '2026-09-01', to: '2026-10-03' }] })]).create), ['2026-08', '2026-10', '2026-11']);
    // 還在暫停中（to 為 null）：暫停之後的都不產生
    assert.deepEqual(months(due([rule({ paused: true, pauses: [{ from: '2026-10-01', to: null }] })]).create), ['2026-08', '2026-09']);
    // 暫停當天到期：不產生；恢復當天到期：產生
    assert.deepEqual(months(due([rule({ startMonth: '2026-10', pauses: [{ from: '2026-10-05', to: '2026-11-05' }] })]).create), ['2026-11']);
  });

  test('暫停、恢復多次之後補記錯過的月份：只略過暫停期間的月份', () => {
    const pauses = [
      { from: '2026-01-15', to: '2026-03-01' }, // 2/10
      { from: '2026-05-01', to: '2026-06-20' }, // 5/10、6/10
      { from: '2026-09-01', to: '2026-09-30' }, // 9/10
    ];
    const r = due([rule({ day: 10, startMonth: '2026-01', pauses })]);
    assert.deepEqual(months(r.create), ['2026-01', '2026-03', '2026-04', '2026-07', '2026-08', '2026-10', '2026-11']);
    // 同樣的設定改成提醒確認：待確認項目也只略過暫停期間
    assert.deepEqual(months(due([rule({ day: 10, startMonth: '2026-01', pauses, how: 'confirm' })]).pending),
      ['2026-01', '2026-03', '2026-04', '2026-07', '2026-08', '2026-10', '2026-11']);
  });

  test('已存在同 id 的紀錄時不重複產生', () => {
    const r = due([rule()], ['rec_r1_2026-08', 'rec_r1_2026-10', 'other']);
    assert.deepEqual(months(r.create), ['2026-09', '2026-11']);
  });

  test('被刪除或略過的月份不再產生', () => {
    const r = due([rule()], [], ['r1_2026-09', 'r2_2026-10']); // r2 是別的設定
    assert.deepEqual(months(r.create), ['2026-08', '2026-10', '2026-11']);
  });

  test('confirm 類型只出現在待確認項目，不產生紀錄', () => {
    const r = due([rule({ how: 'confirm', startMonth: '2026-10' }), rule({ id: 'r2', startMonth: '2026-11' })]);
    assert.deepEqual(r.create.map(t => t.id), ['rec_r2_2026-11']);
    assert.deepEqual(r.pending.map(p => [p.id, p.rid, p.month, p.date]),
      [['rec_r1_2026-10', 'r1', '2026-10', '2026-10-05'], ['rec_r1_2026-11', 'r1', '2026-11', '2026-11-05']]);
    // 確認後（有了同 id 的紀錄）或略過後，不再是待確認
    assert.deepEqual(due([rule({ how: 'confirm', startMonth: '2026-10' })], ['rec_r1_2026-10'], ['r1_2026-11']).pending, []);
  });

  test('今天之前（含今天）到期的會產生，今天之後的不會', () => {
    assert.deepEqual(dates(due([rule({ day: 15, startMonth: '2026-11' })]).create), ['2026-11-15']);
    assert.deepEqual(due([rule({ day: 16, startMonth: '2026-11' })]).create, []);
    assert.deepEqual(due([rule({ startMonth: '2026-12' })]).create, []); // 開始月份在未來
  });
});

describe('recurringCheck()：本機模式（未登入）', () => {
  const base = () => ledger({
    buckets: [spend('day', '日常', 20000, { coverBy: 'sav' }), save('sav', '儲蓄', 0)], excessTo: 'sav', sweepTo: 'sav',
    categories: [{ id: 'c_rent', emoji: '🏠', name: '居住', bucketId: 'day' }],
    txns: [inc('2026-08-01', 20000), inc('2026-09-01', 20000), inc('2026-10-01', 20000), inc('2026-11-01', 20000)],
  });
  beforeEach(() => { c.storage.clear(); });

  test('auto：直接產生，補上錯過的月份，再檢查一次不會重複', async () => {
    c.setState({ ...base(), recurring: [rule()], recurringSkips: [] });
    assert.equal(await c.run('recurringCheck()'), 4);
    const ids = c.state().txns.filter(t => t.recurringId).map(t => t.id).sort();
    assert.deepEqual(ids, ['rec_r1_2026-08', 'rec_r1_2026-09', 'rec_r1_2026-10', 'rec_r1_2026-11']);
    assert.equal(c.stats('2026-11').day.monthOut, 1000);
    assertInvariant(c, '2026-11', '固定支出');
    assert.equal(await c.run('recurringCheck()'), 0);
    assert.equal(c.state().txns.filter(t => t.recurringId).length, 4);
  });

  test('支出依分類目前所屬的罐子扣款；分類被刪除時不產生', async () => {
    const l = base();
    l.categories[0].bucketId = 'sav';
    c.setState({ ...l, recurring: [rule({ startMonth: '2026-11' })], recurringSkips: [] });
    await c.run('recurringCheck()');
    assert.equal(c.state().txns.find(t => t.recurringId).bucketId, 'sav');
    c.setState({ ...base(), categories: [], recurring: [rule({ startMonth: '2026-11' })], recurringSkips: [] });
    assert.equal(await c.run('recurringCheck()'), 0);
  });

  test('confirm：不寫入紀錄，也不影響任何計算', async () => {
    c.setState({ ...base(), recurring: [], recurringSkips: [] });
    const before = c.stats('2026-11');
    const sumBefore = c.call('ownSpend', '2026-11');
    c.setState({ ...base(), recurring: [rule({ how: 'confirm' })], recurringSkips: [] });
    assert.equal(await c.run('recurringCheck()'), 0);
    assert.equal(c.state().txns.some(t => t.recurringId), false);
    assert.equal(c.plain(c.run('recPending()')).length, 4);
    assert.deepEqual(c.stats('2026-11'), before);
    assert.equal(c.call('ownSpend', '2026-11'), sumBefore);
    assertInvariant(c, '2026-11', '待確認');
  });

  test('刪除產生的紀錄時加入 recurringSkips，之後不再產生；復原時移除', async () => {
    c.setState({ ...base(), recurring: [rule({ startMonth: '2026-11' })], recurringSkips: [] });
    await c.run('recurringCheck()');
    const t = c.state().txns.find(x => x.id === 'rec_r1_2026-11');
    c.call('removeTxn', 'rec_r1_2026-11');
    assert.deepEqual(c.state().recurringSkips, ['r1_2026-11']);
    assert.equal(await c.run('recurringCheck()'), 0);
    assert.equal(c.state().txns.some(x => x.id === 'rec_r1_2026-11'), false);
    c.call('putTxn', t); // 復原
    assert.deepEqual(c.state().recurringSkips, []);
    assert.equal(c.state().txns.filter(x => x.id === 'rec_r1_2026-11').length, 1);
  });

  test('略過這個月：待確認項目消失，也不會產生', async () => {
    c.setState({ ...base(), recurring: [rule({ how: 'confirm', startMonth: '2026-11' })], recurringSkips: [] });
    c.call('recSkip', 'r1', '2026-11');
    assert.deepEqual(c.plain(c.run('recPending()')), []);
    assert.deepEqual(c.state().recurringSkips, ['r1_2026-11']);
  });
});
