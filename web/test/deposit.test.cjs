// node test/deposit.test.cjs — CC.deposit on synthetic statements (all names, numbers and amounts are made up)
const path = require('path');
const assert = require('assert');

globalThis.pdfjsLib = globalThis.pdfjsLib || {};
globalThis.ExcelJS = require(path.join(__dirname, '../vendor/exceljs.min.js'));
const CC = require('./node_env.cjs')(['core.js', 's2t.js', 'ocr.js', 'settings.js', 'classify.js', 'export.js', 'deposit.js']);
const D = CC.deposit, E = CC.exporter;

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
}

const bank = { id: 'xbk', name: '範例銀行' };
const twd = { no: '123456***101', kind: '活期儲蓄', ccy: 'TWD', opening: 1000, closing: 1250, rows: [
  { date: '2026-10-05', desc: '薪資', amount: 500, balance: 1500 },
  { date: '2026-10-20', desc: 'ATM 提款', amount: -250, balance: 1250 }] };
const usd = { no: '987654***321', kind: '外匯活期', ccy: 'USD', opening: 100, closing: 90.5, rows: [{ date: '2026-10-09', desc: '手續費', amount: -9.5, balance: 90.5, rate: 32.1 }] };
const only = { no: '555000***777', kind: '定期存款', ccy: 'TWD', opening: null, closing: 2500000, rows: [] };
const st = { bank: 'xbk', closing: '2026-10-31', accounts: [twd, usd, only] };

(async () => {
  console.log('deposit.test');

  await t('account key, printed tail and default name (currency suffix unless TWD, user name wins)', () => {
    assert.strictEqual(D.accountKey('xbk', '123 456***101'), 'xbk:123456***101');
    assert.strictEqual(D.tail('123456***101'), '101');            // the digits after the mask
    assert.strictEqual(D.tail('30000000042'), '0042');            // unmasked: last four
    assert.strictEqual(D.tail('90001234****53'), '53');
    assert.strictEqual(D.accountName('xbk', '範例銀行', twd, {}), '範例銀行101');
    assert.strictEqual(D.accountName('xbk', '範例銀行', usd, {}), '範例銀行321(USD)');
    assert.strictEqual(D.accountName('ctbc', '中國信託', { no: '12345**6789*', ccy: 'TWD' }, {}), '中國信託6789');   // a mask at the very end (中信)
    assert.strictEqual(D.accountName('ctbc', '中國信託', { no: '12345**6789**', ccy: 'TWD' }, {}), '中國信託6789');
    assert.strictEqual(D.accountName('xbk', '範例銀行', twd, { accounts: { 'xbk:123456***101': '薪轉戶' } }), '薪轉戶');
    // a name printed on the statement (a 將來銀行 pocket) replaces the tail; the user's own name still wins
    const pocket = { no: '00011', name: '我的旅行口袋', ccy: 'TWD' };
    assert.strictEqual(D.accountName('xbk', '範例銀行', pocket, {}), '範例銀行我的旅行口袋');
    assert.strictEqual(D.accountName('xbk', '範例銀行', { ...pocket, ccy: 'USD' }, {}), '範例銀行我的旅行口袋(USD)');
    assert.strictEqual(D.accountName('xbk', '範例銀行', pocket, { accounts: { 'xbk:00011': '旅費' } }), '旅費');
  });

  await t('reconcileAccount: opening + rows = closing with every running balance; a balance-only account is not checked', () => {
    assert.deepStrictEqual(D.reconcileAccount(twd), { ok: true, checked: true });
    assert.deepStrictEqual(D.reconcileAccount(usd), { ok: true, checked: true });           // decimals
    assert.deepStrictEqual(D.reconcileAccount(only), { ok: true, checked: false });
    const badRun = D.reconcileAccount({ ...twd, rows: [{ ...twd.rows[0], balance: 1499 }, twd.rows[1]] });
    assert.ok(!badRun.ok && badRun.checked && /第 1 筆/.test(badRun.issue), badRun.issue);
    const badClose = D.reconcileAccount({ ...twd, closing: 1251 });
    assert.ok(!badClose.ok && /月底/.test(badClose.issue), badClose.issue);
    const noOpen = D.reconcileAccount({ ...twd, opening: null });
    assert.ok(!noOpen.ok && /月初/.test(noOpen.issue), noOpen.issue);
    assert.ok(!D.reconcileAccount({ ...only, opening: 5, closing: 6 }).ok);                  // moved without any transaction
    assert.ok(D.reconcileAccount({ ...twd, rows: twd.rows.map((r) => ({ ...r, balance: null })) }).ok); // no running balance printed: only the closing is checked
    const nan = D.reconcileAccount({ ...twd, rows: [{ ...twd.rows[0], amount: NaN }, twd.rows[1]] });
    assert.ok(!nan.ok && /金額/.test(nan.issue), nan.issue);                                             // an amount the parser could not read never passes
  });

  await t('reconcile: statement result in the shape the app uses (total, expect, ok) plus per-account results', () => {
    const r = D.reconcile(st);
    assert.ok(r.ok); assert.strictEqual(r.total, 240.5 + 0); // 500-250-9.5 over the two accounts that carry rows
    assert.strictEqual(r.expect, 240.5);
    assert.deepStrictEqual(r.accounts.map((a) => [a.no, a.ok, a.checked]), [[twd.no, true, true], [usd.no, true, true], [only.no, true, false]]);
    const bad = D.reconcile({ accounts: [{ ...twd, closing: 9 }, usd] });
    assert.ok(!bad.ok && !bad.accounts[0].ok && bad.accounts[1].ok);
    assert.ok(!D.reconcile({ accounts: [] }).ok);                                              // nothing found is not a pass
  });

  await t('nameKey: the settings key holding the own name of an account (exact or the masked spelling); none → null', () => {
    const s = { accounts: { 'xbk:123456***101': '薪轉戶', 'xbk:987654***321|USD': '美金戶' } };
    assert.strictEqual(D.nameKey('xbk', { no: '123456***101', ccy: 'TWD' }, s), 'xbk:123456***101');
    assert.strictEqual(D.nameKey('xbk', { no: '123456789101', ccy: 'TWD' }, s), 'xbk:123456***101');   // full number, masked key
    assert.strictEqual(D.nameKey('xbk', { no: '987654***321', ccy: 'USD' }, s), 'xbk:987654***321|USD');
    assert.strictEqual(D.nameKey('xbk', { no: '987654***321', ccy: 'TWD' }, s), null);                  // another currency
    assert.strictEqual(D.nameKey('ybk', { no: '123456***101', ccy: 'TWD' }, s), null);                  // another bank
    assert.strictEqual(D.nameKey('xbk', { no: '123456***101', ccy: 'TWD' }, {}), null);
  });

  await t('accountName: own name from settings (masked number matches), else bank + tail, currency suffix unless TWD', () => {
    const s = { accounts: { 'xbk:123456***101': '薪轉戶' } };
    assert.deepStrictEqual(st.accounts.map((a) => D.accountName(bank.id, bank.name, a, s)), ['薪轉戶', '範例銀行321(USD)', '範例銀行777']);
  });

  await t('balanceRows: opening, in, out, closing per account with ok / bad / balance-only', () => {
    const files = [{ name: 'a.pdf', bank, st }, { name: 'b.pdf', bank, st: { accounts: [{ ...twd, no: '123456***202', closing: 9 }] } }];
    const b = D.balanceRows(files, {});
    assert.deepStrictEqual(b.map((x) => [x.account, x.ccy, x.opening, x.inAmt, x.outAmt, x.closing, x.status, x.count]), [
      ['範例銀行101', 'TWD', 1000, 500, 250, 1250, 'ok', 2],
      ['範例銀行321(USD)', 'USD', 100, 0, 9.5, 90.5, 'ok', 1],
      ['範例銀行777', 'TWD', null, 0, 0, 2500000, 'balance', 0],
      ['範例銀行202', 'TWD', 1000, 500, 250, 9, 'bad', 2]]);
  });

  await t('txRows: every row of the accounts in 帳戶餘額, income and expense apart; a merged duplicate statement counts once, two months both show', () => {
    const tx = D.txRows(D.balanceRows([{ name: 'a.pdf', bank, st }], {}));
    assert.deepStrictEqual(tx.map((x) => [x.bank, x.account, x.ccy, x.date, x.desc, x.inAmt, x.outAmt, x.balance, x.note, x.status, x.file]), [
      ['範例銀行', '範例銀行101', 'TWD', '2026-10-05', '薪資', 500, null, 1500, '', 'ok', 'a.pdf'],
      ['範例銀行', '範例銀行101', 'TWD', '2026-10-20', 'ATM 提款', null, 250, 1250, '', 'ok', 'a.pdf'],
      ['範例銀行', '範例銀行321(USD)', 'USD', '2026-10-09', '手續費', null, 9.5, 90.5, '', 'ok', 'a.pdf']]);   // 777 has no rows
    // the same account as a balance list too (same month): its rows once, from the statement with transactions
    const list = { name: 'list.pdf', bank, st: { closing: '2026-10-31', accounts: [{ ...twd, rows: [], opening: null }] } };
    assert.strictEqual(D.txRows(D.balanceRows([{ name: 'a.pdf', bank, st }, list], {})).length, 3);
    // November too: both months' rows (they are different transactions); a mismatching account marks its rows bad
    const nov = { name: 'nov.pdf', bank, st: { closing: '2026-11-30', accounts: [{ ...twd, opening: 1250, closing: 1, rows: [{ date: '2026-11-03', desc: '利息', amount: 2, balance: 1252, note: '備註' }] }] } };
    const both = D.txRows(D.balanceRows([{ name: 'a.pdf', bank, st }, nov], {}));
    assert.deepStrictEqual(both.slice(-1).map((x) => [x.date, x.inAmt, x.note, x.status, x.file]), [['2026-11-03', 2, '備註', 'bad', 'nov.pdf']]);
    assert.strictEqual(both.length, 4);
  });

  await t('ocrDesc: the memo printed right after the 摘要 picture is read along with it; its digits come off the end', () => {
    assert.strictEqual(D.ocrDesc('跨行轉999999999999**9999*', { note: '999 999999999**9999*' }), '跨行轉');
    assert.strictEqual(D.ocrDesc('利息', {}), '利息');
    assert.strictEqual(D.ocrDesc('ATM 2', {}), 'ATM 2');                 // no memo on the row: nothing taken off
    assert.strictEqual(D.ocrDesc('999**', { note: '999**' }), '');        // only the memo: empty, the app then asks for a check
  });

  await t('sameNo: a masked number matches the full one (each * is one digit) when every visible character agrees', () => {
    assert.ok(D.sameNo('400100***277', '400100522277'));
    assert.ok(D.sameNo('400 100***277', '400100-522-277'));
    assert.ok(!D.sameNo('400100***277', '400100522278'));        // a visible digit differs
    assert.ok(!D.sameNo('400100***277', '40010052277'));         // different length
    assert.ok(D.sameNo('90001234****53', '90001234****53'));
  });

  await t('account key carries the currency of a foreign account (one number, several currencies); a name set for the masked number also finds the full one', () => {
    assert.strictEqual(D.accountKey('xbk', '123456***101', 'TWD'), 'xbk:123456***101');
    assert.strictEqual(D.accountKey('xbk', '987654***321', 'USD'), 'xbk:987654***321|USD');
    const s = { accounts: { 'xbk:987654***321|USD': '美金戶', 'xbk:987654***321|AUD': '澳幣戶', 'xbk:400100***277|USD': '定存A' } };
    assert.strictEqual(D.accountName('xbk', '範例銀行', { no: '987654***321', ccy: 'USD' }, s), '美金戶');
    assert.strictEqual(D.accountName('xbk', '範例銀行', { no: '987654***321', ccy: 'AUD' }, s), '澳幣戶');
    assert.strictEqual(D.accountName('xbk', '範例銀行', { no: '400100522277', ccy: 'USD' }, s), '定存A');   // the same account printed in full
    assert.strictEqual(D.accountName('xbk', '範例銀行', { no: '987654***321', ccy: 'JPY' }, s), '範例銀行321(JPY)');
  });

  await t('balanceRows: the same account in two statements is one line (the one with transactions wins); different closings mark it bad', () => {
    const det = { no: '460070***412', kind: '外匯活期', ccy: 'USD', opening: 100, closing: 90.5, rows: [{ date: '2026-10-09', desc: '手續費', amount: -9.5, balance: 90.5 }] };
    const sum = { no: '460070***412', kind: '外匯活期', ccy: 'USD', opening: null, closing: 90.5, rows: [] };
    const fix = { no: '400100522277', kind: '外匯定期', ccy: 'USD', opening: null, closing: 6000, rows: [] };
    const fixMasked = { no: '400100***277', kind: '外匯定期', ccy: 'USD', opening: null, closing: 6000, rows: [] };
    const file = (name, accounts) => ({ name, bank, st: { closing: '2026-10-31', accounts } });
    let b = D.balanceRows([file('sum.pdf', [sum, fixMasked]), file('det.pdf', [det, fix])], {});
    assert.deepStrictEqual(b.map((x) => [x.no, x.status, x.count, x.file]), [['460070***412', 'ok', 1, 'det.pdf'], ['400100***277', 'balance', 0, 'sum.pdf']]);
    b = D.balanceRows([file('sum.pdf', [{ ...sum, closing: 91 }]), file('det.pdf', [det])], {});
    assert.strictEqual(b.length, 1); assert.strictEqual(b[0].status, 'bad'); assert.ok(/兩份/.test(b[0].issue), b[0].issue);
    // two months of the same account, or two statements that both carry transactions: never merged
    const oct = { name: 'oct.pdf', bank, st: { closing: '2026-10-31', accounts: [det] } };
    const nov = { name: 'nov.pdf', bank, st: { closing: '2026-11-30', accounts: [{ ...det, opening: 90.5, closing: 80, rows: [{ date: '2026-11-02', desc: '手續費', amount: -10.5, balance: 80 }] }] } };
    assert.strictEqual(D.balanceRows([oct, nov], {}).length, 2);
    assert.strictEqual(D.balanceRows([{ ...oct, name: 'a.pdf' }, { ...oct, name: 'b.pdf' }], {}).length, 2);
    const octSum = { name: 'sum.pdf', bank, st: { closing: '2026-10-30', accounts: [sum] } };
    assert.strictEqual(D.balanceRows([octSum, oct], {}).length, 1);                                      // balance list + transactions, same month
    assert.strictEqual(D.balanceRows([{ ...octSum, st: { closing: '2026-11-30', accounts: [sum] } }, oct], {}).length, 2); // another month
    // different currency or different number: separate lines
    assert.strictEqual(D.balanceRows([file('a.pdf', [det, { ...sum, ccy: 'AUD', closing: 0 }])], {}).length, 2);
  });

  await t('detect: the parser with the most keys wins (at least two of its keys); a tie or too few is no answer; spaces in the text do not matter', () => {
    D.register({ id: 'aaa', name: 'A', keys: ['甲銀行', '綜合對帳單'], parse: () => ({}) });
    D.register({ id: 'bbb', name: 'B', keys: ['乙銀行', '綜合對帳單'], parse: () => ({}) });
    assert.strictEqual(D.detect({ text: '甲 銀 行 綜 合 對 帳 單' }).id, 'aaa');
    assert.strictEqual(D.detect({ text: '綜合對帳單' }), null);                                   // one key each: below the minimum of two
    assert.strictEqual(D.detect({ text: '甲銀行' }), null);                                        // one key of aaa is not enough, even without a rival
    assert.strictEqual(D.detect({ text: '甲銀行乙銀行綜合對帳單' }), null);                       // both parsers reach two keys: a tie
    assert.strictEqual(D.detect({ text: '信用卡電子帳單' }), null);
    D.register({ id: 'ccc', name: 'C', keys: ['丙銀行存款'], parse: () => ({}) });                // a parser with a single key needs just that one
    assert.strictEqual(D.detect({ text: '丙銀行存款對帳單' }).id, 'ccc');
    D.list.length = 0;
  });

  await t('export: deposit statements give no 轉帳 or 繳費 rows (they would count twice); 帳戶餘額 TSV and sheet, one line per account', async () => {
    assert.ok(!('process' in D), 'a deposit statement has no output rows');
    const slip = { card: '薪轉戶', date: '2026-10-31', desc: '儲蓄提存', type: '儲蓄帳戶', amount: 1000, kind: 'deduct', sheet: '轉帳' };
    const tsv = E.bankTSV([slip]).split('\n').map((l) => l.split('\t'));  // the 轉帳 sheet stays the payslips' own
    assert.deepStrictEqual(tsv, [E.BANK_HEAD, ['薪轉戶', '2026/10/31', '儲蓄提存', '轉帳', '儲蓄帳戶', '1000', '']]);
    assert.deepStrictEqual(E.payRows([{ file: 'a.pdf', bank: 'xbk', cur: 500, kind: 'deposit' }]), []);
    // the balance table
    const bals = D.balanceRows([{ name: 'a.pdf', bank, st }], {});
    const btsv = E.balanceTSV(bals).split('\n').map((l) => l.split('\t'));
    assert.deepStrictEqual(btsv[0], E.BAL_HEAD);
    assert.deepStrictEqual(btsv[1], ['範例銀行', '範例銀行101', 'TWD', '2026/10/31', '1000', '500', '250', '1250', '通過', '2', 'a.pdf']); // 截止日 = the statement's closing date
    assert.deepStrictEqual(btsv[3], ['範例銀行', '範例銀行777', 'TWD', '2026/10/31', '', '0', '0', '2500000', '只有餘額', '0', 'a.pdf']);
    // the xlsx round-trips both sheets
    const buf = await E.toXlsx([], [], bals);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    const wl = wb.getWorksheet(E.BAL_SHEET);
    assert.ok(!wb.getWorksheet('轉帳'), 'no 轉帳 sheet from balances alone');
    assert.deepStrictEqual([wl.getRow(1).getCell(2).value, wl.getRow(2).getCell(2).value, wl.getRow(2).getCell(8).value], ['帳戶', '範例銀行101', 1250]);
    assert.deepStrictEqual([wl.getRow(1).getCell(4).value, wl.getRow(2).getCell(4).value.toISOString().slice(0, 10), wl.getRow(2).getCell(4).numFmt], ['資料截止日', '2026-10-31', 'yyyy/m/d']);
    assert.ok(/^A1:K1$/.test(String(wl.autoFilter)), 'the 帳戶餘額 header carries Excel filter buttons (sort in Excel): ' + JSON.stringify(wl.autoFilter));
    assert.ok(!(await (async () => { const w2 = new ExcelJS.Workbook(); await w2.xlsx.load(await E.toXlsx([], [])); return w2.getWorksheet(E.BAL_SHEET); })()), 'no 帳戶餘額 sheet without balances');
  });

  await t('settings: accounts is kept, validated and merged like cardByLast4', () => {
    const S = CC.settings;
    assert.deepStrictEqual(S.defaults().accounts, {});
    const s = S.importJSON(JSON.stringify({ accounts: { 'xbk:123456***101': '薪轉戶' } }));
    assert.deepStrictEqual(s.accounts, { 'xbk:123456***101': '薪轉戶' });
    assert.throws(() => S.importJSON(JSON.stringify({ accounts: { k: 5 } })), /名稱必須是文字/);
    assert.throws(() => S.importJSON(JSON.stringify({ accounts: [] })), /accounts 必須是物件/);
    const merged = S.importJSON(JSON.stringify({ rules: [] }), s);                                // a partial import keeps what is there
    assert.deepStrictEqual(merged.accounts, { 'xbk:123456***101': '薪轉戶' });
  });

  await t('settings: rates (TWD per unit) kept when positive, validated, merged by currency', () => {
    const S = CC.settings;
    assert.deepStrictEqual(S.defaults().rates, {});
    const s = S.importJSON(JSON.stringify({ rates: { USD: 30.5, AUD: 20 } }));
    assert.deepStrictEqual(s.rates, { USD: 30.5, AUD: 20 });
    assert.throws(() => S.importJSON(JSON.stringify({ rates: { USD: 0 } })), /USD 的匯率必須是正數/);
    assert.throws(() => S.importJSON(JSON.stringify({ rates: { USD: '30' } })), /USD 的匯率必須是正數/);
    assert.throws(() => S.importJSON(JSON.stringify({ rates: { usd: 30 } })), /幣別代碼/);
    assert.throws(() => S.importJSON(JSON.stringify({ rates: [] })), /rates 必須是物件/);
    assert.deepStrictEqual(S.importJSON(JSON.stringify({ rules: [] }), s).rates, { USD: 30.5, AUD: 20 }); // a partial import keeps them
  });

  await t('rates: 富邦 statement first, then the settings, then the built-in default; a currency with none is missing', () => {
    const fubon = (closing, rates) => ({ name: 'f.pdf', bank: { id: 'fubon', name: '台北富邦' }, st: { closing, accounts: [], rates } });
    const files = [fubon('2026-09-30', { USD: 11, AUD: 12 }), fubon('2026-10-31', { USD: 21 })];
    const r = D.rates(['USD', 'AUD', 'JPY', 'ZAR', 'XYZ', 'TWD', '外幣'], files, { rates: { JPY: 0.5, AUD: 99 } });
    assert.deepStrictEqual([r.USD.rate, r.USD.src, r.USD.month], [21, 'fubon', '2026-10']);   // the latest 富邦 month
    assert.deepStrictEqual([r.AUD.rate, r.AUD.src, r.AUD.month], [12, 'fubon', '2026-09']);   // an older 富邦 table still beats the settings
    assert.deepStrictEqual([r.JPY.rate, r.JPY.src], [0.5, 'settings']);
    assert.deepStrictEqual([r.ZAR.rate, r.ZAR.src], [D.DEFAULT_RATES.ZAR, 'default']);
    assert.ok(!r.XYZ && !r.TWD && !r['外幣'], 'no rate for an unknown currency, TWD or the unnamed 外幣');
    for (const c of ['USD', 'AUD', 'ZAR', 'JPY', 'EUR', 'GBP', 'HKD', 'CNY', 'CAD', 'CHF', 'NZD', 'SEK', 'SGD', 'THB'])
      assert.ok(D.DEFAULT_RATES[c] > 0, 'a default for every currency of the 富邦 table: ' + c);
  });

  await t('rates: 將來銀行 comes after 富邦 and before the settings', () => {
    const st = (id, name, closing, rates) => ({ name: id + '.pdf', bank: { id, name }, st: { closing, accounts: [], rates } });
    const files = [st('nextbank', '將來銀行', '2026-11-30', { USD: 22, EUR: 36, JPY: 0.2 }), st('fubon', '台北富邦', '2026-10-31', { USD: 21 })];
    const r = D.rates(['USD', 'EUR', 'JPY', 'GBP'], files, { rates: { JPY: 0.5, GBP: 40 } });
    assert.deepStrictEqual([r.USD.rate, r.USD.src], [21, 'fubon']);                          // 富邦 first, even an older month
    assert.deepStrictEqual([r.EUR.rate, r.EUR.src, r.EUR.month], [36, 'nextbank', '2026-11']);
    assert.deepStrictEqual([r.JPY.rate, r.JPY.src], [0.2, 'nextbank']);                       // before the settings
    assert.deepStrictEqual([r.GBP.rate, r.GBP.src], [40, 'settings']);
    assert.strictEqual(D.rateSrc(r.EUR), '將來銀行 2026-11 月底關帳匯率');
    assert.strictEqual(D.rateSrc(D.rates(['USD'], files.slice(1), {}).USD), '台北富邦 2026-10 月底買匯');
  });

  await t('bankRows: per bank, TWD plus each foreign currency at its rate; a currency without a rate is missing, never added', () => {
    const L = (bankId, ccy, closing, status = 'ok') => ({ bank: bankId === 'a' ? '甲銀行' : '乙銀行', bankId, ccy, closing, status });
    const lines = [L('a', 'TWD', 1000), L('a', 'USD', 10.5), L('a', 'USD', 4.5, 'bad'), L('a', 'TWD', 500.5), L('b', 'ZAR', 100), L('b', '外幣', 7), L('b', 'TWD', null, 'balance')];
    const rates = D.rates(['USD', 'ZAR', '外幣'], [], { rates: { USD: 30 } });
    const [a, b] = D.bankRows(lines, rates);
    assert.deepStrictEqual([a.bank, a.accounts, a.bad, a.twd, a.fxTwd, a.total, a.missing], ['甲銀行', 4, 1, 1500.5, 450, 1950.5, []]);
    assert.deepStrictEqual(a.fx, [{ ccy: 'USD', amount: 15, rate: 30, src: 'settings', twd: 450 }]);
    assert.deepStrictEqual([b.accounts, b.twd, b.fxTwd, b.total, b.missing], [3, 0, 170, 170, ['外幣']]);  // ZAR at the default 1.7; 外幣 has no rate
    assert.deepStrictEqual(b.fx.map((x) => [x.ccy, x.amount, x.twd]), [['ZAR', 100, 170], ['外幣', 7, null]]);
    const all = D.bankTotal([a, b]);
    assert.deepStrictEqual([all.accounts, all.bad, all.twd, all.fxTwd, all.total, all.missing], [7, 1, 1500.5, 620, 2120.5, ['外幣']]);
  });

  await t('bankRows: two months of one account count once, the latest month; another account of an older month still counts', () => {
    const L = (no, month, closing) => ({ bank: '甲銀行', bankId: 'a', no, ccy: 'TWD', closing, status: 'ok', month, asOf: month + '-30' });
    const [a] = D.bankRows([L('123***9', '2026-09', 100), L('1234569', '2026-10', 150), L('555***1', '2026-09', 7)], {});
    assert.deepStrictEqual([a.accounts, a.twd, a.total], [2, 157, 157]);   // 123***9 = 1234569: only October; 555***1 has only September
    // 截止日 of the bank = the dates of the balances it adds up (the dropped September line of 123***9 is not one of them)
    assert.deepStrictEqual([a.from, a.to, D.asOfText(a)], ['2026-09-30', '2026-10-30', '2026-09-30～2026-10-30']);
    const [one] = D.bankRows([L('1234569', '2026-10', 150)], {});
    assert.deepStrictEqual([one.from, one.to, D.asOfText(one)], ['2026-10-30', '2026-10-30', '2026-10-30']);
    assert.deepStrictEqual([D.bankTotal([a, one]).from, D.bankTotal([a, one]).to, D.asOfText({})], ['2026-09-30', '2026-10-30', '']);
  });

  await t('export 交易明細: TSV and sheet with income and expense apart, a mismatching account red; a 中信 row says its 摘要 is a picture', async () => {
    const ctbc = { id: 'ctbc', name: '中國信託' };
    const pic = { name: 'c.pdf', bank: ctbc, st: { closing: '2026-10-31', accounts: [{ no: '11111**2222*', kind: '存款', ccy: 'TWD', opening: 10, closing: 5, rows: [{ date: '2026-10-02', desc: '', amount: -4, balance: 6 }] }] } };
    const tx = D.txRows(D.balanceRows([{ name: 'a.pdf', bank, st }, pic], {}));
    const tsv = E.txTSV(tx).split('\n').map((l) => l.split('\t'));
    assert.deepStrictEqual(tsv[0], E.TX_HEAD);
    assert.deepStrictEqual(tsv[1], ['範例銀行', '範例銀行101', 'TWD', '2026/10/5', '薪資', '500', '', '1500', '', '通過', 'a.pdf']);
    assert.deepStrictEqual(tsv[4], ['中國信託', '中國信託2222', 'TWD', '2026/10/2', '（摘要是圖片，見原對帳單）', '', '4', '6', '', '不符', 'c.pdf']);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await E.toXlsx([], [], D.balanceRows([{ name: 'a.pdf', bank, st }], {}), null, tx));
    const ws = wb.getWorksheet(E.TX_SHEET);
    assert.deepStrictEqual([ws.getRow(2).getCell(4).value.toISOString().slice(0, 10), ws.getRow(2).getCell(6).value, ws.getRow(3).getCell(7).value], ['2026-10-05', 500, 250]);
    assert.strictEqual(ws.getRow(5).getCell(1).fill.fgColor.argb, 'FF' + E.FILL_BAD);
    assert.strictEqual(String(ws.autoFilter), 'A1:K1');
    assert.ok(!(await (async () => { const w2 = new ExcelJS.Workbook(); await w2.xlsx.load(await E.toXlsx([], [], D.balanceRows([{ name: 'a.pdf', bank, st }], {}), null, [])); return w2.getWorksheet(E.TX_SHEET); })()), 'no 交易明細 sheet without rows');
  });

  await t('export 銀行彙整: TSV and sheet, one line per bank, 總計 last, the rate and its source on every line', async () => {
    const L = (bankId, ccy, closing, status = 'ok') => ({ bank: bankId === 'a' ? '甲銀行' : '乙銀行', bankId, ccy, closing, status, asOf: bankId === 'a' ? '2026-10-31' : '2026-10-30' });
    const fubon = { name: 'f.pdf', bank: { id: 'fubon', name: '台北富邦' }, st: { closing: '2026-10-31', accounts: [], rates: { USD: 30 } } };
    const rows = D.bankRows([L('a', 'TWD', 1000), L('a', 'USD', 15, 'bad'), L('b', '外幣', 7)], D.rates(['USD', '外幣'], [fubon], {}));
    const sums = { rows, total: D.bankTotal(rows) };
    const tsv = E.bankSumTSV(sums).split('\n').map((l) => l.split('\t'));
    assert.deepStrictEqual(tsv[0], E.SUM_HEAD);
    assert.deepStrictEqual([E.SUM_HEAD[1], E.SUM_HEAD[7], E.BAL_HEAD[3]], ['資料截止日', '核對', '資料截止日']);   // the same words as on the page
    assert.deepStrictEqual(tsv[1], ['甲銀行', '2026/10/31', '2', '1000', 'USD 15', '450', '1450', '1 個不符', 'USD 30（台北富邦 2026-10 月底買匯）']);
    assert.deepStrictEqual(tsv[2], ['乙銀行', '2026/10/30', '1', '0', '外幣 7', '0', '0', '缺匯率', '外幣 —（缺匯率）；外幣 缺匯率，沒算進合計']);
    assert.deepStrictEqual(tsv[3], ['總計', '2026/10/30～2026/10/31', '3', '1000', '', '450', '1450', '1 個不符', '外幣 缺匯率，沒算進合計']);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await E.toXlsx([], [], [], sums));
    const ws = wb.getWorksheet(E.SUM_SHEET);
    assert.deepStrictEqual([ws.getRow(2).getCell(1).value, ws.getRow(2).getCell(2).value, ws.getRow(2).getCell(7).value, ws.getRow(4).getCell(1).value, ws.getRow(4).getCell(7).value],
      ['甲銀行', '2026/10/31', 1450, '總計', 1450]);
    assert.strictEqual(String(ws.autoFilter), 'A1:I3', 'the filter leaves 總計 out, so sorting keeps it last');
    assert.ok(!(await (async () => { const w2 = new ExcelJS.Workbook(); await w2.xlsx.load(await E.toXlsx([], [])); return w2.getWorksheet(E.SUM_SHEET); })()), 'no 銀行彙整 sheet without balances');
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
