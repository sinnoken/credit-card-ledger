// node test/bank_cathay.test.cjs — 國泰世華 credit-card statement parser on synthetic reads (all names and numbers are made up)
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

// page 1: the labels are in an encoded font (unreadable); the first date is the 結帳日, the next the 繳款截止日
const P1 = [
  [40, [[232, 343, '信用卡帳單 115年12月']]],
  [60, [[320, 355, 'ĀÂÞÞÞÂĀêĀó']]],
  [234, [[222, 274, '115/12/02'], [536, 572, '43,210']]],
  [265, [[222, 274, '115/12/20']]],
  [300, [[40, 100, '小樹點(信用卡)'], [220, 225, '0']]],
];
const P2 = [
  [40, [[30, 120, '您本月消費明細如下：']]],
  [50, [[35, 82, '新臺幣TWD'], [140, 154, '1,200'], [203, 217, '1,200'], [274, 296, '2,345'], [374, 378, '0'], [429, 434, '0'], [500, 505, '0'], [563, 585, '2,345']]],
  [60, [[38, 63, '消費日'], [119, 153, '交易說明'], [289, 331, '新臺幣金額'], [342, 359, '卡號'], [447, 464, '幣別']]],
  [70, [[40, 61, '11/20'], [84, 105, '11/21'], [119, 178, '感謝您以帳戶繳款'], [305, 331, '-1,200'], [341, 360, '0001'], [446, 465, 'TWD']]],
  [80, [[40, 61, '11/25'], [84, 105, '11/26'], [119, 170, '範例商店'], [311, 331, '2,000'], [341, 360, '0001'], [418, 430, 'TW'], [446, 465, 'TWD']]],
  [90, [[40, 61, '11/28'], [84, 105, '12/01'], [119, 190, 'SAMPLE SHOP'], [311, 331, '345'], [341, 360, '0001'], [418, 430, 'US'], [446, 465, 'USD'], [508, 530, '10.50'], [551, 577, '11/30']]],
  [100, [[119, 170, '正卡本期消費'], [311, 331, '1,145']]],
  [110, [[119, 170, '本期應繳總額'], [311, 331, '2,345']]],
  [120, [[120, 231, '-----------------END-----------------']]],
  [130, [[49, 578, '您的新臺幣帳款將於 115/12/20 (遇假日順延)之次一營業日自013-000000****00帳號扣款2,345元整']]],
  [140, [[49, 400, '欲了解CUBE卡消費與回饋資訊，請至本行CUBE App查詢！還沒有國泰世華CUBE App嗎？']]],
  [150, [[322, 581, '●ATM轉帳繳款：選擇「國泰世華信用卡費」']]],
];
const full = () => read([page(1, P1), page(2, P2)]);
const P = () => B.byId('cathay');

console.log('bank_cathay.test');

t('parse: 結帳日 and 繳款截止日 from page 1, 上期 and 本期應繳 from the 新臺幣 totals line, every dated row', () => {
  const st = P().parse(full());
  assert.deepStrictEqual([st.closing, st.due, st.prev, st.cur], ['2026-12-02', '2026-12-20', 1200, 2345]);
  assert.deepStrictEqual(st.rows.map((r) => [r.date, r.post, r.desc, r.amount, r.last4]), [
    ['2026-11-20', '2026-11-21', '感謝您以帳戶繳款', -1200, '0001'],
    ['2026-11-25', '2026-11-26', '範例商店', 2000, '0001'],
    ['2026-11-28', '2026-12-01', 'SAMPLE SHOP', 345, '0001']]);
  assert.ok(CC.reconcile(st).ok, JSON.stringify(CC.reconcile(st)));
});

t('a 結帳日 outside the title month is not taken (the first date on page 1 must be in it)', () => {
  const p1 = P1.map(([y, c]) => [y, c.map(([x, x1, s]) => [x, x1, s === '115/12/02' ? '115/11/02' : s])]);
  assert.throws(() => P().parse(read([page(1, p1), page(2, P2)])), /結帳日/);
});

t('detect: 國泰世華 card bill; not the 國泰世華 deposit statement', () => {
  assert.strictEqual(B.detect(full()).id, 'cathay');
  assert.strictEqual(B.detect({ text: '國泰世華銀行綜合月對帳單 持有明細 定存開戶日' }), null);
});

t('no totals line: throws', () => {
  assert.throws(() => P().parse(read([page(1, P1), page(2, P2.filter(([y]) => y !== 50))])), /上期／本期/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
