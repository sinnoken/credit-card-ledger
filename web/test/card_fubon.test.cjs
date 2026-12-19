// node test/card_fubon.test.cjs — 台北富邦 credit-card statement parser on synthetic reads (all names and numbers are made up)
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
const swap = (rows, from, to) => rows.map(([y, c]) => [y, c.map(([x, x1, s]) => [x, x1, s === from ? to : s])]);

// page 1: each value sits on the line below its label; 消費明細 rows: 消費日期 | 消費說明 | 入帳日期 | 外幣 | 台幣金額 (right edge 574)
const P1 = [
  [31, [[529, 564, '第1/3頁']]],
  [167, [[20, 92, '範例 君']]],
  [227, [[298, 370, '本期應繳總額'], [516, 564, '2,345元']]],
  [257, [[25, 65, '帳單年月'], [75, 115, '信用額度'], [125, 205, '國內預借現金額度'], [215, 265, '帳單結帳日'], [275, 325, '繳款截止日'],
    [335, 571, '循環信用利率 帳單分期利率 年度累計利息/費用(註一)']]],
  [276, [[30, 60, '115/11'], [81, 109, '735,192'], [150, 180, '73,519'], [218, 263, '115/11/22'], [280, 320, '115/12/09'],
    [353, 378, '9.99%'], [420, 440, '---%'], [510, 525, '0']]],
  [334, [[23, 93, '前期應繳總額 -'], [100, 150, '繳(退)金額'], [158, 163, '-'], [170, 230, '本期調整金額'], [238, 243, '+'], [249, 289, '本期新增'],
    [297, 451, '= 本期應繳總額(註三) 最低應繳金額'], [457, 568, '結帳日循環信用本金(註二)']]],
  [355, [[40, 60, '1,200'], [113, 133, '1,200'], [198, 203, '0'], [255, 275, '2,345'], [335, 355, '2,345'], [413, 423, '235'], [511, 516, '0']]],
  [409, [[20, 228, '您已辦妥台北富邦自動轉帳,自動扣繳帳號:00000000**0000'], [248, 332, '扣帳金額:本期應繳總額']]],
  [523, [[30, 70, '消費日期'], [160, 200, '消費說明'], [290, 330, '入帳日期'], [343, 418, '外幣折算日/幣別'], [428, 503, '外幣金額/消費地'], [522, 562, '台幣金額']]],
  [543, [[80, 140, '前期應繳總額'], [549, 574, '1,200']]],
  [559, [[28, 73, '115/11/05'], [80, 160, '自動轉帳扣款'], [288, 333, '115/11/05'], [544, 574, '-1,200']]],
  [575, [[80, 190, 'SAMPLE白金正卡末４碼0001']]],
  [591, [[28, 73, '115/11/10'], [80, 130, '範例商店'], [140, 240, '０９００＊＊＊００１'], [288, 333, '115/11/12'], [398, 413, 'TWD'], [549, 574, '1,000']]],
  [607, [[28, 73, '115/11/15'], [80, 165, '北市停車費123-ABC'], [180, 215, '1234567'], [288, 333, '115/11/16'], [398, 413, 'TWD'], [559, 574, '345']]],
  [623, [[28, 73, '115/11/18'], [80, 130, 'SAMPLE SHOP'], [175, 205, '123456'], [288, 333, '115/11/20'], [345, 385, '1151119/'], [398, 413, 'USD'],
    [433, 458, '30.00/'], [485, 495, 'US'], [549, 574, '1,000']]],
  [639, [[80, 140, '本期應繳金額'], [549, 574, '2,345']]],
  [724, [[20, 410, '為保護您的權益，提醒您帳單結帳日如遇連續假日，本行將提前至該連續假日首日結算。']]],
];
const P3 = [
  [169, [[10, 585, '預借現金手續費：每筆預借現金總額×3.5%+新台幣100元。其他費用請至https://www.fubon.com 查詢。']]],
];
const full = (p1 = P1) => read([page(1, p1), page(2, [[31, [[529, 564, '第2/3頁']]]]), page(3, P3)]);
const P = () => B.byId('fubon');

console.log('card_fubon.test');

t('parse: 結帳日 and 繳款截止日 under their labels, 上期 and 本期 from the 繳(退)金額 line, every dated row', () => {
  const st = P().parse(full());
  assert.deepStrictEqual([st.closing, st.due, st.prev, st.cur], ['2026-11-22', '2026-12-09', 1200, 2345]);
  assert.deepStrictEqual(st.rows.map((r) => [r.date, r.post, r.desc, r.amount, r.last4, r.ocr]), [
    ['2026-11-05', '2026-11-05', '自動轉帳扣款', -1200, '', null], // above the card line: no card yet
    ['2026-11-10', '2026-11-12', '範例商店 ０９００＊＊＊００１', 1000, '0001', null],
    ['2026-11-15', '2026-11-16', '北市停車費123-ABC 1234567', 345, '0001', null],
    ['2026-11-18', '2026-11-20', 'SAMPLE SHOP 123456', 1000, '0001', null]]);
  assert.ok(CC.reconcile(st).ok, JSON.stringify(CC.reconcile(st)));
});

t('detect: 台北富邦', () => {
  assert.strictEqual(B.detect(full()).id, 'fubon');
});

t('a wrong 本期應繳總額 does not reconcile', () => {
  const st = P().parse(full(P1.map(([y, c]) => [y, y === 355 ? c.map(([x, x1, s]) => [x, x1, x === 335 ? '2,346' : s]) : c])));
  assert.strictEqual(st.cur, 2346);
  assert.ok(!CC.reconcile(st).ok);
});

t('no 繳(退)金額 line: throws', () => {
  assert.throws(() => P().parse(full(swap(P1, '繳(退)金額', '繳款金額'))), /上期／本期/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
