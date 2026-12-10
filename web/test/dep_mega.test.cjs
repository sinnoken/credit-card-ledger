// node test/dep_mega.test.cjs — 兆豐 deposit parser on synthetic reads (names, numbers and accounts are made up)
const assert = require('assert');
const w = console.warn; console.warn = () => {};
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_mega.js']);
console.warn = w;
const D = CC.deposit, mega = D.byId('mega');

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}

// 一行 = [[文字, 左緣, 右緣], …]；版面座標照真實對帳單
const line = (y, cells) => cells.map(([s, x, x1]) => ({ s, x, x1, w: x1 - x, y, h: 9 }));
const TWDNO = '55500001234', USDNO = '55500005678';
const head = [
  ...line(65, [['兆豐銀行對帳單', 250, 340]]),
  ...line(244, [['您於本行的帳戶總覽', 262, 333]]),
  ...line(258, [['截至 115/10/31 為止', 264, 331]]),
  ...line(295, [['帳號', 55, 71], ['幣別', 172, 188], ['存款種類', 281, 313], ['存款餘額', 399, 430], ['往來分行', 516, 548]]),
  ...line(309, [[TWDNO, 41, 85], ['新台幣', 168, 192], ['活期儲蓄', 281, 313], ['1,200.00', 397, 432], ['範例分行', 516, 548]]),
  ...line(322, [[USDNO, 41, 85], ['美金', 172, 188], ['外幣活存', 281, 313], ['0.00', 408, 421], ['範例分行', 516, 548]]),
  ...line(346, [['您於本行帳戶資產交易明細', 250, 345]]),
  ...line(360, [['交易期間: 115/10/01 至 115/10/31', 243, 352]]),
  ...line(384, [['存摺存款／消費明細', 262, 333]]),
];
// 核心的 read.text 已是 NFKC＋小寫；detect 再去空白
const asRead = (text) => ({ text: text.normalize('NFKC').toLowerCase() });
const txt = (items) => items.map((i) => i.s).join(' ');

// 月底餘額列的餘額在 361–397 欄
function build() {
  const items = [...head,
    ...line(411, [['新台幣', 17, 41], [TWDNO, 57, 101], ['1,000.00', 361, 397], ['115/09 月底餘額', 466, 521]]),
    ...line(425, [['新台幣', 17, 41], [TWDNO, 57, 101], ['1151001', 116, 143], ['購物', 217, 241], ['300.00', 265, 293], ['700.00', 361, 397], ['兆豐銀行', 477, 509], ['1151001(07:35:53)', 534, 593]]),
    ...line(438, [['新台幣', 17, 41], [TWDNO, 57, 101], ['1151021', 116, 143], ['利', 217, 225], ['息', 233, 241], ['500.00', 318, 340], ['1,200.00', 361, 397], ['1151021', 550, 577]]),
    ...line(465, [['美金', 21, 37], [USDNO, 57, 101], ['0.00', 372, 386], ['** 本月無交易明細 **', 456, 531]]),
  ];
  return { swapped: false, text: txt(items), pages: [{ num: 1, items }] };
}

(async () => {
  console.log('dep_mega.test');

  await t('a row without a balance (次日帳 *, e.g. an incoming 轉帳) is still a row; its 備註 keeps the sender account whole', () => {
    const r = build();
    const extra = line(431, [['新台幣', 17, 41], [TWDNO, 57, 101], ['1151015', 115, 142], ['*', 176, 180], ['轉', 216, 224], ['帳', 232, 240], ['250.00', 314, 341], ['012-0000123456789012 1151015(10:20:30)', 454, 593]]);
    // the next row's balance includes it: 700 + 250 + 500 = 1,450
    r.pages[0].items = r.pages[0].items.map((i) => (i.s === '1,200.00' && i.y === 438 ? { ...i, s: '1,450.00' } : i)).concat(extra);
    r.pages[0].items = r.pages[0].items.map((i) => (i.s === '1,200.00' && i.y === 309 ? { ...i, s: '1,450.00' } : i));
    const st = mega.parse(r), a = st.accounts[0];
    assert.deepStrictEqual(a.rows.map((x) => [x.date, x.desc, x.amount, x.balance, x.note]), [
      ['2026-10-01', '購物', -300, 700, '兆豐銀行'],
      ['2026-10-15', '轉帳', 250, null, '012-0000123456789012'],
      ['2026-10-21', '利息', 500, 1450, undefined]]);
    assert.ok(D.reconcile(st).ok, JSON.stringify(D.reconcile(st)));
  });

  await t('parse: two accounts, ROC dates, 支出 negative / 存入 positive, spaced 摘要 joined, opening from 月底餘額', () => {
    const st = mega.parse(build());
    assert.strictEqual(st.bank, 'mega');
    assert.strictEqual(st.closing, '2026-10-31');
    assert.strictEqual(st.accounts.length, 2);
    const [a, u] = st.accounts;
    assert.deepStrictEqual([a.no, a.kind, a.ccy, a.opening, a.closing], [TWDNO, '活期儲蓄', 'TWD', 1000, 1200]);
    assert.deepStrictEqual(a.rows, [
      { date: '2026-10-01', desc: '購物', amount: -300, balance: 700, note: '兆豐銀行' },
      { date: '2026-10-21', desc: '利息', amount: 500, balance: 1200 }]);
    assert.deepStrictEqual([u.no, u.kind, u.ccy, u.opening, u.closing, u.rows.length], [USDNO, '外匯活期', 'USD', null, 0, 0]);
  });

  await t('reconcile: transacting account checked and ok; a no-transaction account is balance-only', () => {
    const st = mega.parse(build());
    assert.deepStrictEqual(D.reconcileAccount(st.accounts[0]), { ok: true, checked: true });
    assert.deepStrictEqual(D.reconcileAccount(st.accounts[1]), { ok: true, checked: false });
    assert.strictEqual(D.reconcile(st).ok, true);
  });

  await t('reconcile fails when a running balance is wrong', () => {
    const rd = build();
    rd.pages[0].items.find((i) => i.s === '700.00').s = '710.00';
    const r = D.reconcileAccount(mega.parse(rd).accounts[0]);
    assert.strictEqual(r.ok, false);
    assert.match(r.issue, /第 1 筆/);
  });

  await t('detect: own statement is mega; a credit-card or other text is null', () => {
    const own = build();
    assert.strictEqual(D.detect(asRead(own.text)), mega);                      // 三個 key 都要在 NFKC 後命中
    assert.strictEqual(mega.keys.filter((k) => asRead(own.text).text.replace(/\s+/g, '').includes(k.toLowerCase())).length, 3);
    assert.strictEqual(D.detect(asRead('兆豐信用卡帳單 www.megabank.com.tw (02)8982-0000 8982-0000 本期應繳總額')), null);
    assert.strictEqual(D.detect(asRead('')), null);
  });

  await t('same account number in two currencies keeps separate rows and openings', () => {
    const items = [...head,
      ...line(322, [[TWDNO, 41, 85], ['美金', 172, 188], ['外幣活存', 281, 313], ['50.00', 408, 421], ['範例分行', 516, 548]]),
      ...line(411, [['新台幣', 17, 41], [TWDNO, 57, 101], ['1,000.00', 361, 397], ['115/09 月底餘額', 466, 521]]),
      ...line(425, [['新台幣', 17, 41], [TWDNO, 57, 101], ['1151001', 116, 143], ['購物', 217, 241], ['300.00', 265, 293], ['700.00', 361, 397]]),
      ...line(465, [['美金', 21, 37], [TWDNO, 57, 101], ['40.00', 372, 386], ['115/09 月底餘額', 466, 521]]),
      ...line(478, [['美金', 21, 37], [TWDNO, 57, 101], ['1151002', 116, 143], ['存入', 217, 241], ['10.50', 318, 340], ['50.50', 361, 397]]),
    ].filter((i) => !(i.y === 309 || i.y === 322 && i.s === USDNO));
    const st = mega.parse({ swapped: false, text: txt(items), pages: [{ num: 1, items }] });
    const [tw, us] = st.accounts;
    assert.deepStrictEqual([tw.ccy, tw.opening, tw.rows.length, us.ccy, us.opening, us.rows.length, us.rows[0].amount], ['TWD', 1000, 1, 'USD', 40, 1, 10.5]);
  });

  await t('no account found throws', () => {
    assert.throws(() => mega.parse({ swapped: false, text: '', pages: [{ num: 1, items: line(65, [['兆豐銀行對帳單', 250, 340]]) }] }), /找不到存款帳戶/);
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
