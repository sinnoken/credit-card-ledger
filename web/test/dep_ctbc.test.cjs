// node test/dep_ctbc.test.cjs — 中國信託存款對帳單解析器（合成資料，帳號與金額皆自編）
const assert = require('assert');
const w = console.warn; console.warn = () => {};
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_ctbc.js']);
console.warn = w;
const D = CC.deposit;

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}

// 與真實版面相同的欄位：日期 x≈107、支出右緣≈371、存入右緣≈442、餘額右緣≈536；y 為 top-left 座標
const it = (s, x1, y) => ({ s, x: x1 - 6 * s.length, x1, w: 6 * s.length, y, h: 9 });
const left = (s, x, y) => ({ s, x, x1: x + 6 * s.length, w: 6 * s.length, y, h: 9 });
const OUT = 371, IN = 442, BAL = 536;
const head = (text) => [left('2026/10/01', 372, 100), left('2026/10/31', 450, 100), left('0800-024-365', 483, 120), left(text || '(02)2769-5000', 327, 140),
  left('https://www.ctbcbank.com/twrbo/zh_tw/index.html', 312, 160)];
const acct = (no, open, y) => [left(no, 40, y), it(open, BAL, y)];
const row = (date, col, amt, bal, y) => [left(date, 107, y), it(amt, col, y), it(bal, BAL, y)];
const read = (...pages) => ({ swapped: false, text: pages.flat().map((i) => i.s).join(' '), pages: pages.map((items, i) => ({ num: i + 1, items })) });

const summary = [left('F', 61, 300), left('12345**6789*', 133, 300), it('1,250', 292, 300)];
const p1 = head().concat(summary, acct('12345**6789*', '1,000', 500), row('2026/10/05', IN, '500', '1,500', 520));
const p2 = row('2026/10/20', OUT, '250', '1,250', 80).concat(
  [it('1', 359, 91), it('1', 430, 91)], [it('250', OUT, 105), it('500', IN, 105), it('1,250', BAL, 105)]); // 筆數與合計列
const good = read(p1, p2);

(async () => {
  console.log('dep_ctbc.test');

  await t('解析：帳號、上期餘額、跨頁的交易（支出／存入看欄位）、期末與資料期間', () => {
    const st = D.byId('ctbc').parse(good);
    assert.strictEqual(st.bank, 'ctbc'); assert.strictEqual(st.closing, '2026-10-31');
    assert.strictEqual(st.accounts.length, 1);
    const a = st.accounts[0];
    assert.deepStrictEqual([a.no, a.ccy, a.opening, a.closing], ['12345**6789*', 'TWD', 1000, 1250]);
    assert.deepStrictEqual(a.rows.map((r) => [r.date, r.amount, r.balance]), [['2026-10-05', 500, 1500], ['2026-10-20', -250, 1250]]);
    assert.ok(!st.warn, st.warn);                                                          // 全是整數：台幣，不警告
  });

  await t('核對通過；逐筆餘額錯誤時核對失敗', () => {
    const st = D.byId('ctbc').parse(good);
    assert.ok(D.reconcile(st).ok);
    const bad = D.byId('ctbc').parse(read(p1, row('2026/10/20', OUT, '250', '1,249', 80)));
    const r = D.reconcile(bad);
    assert.ok(!r.ok && /第 2 筆/.test(r.accounts[0].issue), JSON.stringify(r));
  });

  await t('交易列中間有備註（轉帳對方的銀行代碼與帳號，文字層只剩數字）：照樣讀成一筆，不警告', () => {
    const memo = (date, col, amt, bal, y) => [left(date, 107, y), left('012 98765**4321*', 203, y), it(amt, col, y), it(bal, BAL, y)];
    const st = D.byId('ctbc').parse(read(p1, memo('2026/10/20', OUT, '250', '1,250', 80).concat(p2.slice(3))));
    assert.ok(!st.warn, st.warn);
    assert.deepStrictEqual(st.accounts[0].rows.map((r) => [r.date, r.amount, r.balance, r.note]), [['2026-10-05', 500, 1500, undefined], ['2026-10-20', -250, 1250, '012 98765**4321*']]);
    assert.ok(D.reconcile(st).ok);
    // 備註是純數字也一樣：金額取餘額前面那一段
    const num = D.byId('ctbc').parse(read(p1, [left('2026/10/20', 107, 80), left('98765', 203, 80), it('250', OUT, 80), it('1,250', BAL, 80)]));
    const r1 = num.accounts[0].rows[1];
    assert.deepStrictEqual([r1.date, r1.amount, r1.balance, r1.note], ['2026-10-20', -250, 1250, '98765']);
  });

  await t('摘要是圖片：每筆交易帶摘要欄的位置（頁、列、左右界），交給 app 的文字辨識，和信用卡相同', () => {
    const st = D.byId('ctbc').parse(good);
    assert.deepStrictEqual(st.accounts[0].rows.map((r) => r.ocr), [{ page: 1, y: 520, x0: 150, x1: 330 }, { page: 2, y: 80, x0: 150, x1: 330 }]);
    assert.ok(st.accounts[0].rows.every((r) => r.desc === ''));                                  // filled by the app after OCR
  });

  await t('方向放錯欄：存入當支出，核對會抓到', () => {
    const bad = D.byId('ctbc').parse(read(p1, row('2026/10/20', IN, '250', '1,250', 80)));
    assert.ok(!D.reconcile(bad).ok);
  });

  await t('本月沒有交易：只有餘額，取摘要列的餘額、不核對', () => {
    const st = D.byId('ctbc').parse(read(head().concat(summary, acct('12345**6789*', '1,250', 500))));
    const a = st.accounts[0];
    assert.deepStrictEqual([a.opening, a.closing, a.rows.length], [null, 1250, 0]);
    assert.deepStrictEqual(D.reconcileAccount(a), { ok: true, checked: false });
  });

  await t('多個帳戶：各自歸屬自己的交易', () => {
    const items = head().concat(acct('11111**2222*', '100', 500), row('2026/10/02', IN, '50', '150', 520),
      acct('33333**4444*', '900', 560), row('2026/10/03', OUT, '40', '860', 580));
    const st = D.byId('ctbc').parse(read(items));
    assert.deepStrictEqual(st.accounts.map((a) => [a.no, a.rows.length, a.closing]), [['11111**2222*', 1, 150], ['33333**4444*', 1, 860]]);
    assert.ok(D.reconcile(st).ok);
  });

  await t('漏掉最後一筆明細：月底取摘要列餘額，核對失敗', () => {
    const st = D.byId('ctbc').parse(read(p1));                       // 第 2 頁的交易列不見
    assert.strictEqual(st.accounts[0].closing, 1250);
    assert.ok(!D.reconcile(st).ok);
  });

  await t('像交易但讀不出來的列（有備註與餘額、沒有金額）：不靜默略過，warn 寫明且核對失敗', () => {
    const odd = [left('2026/10/20', 107, 80), left('備註', 200, 80), it('1,250', BAL, 80)];
    const st = D.byId('ctbc').parse(read(p1, odd));
    assert.ok(/1 列像交易但讀不出來/.test(st.warn) && !/外幣/.test(st.warn), st.warn);
    assert.ok(!D.reconcile(st).ok);
  });

  await t('只有日期的一行（結單日）不是交易：不產生「讀不出來」的警告', () => {
    const st = D.byId('ctbc').parse(read(p1.concat([left('2026/10/31', 222, 239)]), p2));
    assert.ok(!/讀不出來/.test(st.warn), st.warn);
    assert.ok(D.reconcile(st).ok);
  });

  await t('金額帶小數：版面判斷為外幣帳戶，幣別標「外幣」並警告；整數的帳戶仍是台幣', () => {
    const fxPage = head().concat(summary, acct('12345**6789*', '1,000', 500), row('2026/10/05', IN, '500', '1,500', 520),
      acct('98765**4321*', '1,000.50', 560), row('2026/10/06', IN, '10.25', '1,010.75', 580));
    const st = D.byId('ctbc').parse(read(fxPage, p2));
    assert.deepStrictEqual(st.accounts.map((a) => a.ccy), ['TWD', '外幣']);
    assert.ok(/1 個帳戶的金額帶小數/.test(st.warn), st.warn);
  });

  await t('外幣印成 .00 的整數金額：看印出來的小數點，不看數值，仍標「外幣」', () => {
    const fxPage = head().concat(acct('98765**4321*', '1,000.00', 500), row('2026/10/06', IN, '500.00', '1,500.00', 520));
    const st = D.byId('ctbc').parse(read(fxPage));
    assert.deepStrictEqual(st.accounts.map((a) => a.ccy), ['外幣']);
    assert.ok(/1 個帳戶的金額帶小數/.test(st.warn), st.warn);
  });

  await t('只有餘額的外幣帳戶（摘要列印成 .00）：也標「外幣」', () => {
    const only = head().concat([left('F', 61, 300), left('98765**4321*', 133, 300), it('2,000.00', 292, 300)], acct('98765**4321*', '2,000.00', 500));
    const st = D.byId('ctbc').parse(read(only));
    assert.strictEqual(st.accounts[0].ccy, '外幣');
  });

  await t('透支：負數餘額照算', () => {
    const items = head().concat(summary.slice(0, 2), [it('-50', 292, 300)], acct('12345**6789*', '100', 500), row('2026/10/05', OUT, '150', '-50', 520));
    const st = D.byId('ctbc').parse(read(items));
    assert.deepStrictEqual([st.accounts[0].rows[0].amount, st.accounts[0].closing], [-150, -50]);
    assert.ok(D.reconcile(st).ok);
  });

  await t('偵測：命中本家 keys；中信信用卡帳單（ctbc.tw、2745-8080）不會命中', () => {
    const norm = (s) => ({ text: s.normalize('NFKC').replace(/\s+/g, '').toLowerCase() });
    assert.strictEqual(D.detect(norm(good.text)).id, 'ctbc');
    assert.strictEqual(D.detect(norm('中國信託 信用卡 帳單 https://www.ctbc.tw 客服 2745-8080 繳款截止日')), null);
  });

  await t('找不到帳戶時丟錯', () => {
    assert.throws(() => D.byId('ctbc').parse(read(head())), /找不到存款帳戶/);
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
