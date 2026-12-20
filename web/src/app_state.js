/* app_state.js — formatting helpers, the state S, sorting
 * Part of the UI controller: build.py joins src/app_*.js inside one function (see APP there), so these
 * declarations share one scope with g, CC, U and doc. Needs the DOM; not loaded in Node tests. */
  if (g.pdfjsLib) g.pdfjsLib.GlobalWorkerOptions.workerSrc = "pdf.worker.min.js";

  const $ = (s) => doc.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const money = (n) => (n == null || !Number.isFinite(+n) ? "—" : (+n).toLocaleString("en-US", { maximumFractionDigits: 2 }));
  /** Account balances: whole amounts bare, anything with cents always two decimals (3,056.30 not 3,056.3). */
  const moneyFx = (n) => (n == null || !Number.isFinite(+n) ? "—" : (+n).toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(+n) ? 0 : 2, maximumFractionDigits: 2 }));
  const ymd = (iso) => (iso ? iso.replace(/-/g, "/") : "—");
  const MANUAL = "(需人工確認)";

  const STATUS = {
    queued: ["等待中", "run"], decrypt: ["解密中", "run"], read: ["讀取中", "run"], ocr: ["辨識中", "run"],
    ok: ["通過", "ok"], bad: ["不符", "bad"], pw: ["要密碼", "pw"], unknown: ["認不出銀行", "unknown"], error: ["錯誤", "error"],
  };
  const DONE = new Set(["ok", "bad", "pw", "unknown", "error"]);
  const FAILED = new Set(["pw", "unknown", "error"]);

  const S = {
    settings: CC.settings.load(),
    passwords: [],          // memory only
    files: [],              // {id,name,size,buf,status,bank,st,rec,read,doc,ocrInfo,count,error,ocrNote}
    rows: [],               // OutRow + {fid, idx, user, excluded, ocrText, ocrClean}
    filter: "pending",
    sort: null,             // {key, dir: 1|-1} from a review-table header click; null = file order
    balSort: null,          // the same for the 帳戶餘額 table; null = statement order
    balView: "bank",        // 帳戶餘額 shown per transaction ('tx'), per account ('acct') or per bank with foreign currencies in TWD ('bank')
    sumSort: null,          // sort of the per-bank table
    txSort: null,           // sort of the per-transaction table
    cursor: null,
    open: new Set(),        // expanded row ids
    openFiles: new Set(),
    edit: null,             // {id, field:'type'|'desc'}
    busy: false,
    dl: undefined,          // downloads capability (undefined = still checking, null = none)
    ack: false,
    ackSig: null,           // {keys:Set of problem keys, man: manual-row count} the ack was given for
    flash: null,            // last 「套用到同摘要」 confirmation, cleared on the next action
    exported: false,
    modelP: null,
    ocrMsg: "",
    dirtyTable: false,
    fold: [null, null, null], // the user's open/close choice per step (null = automatic, see CC.fold)
    foldAuto: null,           // the automatic state that choice was made against
  };
  CC.app = { state: S, applySame: (id) => applySame(id) };
  let seq = 0;

  /* ------------------------------ helpers ------------------------------ */
  const fileOf = (r) => S.files.find((f) => f.id === r.fid);
  const warnOf = (f) => (f && f.st && typeof f.st.warn === "string" && f.st.warn.trim()) || "";
  const fileOk = (f) => !!f && f.status === "ok" && !warnOf(f);
  const isPending = (r) => !r.confirmed && !r.excluded && (r.guess || r.ocr || !fileOk(fileOf(r)));
  const allTypes = () => {
    const s = S.settings, seen = new Set(), out = [];
    for (const t of s.fixedTypes || []) if (!seen.has(t)) { seen.add(t); out.push([t, "固定"]); }
    for (const t of s.floatingTypes || []) if (!seen.has(t)) { seen.add(t); out.push([t, "浮動"]); }
    return out;
  };
  /** Payslip earnings pick from 收入類型 and stay on 收入; every other row picks an expense type. */
  /** Payslip deductions may also pick a 轉入銀行 (→ 轉帳 sheet). */
  const typesFor = (r) => (r && r.kind === "income" ? CC.payslip.incomeTypes(S.settings).map((t) => [t, "收入"])
    : r && r.kind === "deduct" ? allTypes().concat(CC.payslip.bankTargets(S.settings).map((t) => [t, "轉帳"])) : allTypes());
  const sheetFor = (r, type) => CC.payslip.sheetFor(r, type, S.settings);
  const errMsg = (e) => (e && (e.message || e.code)) || String(e);
  let savedTimer = null;
  function saveSettings() {
    let ok = false;
    try { ok = CC.settings.save(S.settings) !== false; } catch (e) { /* storage blocked: keep in memory */ }
    // a change made in the settings drawer says so for a moment (settings save as you go, there is no save button)
    const dlg = doc.getElementById("settings"), note = doc.getElementById("set-saved");
    if (dlg && dlg.open && note) {
      note.textContent = ok ? "已儲存" : "只在這個分頁有效（瀏覽器不讓存檔）";
      note.hidden = false; clearTimeout(savedTimer); savedTimer = setTimeout(() => { note.hidden = true; }, ok ? 1500 : 4000);
    }
  }

  /* review-table sort: header click cycles ascending → descending → file order (S.sort = null) */
  const collator = new Intl.Collator("zh-Hant", { numeric: true });
  const SORT_KEYS = {
    date: (r) => r.date || "", type: (r) => r.type, desc: (r) => r.desc, card: (r) => r.card, inst: (r) => r.inst || "",
    amt: (r) => r.amount, sheet: (r) => r.sheet, src: (r) => { const f = fileOf(r); return f && f.bank ? f.bank.name : r.file; },
  };
  /** Rows in display order: stable, so ties keep file order. */
  function sorted(list) {
    const s = S.sort; if (!s || !SORT_KEYS[s.key]) return list;
    const key = SORT_KEYS[s.key], num = s.key === "amt";
    return list.map((r, i) => [r, key(r), i])
      .sort((a, b) => (num ? (a[1] || 0) - (b[1] || 0) : collator.compare(String(a[1] ?? ""), String(b[1] ?? ""))) * s.dir || a[2] - b[2])
      .map((x) => x[0]);
  }
  /* 帳戶餘額 sort: same cycle as the review table; a missing number (—) stays last whichever way */
  const BAL_STATUS_ORDER = { bad: 0, ok: 1, balance: 2 };
  const BAL_KEYS = {
    bank: (x) => x.bank, account: (x) => x.account, ccy: (x) => x.ccy, asOf: (x) => x.asOf, status: (x) => BAL_STATUS_ORDER[x.status],
    opening: (x) => x.opening, in: (x) => (x.count ? x.inAmt : null), out: (x) => (x.count ? x.outAmt : null), closing: (x) => x.closing,
  };
  const SUM_KEYS = {
    bank: (x) => x.bank, asOf: (x) => x.to, accounts: (x) => x.accounts, twd: (x) => x.twd, fxTwd: (x) => (x.fx.length ? x.fxTwd : null), total: (x) => x.total, bad: (x) => x.bad,
  };
  const TX_KEYS = {
    bank: (x) => x.bank, account: (x) => x.account, ccy: (x) => x.ccy, date: (x) => x.date, desc: (x) => x.desc || null,
    in: (x) => x.inAmt, out: (x) => x.outAmt, balance: (x) => x.balance, note: (x) => x.note || null,
  };
  /** Lines sorted by s = {key, dir} over keys (a missing value stays last); null = the given order. */
  function sortLines(list, s, keys) {
    if (!s || !keys[s.key]) return list;
    const key = keys[s.key];
    return list.map((x, i) => [x, key(x), i]).sort((a, b) => {
      if (a[1] == null || b[1] == null) return (a[1] == null) - (b[1] == null) || a[2] - b[2];
      const c = typeof a[1] === "number" ? a[1] - b[1] : collator.compare(String(a[1]), String(b[1]));
      return c * s.dir || a[2] - b[2];
    }).map((x) => x[0]);
  }

  function setSort(key) {
    const s = S.sort;
    S.sort = !s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null;
    renderReview();
  }

  function visibleRows() {
    const f = S.filter;
    if (f === "pending") return sorted(S.rows.filter(isPending));
    if (f === "all") return sorted(S.rows);
    return sorted(S.rows.filter((r) => r.card === f));
  }
