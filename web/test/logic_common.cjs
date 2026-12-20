// Shared setup of classify / settings / export / fold tests (split from logic.test): modules, private-fixture flags,
// a tiny runner, the synthetic statements and settings, and — without assertions — the owner's settings and the rows
// the export tests work on. Each test file asserts its own part.
const path = require('path');
const fs = require('fs');

globalThis.pdfjsLib = globalThis.pdfjsLib || {}; // not needed here; skips pdf.js load in node_env
globalThis.ExcelJS = require(path.join(__dirname, '../vendor/exceljs.min.js'));
const CC = require('./node_env.cjs')(['core.js', 's2t.js', 'ocr.js', 'settings.js', 'classify.js', 'export.js', 'fold.js']);
const S = CC.settings, C = CC.classify;

const { FIX, need } = require('./private.cjs');
// Private fixtures (gitignored): the Python reference output, the owner's workbook and settings JSON.
const HAVE_EXP = need(['expected.json', '分類參考.xlsx'], 'process() vs expected.json (Python reference)');
const HAVE_WB = HAVE_EXP || need(['分類參考.xlsx'], 'importWorkbook on the owner workbook');
const PERSONAL = path.join(FIX, 'personal-settings.json');
const expected = HAVE_EXP ? JSON.parse(fs.readFileSync(path.join(FIX, 'expected.json'), 'utf8')) : {};
const BANK_ID = { 台北富邦: 'fubon', 中國信託: 'ctbc', 兆豐: 'mega', 台新: 'tsb', 第一銀行: 'first', 合作金庫: 'tcb', 臺灣銀行: 'bot' };
const BANK_NAME = Object.fromEntries(Object.entries(BANK_ID).map(([n, id]) => [id, n]));
const KEYS = ['sheet', 'date', 'type', 'desc', 'card', 'amount', 'guess', 'ocr'];
const toAB = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

function runner() {
  let pass = 0, fail = 0;
  async function t(name, fn) {
    try { await fn(); pass++; console.log('  ok   ' + name); }
    catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 6).join('\n       ')); }
  }
  const done = () => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); };
  return { t, done };
}

// su: neutral defaults + two customised cards + an invented learned history with one conflict.
const su = S.defaults();
su.dateMode = '帳單日'; // the expected dates below are the closing dates
su.cards.mega.defaultType = '外食'; su.cards.tcb.defaultType = '加油';
S.applyWorkbook(su, { learned: {
  [CC.util.norm('好好付＿星光商城')]: { desc: '好好付＿星光商城', type: '日用其他' },
  [CC.util.norm('雙面小館')]: { desc: '雙面小館', type: '外食', conflict: true },
}, fixedTypes: [] });
// synthetic statements (invented merchants / amounts)
const synth = [
  { file: 'bot-synthetic.pdf', bank: 'bot', st: { closing: '2026-03-20', prev: 1000, cur: 640, rows: [
    { date: '2026-03-02', post: '2026-03-02', desc: '感謝您以自動授扣繳款', amount: -1000, last4: '', ocr: null },
    { date: '2026-03-05', post: '2026-03-06', desc: '星光小吃店', amount: 250, last4: '0001', ocr: null },
    { date: '2026-03-07', post: '2026-03-09', desc: '台灣電力公司', amount: 390, last4: '0001', ocr: null },
  ] } },
  { file: 'ctbc-synthetic.pdf', bank: 'ctbc', st: { closing: '2026-03-18', prev: 0, cur: 520, rows: [
    { date: '2026-03-01', post: '2026-03-03', desc: '好好付二星光商城', amount: 300, last4: '0002', ocr: { page: 1, y: 0, x0: 0, x1: 0 } },
    { date: '2026-03-04', post: '2026-03-05', desc: '7-ELEVEN 青田門市', amount: 120, last4: '0002', ocr: null },
    { date: '2026-03-08', post: '2026-03-10', desc: '中華電信0912', amount: 100, last4: '0002', ocr: null },
  ] } },
];

/** The settings the Python comparison runs with: the owner's personal settings (when present) + the owner's workbook. */
async function ownerSettings() {
  let sx = S.defaults(), wbRes = null;
  if (fs.existsSync(PERSONAL)) sx = S.importJSON(fs.readFileSync(PERSONAL, 'utf8'));
  sx.dateMode = '帳單日'; // the Python reference writes the closing date
  if (HAVE_WB) { wbRes = await S.importWorkbook(toAB(fs.readFileSync(path.join(FIX, '分類參考.xlsx')))); S.applyWorkbook(sx, wbRes); }
  return { sx, wbRes };
}

/** Rows and check lines for the export tests: the Python reference set when present, else the synthetic statements. */
async function exportRows() {
  const allRows = [], checks = [];
  const add = (file, bank, st, s) => {
    const out = C.process(st, bank, s, file), rc = CC.reconcile(st);
    allRows.push(...out);
    checks.push({ file, bank, closing: st.closing, prev: st.prev, cur: st.cur, total: rc.total, expect: rc.expect, ok: rc.ok, count: out.length });
  };
  if (HAVE_EXP) {
    const { sx } = await ownerSettings();
    for (const [file, v] of Object.entries(expected))
      add(file, BANK_ID[v.bank], { closing: v.closing, prev: v.prev, cur: v.cur, rows: v.rows.map((r) => ({ ...r, ocr: r.ocr ? { page: 1, y: 0, x0: 0, x1: 0 } : null })) }, sx);
  } else for (const { file, bank, st } of synth) add(file, bank, st, su);
  return { allRows, checks };
}

module.exports = { CC, S, C, FIX, need, HAVE_EXP, HAVE_WB, PERSONAL, expected, BANK_ID, BANK_NAME, KEYS, toAB, runner, su, synth, ownerSettings, exportRows };
