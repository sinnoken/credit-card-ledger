// node test/dep_nextbank.test.cjs — 將來銀行 綜合對帳單 parser on synthetic reads (all numbers and names are made up)
const assert = require('assert');
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_nextbank.js']);
const D = CC.deposit;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}
// rows: [y, [[x, text], ...]]; widths roughly as printed (4 pt per character)
const item = (s, x, y) => ({ s, x, x1: x + 4 * s.length, w: 4 * s.length, y, h: 9 });
const page = (num, rows) => ({ num, items: rows.flatMap(([y, cells]) => cells.map(([x, s]) => item(s, x, y))) });
const nz = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase(); // what the core does to read.text
const read = (pages) => ({ swapped: false, text: nz(pages.flatMap((p) => p.items.map((i) => i.s)).join(' ')), pages });

const COVER = [
  [40, [[50, '將來銀行，開啟你的將來']]], [60, [[50, '2026年11月綜合對帳單']]], [70, [[50, '帳單期間 2026/11/01~2026/11/30']]],
  [80, [[50, '臺外幣存款'], [150, 'NT$1,234,587']]],
];
const OVERVIEW = [
  [100, [[52, '臺外幣帳戶總覽']]],
  [110, [[61, '帳戶號碼'], [140, '幣別'], [222, '原幣別金額'], [329, '參考折新臺幣匯率'], [452, '新臺幣參考金額']]],
  // an account's number sits on the middle row of its currencies: USD (no number) belongs to 0002 below, not to 0001
  [120, [[44, '123456****0001'], [139, 'TWD'], [264, '12,345'], [388, '1.0000'], [503, '12,345']]],
  [130, [[140, 'USD'], [279, '10.50'], [383, '32.0000'], [531, '336']]],
  [140, [[44, '123456****0002'], [141, 'EUR'], [279, '2.25'], [383, '36.0000'], [531, '81']]],
  [145, [[142, 'JPY'], [292, '100'], [388, '0.2000'], [531, '20']]],
  [150, [[43, '註：參考折新臺幣匯率為每月最後一天的關帳匯率']]],
];
const HDR = (y) => [y, [[49, '交易日期'], [117, '摘要'], [184, '收入'], [245, '支出'], [305, '餘額'], [434, '備註']]];
const TWD_TX = [
  [160, [[52, '新臺幣帳戶明細']]],
  [170, [[43, '帳號：123456****0001'], [144, '｜'], [160, 'TWD'], [188, '｜'], [204, '新臺幣餘額：NT$12,345']]],
  HDR(180),
  [190, [[109, '上期餘額'], [303, '9,000']]],
  [200, [[53, '11/05'], [109, '利息存入'], [201, '45'], [303, '9,045'], [346, 'AAACT11111XYZ']]],
  [210, [[346, '轉入自(甲銀行 000-']]],
  [220, [[53, '11/10'], [117, '轉入'], [194, '4,300'], [303, '13,345']]],
  [230, [[344, '00000000001);FT00001ABC']]],
  [240, [[53, '11/20'], [117, '轉出'], [245, '-1,000'], [303, '12,345']]],
];
const FX_TX = [
  [260, [[52, '外幣帳戶明細']]],
  [270, [[43, '帳號：123456****0002'], [144, '｜'], [160, 'USD'], [186, '｜'], [202, '美元餘額：10.50']]], HDR(280),
  [290, [[43, '帳號：123456****0002'], [144, '｜'], [160, 'EUR'], [184, '｜'], [201, '歐元餘額：2.25']]], HDR(300),
  [305, [[43, '帳號：123456****0002'], [144, '｜'], [160, 'JPY'], [182, '｜'], [198, '日圓餘額：100']]], HDR(310),
];
const POCKETS = [
  [320, [[56, '活存口袋明細'], [407, '新臺幣參考總額：NT$5,000']]],
  [330, [[52, '我的旅行口袋']]],
  [340, [[43, '序號：00011'], [102, '｜'], [118, '開立日期：2025/01/01'], [217, '｜'], [233, '餘額：NT$5,000']]],
  [350, [[45, '本月無交易紀錄']]],
  [370, [[56, '定存口袋明細'], [357, '新臺幣參考總額：NT$1,216,805']]],
  [380, [[52, '我的存錢口袋']]],
  [390, [[43, '定存單號：123456****0003'], [161, '｜'], [177, '幣別：TWD']]],
  [400, [[101, '存款期間'], [230, '年利率'], [335, '本金'], [413, '領息方式'], [488, '續存方式']]],
  [410, [[66, '2026/01/15~2027/01/15'], [217, '1.7000%固定'], [347, '1,216,805'], [413, '按月付息'], [492, '不續存']]],
  [420, [[43, '*若定存口袋到期或中途解約，當月對帳單將不呈現。']]],
  [440, [[56, 'N點'], [481, '總點數：12']]],
];
const full = () => read([page(1, COVER), page(2, OVERVIEW.concat(TWD_TX)), page(3, FX_TX.concat(POCKETS))]);
const P = () => D.byId('nextbank');

console.log('dep_nextbank.test');

t('parse: 帳單期間 end is the closing date; TWD transactions, foreign balances, a 活存口袋 and a 定存口袋', () => {
  const st = P().parse(full());
  assert.strictEqual(st.bank, 'nextbank'); assert.strictEqual(st.closing, '2026-11-30');
  assert.deepStrictEqual(st.accounts.map((a) => [a.no, a.kind, a.ccy, a.opening, a.closing, a.rows.length]), [
    ['123456****0001', '活期存款', 'TWD', 9000, 12345, 3],
    ['123456****0002', '外幣活期存款', 'USD', null, 10.5, 0],
    ['123456****0002', '外幣活期存款', 'EUR', null, 2.25, 0],
    ['123456****0002', '外幣活期存款', 'JPY', null, 100, 0],
    ['00011', '活存口袋', 'TWD', null, 5000, 0],
    ['123456****0003', '定存口袋', 'TWD', null, 1216805, 0]]);
  assert.deepStrictEqual(st.accounts.map((a) => D.accountName('nextbank', '將來銀行', a, {})),
    ['將來銀行0001', '將來銀行0002(USD)', '將來銀行0002(EUR)', '將來銀行0002(JPY)', '將來銀行我的旅行口袋', '將來銀行我的存錢口袋']);
  // 備註: on the row, or wrapped around it (the line above opens a bracket that the line below closes)
  assert.deepStrictEqual(st.accounts[0].rows, [
    { date: '2026-11-05', desc: '利息存入', amount: 45, balance: 9045, note: 'AAACT11111XYZ' },
    { date: '2026-11-10', desc: '轉入', amount: 4300, balance: 13345, note: '轉入自(甲銀行 000-00000000001);FT00001ABC' },
    { date: '2026-11-20', desc: '轉出', amount: -1000, balance: 12345 }]);
  assert.deepStrictEqual(st.accounts[5].term, { start: '2026-01-15', end: '2027-01-15', rate: 1.7 });
  assert.strictEqual(st.warn, undefined);
  assert.deepStrictEqual(st.rates, { USD: 32, EUR: 36, JPY: 0.2 });   // 總覽's 參考折新臺幣匯率, TWD left out
});

t('reconcile: the TWD account adds up; balance-only accounts pass unchecked', () => {
  const r = D.reconcile(P().parse(full()));
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepStrictEqual(r.accounts.map((a) => a.checked), [true, false, false, false, false, false]);
});

t('a wrong running balance is a mismatch, not a silent pass', () => {
  const bad = TWD_TX.map(([y, c]) => [y, c.map(([x, s]) => [x, s === '13,345' ? '13,346' : s])]);
  const st = P().parse(read([page(1, COVER), page(2, OVERVIEW.concat(bad)), page(3, FX_TX.concat(POCKETS))]));
  assert.ok(!D.reconcile(st).ok);
});

t('the 臺外幣存款 total must equal the accounts at the printed 新臺幣參考金額; a gap is a warning', () => {
  const off = COVER.map(([y, c]) => [y, c.map(([x, s]) => [x, s === 'NT$1,234,587' ? 'NT$1,234,588' : s])]);
  const st = P().parse(read([page(1, off), page(2, OVERVIEW.concat(TWD_TX)), page(3, FX_TX.concat(POCKETS))]));
  assert.match(st.warn, /臺外幣存款/);
});

t('an account in 總覽 with no 明細 of the same currency and amount (or the other way round): a warning', () => {
  const ov = OVERVIEW.map(([y, c]) => [y, c.map(([x, s]) => [x, s === '10.50' ? '10.60' : s])]);
  const st = P().parse(read([page(1, COVER), page(2, ov.concat(TWD_TX)), page(3, FX_TX.concat(POCKETS))]));
  assert.match(st.warn, /USD/);
  const noJpy = P().parse(read([page(1, COVER), page(2, OVERVIEW.concat(TWD_TX)), page(3, FX_TX.slice(0, -2).concat(POCKETS))]));
  assert.match(noJpy.warn, /JPY/);
  assert.ok(!noJpy.accounts.some((a) => a.ccy === 'JPY'));
});

t('a 定存 without a name line of its own does not take the name of the 活存 pocket before it', () => {
  const st = P().parse(read([page(1, COVER), page(2, OVERVIEW.concat(TWD_TX)), page(3, FX_TX.concat(POCKETS.filter(([y]) => y !== 380)))]));
  assert.deepStrictEqual(st.accounts.slice(-2).map((a) => a.name), ['我的旅行口袋', undefined]);
});

t('a wrapped 備註 left over when the section ends goes to the last row, not to the next account', () => {
  const tail = TWD_TX.concat([[250, [[346, '轉出至(乙銀行 000-']]]]);
  const st = P().parse(read([page(1, COVER), page(2, OVERVIEW.concat(tail)), page(3, FX_TX.concat(POCKETS))]));
  assert.strictEqual(st.accounts[0].rows[2].note, '轉出至(乙銀行 000-');
  assert.ok(st.accounts.slice(1).every((a) => a.rows.every((r) => !r.note)));
  // the same when the transactions are the last thing in the file
  const end = P().parse(read([page(1, COVER), page(2, OVERVIEW.concat(tail))]));
  assert.strictEqual(end.accounts[0].rows[2].note, '轉出至(乙銀行 000-');
});

t('rows take the year of the period: a December statement keeps December 2026', () => {
  const dec = COVER.map(([y, c]) => [y, c.map(([x, s]) => [x, s.replace('2026/11/01~2026/11/30', '2026/12/01~2026/12/31')])]);
  const tx = TWD_TX.map(([y, c]) => [y, c.map(([x, s]) => [x, s.replace(/^11\//, '12/')])]);
  const st = P().parse(read([page(1, dec), page(2, OVERVIEW.concat(tx)), page(3, FX_TX.concat(POCKETS))]));
  assert.deepStrictEqual(st.accounts[0].rows.map((r) => r.date), ['2026-12-05', '2026-12-10', '2026-12-20']);
});

t('detect: finds the 將來銀行 layout and not a credit-card bill or another bank', () => {
  assert.strictEqual(D.detect(full()).id, 'nextbank');
  assert.strictEqual(D.detect({ text: nz('將來銀行 信用卡 電子帳單') }), null);
});

t('no period or no accounts: throws', () => {
  assert.throws(() => P().parse(read([page(1, COVER.slice(0, 2))])), /帳單期間/);
  assert.throws(() => P().parse(read([page(1, COVER)])), /帳戶/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
