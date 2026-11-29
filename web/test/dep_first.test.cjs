// node test/dep_first.test.cjs — 第一銀行 綜合業務對帳單／餘額核對單 parser on synthetic reads (all numbers are made up)
const assert = require('assert');
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_first.js']);
const D = CC.deposit;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}
// the real file spaces every glyph: one item per character, 8pt apart (merged into one segment with spaces)
const spaced = (str, x, y) => Array.from(str.replace(/ /g, '')).map((ch, i) => ({ s: ch, x: x + 8 * i, x1: x + 8 * i + 6, w: 6, y, h: 9 }));
const page = (num, rows) => ({ num, items: rows.flatMap(([y, cells]) => cells.flatMap(([x, s]) => spaced(s, x, y))) });
const nz = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase(); // what the core does to read.text
const read = (pages) => ({ swapped: false, text: nz(pages.flatMap((p) => p.items.map((i) => i.s)).join(' ')), pages });

const ROWS = [
  [143, [[100, '綜合業務對帳單／餘額核對單']]],
  [158, [[60, '資料基準日期'], [300, '115/10/31']]],
  [195, [[270, '活期性存款餘額']]],
  [210, [[110, '存款種類'], [273, '帳戶號碼'], [377, '幣別'], [456, '餘額']]],
  [224, [[96, '數位綜合管理帳戶'], [262, '123-**-**4567'], [377, 'NTD'], [479, '12,345.00']]],
  [240, [[93, '金如意綜合管理帳戶'], [262, '123-**-**8901'], [377, 'NTD'], [512, '0']]],
  [255, [[96, '外幣綜合帳戶'], [262, '123-**-**2345'], [377, 'USD'], [479, '1,250.75']]],
];
const full = () => read([page(1, ROWS)]);

console.log('dep_first.test');

t('parse: spaced glyphs are joined, NTD becomes TWD, a bare 0 is a balance', () => {
  const st = D.byId('first').parse(full());
  assert.strictEqual(st.bank, 'first'); assert.strictEqual(st.closing, '2026-10-31');
  assert.deepStrictEqual(st.accounts.map((a) => [a.no, a.kind, a.ccy, a.opening, a.closing, a.rows.length]), [
    ['123-**-**4567', '數位綜合管理帳戶', 'TWD', null, 12345, 0],
    ['123-**-**8901', '金如意綜合管理帳戶', 'TWD', null, 0, 0],
    ['123-**-**2345', '外幣綜合帳戶', 'USD', null, 1250.75, 0]]);
});

t('reconcile: balance-only accounts pass without being checked', () => {
  const r = D.reconcile(D.byId('first').parse(full()));
  assert.ok(r.ok); assert.ok(r.accounts.every((a) => !a.checked));
});

t('detect: finds the 餘額核對單 and not a credit-card bill', () => {
  assert.strictEqual(D.detect(full()).id, 'first');
  // the credit-card keys (banks.js): firstbank.com.tw, 2173-2999
  assert.strictEqual(D.detect({ text: nz('第一銀行 信用卡 電子帳單 www.firstbank.com.tw 客服 02-2173-2999') }), null);
});

t('no accounts or no base date: throws', () => {
  assert.throws(() => D.byId('first').parse(read([page(1, ROWS.slice(0, 4))])), /找不到存款帳戶/);
  assert.throws(() => D.byId('first').parse(read([page(1, ROWS.slice(2))])), /找不到資料基準日期/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
