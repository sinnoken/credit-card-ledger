// node test/card_tcb.test.cjs — 合作金庫 credit-card statement parser on synthetic reads (all names and numbers are made up)
// The real PDF's font is byte-swapped: CJK reads as '?', and core.read restores every '0' from the drawn glyphs
// (covered with real-PDF variants in banks_edge). These pages stand for what core.read hands the parser after
// that step: swapped, glyphZeros on every page, digits whole, dates in pieces as the real text layer splits them.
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
const page = (num, rows) => ({ num, width: 576, height: 864, glyphZeros: true,
  items: rows.flatMap(([y, cells]) => cells.map(([x, x1, s]) => ({ s, x, x1, w: x1 - x, y, h: 9 }))) });
const read = (pages) => ({ swapped: true, text: pages.flatMap((p) => p.items.map((i) => i.s)).join(' ').normalize('NFKC').toLowerCase(), pages });

const CW = 4.5; // digit width in the detail table
// a ROC date in the pieces the real text layer gives ('115', '/1', '1', '/', '05'), from x
const date = (s, x) => [3, 2, 1, 1, 2].map((n, i, a) => {
  const from = a.slice(0, i).reduce((p, q) => p + q, 0), x0 = x + from * CW;
  return [x0, x0 + n * CW, s.slice(from, from + n)];
});
// an amount right-aligned at 331.3, a leading '-' as an item of its own
const amt = (s) => {
  const d = s.replace(/^-/, ''), x0 = 331.3 - d.length * CW;
  return s.startsWith('-') ? [[x0 - 4.3, x0, '-'], [x0, 331.3, d]] : [[x0, 331.3, d]];
};
const card = (n) => [[348.5, 353, 'J'], [353, 371, n], [391.5, 400.5, 'TW'], [400.5, 405, 'N']];
const desc = (n) => Array.from({ length: n }, (_, i) => [145.8 + 9 * i, 154.8 + 9 * i, '?']);

// page 1: the first date is the 結帳日; the 繳款截止日 on the same line reads '115?11?20?' (年月日 lost to '?')
const P1 = [
  [7.3, [[487.6, 496.6, '?'], [501.1, 519, '1 / 2'], [522.5, 531.5, '?']]],
  [90.2, [[64.3, 100.3, '123456'], [294.1, 375.1, '??www??QR Code']]],
  [213.7, [[273.6, 327.6, '115?11?']]],
  [250.7, [[58.9, 104.4, '115/11/05'], [133.8, 199.4, '115?11?20?'], [276.4, 291.4, '133'], [366.9, 391.9, '133?'],
    [434.1, 469.4, '735,192'], [469.4, 479.4, '?'], [514, 544.2, '73,519'], [544.2, 554.2, '?']]],
  [401.6, [[52.6, 556.7, '?????www.tcb-bank.com.tw????(02)2227-3131????']]],
];
// page 2: 上期 total, rows (消費日 | 入帳日 | 說明 (OCR) | 金額 | 卡號), 小計, a rebate, 本期 total, END rule, notes
const P2 = [
  [98.5, [[43, 137.5, '???? ?????'], [284.8, 335.3, '?????']]],
  [117.7, [[145.8, 181.8, '????'], ...amt('1,500')]],
  [130.7, [...date('115/10/15', 40.4), ...date('115/10/15', 91.5), ...desc(3)]],
  [131.2, amt('-1,234')],
  [143.6, [...date('115/10/12', 40.4), ...date('115/10/14', 91.5), ...desc(6), ...amt('567'), ...card('0001')]],
  [156, [...date('115/10/30', 40.4), ...date('115/11/02', 91.5), ...desc(6), ...amt('2,000'), ...card('0001')]],
  [168.3, [...date('115/11/01', 40.4), ...date('115/11/03', 91.5), ...desc(6), ...amt('90'), ...card('0002')]],
  [180.8, [[145.8, 181.8, '??S?'], ...amt('2,657')]], // 消費小計: a total line, not a row
  [193.7, [...date('115/11/04', 40.4), ...date('115/11/04', 91.5), ...desc(4), [208.8, 226.8, '(1%)']]],
  [194.2, amt('-6')],
  [206.6, [[145.8, 199.8, '??K?L'], ...amt('2,917')]],
  [219.8, [[39.6, 561.6, '--------------------------------------------END----------------------------------------']]],
  [232.7, [[39.6, 557.1, '???M?????NT.20????NT.1,000????']]],
];
const full = (p2 = P2) => read([page(1, P1), page(2, p2)]);
const P = () => B.byId('tcb');
const swap = (rows, from, to) => rows.map(([y, c]) => [y, c.map(([x, x1, s]) => [x, x1, s === from ? to : s])]);
const box = (y) => ({ page: 2, y, x0: 140, x1: 300 });

console.log('card_tcb.test');

t('parse: 結帳日 and 繳款截止日 from page 1, 上期 and 本期 from the first and last total lines', () => {
  const st = P().parse(full());
  assert.deepStrictEqual([st.closing, st.due, st.prev, st.cur, st.warn], ['2026-11-05', '2026-11-20', 1500, 2917, undefined]);
});

t('rows: every dated row with an OCR box for its 說明; 小計 and totals are not rows', () => {
  const st = P().parse(full());
  assert.deepStrictEqual(st.rows.map((r) => [r.date, r.post, r.desc, r.amount, r.last4, r.ocr]), [
    ['2026-10-15', '2026-10-15', '', -1234, '', box(130.7)],
    ['2026-10-12', '2026-10-14', '', 567, 'J0001', box(143.6)],
    ['2026-10-30', '2026-11-02', '', 2000, 'J0001', box(156)],
    ['2026-11-01', '2026-11-03', '', 90, 'J0002', box(168.3)],
    ['2026-11-04', '2026-11-04', '', -6, '', box(193.7)]]);
  assert.ok(CC.reconcile(st).ok, JSON.stringify(CC.reconcile(st)));
});

t('detect: 合作金庫 by its site and phone number (plus the byte-swapped font); the font alone is not enough', () => {
  assert.strictEqual(B.detect(full()).id, 'tcb');
  assert.strictEqual(B.detect({ swapped: true, text: '??? 115/11/05 1,500' }), null);
});

t('a wrong 本期 total no longer reconciles', () => {
  const st = P().parse(full(swap(P2, '2,917', '2,971')));
  assert.strictEqual(st.cur, 2971);
  assert.strictEqual(CC.reconcile(st).ok, false);
});

t('no date on page 1: throws', () => {
  assert.throws(() => P().parse(read([page(1, P1.filter(([y]) => y !== 250.7)), page(2, P2)])), /結帳日/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
