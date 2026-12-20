// node test/export.test.cjs — 匯出：TSV／Excel、核對結果、繳費、公式字元防護、存檔、複製欄位對帳本表頭（原 logic.test 的一部分；共用的準備在 logic_common.cjs）
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const L = require('./logic_common.cjs');
const { CC, S, C, FIX, need, HAVE_EXP, HAVE_WB, PERSONAL, expected, BANK_ID, BANK_NAME, KEYS, toAB } = L;
const { t, done } = L.runner();

(async () => {
  console.log('export.test');
  const { allRows, checks } = await L.exportRows();

  // ---------------- export ----------------
  await t('toTSV header and rows', () => {
    const tsv = CC.exporter.toTSV(allRows.filter((r) => r.sheet === '固定'));
    const lines = tsv.split('\n');
    assert.strictEqual(lines[0], '日期\t消費類型\t摘要\t消費方式\t分期數\t金額');
    assert.strictEqual(lines.length, allRows.filter((r) => r.sheet === '固定').length + 1);
    assert.ok(lines.length > 1);
    assert.ok(/^\d{4}\/\d{1,2}\/\d{1,2}\t/.test(lines[1]), lines[1]);
    assert.ok(lines.every((l) => l.split('\t').length === 6));
  });

  await t('toXlsx round-trips via ExcelJS', async () => {
    const rows = allRows.map((r) => ({ ...r }));
    rows.find((r) => r.sheet === '浮動').guess = true; // force one yellow cell
    const bad = checks.map((c) => ({ ...c })); bad[0].ok = false;
    const buf = await CC.exporter.toXlsx(rows, bad);
    assert.ok(buf instanceof ArrayBuffer);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    assert.deepStrictEqual(wb.worksheets.map((w) => w.name), ['固定', '浮動', '核對結果', '繳費']);
    const fx = wb.getWorksheet('固定'), fl = wb.getWorksheet('浮動'), ck = wb.getWorksheet('核對結果');
    assert.strictEqual(fx.rowCount - 1, rows.filter((r) => r.sheet === '固定').length);
    assert.strictEqual(fl.rowCount - 1, rows.filter((r) => r.sheet === '浮動').length);
    assert.strictEqual(fx.getRow(1).getCell(1).value, '日期'); assert.strictEqual(fx.getRow(1).getCell(1).font.bold, true);
    const d = fl.getRow(2).getCell(1);
    assert.ok(d.value instanceof Date, 'date cell'); assert.strictEqual(d.numFmt, 'yyyy/m/d');
    const sorted = CC.exporter.sortRows(rows.filter((r) => r.sheet === '浮動'));
    assert.strictEqual(d.value.toISOString().slice(0, 10), sorted[0].date);
    assert.strictEqual(fl.getRow(2).getCell(4).value, sorted[0].card);
    assert.strictEqual(fl.getRow(2).getCell(6).value, sorted[0].amount);
    sorted.forEach((x, i) => {
      const r = fl.getRow(i + 2);
      const f2 = r.getCell(2).fill, f3 = r.getCell(3).fill;
      assert.strictEqual(!!(f2 && f2.fgColor && f2.fgColor.argb === 'FFFFF2CC'), !!x.guess, 'guess fill row ' + (i + 2));
      assert.strictEqual(!!(f3 && f3.fgColor && f3.fgColor.argb === 'FFDDEBF7'), !!x.ocr, 'ocr fill row ' + (i + 2));
    });
    assert.strictEqual(sorted.filter((x) => x.ocr).length, rows.filter((r) => r.sheet === '浮動' && r.ocr).length);
    assert.ok(sorted.some((x) => x.ocr));
    assert.strictEqual(fl.getColumn(3).width, 45);
    assert.strictEqual(fl.views[0].state, 'frozen');
    assert.strictEqual(ck.getRow(1).getCell(6).value, '明細合計(含繳款)');
    assert.strictEqual(ck.getRow(2).getCell(8).value, '不符，請檢查');
    assert.strictEqual(ck.getRow(2).getCell(1).fill.fgColor.argb, 'FFF8CBAD');
    assert.strictEqual(ck.getRow(2).getCell(2).value, BANK_NAME[bad[0].bank]);
    assert.ok(ck.getRow(2).getCell(3).value instanceof Date);
    assert.strictEqual(ck.getRow(3).getCell(8).value, '通過');
    assert.ok(!ck.getRow(3).getCell(1).fill || ck.getRow(3).getCell(1).fill.type !== 'pattern');
    assert.ok(String(ck.getRow(bad.length + 3).getCell(1).value).startsWith('說明：'));
    // confirmed rows lose their highlight
    const buf2 = await CC.exporter.toXlsx(rows.map((r) => ({ ...r, confirmed: true })), checks);
    const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(buf2);
    const ws2 = wb2.getWorksheet('浮動');
    for (let i = 2; i <= ws2.rowCount; i++) assert.ok(!ws2.getRow(i).getCell(3).fill || ws2.getRow(i).getCell(3).fill.type !== 'pattern');
  });

  await t('核對結果: 繳款截止日 appended last (date / 無需繳款 / empty)', async () => {
    const E = CC.exporter;
    assert.strictEqual(E.dueOf(100, '2026-11-02'), '2026-11-02');
    assert.strictEqual(E.dueOf(0, '2026-10-30'), '無需繳款');
    assert.strictEqual(E.dueOf(-240, undefined), '無需繳款');
    assert.strictEqual(E.dueOf(100, undefined), null);
    assert.strictEqual(E.dueOf(null, undefined), null); // failed statement
    const base = { bank: 'tsb', closing: '2026-10-18', prev: 0, total: 0, expect: 0, ok: true, count: 0 };
    const buf = await E.toXlsx([], [{ ...base, file: 'a.pdf', cur: 100, due: '2026-11-02' },
      { ...base, file: 'b.pdf', cur: -5, due: undefined }, { ...base, file: 'c.pdf', cur: 100 }]);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    const ck = wb.getWorksheet('核對結果');
    assert.strictEqual(ck.getRow(1).getCell(9).value, '輸出筆數'); // older columns stay put
    assert.strictEqual(ck.getRow(1).getCell(10).value, '繳款截止日');
    const d = ck.getRow(2).getCell(10);
    assert.ok(d.value instanceof Date); assert.strictEqual(d.value.toISOString().slice(0, 10), '2026-11-02');
    assert.strictEqual(d.numFmt, 'yyyy/m/d');
    assert.strictEqual(ck.getRow(3).getCell(10).value, '無需繳款');
    assert.strictEqual(ck.getRow(4).getCell(10).value, null);
    assert.strictEqual(ck.getColumn(10).width, 11);
  });

  await t('繳費: sheet and copy share columns; only owed statements, by 繳款截止日', async () => {
    const E = CC.exporter;
    const base = { closing: '2026-10-01', prev: 0, total: 0, expect: 0, ok: true, count: 0 };
    const cks = [
      { ...base, file: 'a.pdf', bank: 'tcb', cur: 300, due: '2026-10-15', card: '合庫信用卡' },
      { ...base, file: 'b.pdf', bank: '台北富邦', cur: 1000, due: '2026-09-03', card: '台北富邦信用卡' },
      { ...base, file: 'c.pdf', bank: 'mega', cur: 0, due: '2026-10-01' }, // 無需繳款
      { ...base, file: 'd.pdf', bank: 'ctbc', cur: 2500, card: '中國信託信用卡' }, // no date found
      { ...base, file: 'e.pdf', bank: 'tsb', cur: null },                   // failed statement
    ];
    assert.deepStrictEqual(E.payRows(cks).map((p) => [p.card, p.due, p.method, p.amount]), [
      ['台北富邦信用卡', '2026-09-03', '台北富邦銀行', 1000],
      ['合庫信用卡', '2026-10-15', '合庫銀行', 300],
      ['中國信託信用卡', null, '中國信託商業銀行', 2500],
    ]);
    const lines = E.payTSV(cks).split('\n');
    assert.strictEqual(lines[0], '信用卡名稱\t日期\t摘要\t繳款方式\t還款金額');
    assert.strictEqual(lines[1], '台北富邦信用卡\t2026/9/3\t\t台北富邦銀行\t1000');
    assert.strictEqual(lines[3], '中國信託信用卡\t\t\t中國信託商業銀行\t2500');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await E.toXlsx([], cks));
    const ws = wb.getWorksheet('繳費');
    assert.deepStrictEqual(ws.getRow(1).values.slice(1), E.PAY_HEAD);
    assert.strictEqual(ws.rowCount, 4);
    const r = ws.getRow(2);
    assert.strictEqual(r.getCell(1).value, '台北富邦信用卡');
    assert.ok(r.getCell(2).value instanceof Date); assert.strictEqual(r.getCell(2).value.toISOString().slice(0, 10), '2026-09-03');
    assert.strictEqual(r.getCell(2).numFmt, 'yyyy/m/d');
    assert.strictEqual(r.getCell(3).value, null);
    assert.strictEqual(r.getCell(4).value, '台北富邦銀行');
    assert.strictEqual(r.getCell(5).value, 1000);
    assert.strictEqual(ws.getRow(4).getCell(2).value, null);
  });

  await t('toTSV: 分期數 pasted as text ="3/12"; amounts stay numeric', () => {
    const E = CC.exporter;
    const rows = [
      { date: '2026-10-18', type: '外食', desc: '某店', card: '卡', inst: '3/12', amount: 100 },
      { date: '2026-10-18', type: '外食', desc: '回饋', card: '卡', inst: null, amount: -3 },
      { date: '2026-10-18', type: '外食', desc: '怪', card: '卡', inst: '=1+1', amount: 0.5 },
    ];
    const cells = E.toTSV(rows).split('\n').slice(1).map((l) => l.split('\t'));
    assert.strictEqual(cells[0][4], '="3/12"');
    assert.strictEqual(cells[0][5], '100');
    assert.strictEqual(cells[1][4], ''); assert.strictEqual(cells[1][5], '-3'); // negative amount NOT prefixed
    assert.strictEqual(cells[2][4], "'=1+1"); assert.strictEqual(cells[2][5], '0.5');
    assert.strictEqual(E.instCell(' 2/6 '), '="2/6"');
  });

  await t('toTSV neutralises formula-looking text cells (CSV injection)', () => {
    const E = CC.exporter;
    for (const d of ['=HYPERLINK("http://x","y")', '+1', '-2+3', '@SUM(A1)', '  =1', '\t=1', '\r=1'])
      assert.ok(E.textCell(d).startsWith("'"), JSON.stringify(d));
    for (const d of ['星光超市', 'a=b', '7-ELEVEN', '', null]) assert.ok(!E.textCell(d).startsWith("'"), String(d));
    const tsv = E.toTSV([{ date: '2026-10-01', type: '+外食', desc: '=cmd|"/c calc"!A0', card: '@卡', inst: null, amount: -5 }]);
    const c = tsv.split('\n')[1].split('\t');
    assert.strictEqual(c.length, 6);
    assert.deepStrictEqual(c.slice(1), ["'+外食", `'=cmd|"/c calc"!A0`, "'@卡", '', '-5']);
  });

  await t('textCell → unTSV round-trip over risky leading chars; plain apostrophes untouched', () => {
    const E = CC.exporter, flat = (x) => x.replace(/[\t\r\n]+/g, ' ');
    const leads = ['=', '+', '-', '@', '\t', '\r', ' ', '  ', ' =', '\t=', '\r-', '\t\t'];
    for (const a of leads) for (const b of ['', 'foo', '退款', "'x", '=1', "Domino's"]) {
      const raw = a + b, cell = E.textCell(raw);
      assert.ok(cell.startsWith("'") || !/^[\t\r\s]*[=+\-@]/.test(raw), JSON.stringify(raw));
      assert.strictEqual(S.unTSV(cell), flat(raw), JSON.stringify(raw));
    }
    for (const d of ["Domino's", "'quoted'", "'", "''", "McDonald's 麥當勞", '星光超市', 'a=b'])
      assert.strictEqual(S.unTSV(d), d, d);
    assert.strictEqual(S.unTSV(E.textCell('\tfoo')), ' foo');
  });

  await t('toXlsx writes formula-looking 摘要 / 分期數 as plain strings, amounts as numbers', async () => {
    const rows = [{ sheet: '浮動', date: '2026-10-01', type: '外食', desc: '=1+1', card: '卡', inst: '3/12', amount: -3 }];
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await CC.exporter.toXlsx(rows, []));
    const r = wb.getWorksheet('浮動').getRow(2);
    assert.strictEqual(r.getCell(3).value, '=1+1'); assert.strictEqual(r.getCell(3).type, ExcelJS.ValueType.String);
    assert.strictEqual(r.getCell(5).value, '3/12'); assert.strictEqual(r.getCell(5).type, ExcelJS.ValueType.String);
    assert.strictEqual(r.getCell(6).value, -3);
  });

  await t('save() via downloads capability', async () => {
    delete globalThis.claude;
    await assert.rejects(CC.exporter.save('a.xlsx', new ArrayBuffer(1)), (e) => e.code === 'unavailable');
    let got;
    globalThis.claude = { use: async (n) => (n === 'downloads' ? { save: async (o) => { got = o; return { status: 'saved' }; } } : null) };
    assert.strictEqual(await CC.exporter.save('a.xlsx', new ArrayBuffer(3)), 'saved');
    assert.strictEqual(got.filename, 'a.xlsx'); assert.ok(got.data instanceof Blob); assert.strictEqual(got.data.size, 3);
    globalThis.claude = { use: async () => ({ save: async () => { throw { code: 'declined' }; } }) };
    await assert.rejects(CC.exporter.save('a.xlsx', new ArrayBuffer(1)), (e) => e.code === 'declined');
    globalThis.claude = { use: async () => null };
    await assert.rejects(CC.exporter.save('a.xlsx', new ArrayBuffer(1)), (e) => e.code === 'unavailable');
    delete globalThis.claude;
  });

  // Paste layout: the copy buttons' columns must equal the owner's ledger sheet headers (row 1), in order.
  if (need(['帳本.xlsx'], 'export.test: copy columns vs the ledger sheet headers')) {
    await t('複製 columns match the headers of 固定/浮動/收入/轉帳 in 帳本.xlsx', async () => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(toAB(fs.readFileSync(path.join(FIX, '帳本.xlsx'))));
      const E = CC.exporter;
      const want = { Spend2: E.HEAD, Spend1: E.HEAD, Incomes: E.INCOME_HEAD, Bank: E.BANK_HEAD };
      for (const [sheet, head] of Object.entries(want)) {
        const ws = wb.getWorksheet(sheet);
        assert.ok(ws, '帳本.xlsx has no ' + sheet);
        const got = head.map((_, i) => String(ws.getRow(1).getCell(i + 1).text).trim());
        assert.deepStrictEqual(got, head, sheet);
      }
    });
  }


  done();
})();
