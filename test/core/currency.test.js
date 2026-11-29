// 外幣支出（v46，#48）：換算與四捨五入、保存的匯率、計算一律使用台幣 amount、手動修改台幣金額、沒有網路時使用快取匯率
// 匯率服務一律用替身（setFetch），測試中不會呼叫真的服務。
'use strict';
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('../helpers/load-core');
const { assertInvariant } = require('../helpers/invariant');
const { spend, save, inc, exp, ledger, jt, jar } = require('../helpers/ledger');

const c = loadCore();
const FX_KEY = 'fenguan-fx';

// 匯率服務的替身：rates = {'latest' 或日期: {JPY: 1 日圓的台幣, …}}；沒有的日期回傳 404
// 回傳格式和服務相同：{date, twd: {jpy: 1 台幣 = 幾日圓}}
function fakeService(rates, { latestDate = '2026-11-14', failPrimary = false } = {}) {
  const calls = [];
  const fn = async url => {
    calls.push(url);
    const primary = url.startsWith('https://cdn.jsdelivr.net/');
    if (primary && failPrimary) throw new Error('network');
    const d = primary ? url.match(/currency-api@([^/]+)\//)[1] : url.match(/^https:\/\/([^.]+)\.currency-api\.pages\.dev\//)[1];
    const r = rates[d];
    if (!r) return { ok: false, status: 404, json: async () => ({}) };
    const twd = { twd: 1 };
    for (const k in r) twd[k.toLowerCase()] = 1 / r[k];
    return { ok: true, status: 200, json: async () => ({ date: d === 'latest' ? latestDate : d, twd }) };
  };
  fn.calls = calls;
  return fn;
}
const cache = () => JSON.parse(c.storage.get(FX_KEY) || '{}');
const resolve = async (cur, date) => c.plain(await c.run(`fxResolve(${JSON.stringify(cur)},${JSON.stringify(date)})`));
const refresh = async force => c.plain(await c.run(`fxRefresh(${force ? 'true' : ''})`));

beforeEach(() => {
  c.storage.clear();
  c.setFetch(null); // 預設：沒有網路
  c.setState(ledger({ buckets: [spend('day', '日常', 30000), save('sav', '儲蓄', 0)], excessTo: 'sav', sweepTo: 'sav', currencies: ['JPY'] }));
});

describe('換算與四捨五入', () => {
  test('¥1,200 × 0.2083 = 249.96 → $250', () => {
    assert.equal(c.call('fxConvert', 1200, 0.2083), 250);
  });
  test('剛好 .5 時進位，不受浮點誤差影響（¥1,250 × 0.2004 = 250.5 → $251）', () => {
    // 1250 * 0.2004 在 JavaScript 是 250.49999999999997
    assert.equal(c.call('fxConvert', 1250, 0.2004), 251);
  });
  test('外幣金額有小數（US$12.5 × 32.41 = 405.125 → $405）', () => {
    assert.equal(c.call('fxConvert', 12.5, 32.41), 405);
  });
  test('換算後不到 $1 時為 0（表單會提示，不能存檔）', () => {
    assert.equal(c.call('fxConvert', 1, 0.2068), 0);
  });
  test('服務的回傳換算成「1 單位外幣的台幣」，保留 6 位有效數字', () => {
    const p = c.call('fxParse', { date: '2026-11-28', twd: { jpy: 4.83488351, krw: 40.41404476, btc: 0.0000003, twd: 1, '1inch': 3 } });
    assert.equal(p.date, '2026-11-28');
    assert.equal(p.rates.JPY, 0.206830);
    assert.equal(p.rates.KRW, 0.0247439); // 1 ÷ 40.41404476 = 0.02474387…
    assert.equal(p.rates.TWD, undefined);
    assert.equal(p.rates['1INCH'], undefined);
  });
  test('匯率的顯示：4 位有效數字', () => {
    assert.equal(c.call('fxRateText', 0.20683), '0.2068');
    assert.equal(c.call('fxRateText', 0.0247439), '0.02474');
    assert.equal(c.call('fxRateText', 32.4123), '32.41');
  });
  test('存進紀錄的欄位', () => {
    const f = c.call('fxFields', 'JPY', 1200, { rate: 0.2083, date: '2026-11-14', manual: false });
    assert.deepEqual(f, { currency: 'JPY', origAmount: 1200, rate: 0.2083, rateDate: '2026-11-14', rateManual: false });
  });
});

describe('手動修改台幣金額時，匯率 = 台幣 ÷ 外幣', () => {
  test('¥1,200 改成 $260 → 匯率 0.216667，台幣維持 $260', () => {
    const rate = c.call('fxRateFromTwd', 1200, 260);
    assert.equal(rate, 0.216667);
    assert.equal(c.call('fxAmount', 1200, { rate, twd: 260, manual: true }), 260);
  });
  test('之後修改外幣金額：沿用手動的匯率重新換算（¥1,500 × 0.216667 → $325）', () => {
    const rate = c.call('fxRateFromTwd', 1200, 260);
    assert.equal(c.call('fxAmount', 1500, { rate, twd: null, manual: true }), 325);
  });
  test('外幣或台幣不是正數時不計算', () => {
    assert.equal(c.call('fxRateFromTwd', 0, 260), 0);
    assert.equal(c.call('fxRateFromTwd', 1200, 0), 0);
  });
});

describe('保存的匯率不受之後匯率變動影響', () => {
  test('記帳後匯率改變：紀錄的匯率與台幣金額不變；編輯時沿用保存的匯率', async () => {
    c.setFetch(fakeService({ latest: { JPY: 0.2083 } }));
    const r = await resolve('JPY', '2026-11-15');
    assert.equal(r.src, 'latest');
    assert.equal(r.rate, 0.2083);
    const t = { ...exp('2026-11-15', c.call('fxConvert', 1200, r.rate), 'day'), ...c.call('fxFields', 'JPY', 1200, r) };
    assert.equal(t.amount, 250);
    c.setState(ledger({ buckets: [spend('day', '日常', 30000), save('sav', '儲蓄', 0)], excessTo: 'sav', sweepTo: 'sav', txns: [inc('2026-11-01', 30000), t] }));

    // 隔天匯率變成 0.25
    c.setFetch(fakeService({ latest: { JPY: 0.25 } }, { latestDate: '2026-11-15' }));
    await refresh(true);
    assert.equal(cache().rates.JPY, 0.25);

    const saved = c.state().txns.find(x => x.id === t.id);
    assert.equal(saved.amount, 250);
    assert.equal(saved.rate, 0.2083);
    assert.equal(c.stats().day.monthOut, 250);

    // 編輯：一開始台幣金額維持原值；修改外幣金額時用保存的 0.2083，不是新的 0.25
    const e = c.call('fxFromTxn', saved);
    assert.equal(e.cur, 'JPY');
    assert.equal(e.orig, 1200);
    assert.equal(c.call('fxAmount', e.orig, e.fx), 250);
    assert.equal(c.call('fxAmount', 2000, { ...e.fx, twd: null }), 417); // 2000 × 0.2083 = 416.6
  });
});

describe('計算一律使用台幣 amount', () => {
  // 日常每月 30,000；記「拉麵 ¥1,200」（匯率 0.2083 → $250）和台幣午餐 $300
  const fxExp = { ...exp('2026-11-10', 250, 'day'), currency: 'JPY', origAmount: 1200, rate: 0.2083, rateDate: '2026-11-09', rateManual: false };
  const setup = () => c.setState(ledger({
    buckets: [spend('day', '日常', 30000), save('sav', '儲蓄', 0)], excessTo: 'sav', sweepTo: 'sav',
    txns: [inc('2026-11-01', 30000), fxExp, exp('2026-11-12', 300, 'day')],
  }));

  test('罐子餘額、本月支出、月結算都用 $250，不是 1,200', () => {
    setup();
    const s = c.stats();
    assert.equal(s.day.monthOut, 550);
    assert.equal(s.day.bal, 30000 - 550);
    assert.equal(c.call('ownSpend', '2026-11'), 550);
    assert.equal(c.call('monthData', '2026-11').spend, 550);
    assertInvariant(c, '2026-11');
  });

  test('共用罐的外幣支出也用台幣 amount 計算超支', () => {
    c.setState(ledger({
      buckets: [spend('day', '日常', 30000), save('sav', '儲蓄', 0)], excessTo: 'sav', sweepTo: 'sav',
      jarPlan: { J: { from: '2026-11', name: '美樂蒂', hist: [{ m: '2026-11', amt: 1000, src: 'day', coverBy: 'day' }] } },
      txns: [inc('2026-11-01', 30000)],
    }), {
      user: { uid: 'me' }, jars: { J: jar(['me', 'other']) },
      jarTxns: { J: [
        jt('J', 'contrib', 1000, '2026-11-01', 'me', { srcId: 'day' }),
        jt('J', 'contrib', 1000, '2026-11-01', 'other'),
        // ¥12,000 × 0.2083 = $2,500 → 超出撥款 500
        jt('J', 'expense', 2500, '2026-11-08', 'me', { currency: 'JPY', origAmount: 12000, rate: 0.2083, rateDate: '2026-11-07', rateManual: false }),
      ] },
    });
    assert.equal(c.call('jarStats', 'J', '2026-11').bal, -500);
    assert.equal(c.call('jarOver', 'J', '2026-11').share, 250);
  });
});

describe('匯率的取得與保存', () => {
  test('每天最多取得一次', async () => {
    const svc = fakeService({ latest: { JPY: 0.2083 } });
    c.setFetch(svc);
    await refresh();
    await refresh();
    await resolve('JPY', '2026-11-15');
    assert.equal(svc.calls.length, 1);
    assert.equal(cache().day, c.TODAY);
    assert.equal(cache().date, '2026-11-14');
  });

  test('主要網址失敗時改用備用網址', async () => {
    const svc = fakeService({ latest: { JPY: 0.2083 } }, { failPrimary: true });
    c.setFetch(svc);
    const r = await resolve('JPY', '2026-11-15');
    assert.equal(r.rate, 0.2083);
    assert.equal(svc.calls.length, 2);
    assert.ok(svc.calls[1].startsWith('https://latest.currency-api.pages.dev/'));
  });

  test('沒有網路：使用最近一次的匯率，並標示不是今天取得的', async () => {
    c.storage.set(FX_KEY, JSON.stringify({ date: '2026-11-12', day: '2026-11-13', rates: { JPY: 0.21 } }));
    c.setFetch(null);
    const r = await resolve('JPY', '2026-11-15');
    assert.equal(r.src, 'latest');
    assert.equal(r.rate, 0.21);
    assert.equal(r.date, '2026-11-12');
    assert.equal(r.stale, true);
    assert.equal(cache().day, '2026-11-13'); // 沒有取得成功，不會記成今天（下次還會再試）
  });

  test('從來沒取得過匯率、又沒有網路：沒有匯率（表單提示手動輸入）', async () => {
    const r = await resolve('JPY', '2026-11-15');
    assert.equal(r.src, 'none');
    assert.equal(r.rate, null);
  });

  test('補記過去的支出：使用當天的匯率，並保存起來，下次不用再取得', async () => {
    const svc = fakeService({ latest: { JPY: 0.2083 }, '2026-10-05': { JPY: 0.2101 } });
    c.setFetch(svc);
    const r = await resolve('JPY', '2026-10-05');
    assert.equal(r.src, 'hist');
    assert.equal(r.rate, 0.2101);
    assert.equal(r.date, '2026-10-05');
    const n = svc.calls.length;
    const again = await resolve('JPY', '2026-10-05');
    assert.equal(again.rate, 0.2101);
    assert.equal(svc.calls.length, n);
  });

  test('服務沒有那一天的匯率：使用目前的匯率，標示 past（表單提示可以手動修改）', async () => {
    c.setFetch(fakeService({ latest: { JPY: 0.2083 } }));
    const r = await resolve('JPY', '2023-12-01'); // 服務的歷史匯率從 2024-03-02 開始
    assert.equal(r.src, 'latest');
    assert.equal(r.past, true);
    assert.equal(r.rate, 0.2083);
  });

  test('日期是今天或最新匯率當天：直接使用最新的匯率，不查歷史', async () => {
    const svc = fakeService({ latest: { JPY: 0.2083 } });
    c.setFetch(svc);
    const r = await resolve('JPY', '2026-11-14');
    assert.equal(r.src, 'latest');
    assert.equal(r.past, false);
    assert.ok(svc.calls.every(u => u.includes('latest')));
  });
});

describe('幣別清單（跟著帳本同步）', () => {
  test('舊帳本沒有 currencies：預設日幣', () => {
    const s = ledger({ buckets: [save('sav', '儲蓄', 0)] });
    delete s.currencies;
    c.setState(s);
    assert.equal(c.call('migrateCurrencies'), true);
    assert.deepEqual(c.state().currencies, ['JPY']);
  });
  test('使用者刪光了外幣：維持空清單', () => {
    c.setState(ledger({ buckets: [save('sav', '儲蓄', 0)], currencies: [] }));
    assert.equal(c.call('migrateCurrencies'), false);
    assert.deepEqual(c.state().currencies, []);
  });
  test('可以新增的幣別只有通行的法定貨幣（排除加密貨幣與已停用的貨幣）', () => {
    c.storage.set(FX_KEY, JSON.stringify({ date: '2026-11-14', day: c.TODAY, rates: { JPY: 0.2, USD: 32, ADA: 10, ATS: 2, TWD: 1 } }));
    assert.deepEqual(c.call('fxSupported'), ['JPY', 'USD']);
  });
});
