// node test/dep_fubon.test.cjs — 台北富邦 deposit parser on synthetic reads (names, numbers and amounts are made up)
const assert = require('assert');
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_fubon.js']);
const D = CC.deposit;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}

// rows: [y, [[x, text], ...]] -> one page of items; text keeps the cells apart with spaces
const item = (s, x, y) => ({ s, x, x1: x + 4 * s.length, w: 4 * s.length, y, h: 9 });
const page = (num, rows) => ({ num, items: rows.flatMap(([y, cells]) => cells.map(([x, s]) => item(s, x, y))) });
const nz = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase(); // what the core does to read.text
const read = (pages) => ({ swapped: false, text: nz(pages.flatMap((p) => p.items.map((i) => i.s)).join(' ')), pages });

const HOLD = [
  [90, [[14, '資產持有明細']]],
  [110, [[14, '台幣存款']]],
  [120, [[21, '帳戶種類'], [74, '分行'], [131, '帳號'], [179, '幣別'], [208, '存單號碼'], [281, '餘額']]],
  [130, [[21, '活期存款'], [74, '甲分行'], [110, '00100100****11'], [178, 'TWD'], [297, '16,276.00']]],
  [140, [[21, '活期存款'], [74, '乙分行'], [110, '00200200****22'], [178, 'TWD'], [317, '0.00']]],
  [150, [[21, '定期存款'], [74, '甲分行'], [110, '00900900****33'], [178, 'TWD'], [287, '500,000.00 2026/01/01'], [387, '2027/01/01'], [448, '機動'], [495, '1.2340%'], [535, '到期轉活存']]],
  [160, [[14, '台幣存款總計'], [280, '1,016,276.00']]],
];
const TX = [
  [200, [[14, '當月交易明細']]],
  [210, [[14, '台幣活存']]],
  [220, [[47, '帳號'], [120, '日期'], [178, '摘要'], [265, '支出'], [388, '收入'], [511, '餘額']]],
  [230, [[26, '00100100****11'], [107, '2026/10/01'], [170, '承轉結餘'], [547, '12,345.00']]],
  [240, [[107, '2026/10/01'], [174, '定存息'], [275, '00900900330033'], [428, '1,111.00'], [547, '13,456.00']]],
  [250, [[107, '2026/10/05'], [174, '跨行轉出'], [290, '200.00'], [547, '13,256.00']]],
  [260, [[107, '2026/10/09'], [174, '薪資'], [428, '3,020.00'], [547, '16,276.00']]],
  [270, [[26, '00200200****22'], [107, '2026/10/01'], [170, '承轉結餘'], [566, '0.00']]],
  [290, [[14, '訊息公告']]],
];
const HEAD = [[94, [[363, '對帳單期間：2026/10/01~2026/10/31']]]];
const full = () => read([page(1, HEAD), page(2, HOLD.concat(TX))]);

console.log('dep_fubon.test');

t('parse: accounts, 承轉結餘 as opening, rows with direction and running balance, 定存 term', () => {
  const st = D.byId('fubon').parse(full());
  assert.strictEqual(st.bank, 'fubon'); assert.strictEqual(st.closing, '2026-10-31');
  assert.deepStrictEqual(st.accounts.map((a) => [a.no, a.kind, a.ccy, a.opening, a.closing, a.rows.length]), [
    ['00100100****11', '活期存款', 'TWD', 12345, 16276, 3],
    ['00200200****22', '活期存款', 'TWD', 0, 0, 0],
    ['00900900****33', '定期存款', 'TWD', null, 500000, 0]]);
  // 摘要 is the first text; what follows it (the 定存 the interest came from) is the 備註
  assert.deepStrictEqual(st.accounts[0].rows.map((r) => [r.date, r.desc, r.amount, r.balance, r.note]), [
    ['2026-10-01', '定存息', 1111, 13456, '00900900330033'],
    ['2026-10-05', '跨行轉出', -200, 13256, undefined],
    ['2026-10-09', '薪資', 3020, 16276, undefined]]);
  assert.deepStrictEqual(st.accounts[2].term, { start: '2026-01-01', end: '2027-01-01', rate: 1.234 });
});

t('reconcile: every account passes; a wrong running balance fails', () => {
  const st = D.byId('fubon').parse(full());
  assert.ok(D.reconcile(st).ok);
  assert.deepStrictEqual(D.reconcile(st).accounts.map((a) => a.checked), [true, true, false]);
  const bad = JSON.parse(JSON.stringify(st)); bad.accounts[0].rows[1].balance = 16000;
  assert.ok(!D.reconcileAccount(bad.accounts[0]).ok);
});

t('a misprinted amount is caught (the balance delta does not match, so the column direction stays)', () => {
  const pg = full();
  pg.pages[1].items.find((i) => i.s === '200.00').s = '250.00';
  const st = D.byId('fubon').parse(pg);
  assert.ok(!D.reconcileAccount(st.accounts[0]).ok);
});

t('detect: finds 富邦 deposit statements and not a credit-card bill or an unrelated page', () => {
  assert.strictEqual(D.detect(full()).id, 'fubon');
  // the credit-card keys (banks.js): fubon.com, 8751-1313
  assert.strictEqual(D.detect({ text: nz('台北富邦銀行 信用卡 電子帳單 www.fubon.com 客服 02-8751-1313') }), null);
  assert.strictEqual(D.detect({ text: nz('對帳單基準日：115/10/31') }), null); // 合庫's key alone is not enough
});

t('one foreign account number with two currencies (USD + JPY): kept apart, each with its own 承轉結餘 (layout guessed, no real sample)', () => {
  const fx = [
    [90, [[14, '資產持有明細']]],
    [130, [[21, '活期存款'], [74, '甲分行'], [110, '00500500****44'], [178, 'USD'], [297, '121.75']]],
    [140, [[21, '活期存款'], [74, '甲分行'], [110, '00500500****44'], [178, 'JPY'], [297, '7,333.00']]],
    [200, [[14, '當月交易明細']]],
    [210, [[14, '外幣活存']]],
    [220, [[47, '帳號'], [100, '幣別'], [120, '日期'], [178, '摘要'], [265, '支出'], [388, '收入'], [511, '餘額']]],
    [230, [[26, '00500500****44'], [88, 'USD'], [107, '2026/10/01'], [170, '承轉結餘'], [547, '101.25']]],
    [240, [[88, 'USD'], [107, '2026/10/07'], [174, '利息'], [428, '20.50'], [547, '121.75']]],
    [250, [[26, '00500500****44'], [88, 'JPY'], [107, '2026/10/01'], [170, '承轉結餘'], [547, '7,654.00']]],
    [260, [[88, 'JPY'], [107, '2026/10/08'], [174, '轉出'], [290, '321.00'], [547, '7,333.00']]],
  ];
  const st = D.byId('fubon').parse(read([page(1, HEAD), page(2, fx)]));
  assert.deepStrictEqual(st.accounts.map((a) => [a.ccy, a.opening, a.closing, a.rows.map((r) => r.amount)]), [
    ['USD', 101.25, 121.75, [20.5]], ['JPY', 7654, 7333, [-321]]]);
  assert.ok(D.reconcile(st).ok);
});

t('參考匯率: the printed month-end rates, wrapped over two lines, the next numbered note not glued on (values made up)', () => {
  const RATES = [
    [600, [[35, '*對帳單所示之參考匯率為外幣折合台幣之匯率，係以本對帳單基準日當月本行最後一個營業日日終掛牌買匯匯率為準。']]],
    [610, [[35, '*外幣幣別參考匯率：AUD 澳幣 11.1111; USD 美金 22.2222; JPY 日圓']]],
    [620, [[35, '0.3333; ZAR 南非幣 4.4444; CNY 人民幣 5.5555']]],
    [630, [[14, '4.'], [35, '富邦簽帳金融卡享有Visa/Mastercard刷卡功能']]],
  ];
  const st = D.byId('fubon').parse(read([page(1, HEAD), page(2, HOLD.concat(TX, RATES))]));
  assert.deepStrictEqual(st.rates, { AUD: 11.1111, USD: 22.2222, JPY: 0.3333, ZAR: 4.4444, CNY: 5.5555 });
  assert.ok(!('rates' in D.byId('fubon').parse(full())), 'no rate table: no rates (never an empty object)');
});

t('no accounts or no period: throws instead of returning an empty statement', () => {
  assert.throws(() => D.byId('fubon').parse(read([page(1, HEAD)])), /找不到存款帳戶/);
  assert.throws(() => D.byId('fubon').parse(read([page(1, HOLD)])), /找不到對帳單期間/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
