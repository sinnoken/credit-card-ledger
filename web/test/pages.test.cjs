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

  // 設定 → 外幣匯率: a positive value is kept, an emptied or invalid one falls back to the default (placeholder)
  const rate = await page.evaluate(() => {
    const i = document.querySelector('#rate-grid [data-rate="USD"]'), set = (v) => { i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return CC.app.state.settings.rates.USD; };
    const r = { cells: document.querySelectorAll('#rate-grid [data-rate]').length, placeholder: i.placeholder, kept: set('30.5'), bad: set('-1'), empty: set('30.5') && set('') };
    return r;
  });
  ok(rate.cells === 14 && rate.placeholder === '31' && rate.kept === 30.5 && rate.bad === undefined && rate.empty === undefined,
    `設定的外幣匯率: 14 currencies, a value is saved, empty or negative goes back to the default (${JSON.stringify(rate)})`);

  // 設定: a card name of your own vs the grey default; the drawer says when a change is saved; the learned count sits with
  // 從帳本學分類; the drop zone lists the card banks and the deposit banks apart
  await page.click('#btn-settings');
  const set = await page.evaluate(() => {
    const i = document.getElementById('card-name-fubon'), note = document.getElementById('set-saved');
    const fire = (v) => { i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); return CC.app.state.settings.cards.fubon.name; };
    const r = { empty: i.value, placeholder: i.placeholder, own: fire('我的富邦卡'), saved: !note.hidden && note.textContent, back: fire('') };
    r.after = document.getElementById('card-name-fubon').value;
    r.learnedIn = document.getElementById('learned-count').closest('fieldset').querySelector('legend').textContent;
    r.banks = document.getElementById('drop-banks').innerText.split('\n').map((l) => l.split('：')[0]);
    r.acctEmpty = !document.getElementById('acct-empty').hidden && document.getElementById('acct-wrap').hidden;
    return r;
  });
  ok(set.empty === '' && set.placeholder === '台北富邦信用卡' && set.own === '我的富邦卡' && set.saved === '已儲存' && set.back === '台北富邦信用卡' && set.after === ''
    && set.learnedIn === '從帳本學分類' && set.banks.join() === '信用卡,存款對帳單' && set.acctEmpty,
    `設定: card name default shown grey, own name kept, emptied back to the default, 已儲存 shown, learned count under 從帳本學分類, two support lines (${JSON.stringify(set)})`);
  await page.click('#set-close');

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
    ok(await page.evaluate(() => CC.app.state.rows.length) === 0, 'deposit statements give balances only: no rows in the review table or 轉帳');
    const depUi = await page.evaluate(() => ({
      counts: [...document.querySelectorAll('#file-list li.file .fcount')].map((x) => x.textContent),
      step2: document.querySelectorAll('#steps li')[1].classList.contains('done'), current: [...document.querySelectorAll('#steps li')].findIndex((li) => li.classList.contains('current')) + 1,
    }));
    ok(depUi.counts.length && depUi.counts.every((c) => /^\d+ 個帳戶$/.test(c)) && depUi.step2 && depUi.current === 3,
      `deposit-only: each file shows its accounts (${depUi.counts.join('、')}), step 2 is done and step 3 is current`);
    ok(await page.evaluate(() => document.getElementById('s3').dataset.folded === '0') && !(await page.isHidden('#btn-bal')), 'step 3 is open with 複製餘額 once balances exist');
    // 帳戶餘額 header sort: 月底 ascending → descending → statement order; a missing value stays last; aria-sort on the sorted column only
    const balCol = () => page.$$eval('#bal-body tr', (l) => l.map((tr) => tr.children[7].textContent));
    const toN = (s) => (s === '—' ? null : +s.replace(/,/g, ''));
    await page.evaluate(() => { document.getElementById('bal-box').open = true; });
    // opens on 依銀行彙整; the three views are named 依交易明細 / 依帳戶 / 依銀行彙整
    const first = await page.evaluate(() => ({
      labels: [...document.querySelectorAll('#bal-view [data-balview]')].map((b) => b.textContent).join('/'),
      pressed: document.querySelector('#bal-view [aria-pressed="true"]').dataset.balview,
      shown: ['bal-tx', 'bal-acct', 'bal-bank'].filter((id) => !document.getElementById(id).hidden).join(),
    }));
    ok(first.labels === '依交易明細/依帳戶/依銀行彙整' && first.pressed === 'bank' && first.shown === 'bal-bank', `帳戶餘額 opens on 依銀行彙整 (${JSON.stringify(first)})`);
    await page.click('#bal-view [data-balview="acct"]');
    const before = await balCol();
    const asOf = await page.evaluate(() => ({
      acct: [...document.querySelectorAll('#bal-body tr')].map((tr) => tr.children[3].textContent),
      bank: [...document.querySelectorAll('#sum-body tr, #sum-foot tr')].map((tr) => tr.children[1].textContent),
    }));
    const D8 = '\\d{4}/\\d{2}/\\d{2}';
    ok(asOf.acct.every((d) => new RegExp(`^${D8}$`).test(d)) && asOf.bank.every((d) => new RegExp(`^${D8}(～${D8})?$`).test(d)),
      `截止日 on every account (${asOf.acct.length}) and every bank line, a range where the days differ`);
    await page.click('#bal-head [data-bsort="closing"]');
    const up = (await balCol()).map(toN), upAria = await page.getAttribute('#bal-head th:nth-child(8)', 'aria-sort');
    await page.click('#bal-head [data-bsort="closing"]');
    const down = (await balCol()).map(toN);
    await page.click('#bal-head [data-bsort="closing"]');
    const back = await balCol(), aria = await page.$$eval('#bal-head th[aria-sort]', (l) => l.length);
    const ordered = (a, dir) => { const v = a.filter((x) => x != null); return v.every((x, i) => !i || (x - v[i - 1]) * dir >= 0) && a.slice(v.length).every((x) => x == null); };
    ok(upAria === 'ascending' && ordered(up, 1) && ordered(down, -1) && JSON.stringify(back) === JSON.stringify(before) && aria === 0,
      `帳戶餘額 sorts by 月底 up, down, then back to statement order (${up.length} rows)`);
    // 依銀行彙整: one line per bank, the 總計 equals every month-end balance at the rate the 富邦 statement prints (worked out here, not by the app)
    await page.click('#bal-view [data-balview="bank"]');
    const sum = await page.evaluate(() => {
      const S = CC.app.state, files = S.files.filter((f) => f.kind === 'deposit');
      // the newest 富邦 statement's rates (D.rates takes the latest month; the golden set has more than one)
      const fubon = files.filter((f) => f.bank.id === 'fubon').sort((a, b) => b.st.closing.localeCompare(a.st.closing))[0];
      const printed = fubon.st.rates, rateMonth = fubon.st.closing.slice(0, 7);
      const all = CC.deposit.balanceRows(files, S.settings);
      // a balance is a point in time: of one account's months only the latest counts (the golden set has 中信 for two months)
      const lines = all.filter((l) => !all.some((x) => x !== l && x.bankId === l.bankId && x.ccy === l.ccy && x.month > l.month && CC.deposit.sameNo(x.no, l.no)));
      const want = Math.round(lines.reduce((t, l) => t + (l.closing || 0) * (l.ccy === 'TWD' ? 1 : printed[l.ccy]), 0));
      const foot = document.querySelectorAll('#sum-foot td');
      return {
        banks: document.querySelectorAll('#sum-body tr').length, distinct: new Set(lines.map((l) => l.bankId)).size, older: all.length - lines.length,
        shown: +foot[6].textContent.replace(/,/g, ''), want, unknown: lines.filter((l) => l.ccy !== 'TWD' && !(printed[l.ccy] > 0)).length,
        rateMonth, rates: document.getElementById('sum-rates').textContent, btn: document.getElementById('btn-bal').textContent,
        views: [document.getElementById('bal-acct').hidden, document.getElementById('bal-bank').hidden],
        pressed: document.querySelector('#bal-view [data-balview="bank"]').getAttribute('aria-pressed'),
      };
    });
    ok(sum.banks === sum.distinct && sum.older > 0 && sum.unknown === 0 && Math.abs(sum.shown - sum.want) <= 1 && sum.rates.includes(`台北富邦 ${sum.rateMonth} 月底買匯`) && !/預設|缺匯率/.test(sum.rates)
      && /^複製彙整（\d+ 家）$/.test(sum.btn) && sum.views.join() === 'true,false' && sum.pressed === 'true',
      `依銀行彙整: ${sum.banks} banks, 總計 matches the latest month-end balance of each account (${sum.older} older left out) at the 富邦 rates, rates named as 富邦's`);
    await page.click('#sum-head [data-ssort="total"]');
    const totals = await page.$$eval('#sum-body tr', (l) => l.map((tr) => +tr.children[6].textContent.replace(/,/g, '')));
    ok(totals.every((x, i) => !i || x >= totals[i - 1]), '銀行彙整 sorts by 合計 too');
    // 依交易明細: every row of the listed accounts (both 中信 months), income and expense apart, 中信's picture 摘要 said so, notes read
    await page.click('#bal-view [data-balview="tx"]');
    const tx = await page.evaluate(() => {
      const S = CC.app.state, lines = CC.deposit.balanceRows(S.files.filter((f) => f.kind === 'deposit'), S.settings);
      const rows = [...document.querySelectorAll('#tx-body tr')].map((tr) => [...tr.children].map((td) => td.textContent));
      return {
        n: rows.length, want: lines.reduce((t, l) => t + l.count, 0), only: lines.filter((l) => !l.count).length,
        oneSide: rows.every((r) => (r[5] === '') !== (r[6] === '')), dates: rows.every((r) => /^\d{4}\/\d{2}\/\d{2}$/.test(r[3])),
        ctbc: rows.filter((r) => r[0] === '中國信託').length,
        ctbcRead: rows.filter((r) => r[0] === '中國信託' && r[4] && r[4] !== '—' && !/摘要是圖片|需人工確認/.test(r[4])).length,
        ctbcDesc: rows.filter((r) => r[0] === '中國信託').map((r) => r[4].replace(/\d/g, '9')),
        ctbcMonths: new Set(rows.filter((r) => r[0] === '中國信託').map((r) => r[3].slice(0, 7))).size,
        notes: rows.filter((r) => r[8]).length, transfer: rows.some((r) => r[0] === '將來銀行' && /^轉出至\(.+\);/.test(r[8])),
        btn: document.getElementById('btn-bal').textContent, note: document.getElementById('tx-note').textContent,
      };
    });
    ok(tx.n === tx.want && tx.n > 0 && tx.oneSide && tx.dates && tx.ctbc > 0 && tx.ctbcRead === tx.ctbc && tx.ctbcMonths === 2 && tx.transfer
      && tx.btn === `複製明細（${tx.n} 筆）` && tx.note.includes(`另有 ${tx.only} 個帳戶只有餘額`),
      `依交易明細: ${tx.n} rows (中信 ${tx.ctbc} over 2 months, 摘要 read by OCR: ${tx.ctbcDesc.join('、')}; ${tx.notes} with a 備註), ${tx.only} balance-only accounts noted`);
    await page.click('#tx-head [data-tsort="date"]');
    const dates = await page.$$eval('#tx-body tr', (l) => l.map((tr) => tr.children[3].textContent));
    ok(dates.every((d, i) => !i || d >= dates[i - 1]), '依交易明細 sorts by 日期');
    await page.click('#bal-view [data-balview="acct"]');

    // 存款帳戶名稱: every account read is listed once with its default greyed; a name given there shows in 帳戶餘額, emptied it goes back
    await page.click('#btn-settings');
    const acct = await page.evaluate(() => {
      const S = CC.app.state, lines = CC.deposit.balanceRows(S.files.filter((f) => f.kind === 'deposit'), S.settings);
      const inputs = [...document.querySelectorAll('#acct-body [data-acct]')], i = inputs[0];
      const shown = () => [...document.querySelectorAll('#bal-body tr')].map((tr) => tr.children[1].textContent);
      const fire = (v) => { i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); };
      const def = i.placeholder;
      document.querySelectorAll('#file-list [data-file]').forEach((b) => { if (b.getAttribute('aria-expanded') !== 'true') b.click(); }); // show each file's accounts
      fire('測試帳戶');
      const named = shown().includes('測試帳戶') && Object.values(S.settings.accounts).includes('測試帳戶');
      // the file list's own account table follows too (no stale name until the next redraw)
      const inFiles = [...document.querySelectorAll('#file-list .accts td')].some((td) => td.textContent === '測試帳戶');
      fire('');
      // one row per account: the same bank, currency and number (masked or full) is one account
      const groups = [];
      for (const l of lines) if (!groups.some((g) => g.bankId === l.bankId && g.ccy === l.ccy && CC.deposit.sameNo(g.no, l.no))) groups.push(l);
      return { rows: inputs.length, keys: groups.length, inFiles, allGrey: inputs.every((x) => x.value === '' && x.placeholder),
        named, back: shown().includes(def) && !Object.keys(S.settings.accounts).length };
    });
    ok(acct.rows === acct.keys && acct.allGrey && acct.named && acct.inFiles && acct.back,
      `存款帳戶名稱: ${acct.rows} accounts listed once with a grey default; a name shows in 帳戶餘額 and emptied goes back`);
    await page.click('#set-close');
  }
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close(); srv.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
