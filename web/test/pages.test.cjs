// Standalone site (dist/site, what GitHub Pages serves): no window.claude, ordinary browser download.
// Run after `python3 build.py`. The statement part needs the private fixtures; without them only the
// page-load / no-capability checks run.
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const { serve, routeCdn } = require('./serve.cjs');
const { FIX, need } = require('./private.cjs');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
const payload = (f, mimeType) => ({ name: path.basename(f), mimeType, buffer: fs.readFileSync(f) });

(async () => {
  const SITE = path.join(__dirname, '../dist/site');
  if (!fs.existsSync(path.join(SITE, 'index.html'))) { console.log('dist/site missing: run python3 build.py'); process.exit(1); }
  const srv = await serve(SITE, 8791);
  // UTF-8 locale so Chromium keeps a non-ASCII download filename (a bare POSIX locale turns it into 'download')
  const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await routeCdn(page);
  await page.goto('http://127.0.0.1:8791/index.html'); // GitHub Pages serves index.html for /
  await page.waitForSelector('#app');

  ok(await page.evaluate(() => document.compatMode) === 'CSS1Compat', 'standards mode (doctype present)');
  ok(await page.evaluate(() => typeof window.claude) === 'undefined', 'no window.claude on a plain host');
  // not hidden by the capability check (its step may be folded until there are rows, so test the attribute, not visibility)
  ok(await page.evaluate(() => document.getElementById('btn-xlsx').hidden) === false, '存成 Excel not hidden without the downloads capability');

  if (need(['pdf'], 'pages.test statements')) {
    const pdfs = fs.readdirSync(path.join(FIX, 'pdf')).filter((f) => f.endsWith('.pdf')).map((f) => path.join(FIX, 'pdf', f));
    await page.setInputFiles('#file-input', pdfs.map((f) => payload(f, 'application/pdf')));
    await page.waitForFunction((n) => {
      const li = [...document.querySelectorAll('#file-list li.file')];
      return li.length === n && document.querySelector('#app').dataset.busy === '0' &&
        li.every((x) => ['ok', 'bad', 'pw', 'unknown', 'error'].includes(x.dataset.status));
    }, pdfs.length, { timeout: 240000 });
    const st = await page.$$eval('#file-list li.file', (l) => l.map((x) => x.dataset.status));
    ok(st.every((s) => s === 'ok'), `${pdfs.length} statements pass (OCR model + wasm load from the site folder)`);
    const ocrRows = await page.$$eval('#review td', (t) => t.map((x) => x.textContent).filter((s) => /需人工確認/.test(s)).length);
    ok(ocrRows === 0, 'OCR filled every description (no 需人工確認)');
    // export: tick the gate if shown, then a real browser download
    if (await page.isVisible('#gate-ack')) await page.check('#gate-ack');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#btn-xlsx')]);
    const file = path.join(require('os').tmpdir(), 'pages-test-' + Date.now() + '.xlsx');
    await dl.saveAs(file);
    const size = fs.statSync(file).size;
    ok(/\.xlsx$/.test(dl.suggestedFilename()) && size > 5000, `browser download ${dl.suggestedFilename()} (${size} bytes)`);
    fs.unlinkSync(file);

    // a step that folds while the keyboard is inside it hands the focus to its own button (not to the page)
    await page.focus('#review-wrap');
    await page.evaluate(() => { CC.app.state.rows.forEach((r) => { r.confirmed = true; }); document.querySelectorAll('#filter button')[1].click(); });
    ok(await page.evaluate(() => document.getElementById('s2').dataset.folded) === '1', 'step 2 folds once nothing is left to confirm');
    ok(await page.evaluate(() => document.activeElement.matches('#s2 .fold')), 'the folding step 2 leaves the focus on its own button');
  }
  // bank deposit statements (private): every statement reads, adds up and no account is flagged
  if (need(['dep'], 'pages.test deposit statements')) {
    await page.reload(); await page.waitForSelector('#app');
    const dir = path.join(FIX, 'dep'); // the golden copy: the 銀行對帳單 folder changes month by month
    const deps = fs.readdirSync(dir).filter((f) => /\.pdf$/i.test(f)).map((f) => path.join(dir, f));
    await page.setInputFiles('#file-input', deps.map((f) => payload(f, 'application/pdf')));
    await page.waitForFunction((n) => {
      const li = [...document.querySelectorAll('#file-list li.file')];
      return li.length === n && li.every((x) => ['ok', 'bad', 'pw', 'unknown', 'error'].includes(x.dataset.status));
    }, deps.length, { timeout: 120000 });
    const st = await page.$$eval('#file-list li.file', (l) => l.map((x) => x.dataset.status));
    ok(st.every((x) => x === 'ok'), `${deps.length} deposit statements read and add up (${st.join(',')})`);
    const bal = await page.evaluate(() => CC.deposit.balanceRows(CC.app.state.files.filter((f) => f.kind === 'deposit'), CC.app.state.settings));
    ok(bal.length >= 20 && bal.every((b) => b.status !== 'bad'), `account balances: ${bal.length} accounts, none flagged`);
    ok(await page.evaluate(() => CC.app.state.rows.filter((r) => r.kind === 'deposit').length) > 0, 'deposit rows reach the 轉帳 sheet');
    // 中信存款的摘要是圖片：文字辨識要填滿（不是空白，也不是「需人工確認」）
    const ctbc = await page.evaluate(() => CC.app.state.rows.filter((r) => r.kind === 'deposit' && r.bank === 'ctbc').map((r) => [r.ocr, r.desc]));
    ok(ctbc.length > 0 && ctbc.every(([o, d]) => o && d && !/需人工確認/.test(d)), `中信存款摘要由 OCR 填入 (${ctbc.length} 筆)`);
    ok(await page.evaluate(() => document.getElementById('s3').dataset.folded === '0') && !(await page.isHidden('#btn-bal')), 'step 3 is open with 複製餘額 once balances exist');
    // 帳戶餘額 header sort: 月底 ascending → descending → statement order; a missing value stays last; aria-sort on the sorted column only
    const balCol = () => page.$$eval('#bal-body tr', (l) => l.map((tr) => tr.children[6].textContent));
    const toN = (s) => (s === '—' ? null : +s.replace(/,/g, ''));
    await page.evaluate(() => { document.getElementById('bal-box').open = true; });
    const before = await balCol();
    await page.click('#bal-head [data-bsort="closing"]');
    const up = (await balCol()).map(toN), upAria = await page.getAttribute('#bal-head th:nth-child(7)', 'aria-sort');
    await page.click('#bal-head [data-bsort="closing"]');
    const down = (await balCol()).map(toN);
    await page.click('#bal-head [data-bsort="closing"]');
    const back = await balCol(), aria = await page.$$eval('#bal-head th[aria-sort]', (l) => l.length);
    const ordered = (a, dir) => { const v = a.filter((x) => x != null); return v.every((x, i) => !i || (x - v[i - 1]) * dir >= 0) && a.slice(v.length).every((x) => x == null); };
    ok(upAria === 'ascending' && ordered(up, 1) && ordered(down, -1) && JSON.stringify(back) === JSON.stringify(before) && aria === 0,
      `帳戶餘額 sorts by 月底 up, down, then back to statement order (${up.length} rows)`);
    // 套用到同摘要 on a deposit row stays among deposit rows and learns nothing; an expense type never lands on a deposit row
    const same = await page.evaluate(() => {
      const S = CC.app.state, dep = S.rows.find((r) => r.kind === 'deposit' && r.desc), before = JSON.stringify(S.settings.learned);
      dep.type = '轉帳'; CC.app.applySame(dep.id);
      const learnedSame = JSON.stringify(S.settings.learned) === before, depType = dep.type;
      const card = { id: 'x:card', kind: 'purchase', sheet: '浮動', desc: dep.desc, type: '餐飲', card: 'c', amount: 1, guess: false, confirmed: false, fid: dep.fid };
      S.rows.push(card); CC.app.applySame(card.id); S.rows.pop();
      return { learnedSame, depType, depAfter: dep.type, dirs: CC.deposit.DIRS };
    });
    ok(same.learnedSame && same.depType === '轉帳' && same.dirs.includes(same.depAfter), `套用到同摘要: deposit rows learn nothing and keep 存款/提款/轉帳 (${same.depAfter})`);
  }
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
