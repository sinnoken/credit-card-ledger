// node test/card_tsb.test.cjs — 台新 credit-card statement parser on synthetic reads (all names and numbers are made up)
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

// page 1: label at x 61, its value right-aligned at x 210
const P1 = [
  [30, [[61, 535, '若您有任何問題，請致電24小時客戶服務專線 02-2655-3355按9/免付費專線0800-000-000向客服人員查詢。']]],
  [59, [[304, 478, '115年 11月 信用卡電子帳單']]],
  [88, [[75, 286, '親愛的 範例 先生您好，以下是您11月份的信用卡帳單']]],
  [167, [[61, 104, '帳單結帳日'], [175, 210, '115/11/20']]],
  [184, [[61, 104, '繳款截止日'], [175, 210, '115/12/05']]],
  [200, [[61, 113, '上期應繳總額'], [190, 210, '1,200']]],
  [217, [[61, 116, '-已繳退款總額'], [190, 210, '1,200']]],
  [233, [[61, 100, '=前期餘額'], [206, 210, '0']]],
  [250, [[61, 117, '+本期新增款項'], [190, 210, '2,345']]],
  [266, [[61, 134, '=本期累計應繳金額'], [190, 210, '2,345']]],
  [283, [[61, 130, '本期最低應繳金額'], [196, 210, '235']]],
  [395, [[61, 113, '信用額度(NT)'], [182, 210, '735,192']]],
  [494, [[61, 165, '適用年月（不含餘額代償）'], [186, 210, '115/11']]],
];
// page 2: 消費日 | 入帳起息日 | 消費明細 (x 160, may wrap onto single-segment lines above / below) | 新臺幣金額 (right edge 351) | 外幣 ...
const P2 = [
  [193, [[79, 107, '消 費 日'], [112, 198, '入 帳 起 息 日 消 費 明 細'], [305, 402, '新 臺 幣 金 額 外 幣 折 算 日'], [451, 469, '幣 別'], [479, 516, '外 幣 金 額']]],
  [206, [[160, 298, '台新銀行帳戶自動轉帳扣繳台新信用']]],
  [211, [[75, 110, '115/11/05'], [118, 152, '115/11/05'], [329, 351, '-1,200']]],
  [216, [[160, 177, '卡款']]],
  [228, [[160, 340, '範例卡(原@範例御璽) (卡號末四碼:0001)']]],
  [241, [[75, 110, '115/11/08'], [118, 152, '115/11/10'], [160, 246, 'ＳＡＭＰＬＥ商店'], [332, 351, '2,000'], [420, 433, 'TW']]],
  [253, [[75, 110, '115/11/08'], [118, 152, '115/11/10'], [160, 285, '信用卡消費折抵_ＳＡＭＰＬＥ'], [340, 351, '-55']]],
  [265, [[75, 110, '115/11/12'], [118, 152, '115/11/14'], [160, 241, 'SAMPLE SHOP'], [338, 351, '395'], [370, 387, '1113'], [421, 431, 'US'],
    [452, 468, 'USD'], [489, 505, '12.34']]],
  [277, [[75, 110, '115/11/12'], [118, 152, '115/11/14'], [160, 253, '國外交易服務費－395.00'], [347, 351, '5']]],
  [361, [[76, 520, '本年度截至本期帳單結帳日止，台端使用本行信用卡已產生之利息及費用累計金額分別為新台幣0.00元及新台幣0.00']]],
  [527, [[78, 517, '■您已辦理自動扣款，自動扣款銀行：台新銀行 自動扣款帳號：(00000*****000000)請勿重複繳款， 並於繳款截止日']]],
];
const full = (p1 = P1) => read([page(1, p1), page(2, P2), page(3, [])]);
const P = () => B.byId('tsb');

console.log('card_tsb.test');

t('parse: 結帳日 / 繳款截止日 / 上期 / 本期 from the page-1 labels, every dated row, wrapped 說明 joined', () => {
  const st = P().parse(full());
  assert.deepStrictEqual([st.closing, st.due, st.prev, st.cur], ['2026-11-20', '2026-12-05', 1200, 2345]);
  assert.deepStrictEqual(st.rows.map((r) => [r.date, r.post, r.desc, r.amount, r.last4, r.ocr]), [
    ['2026-11-05', '2026-11-05', '台新銀行帳戶自動轉帳扣繳台新信用卡款', -1200, '', null], // above the card line: no card yet
    ['2026-11-08', '2026-11-10', 'ＳＡＭＰＬＥ商店', 2000, '0001', null],
    ['2026-11-08', '2026-11-10', '信用卡消費折抵_ＳＡＭＰＬＥ', -55, '0001', null],
    ['2026-11-12', '2026-11-14', 'SAMPLE SHOP', 395, '0001', null],
    ['2026-11-12', '2026-11-14', '國外交易服務費－395.00', 5, '0001', null]]);
  assert.ok(CC.reconcile(st).ok, JSON.stringify(CC.reconcile(st)));
});

t('detect: 台新', () => {
  assert.strictEqual(B.detect(full()).id, 'tsb');
});

t('no =本期累計應繳金額 line: throws', () => {
  assert.throws(() => P().parse(full(P1.filter(([y]) => y !== 266))), /上期／本期/);
});

t('a wrong 上期應繳總額 does not reconcile', () => {
  const st = P().parse(full(P1.map(([y, c]) => [y, y === 200 ? c.map(([x, x1, s]) => [x, x1, x === 190 ? '1,300' : s]) : c])));
  assert.strictEqual(st.prev, 1300);
  assert.ok(!CC.reconcile(st).ok);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
