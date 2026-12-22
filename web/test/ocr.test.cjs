// node test/ocr.test.cjs [--update] — CC.ocr in Playwright Chromium against CTBC.pdf / TCB.pdf (rows from expected_card.json).
// Accuracy: each OCR row's text must equal expected_ocr.json (private golden set, read and checked by hand once).
// --update: OCR or cleanup changed on purpose; check the new text against the statements, then rewrite expected_ocr.json.
const path = require('path'), fs = require('fs'), assert = require('assert');
const { chromium } = require('playwright');
const { serve, routeCdn } = require('./serve.cjs');

const ROOT = path.join(__dirname, '..'), V = path.join(ROOT, 'vendor');
const { need } = require('./private.cjs');
// Recognising real 說明 cells needs the private statements + the card golden set; model load / cache / failure paths do not.
const HAVE = need(['expected_card.json', 'pdf/CTBC.pdf', 'pdf/TCB.pdf'], 'ocr.test: recognise CTBC/TCB 說明 cells');
const expected = HAVE ? JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/expected_card.json'), 'utf8')) : {};
const UPDATE = process.argv.includes('--update');
const OCR_GOLD = path.join(__dirname, 'fixtures/expected_ocr.json');
const ocrGold = HAVE && !UPDATE && fs.existsSync(OCR_GOLD) ? JSON.parse(fs.readFileSync(OCR_GOLD, 'utf8')) : null;
// the statements are here but the accuracy baseline is not: fail rather than pass without checking accuracy
if (HAVE && !UPDATE && !ocrGold) { console.log('FAIL expected_ocr.json absent: run with --update once, then check the text by hand'); process.exit(1); }
const ocrNew = {};
let ocrDiff = 0;
const BANKS = {
  'CTBC.pdf': { date: [0, 110], amt: [230, 310], desc: [100, 230] },
  'TCB.pdf': { date: [25, 140], amt: [290, 350], desc: [140, 300] },
};

// ---- Node side: module loads without a DOM; cleanup works ----
require(path.join(ROOT, 'src/core.js'));
require(path.join(ROOT, 'src/s2t.js'));
require(path.join(ROOT, 'src/ocr.js'));
const CC = globalThis.CC;
assert.strictEqual(CC.ocr.cleanup(' 转帐费 连二 ', CC.ocr.DEFAULT_FIX), '轉帳費 連＿');
assert.strictEqual(CC.ocr.cleanup('P i一國内'), 'Pi－國內');
// Simplified readings become Traditional before the fix list; valid Traditional characters stay as read
assert.strictEqual(CC.ocr.cleanup('现金回馈一國内(1%)'), '現金回饋－國內(1%)');
assert.strictEqual(CC.ocr.cleanup('网购优惠 着 发票'), '網購優惠 著 發票');
assert.strictEqual(CC.ocr.cleanup('里程 后台 干洗 余额 筱'), '里程 后台 干洗 余額 筱');
// a fix list saved before the table (simplified on the left) still applies
assert.strictEqual(CC.ocr.cleanup('支付遭 一國内', [['一國内', '－國內'], ['支付遭', '支付連']]), '支付連 －國內');
assert.ok(CC.s2t.size > 1500 && CC.ocr.DEFAULT_FIX.length === 6);

// idbOpen: success arriving after onblocked must close the orphaned connection
{
  let rq, closed = 0;
  globalThis.indexedDB = { open: () => (rq = {}) };
  const pr = CC.ocr._idbOpen();
  rq.onblocked();
  rq.result = { close: () => closed++ };
  rq.onsuccess();
  pr.then((v) => {
    assert.strictEqual(v, null, 'blocked open resolves null');
    assert.strictEqual(closed, 1, 'late onsuccess closes the db');
    delete globalThis.indexedDB;
    console.log('idbOpen blocked->success: closed late connection');
  });
}

(async () => {
  const port = 18000 + Math.floor(Math.random() * 2000);
  const server = await serve(ROOT, port);
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('[pageerror]', e.message));
    await routeCdn(page);
    for (const f of ['keys.txt', 'rec.onnx.b64.txt', 'ort-wasm-simd.wasm', 'ort-wasm.wasm', 'pdf.worker.min.js'])
      await page.route(`http://127.0.0.1:${port}/test/${f}`, (r) =>
        fs.existsSync(path.join(V, f)) ? r.fulfill({ path: path.join(V, f) }) : r.fulfill({ status: 404, body: '' }));
    const url = `http://127.0.0.1:${port}/test/ocr_harness.html`;
    await page.goto(url);
    await page.waitForFunction(() => document.getElementById('status').textContent === 'ready');

    const ensureRun = () => page.evaluate(async () => {
      const stages = {}, t0 = performance.now();
      await CC.ocr.ensure((p) => { stages[p.stage] = (stages[p.stage] || 0) + 1; });
      const first = performance.now() - t0, t1 = performance.now();
      await CC.ocr.ensure();
      return { first, second: performance.now() - t1, stages, fromCache: CC.ocr.fromCache };
    });
    const e1 = await ensureRun();
    console.log(`ensure #1 (network): ${(e1.first / 1000).toFixed(2)} s, repeat call ${e1.second.toFixed(1)} ms, progress events`, JSON.stringify(e1.stages));
    assert.ok(e1.stages.download > 1, 'download progress reported');
    assert.ok(e1.second < 50, 'second ensure() is instant');

    for (const [file, cfg] of Object.entries(HAVE ? BANKS : {})) {
      const res = await page.evaluate(async ({ file, cfg }) => {
        const pages = await window.findRows('fixtures/pdf/' + file, cfg);
        const rows = [];
        let ms = 0;
        for (const p of pages) {
          const t0 = performance.now();
          const out = await CC.ocr.recognize(p.page, p.reqs);
          ms += performance.now() - t0;
          out.forEach((o, i) => rows.push({ ...p.meta[i], raw: o.text, text: CC.ocr.cleanup(o.text, CC.ocr.DEFAULT_FIX),
            norm: CC.util.norm(CC.ocr.cleanup(o.text, CC.ocr.DEFAULT_FIX)), conf: o.conf, crop: o.crop ? o.crop.slice(0, 22) : null, cropLen: o.crop ? o.crop.length : 0 }));
        }
        const empty = pages.length ? await CC.ocr.recognize(pages[0].page, [{ y: 100, x0: 50, x1: 50.2 }, { y: 99999, x0: 0, x1: 100 }]) : [];
        return { rows, ms, empty, normOf: null };
      }, { file, cfg });
      const exp = expected[file].rows.filter((r) => r.ocr);
      console.log(`\n${file}: ${res.rows.length} rows, recognize ${(res.ms / 1000).toFixed(2)} s (${(res.ms / Math.max(1, res.rows.length)).toFixed(0)} ms/row incl. 300 dpi render)`);
      assert.strictEqual(res.rows.length, exp.length, file + ' row count');
      for (const [k, r] of res.rows.entries()) {
        const e = exp.find((x) => x.amount === r.amount && x.date === r.date);
        assert.ok(e, `${file} row ${r.date} ${r.amount} in expected`);
        assert.ok(r.norm, `${file} row ${r.date} ${r.amount}: recognised some text`);
        // by position (row order is stable), so two rows with the same date and amount are told apart
        const g = ocrGold && ocrGold[file] && ocrGold[file][k];
        const want = g && g.date === r.date && g.amount === r.amount ? g : null;
        const same = !ocrGold || (want && want.text === r.text);
        if (!same) ocrDiff++;
        console.log(`  ${same ? '' : 'DIFF '}${r.date} ${String(r.amount).padStart(7)}  ocr="${r.text}"${same ? '' : `  want="${want ? want.text : '(row missing)'}"`}  conf=${r.conf.toFixed(2)} crop=${(r.cropLen / 1024).toFixed(1)}KB`);
        assert.ok(r.crop && r.crop.startsWith('data:image/png;base64'), 'crop is a PNG dataURL');
        assert.ok(r.cropLen < 60000, 'crop kept small');
      }
      assert.deepStrictEqual(res.empty.map((x) => x.text), ['', ''], 'no-ink requests give empty text');
      ocrNew[file] = res.rows.map((r) => ({ date: r.date, amount: r.amount, text: r.text }));
      if (ocrGold) assert.strictEqual((ocrGold[file] || []).length, res.rows.length, file + ': expected_ocr.json row count');
    }

    // reload: model must now come from IndexedDB
    await page.reload();
    await page.waitForFunction(() => document.getElementById('status').textContent === 'ready');
    const e2 = await ensureRun();
    console.log(`\nensure after reload (IndexedDB): ${(e2.first / 1000).toFixed(2)} s, fromCache=${e2.fromCache}`);
    assert.strictEqual(e2.fromCache, true, 'model bytes cached in IndexedDB');
    assert.ok(!e2.stages.download, 'no download after cache');

    // failure path: missing model and no cache -> Chinese error with code
    const ctx2 = await browser.newContext();
    const p2 = await ctx2.newPage();
    await routeCdn(p2);
    await p2.route(`http://127.0.0.1:${port}/test/rec.onnx.b64.txt`, (r) => r.fulfill({ status: 404, body: '' }));
    await p2.route(`http://127.0.0.1:${port}/test/keys.txt`, (r) => r.fulfill({ path: path.join(V, 'keys.txt') }));
    await p2.goto(url);
    await p2.waitForFunction(() => document.getElementById('status').textContent === 'ready');
    const err = await p2.evaluate(() => CC.ocr.ensure().then(() => null, (e) => ({ m: e.message, code: e.code })));
    console.log('failure path:', JSON.stringify(err));
    assert.ok(err && err.code === 'network' && /[一-鿿]/.test(err.m));
    await ctx2.close();
  } finally {
    await browser.close();
    server.close();
  }
  if (UPDATE && HAVE) {
    fs.writeFileSync(OCR_GOLD, JSON.stringify(ocrNew, null, 1) + '\n');
    console.log('\nwrote expected_ocr.json: check each text against the statements before trusting it');
  }
  if (ocrDiff) { console.log(`\nFAIL: ${ocrDiff} OCR row(s) differ from expected_ocr.json`); process.exit(1); }
  console.log('\nocr.test: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
