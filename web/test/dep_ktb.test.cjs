// node test/dep_ktb.test.cjs — 京城銀行 綜合對帳單 parser on synthetic reads (all numbers are made up)
const assert = require('assert');
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_ktb.js']);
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

const HEAD = [[105, [[92, '您於115年10月30日止與本行往來情形如下']]]];
const HDR = (y) => [y, [[118, '帳戶類別'], [230, '帳號'], [315, '幣別'], [385, '存單起迄日'], [475, '餘額']]];
const TWD = [
  [181, [[87, '台幣存(放)款']]], [196, [[87, '往來帳戶摘要：']]], HDR(214),
  [227, [[87, '存摺存款'], [177, '00100XXXX111'], [317, 'TWD'], [493, '0.00']]],
  [235, [[87, '定期存款'], [177, '00200XXXX222'], [317, 'TWD'], [385, '115/01/01~116/01/01'], [493, '500,000.00*']]],
  [241, [[95, '註： 台幣餘額後加註『*』：代表有定期性存款有提供質借或質權或擔保。']]],
];
const FX = [
  [267, [[87, '外幣存(放)款']]], [282, [[87, '往來帳戶摘要：']]], HDR(300),
  [313, [[87, '外匯活期存款'], [200, '00300XXXX333'], [330, 'USD'], [493, '88.25']]],
];
const MERGE = [[339, [[87, '【各項業務之權益異動事項公告】']]], [379, [[85, '永豐銀行及京城銀行經雙方董事會決議通過合併案']]]];
const full = () => read([page(1, HEAD.concat(TWD, FX, MERGE))]);

console.log('dep_ktb.test');

t('parse: 台幣 and 外幣 sections, balance only, pledged 定存 (*) and its term, ROC date from 您於…止', () => {
  const st = D.byId('ktb').parse(full());
  assert.strictEqual(st.bank, 'ktb'); assert.strictEqual(st.closing, '2026-10-30');
  assert.deepStrictEqual(st.accounts.map((a) => [a.no, a.kind, a.ccy, a.opening, a.closing, a.rows.length]), [
    ['00100XXXX111', '存摺存款', 'TWD', null, 0, 0],
    ['00200XXXX222', '定期存款', 'TWD', null, 500000, 0],
    ['00300XXXX333', '外匯活期存款', 'USD', null, 88.25, 0]]);
  assert.deepStrictEqual(st.accounts[1].term, { start: '2026-01-01', end: '2027-01-01', rate: null });
});

t('reconcile: balance-only accounts pass without being checked', () => {
  const r = D.reconcile(D.byId('ktb').parse(full()));
  assert.ok(r.ok); assert.ok(r.accounts.every((a) => !a.checked));
});

t('detect: finds the 往來帳戶摘要 layout and not a credit-card bill', () => {
  assert.strictEqual(D.detect(full()).id, 'ktb');
  assert.strictEqual(D.detect({ text: nz('京城銀行 信用卡 電子帳單 www.ktb.com.tw 永豐銀行 合併') }), null); // the merger notice alone is no key
});

t('放款 (loans) in the list are not deposits', () => {
  const loan = [[250, [[87, '房屋貸款'], [177, '00400XXXX444'], [317, 'TWD'], [493, '3,456,789.00']]], [258, [[87, '短期放款'], [177, '00500XXXX555'], [317, 'TWD'], [493, '6,543.21']]]];
  const st = D.byId('ktb').parse(read([page(1, HEAD.concat(TWD, loan, FX))]));
  assert.deepStrictEqual(st.accounts.map((a) => a.no), ['00100XXXX111', '00200XXXX222', '00300XXXX333']);
});

t('no accounts or no date: throws', () => {
  assert.throws(() => D.byId('ktb').parse(read([page(1, HEAD.concat(MERGE))])), /找不到存款帳戶/);
  assert.throws(() => D.byId('ktb').parse(read([page(1, TWD)])), /找不到對帳日期/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
