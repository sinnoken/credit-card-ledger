/* deposit.js — CC.deposit: bank deposit statements (存款／綜合對帳單) per account.
 * A statement is one file with several accounts (bank + account no.). Each account carries its opening and
 * closing balance and, when the bank prints them, the month's transactions with the running balance. Accounts with
 * transactions are checked (opening + in − out = closing, every running balance follows); accounts that only carry a
 * balance are listed and not checked. Currencies stay as printed (a USD account is in USD). The transactions are read to check
 * the balances, never exported: the money they move is already in the ledger through the payslips and card bills.
 * Bank parsers live in dep_<bank>.js and register themselves with D.register.
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const D = (CC.deposit = {});
  const round2 = CC.util.round2;
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  // detection key: no spaces, lower case (unlike U.nows, no NFKC — the keys are matched as printed)
  const keyText = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();

  D.TWD = "TWD";
  /** currency names as statements print them → ISO code (臺銀、兆豐) */
  D.CCY = {
    新臺幣: "TWD", 新台幣: "TWD", 美金: "USD", 美元: "USD", 澳幣: "AUD", 澳元: "AUD", 南非幣: "ZAR", 南非鍰: "ZAR",
    日圓: "JPY", 日幣: "JPY", 歐元: "EUR", 港幣: "HKD", 人民幣: "CNY", 英鎊: "GBP", 加幣: "CAD", 加拿大幣: "CAD",
    紐幣: "NZD", 紐西蘭幣: "NZD", 新加坡幣: "SGD", 瑞士法郎: "CHF", 泰銖: "THB",
  };
  /** 放款 rows in an account summary: not deposits, skipped (合庫、王道) */
  D.LOAN_RE = /貸|放款|透支|授信/;

  /* ------------------------------ registry ------------------------------ */
  D.list = [];
  /** register({ id, name, keys: [text only this bank's deposit statements carry], parse(read) → Statement }) */
  D.register = (p) => {
    const i = D.list.findIndex((x) => x.id === p.id);
    if (i >= 0) D.list[i] = p; else D.list.push(p);
  };
  D.byId = (id) => D.list.find((p) => p.id === id) || null;
  /**
   * The parser whose keys appear most often in the statement's text. A parser needs at least two of its keys (one when it
   * has only one): a single shared phrase must not take a card statement or another bank's file. A tie or no match → null.
   * `read.text` is already NFKC and lower-case; keys are compared without spaces.
   */
  D.detect = (read) => {
    const text = keyText(read && read.text);
    let best = null, bestN = 0, tie = false;
    for (const p of D.list) {
      const n = p.keys.reduce((a, k) => a + (text.includes(keyText(k)) ? 1 : 0), 0);
      if (n < Math.min(2, p.keys.length)) continue;
      if (n > bestN) { best = p; bestN = n; tie = false; } else if (n === bestN) tie = true;
    }
    return best && !tie ? best : null;
  };

  /* ------------------------------ accounts ------------------------------ */
  /** Account number as printed, without spaces; a foreign account carries its currency (one number can hold several): the key a bank + account is known by. */
  D.accountKey = (bankId, no, ccy) => bankId + ":" + String(no || "").replace(/\s+/g, "") + (ccy && ccy !== D.TWD ? "|" + ccy : "");
  const digits = (no) => String(no || "").replace(/[\s-]+/g, "");
  /** Same account printed two ways: each '*' (or X) stands for one digit, so 400100***277 matches 400100522277 when every visible character agrees. */
  D.sameNo = (a, b) => {
    const x = digits(a), y = digits(b);
    if (!x || x.length !== y.length) return false;
    const hid = (c) => c === "*" || c === "X" || c === "x";
    for (let i = 0; i < x.length; i++) if (!hid(x[i]) && !hid(y[i]) && x[i] !== y[i]) return false;
    return true;
  };
  /** The digits shown at the end of a (masked) account number: after the last '*', else the last four. */
  D.tail = (no) => {
    const s = String(no || "").replace(/\s+/g, "");
    const m = /(\d+)\**$/.exec(s); // 中信 masks the very last character too: 12345**6789*
    if (!m) return "";
    return /\*/.test(s) ? m[1] : m[1].slice(-4);
  };
  /** The settings.accounts key that holds the user's own name of an account, or null: the exact key, else a name given for
   *  the masked number also finds the full one (and the reverse), same bank and currency. */
  D.nameKey = (bankId, acct, s) => {
    const names = (s && s.accounts) || {}, key = D.accountKey(bankId, acct.no, acct.ccy);
    if (names[key]) return key;
    return Object.keys(names).find((k) => {
      const m = /^([^:]*):([^|]*)(?:\|(.*))?$/.exec(k);
      return names[k] && m && m[1] === bankId && (m[3] || D.TWD) === (acct.ccy || D.TWD) && D.sameNo(m[2], acct.no);
    }) || null;
  };
  /** Name used as 帳戶名稱: the user's own (settings.accounts, D.nameKey), else '<銀行><名稱>' when the statement prints the
   *  account's name (acct.name, e.g. a 將來銀行 pocket), else '<銀行><尾碼>'; plus the currency unless TWD. */
  D.accountName = (bankId, bankName, acct, s) => {
    const k = D.nameKey(bankId, acct, s);
    if (k) return s.accounts[k];
    return bankName + (acct.name || D.tail(acct.no)) + (acct.ccy && acct.ccy !== D.TWD ? "(" + acct.ccy + ")" : "");
  };

  /* ------------------------------ reconcile ------------------------------ */
  /**
   * Check one account. Needs an opening balance (or none and no rows) and the rows' running balances.
   * → { ok, checked, issue? }.  checked=false: only a balance is known, nothing to compare.
   */
  D.reconcileAccount = (a) => {
    const rows = a.rows || [];
    if (!rows.length) {
      if (num(a.opening) && num(a.closing)) return Math.abs(a.opening - a.closing) < 0.005 ? { ok: true, checked: true } : { ok: false, checked: true, issue: `月初 ${a.opening} 與月底 ${a.closing} 不同，但沒有任何明細` };
      return { ok: true, checked: false };
    }
    if (!num(a.opening)) return { ok: false, checked: false, issue: "有明細但找不到月初餘額" };
    let bal = a.opening;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!num(r.amount)) return { ok: false, checked: true, issue: `第 ${i + 1} 筆（${r.date || "?"} ${r.desc || ""}）金額讀不出來` };
      const want = round2(bal + r.amount);
      if (num(r.balance) && Math.abs(r.balance - want) >= 0.005) return { ok: false, checked: true, issue: `第 ${i + 1} 筆（${r.date || "?"} ${r.desc || ""}）餘額 ${r.balance}，應為 ${want}` };
      bal = num(r.balance) ? r.balance : want;
    }
    if (num(a.closing) && Math.abs(bal - a.closing) >= 0.005) return { ok: false, checked: true, issue: `明細算出月底 ${round2(bal)}，帳單寫 ${a.closing}` };
    return { ok: true, checked: true };
  };

  /** Statement-level result in the shape the app already uses for a file: {total, expect, ok} plus the per-account results. */
  D.reconcile = (st) => {
    const accounts = (st.accounts || []).map((a) => Object.assign({ no: a.no }, D.reconcileAccount(a)));
    let total = 0, expect = 0;
    for (const a of st.accounts || []) if ((a.rows || []).length && num(a.opening) && num(a.closing)) {
      total += a.rows.reduce((s, r) => s + r.amount, 0); expect += a.closing - a.opening;
    }
    return { total: round2(total), expect: round2(expect), ok: !!(st.accounts || []).length && accounts.every((x) => x.ok), accounts };
  };

  /* ------------------------------ exchange rates ------------------------------ */
  /** Rough TWD per unit, the last resort when no statement and no setting gives one (shown as 預設（約略）). */
  D.DEFAULT_RATES = Object.freeze({ USD: 31, EUR: 35, JPY: 0.21, GBP: 41, AUD: 20, CAD: 22, CHF: 38, HKD: 4, SGD: 24, NZD: 18, SEK: 3.2, THB: 0.9, ZAR: 1.7, CNY: 4.3 });
  /**
   * Rate of each currency: the latest statement that prints it, 富邦 (month-end buying rate) before 將來銀行 (month-end closing
   * rate), else settings.rates, else the default.
   * → { CCY: { rate, src: 'fubon'|'nextbank'|'settings'|'default', month? } }; TWD, the unnamed '外幣' and unknown codes get none.
   */
  D.RATE_BANKS = ["fubon", "nextbank"];
  D.rates = (ccys, files, s) => {
    const printed = (files || []).filter((f) => f.st && f.st.rates && f.bank && D.RATE_BANKS.includes(f.bank.id))
      .sort((a, b) => D.RATE_BANKS.indexOf(a.bank.id) - D.RATE_BANKS.indexOf(b.bank.id) || String(b.st.closing || "").localeCompare(String(a.st.closing || "")));
    const own = (s && s.rates) || {}, out = {};
    for (const c of new Set(ccys || [])) {
      if (c === D.TWD) continue;
      const f = printed.find((x) => num(x.st.rates[c]) && x.st.rates[c] > 0);
      if (f) out[c] = { rate: f.st.rates[c], src: f.bank.id, month: String(f.st.closing || "").slice(0, 7) };
      else if (num(own[c]) && own[c] > 0) out[c] = { rate: own[c], src: "settings" };
      else if (Object.prototype.hasOwnProperty.call(D.DEFAULT_RATES, c)) out[c] = { rate: D.DEFAULT_RATES[c], src: "default" };
    }
    return out;
  };

  /* ------------------------------ bank summary ------------------------------ */
  /**
   * 帳戶餘額 lines (D.balanceRows) → one line per bank: month-end TWD, each foreign currency summed in its own unit and converted
   * at rates[ccy] (D.rates), and the TWD total. A currency without a rate is listed in `missing` and left out of the total.
   */
  // from / to: the earliest and latest 截止日 of the balances added up
  const span = (b, from, to) => {
    if (from && (!b.from || from < b.from)) b.from = from;
    if (to && (!b.to || to > b.to)) b.to = to;
    return b;
  };
  D.bankRows = (lines, rates) => {
    const out = [], by = new Map();
    // a balance is a point in time: of one account's months (two statements a month apart) only the latest counts
    const later = (l) => (lines || []).some((x) => x !== l && x.bankId === l.bankId && x.ccy === l.ccy && String(x.month || "") > String(l.month || "") && D.sameNo(x.no, l.no));
    for (const l of (lines || []).filter((x) => !later(x))) {
      let b = by.get(l.bankId);
      if (!b) { b = { bank: l.bank, bankId: l.bankId, accounts: 0, bad: 0, twd: 0, fx: [], fxTwd: 0, total: 0, missing: [], from: null, to: null }; by.set(l.bankId, b); out.push(b); }
      b.accounts++;
      span(b, l.asOf, l.asOf);
      if (l.status === "bad") b.bad++;
      if (!num(l.closing)) continue;
      if ((l.ccy || D.TWD) === D.TWD) { b.twd = round2(b.twd + l.closing); continue; }
      let x = b.fx.find((y) => y.ccy === l.ccy);
      if (!x) { const r = (rates || {})[l.ccy]; x = { ccy: l.ccy, amount: 0, ...(r || { rate: null, src: null }), twd: null }; b.fx.push(x); } // rate, src and (富邦) month
      x.amount = round2(x.amount + l.closing);
    }
    for (const b of out) {
      for (const x of b.fx) {
        if (x.rate == null) { b.missing.push(x.ccy); continue; }
        x.twd = round2(x.amount * x.rate); b.fxTwd = round2(b.fxTwd + x.twd);
      }
      b.total = round2(b.twd + b.fxTwd);
    }
    return out;
  };
  /** Where a rate came from, as shown next to it. */
  D.rateSrc = (x) => (x.src === "fubon" ? `台北富邦 ${x.month} 月底買匯` : x.src === "nextbank" ? `將來銀行 ${x.month} 月底關帳匯率` : x.src === "settings" ? "設定" : x.src === "default" ? "預設，約略" : "缺匯率");
  /** 'USD 31.5（設定）' for each foreign currency of a bank line (a missing rate says so). */
  D.rateText = (fx) => (fx || []).map((x) => `${x.ccy} ${x.rate == null ? "—" : x.rate}（${D.rateSrc(x)}）`).join("、");
  /** The 總計 line over D.bankRows. */
  D.bankTotal = (rows) => (rows || []).reduce((t, b) => span({
    accounts: t.accounts + b.accounts, bad: t.bad + b.bad, twd: round2(t.twd + b.twd), fxTwd: round2(t.fxTwd + b.fxTwd), total: round2(t.total + b.total),
    missing: t.missing.concat(b.missing.filter((c) => !t.missing.includes(c))), from: t.from, to: t.to,
  }, b.from, b.to), { accounts: 0, bad: 0, twd: 0, fxTwd: 0, total: 0, missing: [], from: null, to: null });
  /** 截止日 of a bank line or the total: one date, or 'from～to' when the balances are of different days; fmt formats each date. */
  D.asOfText = (x, fmt = (d) => d) => (!x || !x.to ? "" : x.from === x.to ? fmt(x.to) : `${fmt(x.from)}～${fmt(x.to)}`);

  /* ------------------------------ balances ------------------------------ */
  /**
   * One line per account over the given files ([{name, bank:{id,name}, st, rec}]): opening, money in, money out, closing.
   * status: 'ok' (checked and right), 'bad' (checked, does not add up), 'balance' (a balance only, nothing to check).
   */
  D.balanceRows = (files, s) => {
    const out = [], score = (x) => (x.count ? 2 : 0) + (x.opening != null ? 1 : 0);
    for (const f of files || []) {
      if (!f.st || !f.st.accounts || !f.bank) continue;
      for (const a of f.st.accounts) {
        const rows = a.rows || [], r = D.reconcileAccount(a);
        const line = {
          bank: f.bank.name, bankId: f.bank.id, account: D.accountName(f.bank.id, f.bank.name, a, s), defaultName: D.accountName(f.bank.id, f.bank.name, a, {}),
          nameKey: D.nameKey(f.bank.id, a, s) || D.accountKey(f.bank.id, a.no, a.ccy), no: a.no, kind: a.kind || "", ccy: a.ccy || D.TWD,
          opening: num(a.opening) ? a.opening : null,
          inAmt: round2(rows.filter((x) => x.amount > 0).reduce((t, x) => t + x.amount, 0)),
          outAmt: round2(rows.filter((x) => x.amount < 0).reduce((t, x) => t - x.amount, 0)), // from 0 upward: never -0
          closing: num(a.closing) ? a.closing : null, count: rows.length,
          status: !r.checked && r.ok ? "balance" : r.ok ? "ok" : "bad", issue: r.issue || "", file: f.name || "",
          asOf: (f.st && f.st.closing) || null, month: String((f.st && f.st.closing) || "").slice(0, 7), // 截止日: the statement's closing date
          rows, // the account's transactions, for 依交易明細 (D.txRows)
        };
        // the same account in another statement of the same month, one of them only a balance list (a balance list and a
        // transaction statement): one line, the one with transactions; two different closing balances are a mismatch worth a look.
        // Two statements that both have transactions, or of two months, stay separate lines.
        const at = out.findIndex((x) => x.bankId === line.bankId && x.ccy === line.ccy && x.file !== line.file && x.month === line.month
          && (!x.count || !line.count) && D.sameNo(x.no, line.no));
        if (at < 0) { out.push(line); continue; }
        const keep = score(line) > score(out[at]) ? line : out[at], other = keep === line ? out[at] : line;
        if (keep.closing != null && other.closing != null && Math.abs(keep.closing - other.closing) >= 0.005 && keep.status !== "bad") {
          keep.status = "bad"; keep.issue = `兩份對帳單的月底餘額不同：${keep.file} ${keep.closing}、${other.file} ${other.closing}`;
        }
        out[at] = keep;
      }
    }
    return out;
  };
  /**
   * 依交易明細: every row of the accounts D.balanceRows lists (so a merged duplicate statement counts once; two months both show),
   * in their order. Income and expense in their own columns; status is the account's, so a mismatching account marks its rows.
   */
  /** OCR text of a row's 摘要 picture: a memo printed right after it (中信: digits and *) is read along; take it off the end. */
  D.ocrDesc = (text, row) => (row && row.note ? String(text || "").replace(/[\d*\s]+$/, "") : String(text || "")).trim();
  // banks whose 摘要 is printed as a picture: an empty 摘要 says so instead of looking like a reading error
  D.IMAGE_DESC = { ctbc: "（摘要是圖片，見原對帳單）" };
  D.txRows = (lines) => (lines || []).flatMap((l) => (l.rows || []).map((r) => ({
    bank: l.bank, bankId: l.bankId, account: l.account, ccy: l.ccy, date: r.date || null, desc: r.desc || D.IMAGE_DESC[l.bankId] || "", note: r.note || "",
    inAmt: num(r.amount) && r.amount > 0 ? r.amount : null, outAmt: num(r.amount) && r.amount < 0 ? round2(-r.amount) : null,
    balance: num(r.balance) ? r.balance : null, status: l.status, file: l.file,
  })));
})(globalThis);
