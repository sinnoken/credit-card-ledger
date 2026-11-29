// node test/dep_tcb.test.cjs — 合作金庫 電子綜合對帳單 parser on synthetic reads (all names, numbers and amounts are made up)
const assert = require('assert');
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_tcb.js']);
const D = CC.deposit;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}
// rows: [y, [[x, text], ...]]
const item = (s, x, y) => ({ s, x, x1: x + 4 * s.length, w: 4 * s.length, y, h: 9 });
const page = (num, rows) => ({ num, items: rows.flatMap(([y, cells]) => cells.map(([x, s]) => item(s, x, y))) });
const nz = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase(); // what the core does to read.text
const read = (pages) => ({ swapped: false, text: nz(pages.flatMap((p) => p.items.map((i) => i.s)).join(' ')), pages });

const P1 = [
  [95, [[100, '電 子 綜 合 對 帳 單']]],
  [136, [[330, '對帳單基準日：115/10/31']]],
  [651, [[35, '【台幣類】']]],
  [670, [[60, '種類'], [154, '帳號'], [251, '帳戶餘額'], [332, '起存日/放款日'], [430, '到期日'], [515, '期間']]],
  [686, [[50, '存摺存款'], [131, '1111111***111'], [292, '0.00']]],
  [706, [[50, '定期存款'], [131, '2222222***222'], [252, '2,468,000.00'], [342, '115/03/04'], [422, '116/03/04'], [510, '12個月']]],
  [760, [[50, '綜合存款'], [131, '3333333***333'], [267, '41,250.00']]],
];
const P2 = [
  [68, [[35, '【外幣類】']]],
  [87, [[47, '種類'], [127, '帳號'], [224, '帳戶餘額'], [518, '幣別備註']]],
  [105, [[37, '活期存款'], [105, '4444444***444'], [266, '12.50'], [531, 'USD']]],
  [147, [[37, '【以下空白】']]],
];
const full = () => read([page(1, P1), page(2, P2)]);

console.log('dep_tcb.test');

t('parse: 台幣類 and 外幣類 accounts, balance only, 定存 term, ROC base date', () => {
  const st = D.byId('tcb').parse(full());
  assert.strictEqual(st.bank, 'tcb'); assert.strictEqual(st.closing, '2026-10-31');
  assert.deepStrictEqual(st.accounts.map((a) => [a.no, a.kind, a.ccy, a.opening, a.closing, a.rows.length]), [
    ['1111111***111', '存摺存款', 'TWD', null, 0, 0],
    ['2222222***222', '定期存款', 'TWD', null, 2468000, 0],
    ['3333333***333', '綜合存款', 'TWD', null, 41250, 0],
    ['4444444***444', '活期存款', 'USD', null, 12.5, 0]]);
  assert.deepStrictEqual(st.accounts[1].term, { start: '2026-03-04', end: '2027-03-04', rate: null });
});

t('reconcile: balance-only accounts are listed and not checked (a pass, not a failure)', () => {
  const r = D.reconcile(D.byId('tcb').parse(full()));
  assert.ok(r.ok); assert.ok(r.accounts.every((a) => a.ok && !a.checked));
});

t('detect: finds the 電子綜合對帳單 and not a credit-card bill', () => {
  assert.strictEqual(D.detect(full()).id, 'tcb');
  // the credit-card keys (banks.js): tcb-bank.com.tw, 2227-3131
  assert.strictEqual(D.detect({ text: nz('合作金庫銀行 信用卡 電子帳單 www.tcb-bank.com.tw 客服 (04)2227-3131') }), null);
});

t('放款 (loans) in the list are not deposits', () => {
  const loan = [[800, [[50, '房屋貸款'], [131, '5555555***555'], [292, '9,876,543.00']]], [810, [[50, '短期放款'], [131, '6666666***666'], [292, '1,111.00']]]];
  const st = D.byId('tcb').parse(read([page(1, P1.concat(loan)), page(2, P2)]));
  assert.deepStrictEqual(st.accounts.map((a) => a.no), ['1111111***111', '2222222***222', '3333333***333', '4444444***444']);
});

t('no accounts or no base date: throws', () => {
  assert.throws(() => D.byId('tcb').parse(read([page(1, P1.slice(0, 2))])), /找不到存款帳戶/);
  assert.throws(() => D.byId('tcb').parse(read([page(1, P1.slice(2))])), /找不到對帳單基準日/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
