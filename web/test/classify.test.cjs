// node test/classify.test.cjs — 分類：相似度、從帳本學分類、和 Python 版比對、合成帳單、分類規則、核對與共用小工具（原 logic.test 的一部分；共用的準備在 logic_common.cjs）
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const L = require('./logic_common.cjs');
const { CC, S, C, FIX, need, HAVE_EXP, HAVE_WB, PERSONAL, expected, BANK_ID, BANK_NAME, KEYS, toAB } = L;
const { t, done } = L.runner();

(async () => {
  console.log('classify.test');
  const { su, synth } = L;

  // ---------------- ratio vs difflib ----------------
  await t('ratio() matches difflib.SequenceMatcher', () => {
    const cases = [
      ['abcd', 'bcde', 0.75],
      ['PI－好好付星光商城', 'PI－好好付＿星光商城', 0.9523809523809523],
      ['kitten', 'sitting', 0.6153846153846154],
      ['松竹石油-青田路站自助加油(A7', '松竹石油－青田路站自助加油（A7', 0.875],
      ['aaabbb', 'ababab', 0.6666666666666666],
      ['', 'x', 0.0],
      ['private Thread', 'private volatile Thread', 0.7567567567567568],
      ['ab'.repeat(120) + 'xyz', 'ba'.repeat(110) + 'xyzq' + 'a'.repeat(10), 0.012578616352201259], // autojunk
    ];
    for (const [a, b, r] of cases) assert.strictEqual(C.ratio(a, b), r, `${a} / ${b}`);
  });

  // Settings for the fixture comparison: the owner's personal settings (when present) + the owner's workbook.
  let wbRes, sx = S.defaults();
  if (fs.existsSync(PERSONAL)) {
    await t('personal-settings.json imports via importJSON', () => {
      sx = S.importJSON(fs.readFileSync(PERSONAL, 'utf8'));
      assert.ok(sx && sx.cards && Array.isArray(sx.rules));
    });
  } else if (HAVE_EXP) console.log('  note test/fixtures/personal-settings.json absent: comparing with the neutral defaults');
  sx.dateMode = '帳單日'; // the Python reference writes the closing date
  if (HAVE_WB) await t('importWorkbook learns from 分類參考.xlsx', async () => {
    wbRes = await S.importWorkbook(toAB(fs.readFileSync(path.join(FIX, '分類參考.xlsx'))));
    // the counts of Python load_history on the workbook expected.json was made with (47 keys, 0 conflicts): only that pair
    if (HAVE_EXP) { assert.strictEqual(wbRes.count, 47); assert.strictEqual(wbRes.conflicts, 0); }
    assert.ok(wbRes.count > 0, 'learns something from the workbook');
    assert.strictEqual(wbRes.count, Object.keys(wbRes.learned).length);
    assert.strictEqual(wbRes.conflicts, Object.values(wbRes.learned).filter((v) => v.conflict).length);
    S.applyWorkbook(sx, wbRes);
    for (const [k, v] of Object.entries(wbRes.learned)) {
      assert.strictEqual(k, CC.util.norm(v.desc), 'learned key is norm(desc)');
      assert.deepStrictEqual(sx.learned[k], { desc: v.desc, type: v.type, ...(v.conflict ? { conflict: true } : {}), src: 'workbook' });
    }
    console.log(`       (${wbRes.count} 摘要, ${wbRes.conflicts} conflicts)`);
  });

  // ---------------- process vs Python (private fixtures) ----------------
  let allRows = [], checks = [];
  for (const [file, v] of Object.entries(expected)) {
    await t(`process ${file} == Python output`, () => {
      const bank = BANK_ID[v.bank]; assert.ok(bank, v.bank);
      const st = { closing: v.closing, prev: v.prev, cur: v.cur, rows: v.rows.map((r) => ({ ...r, ocr: r.ocr ? { page: 1, y: 0, x0: 0, x1: 0 } : null })) };
      const out = C.process(st, bank, sx, file);
      const got = out.map((o) => Object.fromEntries(KEYS.map((k) => [k, o[k]])));
      const want = v.output.map((o) => Object.fromEntries(KEYS.map((k) => [k, o[k]])));
      if (process.env.DBG) console.log(JSON.stringify(got), JSON.stringify(want));
      assert.deepStrictEqual(got, want);
      for (const o of out) {
        assert.strictEqual(o.bank, bank); assert.strictEqual(o.file, file); assert.strictEqual(o.confirmed, false);
        assert.ok(['payment', 'reward', 'fee', 'purchase'].includes(o.kind));
      }
      const rc = CC.reconcile(st);
      assert.ok(rc.ok, `reconcile ${JSON.stringify(rc)}`);
      allRows.push(...out);
      checks.push({ file, bank, closing: v.closing, prev: v.prev, cur: v.cur, total: rc.total, expect: rc.expect, ok: rc.ok, count: out.length });
    });
  }
  if (HAVE_EXP) await t('totals match expected.json (rows, 固定 / 浮動)', () => {
    const outs = Object.values(expected).flatMap((v) => v.output);
    assert.strictEqual(allRows.length, outs.length);
    assert.strictEqual(allRows.filter((r) => r.sheet === '固定').length, outs.filter((o) => o.sheet === '固定').length);
    assert.strictEqual(allRows.filter((r) => r.sheet === '浮動').length, outs.filter((o) => o.sheet === '浮動').length);
    assert.ok(allRows.some((r) => r.sheet === '固定') && allRows.some((r) => r.sheet === '浮動') && allRows.some((r) => r.ocr));
    const ck = Object.keys(sx.learned).find((k) => sx.learned[k].conflict);
    if (ck) {
      assert.strictEqual(C.classify(sx.learned[ck].desc, 'x', sx, null).guess, true);
      const s2 = S.learn(JSON.parse(JSON.stringify(sx)), sx.learned[ck].desc, '書籍');
      assert.deepStrictEqual(C.classify(sx.learned[ck].desc, 'x', s2, null), { type: '書籍', guess: false });
    }
  });

  const synRows = [], synChecks = [];
  await t('process() on synthetic statements', () => {
    for (const { file, bank, st } of synth) {
      const out = C.process(st, bank, su, file), rc = CC.reconcile(st);
      assert.ok(rc.ok, `reconcile ${file}`);
      synRows.push(...out);
      synChecks.push({ file, bank, closing: st.closing, prev: st.prev, cur: st.cur, total: rc.total, expect: rc.expect, ok: rc.ok, count: out.length });
    }
    const got = synRows.map((o) => [o.sheet, o.date, o.type, o.desc, o.card, o.amount, o.guess, o.ocr]);
    assert.deepStrictEqual(got, [
      ['浮動', '2026-03-20', '日用其他', '星光小吃店', '臺銀信用卡', 250, true, false],
      ['固定', '2026-03-20', '電費', '台灣電力公司', '臺銀信用卡', 390, false, false],
      ['浮動', '2026-03-18', '日用其他', '好好付＿星光商城', '中國信託信用卡', 300, false, true],
      ['浮動', '2026-03-18', '外食', '7-ELEVEN 青田門市', '中國信託信用卡', 120, false, false],
      ['固定', '2026-03-18', '電話費(行動)', '中華電信0912', '中國信託信用卡', 100, false, false],
    ]);
  });
  // ---------------- classify unit checks ----------------
  await t('classify order / guesses / kind / dateMode / inst', () => {
    const cl = (d, card = '中國信託信用卡', p = null) => C.classify(d, card, su, p);
    assert.deepStrictEqual(cl('國外交易服務費', 'x', '娛樂費'), { type: '娛樂費', guess: false });
    assert.deepStrictEqual(cl('折抵_台灣電力公司'), { type: '電費', guess: false });
    assert.deepStrictEqual(cl('ｍｏｍｏ購物網'), { type: '日用其他', guess: false });
    assert.deepStrictEqual(cl('完全沒看過的店', '兆豐信用卡'), { type: '外食', guess: true });
    assert.deepStrictEqual(cl('完全沒看過的店', '自訂卡'), { type: '日用其他', guess: true });
    assert.deepStrictEqual(cl('完全沒看過的店'), { type: '日用其他', guess: true });
    assert.deepStrictEqual(cl('現金回饋 1%', '合庫信用卡'), { type: '加油', guess: false });
    assert.deepStrictEqual(C.classify('完全沒看過的店', '兆豐信用卡', S.defaults(), null), { type: '日用其他', guess: true });
    assert.deepStrictEqual(cl('雙面小館'), { type: '外食', guess: true }); // conflict → still a guess
    const s2 = S.learn(JSON.parse(JSON.stringify(su)), '雙面小館', '書籍');
    assert.deepStrictEqual(C.classify('雙面小館', 'x', s2, null), { type: '書籍', guess: false });
    assert.strictEqual(C.isPayment('感謝您以自動授扣繳款', -4321), true);
    assert.strictEqual(C.kind('感謝您以自動授扣繳款', -4321), 'payment');
    assert.strictEqual(C.kind('現金回饋', -3), 'reward');
    assert.strictEqual(C.kind('國外交易服務費', 5), 'fee');
    assert.strictEqual(C.kind('星光超市', 50), 'purchase');
    assert.strictEqual(C.pyRound(2.5), 2); assert.strictEqual(C.pyRound(3.5), 4); assert.strictEqual(C.pyRound(-2.5), -2);
    assert.strictEqual(C.pyRound(-2.6), -3);
    const st = { closing: '2026-10-18', prev: 0, cur: 100, rows: [{ date: '2026-09-01', post: '2026-09-03', desc: '某店 分期 2/6', amount: 100, last4: '1234', ocr: null }] };
    const s3 = JSON.parse(JSON.stringify(su)); s3.cardByLast4 = { 1234: '我的副卡' };
    for (const [m, d] of [['帳單日', '2026-10-18'], ['入帳日', '2026-09-03'], ['消費日', '2026-09-01']]) {
      s3.dateMode = m;
      const [o] = C.process(st, 'fubon', s3, 'f.pdf');
      assert.strictEqual(o.date, d); assert.strictEqual(o.inst, '2/6'); assert.strictEqual(o.card, '我的副卡');
    }
    // 入帳日 (also when dateMode is missing) falls back to 消費日, then to 帳單日
    const dates = (rows, m) => { s3.dateMode = m; return C.process({ ...st, rows }, 'fubon', s3, 'f.pdf').map((o) => o.date); };
    const bare = [{ ...st.rows[0], post: null }, { ...st.rows[0], post: null, date: null }];
    assert.deepStrictEqual(dates(bare, '入帳日'), ['2026-09-01', '2026-10-18']);
    assert.deepStrictEqual(dates(bare, undefined), ['2026-09-01', '2026-10-18']);
    assert.deepStrictEqual(dates([st.rows[0]], undefined), ['2026-09-03']);
    assert.deepStrictEqual(C.fixOcr('完全不同的東西', su), { desc: '完全不同的東西', matched: false });
    assert.deepStrictEqual(C.fixOcr('好好付二星光商城', su), { desc: '好好付＿星光商城', matched: true });
    assert.deepStrictEqual(C.fixOcr('x', { learned: {} }), { desc: 'x', matched: false });
    assert.strictEqual(CC.reconcile({ rows: [{ amount: 1 }], prev: null, cur: 1 }).ok, false);
    // shared helpers in core.js (used by the card and deposit parsers)
    assert.strictEqual(CC.util.nows(' 繳 款\u3000截止日 '), '繳款截止日');
    assert.deepStrictEqual([CC.util.round2(0.1 + 0.2), CC.util.round2(2.675), CC.util.round2(-0.004)], [0.3, 2.68, -0]);
    assert.deepStrictEqual(['1,234', '-56.70', '12.3.4', '1,234元', ''].map((s) => CC.util.AMT_RE.test(s)), [true, true, false, false, false]);
    // one cent off is a mismatch, whatever the float error of the subtraction
    for (const [prev, cur] of [[100, 200.01], [1000.1, 2000.11], [10.2, 20.21]])
      assert.strictEqual(CC.reconcile({ rows: [{ amount: cur - prev - 0.01 }].map((r) => ({ amount: Math.round(r.amount * 100) / 100 })), prev, cur }).ok, false, `${prev} → ${cur}`);
    assert.strictEqual(CC.reconcile({ rows: [{ amount: 1000.01 }], prev: 1000.1, cur: 2000.11 }).ok, true);
  });


  done();
})();
