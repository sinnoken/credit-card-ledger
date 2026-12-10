// node test/dep_golden.test.cjs [--update] — 存款對帳單的黃金範本（私有資料，不進版控）
// test/fixtures/dep/ 是一份固定不動的真實對帳單副本；expected_dep.json 是它們驗證過的解析結果。
// 平常：每份重新解析，偵測到的銀行、期末、警告、每個帳戶與每筆明細都要和 expected_dep.json 一致，且每份都核對通過。
// --update：解析器的改動是刻意的（例如修正讀錯的欄位），確認新結果正確後才重寫 expected_dep.json。
const assert = require('assert'), fs = require('fs'), path = require('path');
const { FIX, skipUnless } = require('./private.cjs');
skipUnless(['dep', 'expected_dep.json'].filter((n) => !(n === 'expected_dep.json' && process.argv.includes('--update'))), 'dep_golden.test');
const w = console.warn; console.warn = () => {};
const CC = require('./node_env.cjs')(['core.js', 'deposit.js', 'dep_bot.js', 'dep_ctbc.js', 'dep_first.js', 'dep_fubon.js', 'dep_ktb.js', 'dep_mega.js', 'dep_tcb.js', 'dep_tsb.js', 'dep_nextbank.js', 'dep_cathay.js']);
console.warn = w;

const DIR = path.join(FIX, 'dep'), OUT = path.join(FIX, 'expected_dep.json');
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
// 解析結果裡要比對的部分：OCR 的裁切位置（ocr）屬於畫面流程，不算資料
const snapshot = (p, st) => ({
  bank: p.id, closing: st.closing, warn: st.warn || '', ...(st.rates ? { rates: st.rates } : {}),
  accounts: st.accounts.map((a) => ({ ...pick(a, ['no', 'kind', 'name', 'ccy', 'opening', 'closing', 'term']), rows: (a.rows || []).map((r) => pick(r, ['date', 'desc', 'amount', 'balance', 'rate', 'note'])) })),
});

// 欄位必須是 docs/SPEC.md 的 Statement／Account 列出的：多出規格沒寫的欄位，快照比對看不到（pick 只挑列出的），在這裡擋下
const SHAPE = {
  st: ['bank', 'closing', 'accounts', 'warn', 'rates'],
  acct: ['no', 'kind', 'name', 'ccy', 'opening', 'closing', 'rows', 'term'],
  term: ['start', 'end', 'rate'],
  row: ['date', 'desc', 'amount', 'balance', 'rate', 'note', 'ocr'],
};
const extra = (st) => {
  const out = new Set(), bad = (o, keys, where) => Object.keys(o).filter((k) => !keys.includes(k)).forEach((k) => out.add(`${where}.${k}`));
  bad(st, SHAPE.st, 'Statement');
  for (const a of st.accounts || []) {
    bad(a, SHAPE.acct, 'Account'); if (a.term) bad(a.term, SHAPE.term, 'Account.term');
    for (const r of a.rows || []) bad(r, SHAPE.row, 'row');
  }
  return [...out];
};

(async () => {
  console.log('dep_golden.test');
  const files = fs.readdirSync(DIR).filter((f) => /\.pdf$/i.test(f)).sort();
  const got = {}, shapeBad = [];
  for (const f of files) {
    const b = fs.readFileSync(path.join(DIR, f));
    const { doc } = await CC.pdf.open(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), []);
    const read = await CC.pdf.read(doc);
    const p = CC.deposit.detect(read);
    if (!p) { got[f] = null; continue; }
    const st = p.parse(read);
    const x = extra(st);
    if (x.length) shapeBad.push(`  FAIL ${f}：規格沒列的欄位 ${x.join('、')}（寫進 docs/SPEC.md 與這裡的 SHAPE，或從解析器拿掉）`);
    got[f] = snapshot(p, st);
    got[f].ok = CC.deposit.reconcile(st).ok;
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
  assert.deepStrictEqual(files, Object.keys(want).sort(), 'test/fixtures/dep 的檔案和 expected_dep.json 不同：換了檔案就要 --update');
  for (const f of files) {
    try { assert.deepStrictEqual(got[f], want[f]); pass++; console.log(`  ok   ${f}（${want[f].bank}，${want[f].accounts.length} 個帳戶）`); }
    catch (e) {
      fail++;
      // 只指出哪一份、哪個帳戶、第幾筆不同，不印真實的帳號與金額
      const g = got[f], x = want[f];
      const where = !g ? '認不出銀行' : g.bank !== x.bank ? '偵測到的銀行不同' : g.accounts.length !== x.accounts.length ? `帳戶數 ${g.accounts.length}，應為 ${x.accounts.length}`
        : (() => { for (let i = 0; i < x.accounts.length; i++) { const a = g.accounts[i], b = x.accounts[i];
            for (const k of ['no', 'kind', 'ccy', 'opening', 'closing']) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return `第 ${i + 1} 個帳戶的 ${k} 不同`;
            if (a.rows.length !== b.rows.length) return `第 ${i + 1} 個帳戶的明細 ${a.rows.length} 筆，應為 ${b.rows.length} 筆`;
            for (let j = 0; j < b.rows.length; j++) for (const k of Object.keys({ ...a.rows[j], ...b.rows[j] })) if (JSON.stringify(a.rows[j][k]) !== JSON.stringify(b.rows[j][k])) return `第 ${i + 1} 個帳戶第 ${j + 1} 筆的 ${k} 不同`;
          } return g.warn !== x.warn ? '警告文字不同' : g.closing !== x.closing ? '期末日不同' : g.ok !== x.ok ? '核對結果不同' : '其他欄位不同'; })();
      console.log(`  FAIL ${f}：${where}`);
    }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
