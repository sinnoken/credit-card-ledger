// node test/card_mega.test.cjs — 兆豐 credit-card statement parser on synthetic reads (all names and numbers are made up)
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

// 結帳日期 above its value; the totals header ends with 繳款截止日; rows start with '消費日 [入帳起息日]' in one segment,
// 說明 up to x 295, 台幣金額 is the last segment; the card number line sets 卡號末四碼 for the rows below it
const P1 = [
  [78, [[359, 428, '編號：000N00000000']]],
  [91, [[101, 122, '持卡人'], [127, 141, '範例'], [273, 304, '結 帳 日 期'], [312, 343, '信 用 額 度'], [353, 428, '國 內 / 外 預 借 現 金 額 度']]],
  [105, [[271, 306, '115/11/15'], [312, 344, '$735,192'], [358, 424, '$73,519／$735,192']]],
  [131, [[83, 98, '幣 別'], [141, 185, '自動轉帳帳號'], [237, 310, '自動轉帳預定扣款金額'], [387, 453, '自動轉帳預定扣款日']]],
  [149, [[83, 98, '台 幣'], [119, 207, '範例銀行 000000000ABC000'], [265, 282, '$0.00'], [405, 435, '115/12/01']]],
  [177, [[83, 98, '幣 別'], [112, 156, '上期待繳總額'], [179, 208, '已 繳 金 額'], [227, 271, '本期調整金額'], [290, 334, '本期新增金額'],
    [355, 399, '本期待繳總額'], [416, 460, '最低應繳金額'], [474, 510, '繳 款 截 止 日']]],
  [195, [[83, 98, '台 幣'], [119, 146, '1,200.00'], [165, 168, '-'], [179, 206, '1,200.00'], [217, 220, '+'], [240, 253, '0.00'], [273, 276, '+'],
    [290, 317, '2,345.00'], [344, 347, '='], [358, 385, '2,345.00'], [431, 445, '735.19'], [477, 507, '115/11/30']]],
  [274, [[85, 105, '消費日'], [112, 146, '入帳起息日'], [217, 230, '說明'], [300, 314, '地區'], [349, 369, '兌換日'], [404, 431, '原幣金額'],
    [447, 474, '台幣金額'], [495, 508, '小計']]],
  [288, [[148, 255, '上期待繳總額（負數代表溢繳金額）'], [481, 508, '1,200.00']]],
  [297, [[148, 255, '115/11/05已繳款金額-本行帳戶扣款'], [478, 508, '-1,200.00']]],
  [307, [[112, 220, '0000-00XX-XXXX-0001 本期交易明細']]],
  [316, [[80, 142, '115/11/08 115/11/10'], [148, 222, '範例商店＊SAMPLE'], [300, 321, 'TW'], [400, 431, 'TWD 2,000.00'], [447, 474, '2,000.00']]],
  [326, [[80, 142, '115/11/09 115/11/12'], [148, 200, 'SAMPLE SHOP'], [300, 321, 'TW'], [404, 431, 'TWD 415.00'], [452, 474, '415.00']]],
  [336, [[148, 164, '小 計'], [481, 508, '2,415.00']]],
  [345, [[112, 159, '其他交易明細 :']]],
  [355, [[80, 111, '115/11/15'], [148, 208, '範例回饋加碼3%'], [397, 431, 'TWD -60.00'], [454, 474, '-60.00']]],
  [364, [[80, 111, '115/11/15'], [148, 188, '範例消費0.5%'], [400, 431, 'TWD -10.00'], [454, 474, '-10.00']]],
  [374, [[148, 164, '小 計'], [488, 508, '-70.00']]],
  [383, [[148, 282, '本期應繳總額（負數代表:溢繳金額）'], [481, 508, '2,345.00']]],
  [393, [[112, 328, '優惠自由選 累計可抵用餘額 : 10 元 (抵用期限至:115年12月結帳日止)']]],
  [524, [[110, 332, '述不符，請來電本行信用卡服務專線（０２）８９８２００００辦理變更。']]],
];
const full = (p1 = P1) => read([page(1, p1), page(2, [])]);
const P = () => B.byId('mega');

console.log('card_mega.test');

t('parse: 結帳日期 below its label, 上期 / 本期 / 繳款截止日 from the totals row, every dated row', () => {
  const st = P().parse(full());
  assert.deepStrictEqual([st.closing, st.due, st.prev, st.cur], ['2026-11-15', '2026-11-30', 1200, 2345]);
  assert.deepStrictEqual(st.rows.map((r) => [r.date, r.post, r.desc, r.amount, r.last4, r.ocr]), [
    ['2026-11-05', '2026-11-05', '已繳款金額-本行帳戶扣款', -1200, '', null], // above the card line: no card yet
    ['2026-11-08', '2026-11-10', '範例商店＊SAMPLE', 2000, '0001', null],
    ['2026-11-09', '2026-11-12', 'SAMPLE SHOP', 415, '0001', null],
    ['2026-11-15', '2026-11-15', '範例回饋加碼3%', -60, '0001', null],
    ['2026-11-15', '2026-11-15', '範例消費0.5%', -10, '0001', null]]);
  assert.ok(CC.reconcile(st).ok, JSON.stringify(CC.reconcile(st)));
});

t('detect: 兆豐 (full-width phone number of the service line)', () => {
  assert.strictEqual(B.detect(full()).id, 'mega');
});

t('no 結帳日期 label: throws', () => {
  assert.throws(() => P().parse(full(P1.filter(([y]) => y !== 91))), /結帳日/);
});

t('a wrong 本期待繳總額 does not reconcile', () => {
  const st = P().parse(full(P1.map(([y, c]) => [y, y === 195 ? c.map(([x, x1, s]) => [x, x1, x === 358 ? '2,346.00' : s]) : c])));
  assert.strictEqual(st.cur, 2346);
  assert.ok(!CC.reconcile(st).ok);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
