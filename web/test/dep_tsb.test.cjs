// node test/dep_tsb.test.cjs — 台新 deposit parser on synthetic reads (names, numbers and accounts are made up)
const assert = require('assert');
const w = console.warn; console.warn = () => {};
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_tsb.js']);
console.warn = w;
const D = CC.deposit, tsb = D.byId('tsb');

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}

// 一行 = [[文字, 左緣, 右緣], …]；版面座標照真實對帳單
const line = (y, cells) => cells.map(([s, x, x1]) => ({ s, x, x1, w: x1 - x, y, h: 9 }));
// 核心的 read.text 已是 NFKC＋小寫；detect 再去空白
const asRead = (text) => ({ text: text.normalize('NFKC').toLowerCase() });
const txt = (items) => items.map((i) => i.s).join(' ');
const MAIN = '555000****1234', SUB = '555008****5678';

function build() {
  const items = [
    ...line(64, ['台', '新', '銀', '行', '綜', '合', '對', '帳', '單'].map((c, i) => [c, 40 + i * 12, 50 + i * 12])),
    ...line(87, [['資料期間：2026/10/01~2026/10/31', 40, 200]]),
    ...line(176, [['您在本行的Richart帳戶總覽', 40, 200]]),
    ...line(761, [['新臺幣帳戶概要區', 47, 122], ['現 值 參 考 日 : 2 0 2 6 / 1 0 / 3 1', 452, 548]]),
    ...line(780, [['帳號類別', 78, 113], ['帳戶號碼', 163, 198], ['帳戶餘額', 433, 468], ['備註', 509, 526]]),
    ...line(797, [['新臺幣活存_母帳戶', 50, 123], [MAIN, 150, 211], ['$1,500', 462, 486], ['Richart', 521, 545]]),
    ...line(814, [['新臺幣活存_子帳戶', 50, 123], [SUB, 150, 211], ['$80', 469, 486], ['Richart', 521, 545]]),
    ...line(261, [['新臺幣帳戶的往來明細', 49, 142]]),
    ...line(279, [['帳號', 75, 92], ['日期', 135, 152], ['摘要', 185, 203], ['支票號碼', 222, 257], ['支出金額', 272, 306], ['存入金額', 331, 366], ['帳戶餘額', 396, 430], ['備註', 489, 507]]),
    // 支出：金額右緣 317、餘額與備註併成一段
    ...line(296, [[MAIN, 53, 114], ['2026/10/05', 124, 163], ['轉帳', 177, 211], ['$300', 293, 317], ['$700 範例備註', 423, 510]]),
    ...line(313, [['ATM 123', 450, 542]]),                       // 備註折行
    // 存入：金額右緣 377
    ...line(320, [[MAIN, 53, 114], ['2026/10/27', 124, 163], ['轉入', 180, 208], ['$800', 353, 377], ['$1,500', 423, 446]]),
    ...line(361, [[SUB, 53, 114], ['2026/10/30', 124, 163], ['存款息', 181, 207], ['$5', 368, 377], ['$80', 429, 446]]),
    ...line(385, [['各產品訊息區', 269, 326]]),
  ];
  return { swapped: false, text: txt(items), pages: [{ num: 1, items }] };
}

(async () => {
  console.log('dep_tsb.test');

  await t('parse: parent and sub account, direction by column, wrapped 備註, opening backed out of the first row', () => {
    const st = tsb.parse(build());
    assert.strictEqual(st.bank, 'tsb');
    assert.strictEqual(st.closing, '2026-10-31');
    assert.strictEqual(st.accounts.length, 2);
    const [m, s] = st.accounts;
    assert.deepStrictEqual([m.no, m.kind, m.ccy, m.opening, m.closing], [MAIN, '活期儲蓄', 'TWD', 1000, 1500]);
    assert.deepStrictEqual(m.rows, [
      { date: '2026-10-05', desc: '轉帳', amount: -300, balance: 700, note: '範例備註 ATM 123' },
      { date: '2026-10-27', desc: '轉入', amount: 800, balance: 1500 }]);
    assert.deepStrictEqual([s.no, s.opening, s.closing, s.rows.length], [SUB, 75, 80, 1]);
  });

  await t('reconcile ok for both accounts; the summary balance is checked against the last row', () => {
    const st = tsb.parse(build());
    assert.strictEqual(D.reconcile(st).ok, true);
    st.accounts[0].closing = 1501;
    assert.match(D.reconcileAccount(st.accounts[0]).issue, /月底/);
  });

  await t('reconcile fails when a running balance is wrong', () => {
    const rd = build();
    rd.pages[0].items.find((i) => i.s === '$1,500' && i.x === 423).s = '$1,510';
    const r = D.reconcileAccount(tsb.parse(rd).accounts[0]);
    assert.strictEqual(r.ok, false);
    assert.match(r.issue, /第 2 筆/);
  });

  await t('an account with only a balance (no rows) has opening null and is not checked', () => {
    const rd = build();
    rd.pages[0].items = rd.pages[0].items.filter((i) => !(i.y === 361));
    const s = tsb.parse(rd).accounts[1];
    assert.deepStrictEqual([s.opening, s.closing, s.rows.length], [null, 80, 0]);
    assert.deepStrictEqual(D.reconcileAccount(s), { ok: true, checked: false });
  });

  await t('detect: own statement is tsb; a credit-card statement (same bank website and phone) is null', () => {
    assert.strictEqual(D.detect(asRead(build().text)), tsb);
    assert.strictEqual(D.detect(asRead('台新銀行信用卡帳單 www.taishinbank.com.tw 客服專線 02-2655-3355 本期應繳總額')), null);
  });

  await t('a detail row whose account is not in the summary throws (e.g. a foreign-currency account)', () => {
    const rd = build();
    rd.pages[0].items.push(...line(400, [['555009****9999', 53, 114], ['2026/10/30', 124, 163], ['存款息', 181, 207], ['$1', 368, 377], ['$9', 429, 446]]));
    assert.throws(() => tsb.parse(rd), /不在帳戶概要/);
  });

  await t('no account found throws', () => {
    assert.throws(() => tsb.parse({ swapped: false, text: '', pages: [{ num: 1, items: line(64, [['台新銀行綜合對帳單', 40, 200]]) }] }), /找不到存款帳戶/);
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
