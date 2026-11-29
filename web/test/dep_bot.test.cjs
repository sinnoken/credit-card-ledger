// node test/dep_bot.test.cjs — 臺灣銀行存款對帳單（三種文件）on synthetic reads (all names, numbers and accounts are made up)
const assert = require('assert');
const w = console.warn; console.warn = () => {};
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_bot.js']);
console.warn = w;
const D = CC.deposit, U = CC.util;

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 30).join('\n       ')); }
}

/* ---- 組出和真實版面相同的 items（含 @ 佔位符與 $A1 開頭標記） ---- */
const it = (s, x, y, cw = 5) => ({ s, x, x1: x + cw * s.length, w: cw * s.length, y, h: 9 });
const rd = (pages) => {
  const ps = pages.map((items, i) => ({ num: i + 1, items }));
  return { swapped: false, text: ps.map((p) => p.items.map((i) => i.s).join(' ')).join('\n'), pages: ps };
};
const head = (y0, title) => [
  it('第 1@PN@頁/共1@TPN@頁', 440, y0 - 60), it(title, 355, y0),
  it('範例人@Name', 38, y0 + 22), it('@', 187, y0 + 22), it('專線 02-0000-0000', 344, y0 + 37), it('/ 免付費專線 0800-000-000', 436, y0 + 37),
];
/** 資料期間：兩個日期後面接 @Sday / @ E day 這種佔位符 */
const period = (y, a, b) => [
  it('帳號：', 46, y), it('123456***789', 79, y), it('@Actno', 79, y), it('資料期間：', 348, y),
  it(a, 399, y), it('@Sday', 399 + 50, y - 1), it('~', 463, y), it(b, 473, y), it('@', 473, y + 1), it('E', 484, y + 1), it('day', 489, y + 1),
];

/* ---- 無摺戶存款對帳單：提取欄 x1≈227，存入欄 x1≈312 ---- */
function plain(rows, opening = 1000) {
  const items = [...head(103, '無摺戶存款(含數存)對帳單'), ...period(171, '2026/10/01', '2026/10/31'),
    it('幣別：新臺幣', 46, 190), it('對帳時間：', 348, 190), it('2026/10/31', 400, 188), it('@', 400, 188), it('T', 411, 188), it('day', 415, 188),
    it('當月交易明細', 230, 228),
    it('交易日期', 47, 253), it('提取', 207, 253), it('存入', 292, 253), it('結餘', 382, 253), it('備註', 422, 253),
    it('$', 36, 275), it('A', 42, 275), it('1', 49, 275), it(opening.toFixed(2), 351, 276), it('上月結餘', 416, 276), it('$', 550, 275)];
  rows.forEach((r, i) => {
    const y = 288 + i * 12;
    items.push(it(r.d + ' 0001234 5', 36, y), it(r.amt, r.out ? 190 : 272, y), it(r.bal, 351, y));
    if (r.memo) items.push(it(r.memo, 416, y));
  });
  return rd([items]);
}
const plainRead = plain([
  { d: '2026/10/03', amt: '150.00', out: true, bal: '850.00', memo: 'ATM提款' },
  { d: '2026/10/21', amt: '1,235.50', bal: '2,085.50', memo: '薪資' }]);

/* ---- 外匯數位存款對帳單：提取欄 x1≈269、存入欄 x1≈349；備註欄起頭是「牌告匯率＋摘要」 ---- */
function fx(rows, balances = FX_BAL) {
  const items = [...head(104, '外匯數位存款對帳單'), ...period(174, '2026/07/01', '2026/08/31'),
    it('外匯活期存款往來明細', 238, 233),
    it('帳務日', 47, 272), it('(起息日)', 87, 272), it('幣別', 139, 272), it('匯率', 179, 272), it('提取', 249, 272), it('存入', 329, 272), it('結餘金額', 389, 272), it('備註', 479, 272)];
  rows.forEach((r, i) => {
    const y = 294 + i * 11;
    if (i === 0) items.push(it('$', 36, y), it('B', 41, y), it('1', 47, y));
    items.push(it(r.d, 41, y), it(r.v + ' ' + (r.c || '美金'), 86, y), it('0.00001', 180, y),
      it(r.amt, (r.out ? 265 : 349) - 5 * r.amt.length, y), it(r.bal + ' ' + r.rate + r.desc, 405, y), it('Q1900', 527, y));
  });
  if (balances) balances.forEach(([c, v], i) => i
    ? items.push(it(c, 135, 360 + i * 11), it(v, 239, 360 + i * 11))
    : items.push(it('＊＊＊＊本月活存餘額：' + c, 36, 360), it(v, 221, 360)));
  const page2 = [it('外匯定期存款餘額(截至對帳日止)', 100, 67),
    it('定存帳號', 46, 93), it('起息日期', 121, 93), it('到期日期', 181, 93), it('存款金額', 321, 93),
    it('$', 36, 118), it('B', 42, 118), it('1', 48, 118),
    it('999900000001', 46, 118), it('20260101', 121, 118), it('20260701 美金', 181, 118), it('12,345.00', 321, 118), it('1.23400', 381, 118), it('固定利率', 436, 118)];
  return rd([items, page2]);
}
// 美金＋澳幣各有交易，南非幣只有餘額；月初餘額都不印
const FX_BAL = [['美金', '9,123.45'], ['澳幣', '543.21'], ['南非幣', '0.00']];
const FX_ROWS = [
  { d: '20260805', v: '20260803', amt: '11.11', bal: '10,111.11', rate: '31.111', desc: '定利0001' },
  { d: '20260806', v: '20260806', amt: '543.21', bal: '543.21', rate: '20.202', desc: '匯入0002', c: '澳幣' },
  { d: '20260810', v: '20260810', amt: '2,222.22', out: true, bal: '7,888.89', rate: '31.222', desc: '定解0003' },
  { d: '20260822', v: '20260821', amt: '1,234.56', bal: '9,123.45', rate: '31.357', desc: '匯入0004' }];
const fxRead = fx(FX_ROWS);

/* ---- 存款電子對帳單：只有餘額 ---- */
const ov = (rows) => {
  const items = [...head(108, '存款電子對帳單'), it('對帳基準日：', 100, 189), it('2026/08/31', 160, 185), it('@', 215, 185), it('Chkdate', 220, 185),
    it('序號', 40, 209), it('種類', 80, 209), it('帳號', 160, 209), it('幣別', 240, 209), it('餘額', 300, 209), it('起存日', 380, 209), it('到期日', 450, 209)];
  rows.forEach((r, i) => {
    const y = 230 + i * 12;
    if (i === 0) items.push(it('$', 36, y), it('A', 41, y), it('1', 47, y));
    items.push(it(String(i + 1), 52, y), it(r[0], 80, y), it(r[1], 160, y), it(r[2], 240, y), it(r[3], 300, y));
    if (r[4]) items.push(it(r[4], 380, y), it(r[5], 450, y));
  });
  items.push(it('幣別', 40, 361), it('活期筆數', 120, 361), it('新臺幣', 40, 385), it('2', 120, 385), it('444.00', 200, 385)); // 彙總表不是帳戶
  items.push(it('若您對本電子對帳單有任何疑問', 40, 698), it('https://ebank.bot.com.tw/', 200, 770));
  return rd([items]);
};
const ovRead = ov([
  ['活期儲蓄存款', '123456***789', '新臺幣', '1,000.00'],
  ['外匯活期存款', '123457***111', '美金', '50.25'],
  ['外匯活期存款', '123457***111', '澳元', '0.00'],
  ['外匯定期', '123458***222', '美金', '12,345.00', '2026/01/01', '2026/07/01']]);

(async () => {
  console.log('dep_bot.test');
  const bot = D.byId('bot');

  await t('無摺戶存款：月初餘額、提取／存入依欄位判斷、日期與備註，核對通過', () => {
    const st = bot.parse(plainRead);
    assert.strictEqual(st.bank, 'bot'); assert.strictEqual(st.closing, '2026-10-31');
    assert.strictEqual(st.accounts.length, 1);
    const a = st.accounts[0];
    assert.strictEqual(a.no, '123456***789'); assert.strictEqual(a.ccy, 'TWD'); assert.strictEqual(a.opening, 1000); assert.strictEqual(a.closing, 2085.5);
    assert.deepStrictEqual(a.rows.map((r) => [r.date, r.amount, r.balance, r.desc]), [['2026-10-03', -150, 850, 'ATM提款'], ['2026-10-21', 1235.5, 2085.5, '薪資']]);
    assert.deepStrictEqual(D.reconcileAccount(a), { ok: true, checked: true });
    assert.ok(D.reconcile(st).ok);
  });

  await t('無摺戶存款：逐筆餘額錯誤時核對失敗；沒有明細時月底＝月初', () => {
    const bad = bot.parse(plain([{ d: '2026/10/03', amt: '150.00', out: true, bal: '849.00' }]));
    const r = D.reconcileAccount(bad.accounts[0]);
    assert.ok(!r.ok && /第 1 筆/.test(r.issue), r.issue);
    const none = bot.parse(plain([], 777)).accounts[0];
    assert.strictEqual(none.closing, 777); assert.strictEqual(none.rows.length, 0); assert.ok(D.reconcileAccount(none).ok);
  });

  await t('外匯數位存款：美金與澳幣各有交易分成各幣別帳戶，反推月初、月底對上本月活存餘額；南非幣只有餘額、定存另列', () => {
    const st = bot.parse(fxRead);
    assert.strictEqual(st.closing, '2026-08-31');
    assert.deepStrictEqual(st.accounts.map((a) => [a.kind, a.ccy, a.opening, a.closing, a.rows.length]),
      [['外匯活期存款', 'USD', 10100, 9123.45, 3], ['外匯活期存款', 'AUD', 0, 543.21, 1], ['外匯活期存款', 'ZAR', null, 0, 0], ['外匯定期存款', 'USD', null, 12345, 0]]);
    const a = st.accounts[0];                                            // 第一筆餘額 10,111.11 − 11.11
    assert.deepStrictEqual(a.rows.map((r) => [r.date, r.amount, r.balance, r.rate, r.desc]),
      [['2026-08-05', 11.11, 10111.11, 31.111, '定利'], ['2026-08-10', -2222.22, 7888.89, 31.222, '定解'], ['2026-08-22', 1234.56, 9123.45, 31.357, '匯入']]);
    assert.ok(/0001/.test(a.rows[0].note) && /起息日 2026-08-03/.test(a.rows[0].note));
    const td = st.accounts[3];
    assert.strictEqual(td.no, '999900000001'); assert.deepStrictEqual(td.term, { start: '2026-01-01', end: '2026-07-01', rate: 1.234 });
    assert.ok(D.reconcile(st).ok);
  });

  await t('外匯數位存款：月底以本月活存餘額為準，漏讀最後一筆或逐筆餘額不符都核對失敗', () => {
    const lost = bot.parse(fx(FX_ROWS.slice(0, 3)));                     // 少讀最後一筆
    assert.ok(!D.reconcileAccount(lost.accounts[0]).ok);
    const bad = bot.parse(fx([FX_ROWS[0], { ...FX_ROWS[2], bal: '8,200.01' }]));
    assert.ok(!D.reconcileAccount(bad.accounts[0]).ok);
    const noBal = bot.parse(fx(FX_ROWS, null));                          // 沒印本月活存餘額：closing 取最後一筆
    assert.deepStrictEqual(noBal.accounts.map((a) => [a.ccy, a.closing]), [['USD', 9123.45], ['AUD', 543.21], ['USD', 12345]]);
  });

  await t('不認得的幣別保留原文字，帳戶不丟', () => {
    const st = bot.parse(fx([{ ...FX_ROWS[1], c: '瑞典幣' }], [['瑞典幣', '543.21']]));
    assert.deepStrictEqual(st.accounts.map((a) => [a.ccy, a.closing]), [['瑞典幣', 543.21], ['USD', 12345]]);
    assert.ok(D.reconcile(st).ok);
    const ov2 = bot.parse(ov([['外匯活期存款', '123457***111', '瑞典幣', '5.00']]));
    assert.deepStrictEqual(ov2.accounts.map((a) => [a.ccy, a.closing]), [['瑞典幣', 5]]);
  });

  await t('存款電子對帳單：每個帳戶只有餘額，定期帶起迄日，彙總表不算帳戶', () => {
    const st = bot.parse(ovRead);
    assert.strictEqual(st.closing, '2026-08-31');
    assert.deepStrictEqual(st.accounts.map((a) => [a.no, a.kind, a.ccy, a.opening, a.closing, a.rows.length]), [
      ['123456***789', '活期儲蓄存款', 'TWD', null, 1000, 0], ['123457***111', '外匯活期存款', 'USD', null, 50.25, 0],
      ['123457***111', '外匯活期存款', 'AUD', null, 0, 0], ['123458***222', '外匯定期', 'USD', null, 12345, 0]]);
    assert.deepStrictEqual(st.accounts[3].term, { start: '2026-01-01', end: '2026-07-01', rate: null });
    const r = D.reconcile(st);
    assert.ok(r.ok && r.accounts.every((a) => !a.checked));
  });

  await t('keys：三種型態各至少命中 2 個，信用卡帳單（含臺銀信用卡 key）不會被判成存款', () => {
    const hits = (r) => { const txt = U.nfkc(r.text).replace(/\s+/g, '').toLowerCase(); return bot.keys.filter((k) => txt.includes(U.nfkc(k).replace(/\s+/g, '').toLowerCase())).length; };
    for (const r of [plainRead, fxRead, ovRead]) { assert.strictEqual(D.detect(r).id, 'bot'); assert.ok(hits(r) >= 2, 'hits ' + hits(r)); }
    const card = rd([[it('臺灣銀行信用卡電子帳單 客服專線 0800-025-168', 40, 40), it('ecard.bot.com.tw （02）2182 -1901', 40, 60)]]);
    assert.strictEqual(hits(card), 0);
    assert.strictEqual(D.detect({ ...card, text: U.nfkc(card.text).replace(/\s+/g, '').toLowerCase() }), null);
    assert.strictEqual(D.detect(card), null);
  });

  await t('找不到帳戶或認不出標題時丟錯（不靜默回傳空的）', () => {
    const empty = rd([[...head(103, '存款電子對帳單'), it('2026/08/31', 160, 185), it('序號', 40, 209)]]);
    assert.throws(() => bot.parse(empty), /找不到存款帳戶/);
    assert.throws(() => bot.parse(rd([[...head(103, '無摺戶存款(含數存)對帳單'), it('當月交易明細', 230, 228)]])), /找不到存款帳戶/);
    assert.throws(() => bot.parse(rd([[it('別的文件', 40, 40)]])), /看不出/);
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
