// node test/card_ctbc.test.cjs — 中國信託 credit-card statement parser on synthetic reads (all names and numbers are made up)
// The labels and 摘要 are in an unreadable font: only dates, amounts and card numbers reach the text layer.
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

// page 1: 繳款截止日 is the full date at x 222 (its label is unreadable)
const P1 = [
  [31, [[497, 511, '115'], [521, 530, '11'], [555, 571, '1 / 2']]],
  [67, [[230, 248, '123']]],
  [83, [[321, 346, '115/11'], [427, 438, '1.0']]],
  [216, [[222, 289, '115/12/05'], [527, 564, '735,192']]],
  [233, [[364, 366, '/'], [479, 515, '80,000 /'], [533, 564, '80,000']]],
  [249, [[251, 289, '2,345'], [541, 564, '1.5%']]],
  [280, [[251, 289, '235']]],
  [425, [[152, 195, '0800-000-000']]],
];
// page 2: totals line (結帳日 + 上期 ... 本期), then 消費日 | 入帳日 | 摘要 (OCR) | 金額 (right edge 295) | 卡號末四碼 | 地區
const P2 = [
  [13, [[538, 554, '2 / 2']]],
  [53, [[19, 66, '115/11/18'], [111, 137, '1,200'], [197, 223, '1,200'], [291, 296, '0'], [366, 391, '2,345'], [460, 466, '0'], [531, 563, '+2,345']]],
  [94, [[64, 100, '115/11/05'], [272, 295, '-1,200']]], // payment: 入帳日 only, no card
  [104, [[13, 49, '115/10/28'], [64, 100, '115/10/30'], [272, 295, '1,000'], [323, 341, '0001'], [376, 389, 'TW']]],
  [114, [[13, 49, '115/11/02'], [64, 100, '115/11/04'], [281, 295, '600'], [323, 341, '0001'], [376, 389, 'TW']]],
  [123, [[13, 49, '115/11/09'], [64, 100, '115/11/10'], [281, 295, '345'], [323, 341, '0002'], [376, 389, 'TW']]],
  [133, [[13, 49, '115/11/15'], [64, 100, '115/11/17'], [281, 295, '400'], [323, 341, '0001'], [376, 389, 'TW']]],
  [201, [[455, 469, '123']]],
  [211, [[23, 76, '(02)2745-8080'], [223, 302, 'https://www.example.tw/a1']]],
  [251, [[145, 181, '115/12/05'], [222, 275, '12345ab6789c'], [308, 328, '2,345']]], // a date outside both date columns: not a row
  [300, [[47, 72, '115/11'], [129, 150, '1.5%('], [300, 309, '10']]],
  [998, [[487, 524, 'X1234567']]],
];
const full = (p2 = P2) => read([page(1, P1), page(2, p2)]);
const P = () => B.byId('ctbc');
const ROW_Y = [94, 104, 114, 123, 133];

console.log('card_ctbc.test');

t('parse: 繳款截止日 from page 1, 結帳日 / 上期 / 本期 from the totals line, every dated row', () => {
  const st = P().parse(full());
  assert.deepStrictEqual([st.closing, st.due, st.prev, st.cur], ['2026-11-18', '2026-12-05', 1200, 2345]);
  assert.deepStrictEqual(st.rows.map((r) => [r.date, r.post, r.desc, r.amount, r.last4]), [
    ['2026-11-05', '2026-11-05', '', -1200, ''],
    ['2026-10-28', '2026-10-30', '', 1000, '0001'],
    ['2026-11-02', '2026-11-04', '', 600, '0001'],
    ['2026-11-09', '2026-11-10', '', 345, '0002'],
    ['2026-11-15', '2026-11-17', '', 400, '0001']]);
  assert.ok(CC.reconcile(st).ok, JSON.stringify(CC.reconcile(st)));
});

t('every row carries an OCR box for its 摘要 on its own line of page 2', () => {
  const st = P().parse(full());
  assert.deepStrictEqual(st.rows.map((r) => r.ocr), ROW_Y.map((y) => ({ page: 2, y, x0: 100, x1: 230 })));
});

t('detect: 中國信託', () => {
  assert.strictEqual(B.detect(full()).id, 'ctbc');
});

t('no totals line: throws', () => {
  assert.throws(() => P().parse(full(P2.filter(([y]) => y !== 53))), /上期／本期/);
});

t('a row missing from the text layer does not reconcile', () => {
  const st = P().parse(full(P2.filter(([y]) => y !== 114)));
  assert.strictEqual(st.rows.length, 4);
  assert.ok(!CC.reconcile(st).ok);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
