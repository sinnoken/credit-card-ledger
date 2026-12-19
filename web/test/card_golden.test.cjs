// node test/card_golden.test.cjs [--update] — 信用卡帳單的黃金範本（私有資料，不進版控）
// test/fixtures/pdf/ 是固定不動的真實帳單副本；expected_card.json 是它們驗證過的解析結果（不依賴 Python 版）。
// 平常：每份重新解析，偵測到的銀行、結帳日、上期、本期、繳款截止日、警告與每一列都要和 expected_card.json 一致，且每份都核對通過。
// --update：解析器的改動是刻意的，確認新結果正確後才重寫 expected_card.json。
const assert = require('assert'), fs = require('fs'), path = require('path');
const { FIX, skipUnless } = require('./private.cjs');
skipUnless(['pdf', 'expected_card.json'].filter((n) => !(n === 'expected_card.json' && process.argv.includes('--update'))), 'card_golden.test');
const w = console.warn; console.warn = () => {};
const CC = require('./node_env.cjs')(['core.js', 's2t.js', 'ocr.js', 'settings.js', 'classify.js', 'banks.js']);
console.warn = w;

const DIR = path.join(FIX, 'pdf'), OUT = path.join(FIX, 'expected_card.json');
// 欄位必須是 docs/SPEC.md 的 Statement0 列出的：多出規格沒寫的欄位就擋下
const SHAPE = { st: ['closing', 'prev', 'cur', 'rows', 'warn', 'due'], row: ['date', 'post', 'desc', 'amount', 'last4', 'ocr'] };
const extra = (st) => {
  const out = new Set(), bad = (o, keys, where) => Object.keys(o).filter((k) => !keys.includes(k)).forEach((k) => out.add(`${where}.${k}`));
  bad(st, SHAPE.st, 'Statement0');
  for (const r of st.rows || []) bad(r, SHAPE.row, 'row');
  return [...out];
};
// 比對的部分：OCR 銀行的摘要在瀏覽器裡辨識，這裡只記哪幾列要 OCR（ocr 的裁切位置屬於畫面流程，不算資料）
const snapshot = (bank, st) => ({
  bank: bank.id, closing: st.closing, prev: st.prev, cur: st.cur, due: st.due || null, warn: st.warn || '',
  rows: st.rows.map((r) => ({ date: r.date, post: r.post, desc: r.desc, amount: r.amount, last4: r.last4, ocr: !!r.ocr })),
});

(async () => {
  console.log('card_golden.test');
  const files = fs.readdirSync(DIR).filter((f) => /\.pdf$/i.test(f)).sort();
  const got = {}, shapeBad = [];
  for (const f of files) {
    const b = fs.readFileSync(path.join(DIR, f));
    const l = console.log; console.warn = () => {}; console.log = () => {};
    let read;
    try { const { doc } = await CC.pdf.open(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), []); read = await CC.pdf.read(doc); }
    finally { console.warn = w; console.log = l; }
    const bank = CC.banks.detect(read);
    if (!bank) { got[f] = null; continue; }
    const st = bank.parse(read);
    const x = extra(st);
    if (x.length) shapeBad.push(`  FAIL ${f}：規格沒列的欄位 ${x.join('、')}（寫進 docs/SPEC.md 與這裡的 SHAPE，或從解析器拿掉）`);
    got[f] = snapshot(bank, st);
    got[f].ok = CC.reconcile(st).ok;
  }
  if (process.argv.includes('--update')) {
    const bad = Object.entries(got).filter(([, v]) => !v || !v.ok).map(([f]) => f);
    if (bad.length) { console.log('  FAIL 有檔案認不出或核對不過，不寫入：' + bad.join('、')); process.exit(1); }
    if (shapeBad.length) { shapeBad.forEach((m) => console.log(m)); console.log('  有規格沒列的欄位，不寫入'); process.exit(1); }
    fs.writeFileSync(OUT, JSON.stringify(got, null, 1) + '\n');
    console.log(`  wrote ${path.relative(path.join(__dirname, '..'), OUT)}（${files.length} 份）`);
    return;
  }
  const want = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  let pass = 0, fail = shapeBad.length;
  shapeBad.forEach((m) => console.log(m));
  assert.deepStrictEqual(files, Object.keys(want).sort(), 'test/fixtures/pdf 的檔案和 expected_card.json 不同：換了檔案就要 --update');
  for (const f of files) {
    try { assert.deepStrictEqual(got[f], want[f]); pass++; console.log(`  ok   ${f}（${want[f].bank}，${want[f].rows.length} 列）`); }
    catch (e) {
      fail++;
      // 只指出哪一份、第幾列、哪個欄位不同，不印真實的金額與摘要
      const g = got[f], x = want[f];
      const where = !g ? '認不出銀行' : g.bank !== x.bank ? '偵測到的銀行不同'
        : (() => { for (const k of ['closing', 'prev', 'cur', 'due', 'warn']) if (JSON.stringify(g[k]) !== JSON.stringify(x[k])) return `${k} 不同`;
            if (g.rows.length !== x.rows.length) return `${g.rows.length} 列，應為 ${x.rows.length} 列`;
            for (let j = 0; j < x.rows.length; j++) for (const k of Object.keys(x.rows[j])) if (JSON.stringify(g.rows[j][k]) !== JSON.stringify(x.rows[j][k])) return `第 ${j + 1} 列的 ${k} 不同`;
            return g.ok !== x.ok ? '核對結果不同' : '其他欄位不同'; })();
      console.log(`  FAIL ${f}：${where}`);
    }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
