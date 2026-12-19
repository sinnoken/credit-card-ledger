// node test/card_bot.test.cjs — 臺灣銀行 credit-card statement parser on synthetic reads (all names and numbers are made up)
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

// The PDF carries white template placeholders ('@' + field name + '@') as items of their own, drawn over or
// touching the real values a little above or below them; the y values below are the real layout's.
const P1 = [
  [31.7, [[457.3, 549.4, '客服專線：(02)2182-1901']]],
  [49, [[459.1, 583.1, '網址：https://ecard.bot.com.tw/']]],
  // 結 帳 日 + date (under @CLOSEDTE@), then 繳款截止日 after the phone number
  [80.7, [[272.9, 278.4, '@'], [278.5, 311.6, 'CARDNO'], [415.6, 456.1, '115/11/05'], [545.5, 581.5, '115/11/20']]],
  [81.6, [[415.6, 420.1, '@'], [420.2, 456.2, 'CLOSEDTE'], [465.2, 469.7, '@'], [522.8, 527.3, '@'], [527.4, 572.4, 'MINDUEDTE1'], [577, 581.5, '@']]],
  [82.3, [[373.4, 379.3, '結'], [391.1, 397.1, '帳'], [406, 412, '日']]],
  [82.4, [[480.8, 518.5, '繳款截止日'], [499.7, 543.8, '(02)2182'], [543.8, 549.3, '-']]],
  // totals: labels, the +/-/= signs, then the 8 amounts (上期 first, 本期 last), each with its placeholder
  [236.5, [[496.4, 545.5, '本期應繳總金額']]],
  [236.9, [[17.3, 66.3, '前期應繳總金額']]],
  [237.3, [[98.1, 147.1, '已繳(退)款金額'], [175.2, 217.2, '本期消費帳款'], [305, 350.6, '紅利回饋/沖回']]],
  [237.7, [[242.6, 277.6, '已退款金額'], [449.1, 463.1, '其他']]],
  [238, [[371.4, 417, '新增利息/費用']]],
  [245, [[483.3, 489.3, '=']]],
  [245.7, [[81.3, 84.9, '-']]],
  [247.5, [[229.9, 233.5, '-'], [425.2, 431.2, '+']]],
  [248, [[159.6, 165.6, '+']]],
  [254.5, [[533.5, 553.5, '2,833']]],
  [254.9, [[53.6, 73.6, '1,500'], [348.9, 352.9, '0']]],
  [255.3, [[497.4, 501.4, '@'], [501.5, 537.4, 'CLOSEBAL2'], [549.5, 553.5, '@']]],
  [255.5, [[281.5, 285.5, '0']]],
  [255.7, [[414.6, 418.6, '0'], [478.3, 482.3, '0']]],
  [255.8, [[21.6, 25.6, '@'], [25.7, 53.7, 'OPENBAL'], [69.6, 73.6, '@'], [304.9, 308.9, '@'], [308.9, 344.9, 'CASHBONUS'], [348.9, 352.9, '@']]],
  [256.4, [[237.4, 241.4, '@'], [241.5, 277.4, 'CRVOUCHER'], [281.5, 285.5, '@']]],
  [256.5, [[370.5, 374.5, '@'], [374.6, 398.5, 'FEEAMT'], [414.5, 418.6, '@'], [438.2, 442.2, '@'], [442.3, 466.2, 'ADJAMT'], [478.3, 482.3, '@'],
    [133.6, 153.6, '1,234']]],
  [256.9, [[203.9, 223.9, '2,567']]],
  [257.3, [[101.5, 105.6, '@'], [105.6, 125.6, 'CRAMT'], [149.5, 153.6, '@']]],
  [257.7, [[175.8, 179.8, '@'], [179.9, 203.8, 'PURAMT'], [219.9, 223.9, '@']]],
  // detail: 卡號 | 消費日 | 入帳日 | 消費說明 | 新臺幣金額 (right edge 389.8)
  [281.8, [[17.3, 36.4, '卡號'], [52.4, 87.2, '消費日+'], [95.1, 123.6, '入帳日'], [182.8, 272.8, '消費說明(交易項目+)'], [328.9, 376.4, '新臺幣金額+']]],
  [300, [[357.7, 361.3, '-']]],
  [301.8, [[128.5, 195, '上期應繳金額：'], [366, 389.8, '1,500']]], // no date: not a row
  [313.2, [[14.5, 33.5, '0001'], [90.5, 114.3, '10/28'], [128.5, 223.5, '感謝您以自動授扣繳款'], [361.3, 389.8, '-1,234']]],
  [324.6, [[48, 71.8, '10/12'], [90.5, 114.3, '10/14'], [128.5, 168.5, '範例商店'], [372.5, 389.8, '567'], [14.5, 33.5, '0001']]],
  [336, [[48, 71.8, '10/30'], [90.5, 114.3, '11/02'], [128.5, 190, 'SAMPLE SHOP'], [365.4, 389.8, '2,000'], [14.5, 33.5, '0002']]],
  [347.4, [[14.5, 551.3, '-----------------------------------------------------<E N D>-----------------------------------------------------']]],
];
const full = (p1 = P1) => read([page(1, p1)]);
const P = () => B.byId('bot');
const swap = (rows, from, to) => rows.map(([y, c]) => [y, c.map(([x, x1, s]) => [x, x1, s === from ? to : s])]);

console.log('card_bot.test');

t('parse: 結帳日 and 繳款截止日 next to the placeholders, 上期/本期 from the totals row', () => {
  const st = P().parse(full());
  assert.deepStrictEqual([st.closing, st.due, st.prev, st.cur, st.warn], ['2026-11-05', '2026-11-20', 1500, 2833, undefined]);
});

t('rows: every dated row, month/day in the 結帳日 year, card from the left column', () => {
  const st = P().parse(full());
  assert.deepStrictEqual(st.rows.map((r) => [r.date, r.post, r.desc, r.amount, r.last4, r.ocr]), [
    ['2026-10-28', '2026-10-28', '感謝您以自動授扣繳款', -1234, '0001', null], // payment: post date only
    ['2026-10-12', '2026-10-14', '範例商店', 567, '0001', null],
    ['2026-10-30', '2026-11-02', 'SAMPLE SHOP', 2000, '0002', null]]);
  assert.ok(CC.reconcile(st).ok, JSON.stringify(CC.reconcile(st)));
});

t('detect: 臺灣銀行 by its site and phone number', () => {
  assert.strictEqual(B.detect(full()).id, 'bot');
});

t('a wrong 本期應繳 in the totals row no longer reconciles', () => {
  const st = P().parse(full(swap(P1, '2,833', '2,838')));
  assert.strictEqual(st.cur, 2838);
  assert.strictEqual(CC.reconcile(st).ok, false);
});

t('no totals row under 前期應繳總金額: throws', () => {
  assert.throws(() => P().parse(full(P1.filter(([y]) => y < 254 || y > 258))), /上期／本期/);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
