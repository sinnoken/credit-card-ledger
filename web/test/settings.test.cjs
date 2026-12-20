// node test/settings.test.cjs — 設定：載入與儲存、匯入帳本的錯誤處理、設定 JSON 的匯出入、合併與防污染（原 logic.test 的一部分；共用的準備在 logic_common.cjs）
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const L = require('./logic_common.cjs');
const { CC, S, C, FIX, need, HAVE_EXP, HAVE_WB, PERSONAL, expected, BANK_ID, BANK_NAME, KEYS, toAB } = L;
const { t, done } = L.runner();

(async () => {
  console.log('settings.test');
  const { su } = L, { sx } = await L.ownerSettings();

  // ---------------- settings ----------------
  let s;
  await t('load() without localStorage returns defaults', () => {
    s = S.load();
    assert.strictEqual(s.dateMode, '入帳日');
    assert.strictEqual(s.cards.tcb.name, '合庫信用卡');
    assert.strictEqual(s.cards.mega.name, '兆豐信用卡');
    assert.strictEqual(s.cards.ctbc.name, '中國信託信用卡');
    assert.strictEqual(Object.keys(s.cards).length, 8);
    for (const [id, c] of Object.entries(s.cards)) {
      assert.ok(/^\S+信用卡$/.test(c.name), id + ' neutral card name');
      assert.strictEqual(c.defaultType, '日用其他', id + ' neutral defaultType');
    }
    assert.deepStrictEqual(s.cardByLast4, {}); assert.deepStrictEqual(s.learned, {});
    const words = s.rules.flatMap((r) => r.words);
    for (const w of ['7-ELEVEN', '台灣電力', 'MOMO', 'ETAG', '中油']) assert.ok(words.includes(w), 'generic rule ' + w);
    assert.ok(s.rules.every((r) => s.fixedTypes.includes(r.type) || s.floatingTypes.includes(r.type)), 'rule types are known types');
    assert.strictEqual(s.fixedTypes.length, 21);
    assert.strictEqual(s.floatingTypes.length, 24);
    assert.deepStrictEqual(s.ocrFix, CC.ocr.DEFAULT_FIX); // one list: the OCR module's
    assert.strictEqual(S.save(s), false);
  });

  await t('load()/save() with a throwing localStorage do not throw', () => {
    globalThis.localStorage = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
    assert.strictEqual(S.load().dateMode, '入帳日');
    assert.strictEqual(S.save(s), false);
    const mem = {};
    globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); } };
    const s2 = S.load(); s2.dateMode = '消費日'; s2.cardByLast4 = { 1234: '我的副卡' };
    assert.strictEqual(S.save(s2), true);
    const s3 = S.load();
    assert.strictEqual(s3.dateMode, '消費日'); assert.strictEqual(s3.cardByLast4['1234'], '我的副卡');
    mem['cc-settings-v1'] = '{broken';
    assert.strictEqual(S.load().dateMode, '入帳日');
    delete globalThis.localStorage;
  });

  await t('importWorkbook rejects garbage with Chinese message', async () => {
    await assert.rejects(S.importWorkbook(new ArrayBuffer(8)), (e) => /[一-鿿]/.test(e.message));
  });

  await t('importWorkbook marks conflicts; learn() clears them; 固定 types added', async () => {
    const wb = new ExcelJS.Workbook();
    const f = wb.addWorksheet('固定'), v = wb.addWorksheet('浮動');
    for (const ws of [f, v]) ws.addRow(['日期', '消費類型', '摘要']);
    f.addRow([new Date(), '自訂固定', '某某　社區']);
    v.addRow([new Date(), '外食', { richText: [{ text: 'ＡＢＣ' }, { text: ' 小吃' }] }]);
    v.addRow([new Date(), '點心', 'abc小吃']);
    v.addRow([new Date(), null, '沒類型']);
    const res = await S.importWorkbook(await wb.xlsx.writeBuffer());
    assert.strictEqual(res.count, 2); assert.strictEqual(res.conflicts, 1);
    assert.deepStrictEqual(res.learned['ABC小吃'], { desc: 'abc小吃', type: '點心', conflict: true });
    assert.strictEqual(S.applyWorkbook(S.defaults(), res).learned['ABC小吃'].src, 'workbook');
    assert.ok(res.fixedTypes.includes('自訂固定') && res.fixedTypes.includes('電費'));
    const s2 = S.applyWorkbook(S.defaults(), res);
    assert.deepStrictEqual(C.classify('ABC 小吃', 'x', s2, null), { type: '點心', guess: true });
    assert.strictEqual(C.sheetOf('自訂固定', s2), '固定');
    S.learn(s2, 'abc小吃', '外食');
    assert.deepStrictEqual(C.classify('ABC 小吃', 'x', s2, null), { type: '外食', guess: false });
  });

  // ---------------- settings JSON ----------------
  await t('exportJSON → importJSON round-trip; validation', () => {
    for (const x of [s, su, sx]) {
      const back = S.importJSON(S.exportJSON(x));
      assert.deepStrictEqual(back, JSON.parse(JSON.stringify(x)));
    }
    const zh = (e) => e instanceof Error && /[一-鿿]/.test(e.message);
    assert.throws(() => S.importJSON('garbage'), zh);
    assert.throws(() => S.importJSON('[1,2]'), zh);
    assert.throws(() => S.importJSON('{"dateMode":"明天"}'), zh);
    assert.throws(() => S.importJSON('{"rules":[{"words":"x","type":"y"}]}'), zh);
    assert.throws(() => S.importJSON('{"learned":{"A":1}}'), zh);
    assert.strictEqual(S.importJSON('{"dateMode":"消費日"}').cards.ctbc.name, '中國信託信用卡');
  });

  await t('importJSON(str, current) merges cards per bank and field onto current', () => {
    const cur = S.defaults();
    cur.cards.fubon.defaultType = '娛樂'; cur.cards.tcb.name = '我的合庫';
    cur.cards.mine = { name: '自訂卡', defaultType: '外食' };
    const out = S.importJSON('{"cards":{"tcb":{"defaultType":"停車"}}}', cur);
    assert.strictEqual(out.cards.fubon.defaultType, '娛樂');
    assert.strictEqual(out.cards.tcb.name, '我的合庫');
    assert.strictEqual(out.cards.tcb.defaultType, '停車');
    assert.deepStrictEqual(out.cards.mine, { name: '自訂卡', defaultType: '外食' });
    const out2 = S.importJSON('{"cards":{"tcb":{"name":"新名"},"new":{"name":"N"}}}', cur);
    assert.strictEqual(out2.cards.tcb.name, '新名'); assert.strictEqual(out2.cards.tcb.defaultType, cur.cards.tcb.defaultType);
    assert.strictEqual(out2.cards.new.name, 'N');
    // without current: still merged onto defaults
    assert.strictEqual(S.importJSON('{"cards":{"tcb":{"defaultType":"停車"}}}').cards.fubon.defaultType, S.defaults().cards.fubon.defaultType);
  });

  await t('learned src: learn()=manual, applyWorkbook never overwrites manual', () => {
    const s1 = S.defaults();
    S.learn(s1, '某店', '外食');
    assert.deepStrictEqual(s1.learned['某店'], { desc: '某店', type: '外食', src: 'manual' });
    S.applyWorkbook(s1, { learned: { 某店: { desc: '某店', type: '書籍' }, 別店: { desc: '別店', type: '點心', conflict: true } }, fixedTypes: [] });
    assert.strictEqual(s1.learned['某店'].type, '外食'); assert.strictEqual(s1.learned['某店'].src, 'manual');
    assert.deepStrictEqual(s1.learned['別店'], { desc: '別店', type: '點心', conflict: true, src: 'workbook' });
    S.applyWorkbook(s1, { learned: { 別店: { desc: '別店', type: '外食' } } });
    assert.deepStrictEqual(s1.learned['別店'], { desc: '別店', type: '外食', src: 'workbook' }); // workbook over workbook
    assert.deepStrictEqual(C.classify('某店', 'x', s1, null), { type: '外食', guess: false });
    // legacy entries without src load as 'workbook'
    const legacy = S.importJSON('{"learned":{"A":{"desc":"a","type":"外食"}}}');
    assert.deepStrictEqual(legacy.learned.A, { desc: 'a', type: '外食', src: 'workbook' });
    assert.throws(() => S.importJSON('{"learned":{"A":{"desc":"a","type":"x","src":"evil"}}}'), /格式錯誤/);
  });

  await t('importJSON(str, current) merges learned; other fields from import', () => {
    const cur = S.defaults();
    cur.fixedTypes.push('自訂固定');
    put(cur, '新規則', { desc: '新規則', type: '外食', src: 'workbook' });            // only in current → kept
    put(cur, '手改', { desc: '手改', type: '書籍', src: 'manual' });               // manual vs incoming workbook → kept
    put(cur, '舊WB', { desc: '舊WB', type: '外食', src: 'workbook' });             // workbook vs incoming manual → incoming
    put(cur, '雙手', { desc: '雙手', type: '外食', src: 'manual' });               // manual vs manual → incoming
    put(cur, '社區', { desc: '社區', type: '自訂固定', src: 'workbook' });
    function put(s, k, v) { s.learned[k] = v; }
    const backup = JSON.stringify({ version: 1, dateMode: '消費日', learned: {
      手改: { desc: '手改', type: '點心' },
      舊WB: { desc: '舊WB', type: '加油', src: 'manual' },
      雙手: { desc: '雙手', type: '點心', src: 'manual' },
      只在備份: { desc: '只在備份', type: '停車' },
    } });
    const out = S.importJSON(backup, cur);
    assert.strictEqual(out.dateMode, '消費日');
    assert.strictEqual(out.learned['新規則'].type, '外食');
    assert.deepStrictEqual(out.learned['手改'], { desc: '手改', type: '書籍', src: 'manual' });
    assert.deepStrictEqual(out.learned['舊WB'], { desc: '舊WB', type: '加油', src: 'manual' });
    assert.strictEqual(out.learned['雙手'].type, '點心');
    assert.deepStrictEqual(out.learned['只在備份'], { desc: '只在備份', type: '停車', src: 'workbook' });
    assert.ok(out.fixedTypes.includes('自訂固定'), 'fixed type of a kept entry survives');
    assert.strictEqual(C.sheetOf('自訂固定', out), '固定');
    // without current: as before (replace), still validated
    assert.strictEqual(Object.keys(S.importJSON(backup).learned).length, 4);
    assert.throws(() => S.importJSON('{"learned":5}', cur), /格式錯誤/);
    assert.strictEqual(cur.learned['手改'].type, '書籍'); // current not mutated
  });

  await t('importJSON: "__proto__" / "constructor" keys cannot pollute or break lookups', () => {
    const evil = '{"learned":{"__proto__":{"desc":"p","type":"外食","polluted":1},"constructor":{"desc":"c","type":"點心"},"__PROTO__":{"desc":"P","type":"加油"}},' +
      '"cardByLast4":{"__proto__":"X卡","1234":"Y卡"},"cards":{"__proto__":{"name":"Z卡","defaultType":"加油"}}}';
    for (const out of [S.importJSON(evil), S.importJSON(evil, S.defaults())]) {
      assert.strictEqual({}.polluted, undefined); assert.strictEqual(Object.prototype.desc, undefined);
      assert.strictEqual(Object.getPrototypeOf(out.learned), Object.prototype);
      assert.strictEqual(Object.getPrototypeOf(out.cardByLast4), Object.prototype);
      assert.strictEqual(Object.getPrototypeOf(out.cards), Object.prototype);
      assert.deepStrictEqual(Object.keys(out.learned).sort(), ['__PROTO__', '__proto__', 'constructor']);
      assert.strictEqual(out.learned['constructor'].type, '點心');
      assert.strictEqual(out.cardByLast4['1234'], 'Y卡');
      assert.strictEqual(out.learned['__proto__'].type, '外食');
      // norm() upper-cases, so '__proto__' looks up the own key '__PROTO__'; 'constructor' → 'CONSTRUCTOR' (absent)
      assert.deepStrictEqual(C.classify('__proto__', 'x', out, null), { type: '加油', guess: false });
      assert.strictEqual(C.classify('constructor', '中國信託信用卡', out, null).guess, true);
      assert.strictEqual(C.classify('toString', '中國信託信用卡', out, null).guess, true); // inherited names are not hits
      S.learn(out, '__proto__', '書籍');
      assert.strictEqual(Object.getPrototypeOf(out.learned), Object.prototype);
      assert.strictEqual(out.learned['__PROTO__'].type, '書籍');
      const back = S.importJSON(S.exportJSON(out));
      assert.strictEqual(back.learned['__PROTO__'].src, 'manual');
      assert.strictEqual(back.learned['__proto__'].desc, 'p');
      assert.deepStrictEqual(C.fixOcr('__PROTO_', back), { desc: '__proto__', matched: true });
    }
    assert.strictEqual({}.polluted, undefined);
  });

  await t('importWorkbook strips a pasted anti-formula apostrophe; ="3/12" never learned', async () => {
    const rows = [{ date: '2026-01-02', type: '外食', desc: '-退款', card: 'c', inst: '3/12', amount: -3 },
      { date: '2026-01-03', type: '+加值', desc: '@家', card: 'c', inst: '', amount: 5 }];
    const tsv = CC.exporter.toTSV(rows).split('\n').slice(1).map((l) => l.split('\t'));
    assert.ok(tsv.some((r) => r[2] === "'-退款" && r[4] === '="3/12"'));
    const wb = new ExcelJS.Workbook();
    const v = wb.addWorksheet('浮動'); v.addRow(['日期', '消費類型', '摘要', '卡別', '分期數', '金額']);
    for (const r of tsv) v.addRow(r);                                      // apostrophes kept as literal text
    v.addRow(['x', '外食', "'=SUM(1)", 'c', { formula: '"3/12"', result: '3/12' }, 1]);
    v.addRow(['x', '點心', "''-雙引號", 'c', '="3/12"', 1]);               // '' is not textCell output
    v.addRow(['x', '點心', "'abc", 'c', '', 1]);                           // ' not before a formula char → kept
    const res = await S.importWorkbook(await wb.xlsx.writeBuffer());
    assert.deepStrictEqual(res.learned[CC.util.norm('-退款')], { desc: '-退款', type: '外食' });
    assert.strictEqual(res.learned[CC.util.norm('@家')].type, '+加值');
    assert.strictEqual(res.learned[CC.util.norm('=SUM(1)')].desc, '=SUM(1)');
    assert.strictEqual(res.learned[CC.util.norm("''-雙引號")].desc, "''-雙引號");    // not our prefix → untouched
    assert.ok(res.learned[CC.util.norm("'abc")]);
    assert.ok(!Object.keys(res.learned).some((k) => /^'[=+\-@]/.test(k)));
    const all = JSON.stringify(res.learned);
    assert.ok(!all.includes('3/12'), 'col E (分期數) never flows into learned');
    assert.strictEqual(S.unTSV("'\t-x"), "\t-x"); assert.strictEqual(S.unTSV("' =1"), ' =1'); assert.strictEqual(S.unTSV("'x"), "'x");
  });

  await t('importJSON(partial, current) keeps absent fields from current', () => {
    const cur = S.defaults();
    cur.rules = [{ words: ['X'], type: '外食' }]; cur.cardByLast4 = { 1234: 'My' }; cur.dateMode = '消費日';
    cur.cards.fubon.defaultType = '書籍'; cur.cards.mine = { name: '自訂卡', defaultType: '加油' };
    cur.fixedTypes = cur.fixedTypes.concat('自訂固定'); cur.floatingTypes = ['外食']; cur.ocrFix = [['a', 'b']];
    S.learn(cur, 'abc', '外食');
    const out = S.importJSON('{"learned":{"OLD":{"desc":"old","type":"外食"}}}', cur);
    assert.deepStrictEqual(out.rules, cur.rules); assert.deepStrictEqual(out.cardByLast4, { 1234: 'My' });
    assert.strictEqual(out.dateMode, '消費日'); assert.strictEqual(out.cards.fubon.defaultType, '書籍');
    assert.deepStrictEqual(out.cards.mine, { name: '自訂卡', defaultType: '加油' });
    assert.ok(out.fixedTypes.includes('自訂固定')); assert.deepStrictEqual(out.floatingTypes, ['外食']);
    assert.deepStrictEqual(out.ocrFix, [['a', 'b']]);
    assert.deepStrictEqual(Object.keys(out.learned).sort(), ['ABC', 'OLD']);
    // present fields replace
    const out2 = S.importJSON('{"rules":[],"dateMode":"入帳日","cardByLast4":{"9":"Z"}}', cur);
    assert.deepStrictEqual(out2.rules, []); assert.strictEqual(out2.dateMode, '入帳日');
    assert.deepStrictEqual(out2.cardByLast4, { 9: 'Z' }); assert.ok(out2.learned['ABC']);
    // without current: absent = defaults
    assert.strictEqual(S.importJSON('{"learned":{}}').rules.length, S.DEFAULTS.rules.length);
    out.rules[0].words.push('Y'); assert.deepStrictEqual(cur.rules[0].words, ['X']); // no aliasing
  });

  await t('importJSON: nested "__proto__" in cards/rules/learned is dropped, fields type-checked', () => {
    const evil = '{"cards":{"zzz":{"__proto__":{"name":123,"defaultType":["x"]}},"fubon":{"__proto__":{"name":1},"name":"新名","extra":5}},' +
      '"rules":[{"words":["A"],"type":"外食","__proto__":{"type":7}}],' +
      '"learned":{"k":{"desc":"k","type":"外食","__proto__":{"conflict":true}}},"cardByLast4":{"1":"A"}}';
    for (const out of [S.importJSON(evil), S.importJSON(evil, S.defaults())]) {
      const z = out.cards.zzz;
      assert.strictEqual(Object.getPrototypeOf(z), Object.prototype);
      assert.strictEqual(z.name, undefined); assert.strictEqual(z.defaultType, undefined);
      assert.deepStrictEqual(Object.keys(z), []);
      assert.deepStrictEqual(out.cards.fubon, { name: '新名', defaultType: '日用其他' });
      assert.deepStrictEqual(Object.keys(out.rules[0]).sort(), ['type', 'words']);
      assert.strictEqual(Object.getPrototypeOf(out.rules[0]), Object.prototype);
      assert.deepStrictEqual(out.learned.k, { desc: 'k', type: '外食', src: 'workbook' });
      assert.strictEqual(Object.getPrototypeOf(out.learned.k), Object.prototype);
      assert.strictEqual(({}).name, undefined);
    }
    // trusted-path merge (load) also drops non-string / malformed entries
    const m = S.merge({ cards: { a: { name: 5, defaultType: '外食' } }, cardByLast4: { 1: 2, 3: 'C' },
      rules: [{ words: 'x', type: 'y' }, { words: ['ok'], type: '外食' }], learned: { a: { desc: 1, type: 'x' }, b: { desc: 'b', type: '外食' } },
      ocrFix: [['a'], ['b', 'c']] });
    assert.deepStrictEqual(m.cards.a, { defaultType: '外食' }); assert.deepStrictEqual(m.cardByLast4, { 3: 'C' });
    assert.deepStrictEqual(m.rules, [{ words: ['ok'], type: '外食' }]); assert.deepStrictEqual(Object.keys(m.learned), ['b']);
    assert.deepStrictEqual(m.ocrFix, [['b', 'c']]);
    assert.throws(() => S.importJSON('{"cards":{"x":{"name":5}}}'), /格式錯誤/);
  });


  done();
})();
