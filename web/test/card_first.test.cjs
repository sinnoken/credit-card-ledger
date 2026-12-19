// node test/card_first.test.cjs — 第一銀行 credit-card statement parser on synthetic reads (all names and numbers are made up)
const assert = require('assert');
const w = console.warn; console.warn = () => {};
const CC = require('./node_env.cjs')(['core.js', 's2t.js', 'ocr.js', 'settings.js', 'classify.js', 'banks.js']);
console.warn = w;
const B = CC.banks;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}
// rows: [y, [[x0, x1, text], ...]] in the real layout's columns
const page = (num, rows) => ({ num, items: rows.flatMap(([y, cells]) => cells.map(([x, x1, s]) => ({ s, x, x1, w: x1 - x, y, h: 9 }))) });
const read = (pages) => ({ swapped: false, text: pages.flatMap((p) => p.items.map((i) => i.s)).join(' ').normalize('NFKC').toLowerCase(), pages });

// page 1: 結帳日 in the right column (x≈517), the 繳款截止日 right below it with no label of its own
const P1 = [
  [26, [[314, 394, '116年01月']]],
  [45, [[314, 398, '信用卡消費明細']]],
  [238, [[516.6, 565.5, '116/01/05']]],
  [242, [[94.9, 154.9, '本期應繳總額'], [164.9, 228.9, '您已辦妥自動扣繳'], [288.9, 314.4, '2,651']]],
  [257.9, [[416.2, 452.2, '線上繳款'], [516.6, 565.5, '116/01/22']]],
  [260.2, [[45.4, 87.4, '新臺幣']]], // a 新臺幣 line with too few columns: not the totals line
  [277.7, [[528.4, 565.5, '735,192']]],
  [440.1, [[441.8, 481.8, '應繳總金額'], [511.2, 559.2, '最低應繳金額']]],
];
// page 2: totals line (新臺幣 + 5 amounts + 結帳日), then 消費日 | 入帳日 | 說明 | 新臺幣金額 (right edge 372.1) | 卡號
const P2 = [
  [41.2, [[41.1, 201.9, '信用卡24H客服專線(02)2173-2999'], [300.2, 407.9, 'www.firstbank.com.tw'], [518.5, 568.3, '116年01月']]],
  [65.7, [[51, 69, '幣別'], [98, 152, '上期應繳金額'], [183.7, 228.7, '－已繳金額'], [258.5, 321.5, '＋本期新增金額'],
    [347.5, 401.5, '＋回饋及調整'], [424.5, 487.5, '＝本期應繳金額'], [508, 562, '帳單結帳日期']]],
  [80.6, [[49.6, 73.6, '新臺幣'], [143.6, 164, '1,234'], [225.1, 245.5, '1,234'], [311.2, 331.6, '2,656'], [401.8, 414.6, '-5'],
    [474.2, 494.6, '2,651'], [533.4, 572.6, '116/01/05']]],
  [99.8, [[76.6, 94.6, '入帳']]],
  [105.8, [[38.7, 65.7, '消費日'], [177.6, 231.6, '消費明細說明'], [317, 362, '新臺幣金額'], [444.4, 462.4, '幣別'], [487.5, 523.5, '外幣金額']]],
  [124.2, [[74.7, 96.6, '12/20'], [102.3, 198.3, '感謝您本行自動扣繳已收到'], [348.3, 372.1, '-1,234']]],
  [134.8, [[102.3, 334.3, '本期將於 116/01/22 由帳號 000****0000 自動扣繳 全部應繳金額']]], // no date column: not a row
  [156.1, [[41.2, 63.1, '12/10'], [74.7, 96.6, '12/11'], [102.3, 190.3, '範例商店'], [358.2, 372.1, '567'], [379.5, 398.1, '0001']]],
  [166.8, [[41.2, 63.1, '12/28'], [74.7, 96.6, '01/02'], [102.3, 230.3, 'ＳＡＭＰＬＥ　ＳＨＯＰ－台北店'], [351.7, 372.1, '2,000'], [379.5, 398.1, '0001']]],
  [177.4, [[41.2, 63.1, '01/02'], [74.7, 96.6, '01/03'], [102.3, 182.7, 'SAMPLE WEB STORE'], [362.8, 372.1, '89'], [379.5, 398.1, '0002'],
    [417, 427.5, 'US'], [445.1, 461.7, 'USD'], [527.4, 569.5, '2.80 01/02']]],
  [188, [[41.2, 63.1, '01/04'], [74.7, 96.6, '01/04'], [102.3, 161.8, '刷卡金-回饋'], [364, 372.1, '-5'], [379.5, 398.1, '0001']]],
  [475.5, [[102.3, 118.3, '小計'], [351.7, 372.1, '1,417']]],
  [489, [[102.3, 166.3, '您的本期金額總計'], [351.7, 372.1, '1,417']]],
  [505.7, [[35.4, 158.6, '---------------結束----------------']]],
];
const full = (p2 = P2) => read([page(1, P1), page(2, p2)]);
const P = () => B.byId('first');
const swap = (rows, from, to) => rows.map(([y, c]) => [y, c.map(([x, x1, s]) => [x, x1, s === from ? to : s])]);

console.log('card_first.test');

t('parse: 結帳日 and 上期/本期 from the 新臺幣 totals line, 繳款截止日 below the 結帳日 on page 1', () => {
  const st = P().parse(full());
  assert.deepStrictEqual([st.closing, st.due, st.prev, st.cur, st.warn], ['2027-01-05', '2027-01-22', 1234, 2651, undefined]);
});

t('rows: every dated row; month/day takes the year from a January 結帳日 (December -> the year before)', () => {
  const st = P().parse(full());
  assert.deepStrictEqual(st.rows.map((r) => [r.date, r.post, r.desc, r.amount, r.last4, r.ocr]), [
    ['2026-12-20', '2026-12-20', '感謝您本行自動扣繳已收到', -1234, '', null], // payment: post date only, date falls back to it
    ['2026-12-10', '2026-12-11', '範例商店', 567, '0001', null],
    ['2026-12-28', '2027-01-02', 'ＳＡＭＰＬＥ　ＳＨＯＰ－台北店', 2000, '0001', null],
    ['2027-01-02', '2027-01-03', 'SAMPLE WEB STORE', 89, '0002', null],
    ['2027-01-04', '2027-01-04', '刷卡金-回饋', -5, '0001', null]]);
  assert.ok(CC.reconcile(st).ok, JSON.stringify(CC.reconcile(st)));
});

t('detect: 第一銀行 by its site and phone number', () => {
  assert.strictEqual(B.detect(full()).id, 'first');
});

t('a wrong 本期應繳 on the totals line no longer reconciles', () => {
  const st = P().parse(full(swap(P2, '2,651', '2,615')));
  assert.strictEqual(st.cur, 2615);
  assert.strictEqual(CC.reconcile(st).ok, false);
});

t('no totals line: throws', () => {
  assert.throws(() => P().parse(full(P2.filter(([y]) => y !== 80.6))), /上期／本期/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
