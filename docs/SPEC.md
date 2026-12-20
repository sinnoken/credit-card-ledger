# 模組介面約定（module contract）

Goal: a single-page app (published as a claude.ai Artifact) that turns credit-card PDF statements into rows
for the user's Excel workbook. Port of the validated Python tool `../python/convert.py` (a private copy with personal settings may live at `web/test/fixtures/convert_reference.py`, gitignored).
All processing in the browser; PDFs and passwords never leave the tab.

## Layout
```
src/core.js        — CC.util, CC.pdf
src/banks.js       — CC.banks (shared helpers in CC.banks.kit, finish, register, detect); src/card_<bank>.js register the card parsers
src/ocr.js         — CC.ocr
src/settings.js    — CC.settings
src/classify.js    — CC.classify, CC.reconcile
src/payslip.js     — CC.payslip (payslip e-mails / pasted text; loads after classify.js)
src/export.js      — CC.exporter
src/fold.js        — CC.fold (which step bodies fold away by themselves; pure)
src/deposit.js     — CC.deposit (bank deposit statements per account); src/dep_<bank>.js register the bank parsers
src/app.js         — UI controller entry (bind, boot); src/app_*.js its parts by screen area: state, pipeline, files, review,
                     balances, export, settings. build.py joins them in its APP order inside one function (one shared scope)
src/template.html  — page markup (placeholders /*__CSS__*/ and /*__JS__*/)
src/styles.css     — page styles
build.py           — bash scripts/py.sh build.py -> dist/index.html (+ dist/test.html, support files)
test/              one test file per module; shared helpers: node_env.cjs, serve.cjs, dump_lines.cjs, private.cjs; fixtures and how to run: ../docs/TESTING.md
scripts/fetch_vendor.sh      recreates vendor/ from npm + the rapidocr wheel
vendor/            local copies of pdf.js, onnxruntime-web, exceljs, models (tests only; page loads CDNs)
```
Every module is a classic script: `(function (g) { const CC = (g.CC = g.CC || {}); ... })(globalThis);`
No ES `import`/`export`, no `</script` inside code. Must load in Node too (tests) unless it needs the DOM.
Dates are ISO strings `'YYYY-MM-DD'`. Amounts are numbers (TWD). User-facing strings are Traditional Chinese.

## Runtime environment of the published page
- External scripts ONLY from these exact URLs (loaded by template.html before the inline script):
  - https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js   (global `pdfjsLib`)
  - https://cdn.jsdelivr.net/npm/onnxruntime-web@1.14.0/dist/ort.min.js (global `ort`)
  - https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js      (global `ExcelJS`)
- Files published next to the page, fetched with RELATIVE urls: `pdf.worker.min.js`, `ort-wasm-simd.wasm`,
  `rec.onnx.b64.txt` (PP-OCRv3 rec model, base64 text), `keys.txt` (6623-char dictionary, one per line).
- No other network. No page-initiated downloads: saving a file goes through
  `const dl = await window.claude?.use?.("downloads")` → `await dl.save({filename, data})` (viewer confirms;
  rejects with `{code}`: 'declined', 'unavailable', 'rate_limited', ...). `dl` may be null → hide save, keep copy.
- alert/confirm/prompt do nothing. Clipboard write works only inside a click handler.
- localStorage may throw → wrap in try/catch.

## core.js
- `CC.util`: `nfkc, norm, nows (NFKC, no whitespace: label matching), round2 (to cents), AMT_RE (a printed amount: -?1,234[.56]), isNum, toNum, roc('115/03/14'|'115?03?14')→iso|null, mdDate('09/29', closingIso)→iso|null, iso(y,m,d)`
- `CC.pdf.open(arrayBuffer, passwords[])` → `{doc, password}`; rejects Error `.code='password'`.
- `CC.pdf.read(doc)` → `{swapped, text, pages:[{num,width,height,page,items:[{s,x,x1,w,y,h}]}]}`
  (PDF points, origin top-left, y = vertical centre; `text` = NFKC lower-case of everything, for detection;
  byte-swapped fonts already fixed, '0' restored: pdf.js treats that font's '0' as whitespace, so every zero is
  re-inserted from the glyphs in the page's operator list (`CC.pdf.zeroGlyphs(page, height)`); such pages get
  `glyphZeros:true`. Non-swapped docs are unaffected).
- `CC.pdf.lines(items, {ytol=2.5, gap=5, filter})` → `[{y, segs:[{t,x0,x1}], text}]`; `CC.pdf.segsIn(line, x0, x1)`.
- Inspect any fixture: `node test/dump_lines.cjs FIRST.pdf 2`.

## banks.js + card_<bank>.js
```
CC.banks.register({ id, name, card, keys, ocr, parse, bonus? })   // by each card_<bank>.js; build.py ORDER is the load order (test/node_env reads it)
CC.banks.list: [{ id, name, card, keys:[...unique strings...], ocr:bool, parse(read) → Statement0 }]
CC.banks.detect(read) → bank | null     // score = number of keys found in read.text; unique max wins; tie/0 → null
Statement0 = { closing:iso, prev:number, cur:number, rows: Row0[], warn?:string, due?:iso }
// due: 繳款截止日, only when found and 7–35 days after closing; missing never fails the parse (docs/BANKS.md)
// warn: optional, human-readable 中文 (e.g. 合庫 '合庫金額位置不一致，請人工核對'); the UI shows st.warn and treats the file as needing review
Row0 = { date:iso|null, post:iso|null, desc:string, amount:number, last4:string,
         ocr: null | { page:num, y, x0, x1 } }   // OCR banks: desc '' and ocr = where the 說明 cell is
```
ids/names/cards (neutral default card names; users rename cards in 設定 or their settings JSON):
fubon 台北富邦 台北富邦信用卡 · ctbc 中國信託 中國信託信用卡 · mega 兆豐 兆豐信用卡 · tsb 台新 台新信用卡 ·
first 第一銀行 第一銀行信用卡 · tcb 合作金庫 合庫信用卡 · bot 臺灣銀行 臺銀信用卡 · cathay 國泰世華 國泰世華信用卡
(cathay has no Python counterpart; keys `國泰世華信用卡費`,`小樹點(信用卡)`).
Python detection keys: tcb `tcb-bank.com.tw`,`2227-3131` · ctbc `ctbc.tw`,`2745-8080` · bot `ecard.bot.com.tw`,`2182-1901` ·
tsb `taishinbank.com.tw`,`2655-3355` · first `firstbank.com.tw`,`2173-2999` · fubon `fubon.com`,`8751-1313` ·
mega `megabank.com.tw`,`(02)89820000`,`8982-0000`. pdf.js text differs from pdfplumber — verify against fixtures;
合庫's text layer is mostly '?' so use `read.swapped` + digits that survive (e.g. a phone number) or another robust signal.
Missing totals → throw Error('找不到上期／本期總額（可能改版）').
`row.date` = consumption date, falls back to post date (as Python `row()` does).

## ocr.js
```
CC.s2t(text) → string                          // s2t.js, generated by scripts/make_s2t.py (rule in its docstring)
CC.ocr.DEFAULT_FIX: [[from,to], ...]           // misreadings that are not Simplified forms (一 for －, 遭 for 連, 二 for ＿)
CC.ocr.ensure(onProgress?) → Promise<void>      // fetch keys.txt + rec.onnx.b64.txt, decode, cache bytes in IndexedDB
CC.ocr.recognize(pdfPage, reqs:[{y,x0,x1}]) → Promise<[{text, conf, crop}]>   // crop = PNG dataURL of the cell
CC.ocr.cleanup(text, fixList) → string          // s2t(text), then each [s2t(from), to] in order, then trim
```
Rendering at 300 dpi, crop around y, tighten to the ink of that one text line, resize to h=48, BGR, (x/255-.5)/.5,
CTC decode (index 0 blank, 1..6623 dict, 6624 space). (Ported from an earlier working single-file prototype.)

## settings.js / classify.js / export.js
```
CC.settings.DEFAULTS = { version:1, dateMode:'入帳日'|'消費日'|'帳單日',   // default '入帳日': post → date → closing; '消費日': date; '帳單日': closing
  cards: { [bankId]: { name, defaultType } }, cardByLast4: { '1234': '卡名' },
  rules: [{ words:[...], type }], learned: { [normKey]: { desc, type, conflict?:true, src:'manual'|'workbook' } },   // missing src ⇒ 'workbook'
  fixedTypes:[...], floatingTypes:[...], ocrFix:[[a,b]],
  incomeTypes:[...],                                           // 收入類型 for 收入; default 薪資 薪資加給 節日績效獎金 各類補助 勞務兼差收入 非勞務收入
  bankTargets:[...],                                           // 轉入銀行 learned from the 轉帳 sheet; a payslip deduction typed with one goes to 轉帳
  accounts: { '<bankId>:<no>[|CCY]': '帳戶名稱' }, rates: { USD: 30.5 },   // rates: TWD per unit, positive; drawer 外幣匯率 (empty = default)
  payslip: { account:'', companies:[{ name, keys:[...], account? }] } }   // account = 收入形式/消費方式 of payslip rows (drawer 薪資入帳帳戶);
CC.settings.load() / save(s)                     // localStorage 'cc-settings-v1', try/catch, merge with DEFAULTS
CC.settings.exportJSON(s) → string ; importJSON(str, current?) → settings (validated) | throws Error(中文)
  // with current: learned is MERGED into current.learned (incoming manual wins; incoming workbook never replaces manual; other keys kept); fields present in the import replace, absent fields come from current;
  //   cards merge per bank and field; fixedTypes / incomeTypes / bankTargets in current still used by a merged learned entry are kept
  // export = whole settings object (FIELDS + learned + version); no passwords, files, row edits, 已確認, sort or filter
CC.settings.importWorkbook(arrayBuffer) → Promise<{learned, count, conflicts, fixedTypes, incomeTypes, bankTargets}>   // ExcelJS; sheets by program or ledger name (S.LEDGER_SHEETS: 固定 Spend2, 浮動 Spend1, 收入 Incomes, 轉帳 Bank), col B 類型, col C 摘要;
CC.settings.LEDGER_SHEETS = { 固定:'Spend2', 浮動:'Spend1', 收入:'Incomes', 轉帳:'Bank' }   // program sheet → ledger sheet name (frozen)
CC.settings.sheetLabel(sheet) → '固定（Spend2）'  // how a sheet is named to the user (copy message, import error); other names unchanged
CC.settings.learn(s, desc, type) → s             // the "套用到同摘要" action; writes src:'manual'
CC.settings.applyWorkbook(s, res) → s            // adds res.learned as src:'workbook'; never overwrites a src:'manual' entry;
CC.classify.isPayment(desc, amount) ; kind(desc, amount) → 'payment'|'reward'|'fee'|'purchase'
CC.classify.fixOcr(desc, s) → {desc, matched}    // closest learned desc with difflib-ratio ≥ 0.85
CC.classify.classify(desc, card, s, prevType) → {type, guess}      // same order as Python classify()
CC.classify.sheetOf(type, s) → '固定'|'浮動'
CC.classify.process(st, bank, s, file) → OutRow[]  // Python main loop: skip payments, card name, fixOcr for OCR rows,
OutRow = { id, file, bank:bankId, sheet, date, type, desc, descRaw, card, inst, amount:int, kind,
           guess:bool, ocr:bool, confirmed:false, crop:null }
           // kind: classify.kind() for statements; 'income' | 'deduct' for payslip rows (sheet 收入 | 固定/浮動 | 轉帳)
CC.reconcile(st) → { total, expect, ok }           // total = Σ all rows incl. payments; expect = cur - prev; |Δ|<0.01
CC.exporter.toTSV(rows) → string                   // header 日期 消費類型 摘要 消費方式 分期數 金額; date yyyy/m/d
CC.exporter.toXlsx(rows, checks) → Promise<ArrayBuffer>  // sheets 固定, 浮動, 核對結果 like convert.py, then 繳費 (fills, widths, numFmt),
CC.exporter.payRows(checks) → [{card, due, method, amount}]  // statements with cur > 0 and kind ≠ 'payslip', by due then card
CC.exporter.payTSV(checks) → string                // header 信用卡名稱 日期 摘要 繳款方式 還款金額 (same columns as 繳費)
CC.exporter.incomeTSV(rows) → string              // 收入 rows; header 日期 收入類型 摘要 收入形式 金額 (複製收入)
CC.exporter.bankTSV(rows) → string                // 轉帳 rows; 帳戶名稱=card, 存/提/轉=轉帳, 轉入銀行=type, 手續費 empty (複製轉帳)
CC.exporter.save(filename, arrayBuffer) → Promise<'saved'>   // via downloads capability; rejects {code}
```
`checks` row: `{file, bank, closing, prev, cur, total, expect, ok, count, error?, due?, card?, kind?}` (kind 'payslip' | 'statement'). 核對結果 has one column more
than convert.py: 繳款截止日 last (`CC.exporter.dueOf(cur, due)`: 無需繳款 when cur ≤ 0, else the date or empty).
Python ratio = difflib.SequenceMatcher(None, a, b).ratio() on norm() keys — reproduce it (Ratcliff/Obershelp
with autojunk=false is fine for these short strings).

## payslip.js
No employer names in code; settings.payslip maps keywords → company / account.
```
CC.payslip.fromEml(bytes) → {subject, from, date, text}   // multipart, base64 / quoted-printable, charset incl. Big5;
CC.payslip.parse(text, meta?) → { closing, prev:0, cur:實發, rows:[{desc, amount}], gross, deduct, net, earn, ded, warn? }
  // closing = 發薪日期 (ROC or AD), fallback meta.date; rows: earnings +, deductions −
  // items: employer code layout 代碼(名稱) then amount (e.g. A1(本薪) 30,000), else generic label/amount pairs
  //   (same or next cell, CJK label, SKIP_WORDS ignored, DEDUCT_WORDS make a positive amount a deduction)
  // totals by keyword (TOTALS.gross 應發… / deduct 應扣… / net 實發…); subtotal mismatch, missing totals or date → warn (需核對)
  // no items → throw Error('找不到薪資項目（可能改版，或不是薪資單）')
CC.payslip.detect(text, meta, s) → { id:'payslip', name, card }   // first settings.payslip.companies entry whose keys match; default name 薪資單
CC.payslip.process(st, src, s, file) → OutRow[]   // earnings: sheet '收入', type from incomeTypes, kind 'income';
  // type: learned or rule; unknown or wrong side (income type on a deduction or vice versa) → 薪資 / 保險(壽險/勞保/健保), guess:true
CC.payslip.sheetFor(r, type, s) → '收入' | '轉帳' | '固定' | '浮動'   // used when the user retypes a row; 轉帳 only for kind 'deduct'
CC.payslip.incomeTypes(s) / bankTargets(s) → string[]   // copies of the settings lists (type pickers)
```
UI: .eml files go into the same drop zone as PDFs; step 1 has 貼上薪資單內文 (text kept in memory only, cleared after 加入).
Payslip rows pick types from incomeTypes (earnings) or fixed+floating plus bankTargets (deductions); 套用到同摘要 never crosses sides
and applies a 轉入銀行 only to payslip deductions (card rows never go to 轉帳). Unknown deductions stay 固定 with guess:true.

## deposit.js
Bank deposit statements (存款／綜合對帳單): one file, several accounts. An account is a bank plus the account number as printed (often masked).
```
Statement = { bank:id, closing:iso, accounts:[Account], warn?:string, rates?:{ USD:number, … } }   // rates: TWD per unit as the bank prints them (富邦 參考匯率, 將來銀行 參考折新臺幣匯率)
Account   = { no, kind, ccy:'TWD'|'USD'|…|'外幣', opening:number|null, closing:number|null,
              term?:{ start:iso, end:iso, rate:number|null },   // a 定存's period and interest rate, when printed
              name?, rows:[{ date:iso, desc, amount:+in/−out, balance:number|null, rate?, note?, ocr? }] }   // currency as printed, never converted;
              // ocr? = {page, y, x0, x1}: where the 摘要 picture is (中信); the app reads it like a card row's and fills desc;
              // '外幣' = a foreign account whose currency the layout does not give (中信: the currency is a picture).
              // name? = the account's name as printed (將來銀行 pockets); accountName uses it in place of the number's tail.
              // rows only check the balances: a deposit statement has no output rows (its money is already in the payslips and card bills)
CC.deposit.register({ id, name, keys:[text only this bank's deposit statements carry], parse(read) → Statement })
CC.deposit.detect(read) → parser | null      // most keys wins; a tie or no key is null (never a guess); runs before CC.banks.detect
CC.deposit.reconcileAccount(a) → { ok, checked, issue? }   // opening + rows = closing and every running balance follows; no rows → only opening = closing
CC.deposit.reconcile(st) → { total, expect, ok, accounts:[{no, ok, checked, issue?}] }   // ok needs ≥1 account and all accounts ok
CC.deposit.accountKey(bankId, no, ccy) → '<bankId>:<no as printed>' (+'|<ccy>' unless TWD: one number can hold several currencies)
CC.deposit.sameNo(a, b)                    // each '*'/'X' is one digit: 400100***277 ≈ 400100522277 when every visible character agrees
CC.deposit.nameKey(bankId, account, settings) → key | null   // the settings.accounts key holding the account's own name (exact, or the masked / full spelling)
CC.deposit.accountName(bankId, bankName, account, settings) → 帳戶名稱   // settings.accounts[key] (a name for the masked number also finds the full one) or '<銀行><尾碼>' (+'(USD)' unless TWD)
CC.deposit.DEFAULT_RATES = { USD, EUR, JPY, GBP, AUD, CAD, CHF, HKD, SGD, NZD, SEK, THB, ZAR, CNY }   // rough TWD per unit, last resort, shown as 預設（約略）
CC.deposit.rates(ccys, files, settings) → { CCY: { rate, src:'fubon'|'nextbank'|'settings'|'default', month? } }   // D.RATE_BANKS order (富邦, then 將來銀行), the latest statement of that bank printing it; else settings.rates, else default; none for TWD/外幣/unknown
CC.deposit.balanceRows(files, settings) → [{bank, bankId, account, defaultName, nameKey, no, kind, ccy, opening, inAmt, outAmt, closing, count, status:'ok'|'bad'|'balance', issue, file, asOf:iso, month:'YYYY-MM', rows}]   // asOf (截止日) = the statement's closing date; rows = the account's
CC.deposit.txRows(lines) → [{bank, bankId, account, ccy, date, desc, note, inAmt|null, outAmt|null, balance, status, file}]   // 依交易明細: the rows of those lines, in order; an empty desc of a bank in D.IMAGE_DESC (中信: 摘要 is a picture, OCR not done) says so
CC.deposit.ocrDesc(text, row) → string   // OCR text of a row's 摘要 picture without the memo digits read along with it (row.note set)
// the same account in two statements (bank, currency, sameNo) is one line: the one with transactions wins; two different closing balances make it 'bad'
CC.deposit.bankRows(lines, rates) → [{bank, bankId, accounts, bad, twd, fx:[{ccy, amount, rate, src, month?, twd}], fxTwd, total, missing:[ccy], from:iso, to:iso}]   // from / to: earliest and latest asOf of the lines added up
// per bank, the latest month of each account only (a balance is a point in time): TWD closings summed; each foreign currency summed in its own unit and converted at rates[ccy]; a currency without a rate is in missing, never in total
CC.deposit.bankTotal(rows) → {accounts, bad, twd, fxTwd, total, missing, from, to}   // the 總計 line
CC.deposit.asOfText(x, fmt?) → string   // 截止日 of a bank line or the total: fmt(to), or 'fmt(from)～fmt(to)' when they differ; '' without dates
CC.deposit.rateSrc(x) / rateText(fx)   // '台北富邦 2026-10 月底買匯' | '設定' | '預設，約略' | '缺匯率'
CC.exporter.balanceTSV(rows) / bankSumTSV({rows, total}) / txTSV(txRows) / toXlsx(rows, checks, balances, sums, txRows)   // 帳戶餘額: one line per account; 銀行彙整: one per bank, 總計 last, rates named; 交易明細: one per row, a mismatching account red (reference only, not a ledger sheet)
```
A deposit file's check line carries kind 'deposit' (kept out of 繳費). Decryption and passwords are the credit-card flow: same chips, same per-file retry.

## app.js + app_*.js / template.html / styles.css
UI per the design doc (tab "SPA 設計"): one page, three steps 放入 → 確認 → 匯出, settings drawer.
Pipeline per file: open (passwords) → read → detect → parse → reconcile → process (non-OCR rows immediately);
then for OCR banks: ensure model → recognize → cleanup → fixOcr → classify → update rows.
One failing file never blocks others. Review table defaults to 待確認 (guess || ocr || statement not ok) and supports
inline edit of 類型 (from fixed+floating types; payslip rows see payslip.js) and 摘要, confirm (Enter), 套用到同摘要, keyboard ↑↓/Enter/T/E/Space.
Sort: header `<button data-sort=date|type|desc|card|inst|amt|sheet|src>` cycles S.sort {key, dir:1} ▲ → {key, dir:-1} ▼ → null (file order);
  sorted(list) is stable (ties keep file order), Intl.Collator('zh-Hant', {numeric:true}) for text, numeric for amt; visibleRows() =
  sorted(filter), so ↑↓ and nextPendingAfter (Enter) follow the screen; th gets aria-sort ascending|descending|none; not persisted;
  ignored while editing; Enter on a header only sorts.
Each step has a header line (number, title, summary) and a body. A step whose body has nothing to ask of the user folds to its header
by itself (CC.fold.auto: nothing to show yet, or finished without a problem); a problem or running work keeps it open. 收合／展開 overrides it
until that step's automatic state changes (CC.fold.resolve); the 步驟 links in the page header open the step they go to; folded step 1 shows 加入檔案.
Copy message names the target sheet with CC.settings.sheetLabel (「固定（Spend2）」). Drawer group 從帳本學分類 = importWorkbook.
Export: 存成 Excel (downloads capability), 複製固定 / 複製浮動 / 複製繳費 / 複製收入 / 複製轉帳 (TSV to clipboard), gate when any statement not ok.

## Tests
See [TESTING.md](TESTING.md).
