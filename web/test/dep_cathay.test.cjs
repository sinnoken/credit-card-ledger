// node test/dep_cathay.test.cjs — 國泰世華 綜合月對帳單 parser on synthetic reads (all names, numbers and accounts are made up)
const assert = require('assert');
const w = console.warn; console.warn = () => {};
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_cathay.js']);
console.warn = w;
const D = CC.deposit;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}
// rows: [y, [[x0, x1, text], ...]] with the real layout's columns
const page = (num, rows) => ({ num, items: rows.flatMap(([y, cells]) => cells.map(([x, x1, s]) => ({ s, x, x1, w: x1 - x, y, h: 9 }))) });
const nz = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase(); // what the core does to read.text
const read = (pages) => ({ swapped: false, text: nz(pages.flatMap((p) => p.items.map((i) => i.s)).join(' ')), pages });

const COVER = [
  [40, [[30, 208, '國泰世華銀行綜合月對帳單'], [429, 565, '2026/11/01 ~ 2026/11/30']]],
  [80, [[282, 341, '帳戶總覽']]],
  [100, [[302, 345, '台幣存款'], [505, 550, '1,414,671']]],
];
const HOLD = [
  [40, [[282, 341, '持有明細']]],
  [60, [[41, 86, '台幣存款'], [306, 382, '餘額 1,414,671'], [465, 554, '相較上月 +0.10%']]],
  [70, [[29, 77, '活期存款']]],
  [80, [[54, 85, '帳戶類別'], [135, 166, '帳戶號碼'], [237, 252, '分行'], [336, 368, '帳戶餘額'], [438, 454, '備註'], [511, 542, '交易明細']]],
  [90, [[46, 93, '綜合活期存款'], [126, 174, '123456****01'], [229, 260, '甲分行'], [386, 405, '3,560']]],
  [100, [[54, 85, '數位存款'], [126, 174, '123456****02'], [233, 256, '營業部'], [401, 405, '0']]],
  [110, [[104, 120, '合計'], [387, 406, '3,560']]],
  [130, [[29, 77, '定期存款']]],
  [140, [[49, 80, '帳戶類別'], [116, 147, '帳戶號碼'], [196, 212, '分行'], [283, 314, '帳戶餘額'], [360, 399, '定存開戶日'], [414, 453, '定存到期日'], [471, 502, '定存利率'], [532, 548, '備註']]],
  [150, [[41, 88, '綜合定期存款'], [108, 156, '123456****03'], [188, 220, '甲分行'], [317, 351, '1,111,111'], [358, 399, '2026/01/05'], [412, 453, '2027/01/05'], [465, 507, '機動1.700%']]],
  [160, [[41, 88, '綜合定期存款'], [108, 156, '123456****04'], [188, 220, '甲分行'], [317, 351, '300,000'], [358, 399, '2026/03/05'], [412, 453, '2027/03/05'], [465, 507, '機動1.650%']]],
  [170, [[104, 120, '合計'], [317, 351, '1,411,111']]],
  [190, [[41, 86, '外幣存款'], [306, 383, '餘額折合台幣 0']]],
  [200, [[29, 77, '活期存款']]],
  [210, [[52, 84, '帳戶類別'], [126, 157, '帳戶號碼'], [214, 229, '分行'], [288, 304, '幣別'], [370, 402, '帳戶餘額'], [468, 484, '備註'], [521, 552, '交易明細']]],
  [220, [[37, 99, '外匯綜合活期存款'], [118, 166, '123456****05'], [206, 237, '甲分行'], [295, 298, '-'], [442, 445, '-']]],
  [230, [[81, 143, '合計（折合台幣）'], [444, 449, '0']]],
];
const TX = [
  [40, [[282, 341, '交易明細']]],
  [60, [[41, 86, '活期存款'], [458, 554, '帳號 123456****01']]],
  [70, [[51, 67, '日期'], [132, 164, '交易說明'], [229, 245, '幣別'], [304, 319, '提出'], [393, 409, '存入'], [498, 514, '餘額']]],
  [80, [[38, 79, '2026/11/05'], [88, 119, '定存轉息'], [229, 246, 'TWD'], [426, 446, '1,417'], [536, 555, '3,417']]],
  [90, [[38, 79, '2026/11/06'], [88, 119, '提款'], [229, 246, 'TWD'], [300, 320, '300'], [536, 555, '3,117']]],
  [100, [[38, 79, '2026/11/07'], [88, 119, '定存轉息'], [229, 246, 'TWD'], [430, 446, '443'], [536, 555, '3,560']]],
  [120, [[41, 109, '本行重要訊息']]],
];
const full = () => read([page(1, COVER), page(2, HOLD), page(3, TX)]);
const P = () => D.byId('cathay');

console.log('dep_cathay.test');

t('parse: period end, 活期 and 定期 accounts with 定存 terms, a 外幣 account holding nothing left out', () => {
  const st = P().parse(full());
  assert.strictEqual(st.bank, 'cathay'); assert.strictEqual(st.closing, '2026-11-30');
  assert.deepStrictEqual(st.accounts.map((a) => [a.no, a.kind, a.ccy, a.opening, a.closing, a.rows.length]), [
    ['123456****01', '綜合活期存款', 'TWD', 2000, 3560, 3],
    ['123456****02', '數位存款', 'TWD', null, 0, 0],
    ['123456****03', '綜合定期存款', 'TWD', null, 1111111, 0],
    ['123456****04', '綜合定期存款', 'TWD', null, 300000, 0]]);
  assert.deepStrictEqual(st.accounts[2].term, { start: '2026-01-05', end: '2027-01-05', rate: 1.7 });
  assert.strictEqual(st.warn, undefined);
});

t('transactions: 提出 negative, 存入 positive (by column), 月初 worked back from the first row; the account adds up', () => {
  const st = P().parse(full());
  assert.deepStrictEqual(st.accounts[0].rows, [
    { date: '2026-11-05', desc: '定存轉息', amount: 1417, balance: 3417 },
    { date: '2026-11-06', desc: '提款', amount: -300, balance: 3117 },
    { date: '2026-11-07', desc: '定存轉息', amount: 443, balance: 3560 }]);
  assert.ok(D.reconcile(st).ok, JSON.stringify(D.reconcile(st)));
});

t('a wrong running balance or a 持有明細 balance that the rows do not reach is a mismatch', () => {
  const bad = TX.map(([y, c]) => [y, c.map(([x, x1, s]) => [x, x1, s === '3,117' ? '3,118' : s])]);
  assert.ok(!D.reconcile(P().parse(read([page(1, COVER), page(2, HOLD), page(3, bad)]))).ok);
  const hold = HOLD.map(([y, c]) => [y, c.map(([x, x1, s]) => [x, x1, s === '3,560' && y === 90 ? '3,561' : s])]);
  assert.ok(!D.reconcile(P().parse(read([page(1, COVER), page(2, hold), page(3, TX)]))).ok);
});

t('the 台幣存款 total must equal the TWD accounts; a gap is a warning', () => {
  const off = HOLD.map(([y, c]) => [y, c.map(([x, x1, s]) => [x, x1, s === '餘額 1,414,671' ? '餘額 1,414,672' : s])]);
  assert.match(P().parse(read([page(1, COVER), page(2, off), page(3, TX)])).warn, /台幣存款/);
});

t('交易明細 of an account 持有明細 does not list as TWD (e.g. a 外幣 section): a warning, never rows dropped in silence', () => {
  const fx = TX.slice(0, -1).concat([[110, [[41, 86, '外幣活期存款'], [458, 554, '帳號 123456****05']]], [115, [[38, 79, '2026/11/09'], [88, 119, '匯入'], [229, 246, 'USD'], [426, 446, '10.00'], [536, 555, '10.00']]], TX[TX.length - 1]]);
  const st = P().parse(read([page(1, COVER), page(2, HOLD), page(3, fx)]));
  assert.match(st.warn, /123456\*\*\*\*05/);
  assert.strictEqual(st.accounts[0].rows.length, 3);                                 // the TWD rows are still read
});

t('detect: finds the 綜合月對帳單 and not a 國泰世華 credit-card bill', () => {
  assert.strictEqual(D.detect(full()).id, 'cathay');
  assert.strictEqual(D.detect({ text: nz('國泰世華銀行 信用卡帳單 本期應繳總額') }), null);
});

t('no period or no accounts: throws', () => {
  assert.throws(() => P().parse(read([page(1, COVER.slice(1)), page(2, HOLD)])), /帳單期間/);
  assert.throws(() => P().parse(read([page(1, COVER)])), /帳戶/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
