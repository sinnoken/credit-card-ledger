/* dep_fubon.js — 台北富邦 deposit statement (銀行對帳單): 資產持有明細 (balances, 定存) + 當月交易明細 (活存 rows).
 * Registers with CC.deposit. Needs core.js and deposit.js loaded first.
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const U = CC.util, P = CC.pdf;
  const nows = (s) => U.nfkc(s).replace(/\s+/g, "");
  const round2 = (n) => Math.round(n * 100) / 100;
  const ACCT = "(\\d[\\d*]{5,}\\d)";
  const DATE = "(\\d{4})/(\\d{2})/(\\d{2})";
  const ymd = (y, m, d) => U.iso(+y, +m, +d);
  const AMT_RE = /^-?[\d,]+\.\d+$/;
  // 帳戶種類 分行 帳號 幣別 [存單號碼] 餘額 [起存日 到期日 計息方式 定存利率%]
  const HOLD_RE = new RegExp("^(\\S+)\\s+(\\S+)\\s+" + ACCT + "\\s+([A-Z]{3})\\s+(?:\\d{6,}\\s+)?(-?[\\d,]+(?:\\.\\d+)?)(?:\\s+" + DATE + "\\s+" + DATE + ")?(?:\\s+\\S+\\s+([\\d.]+)%)?");
  const TX_RE = new RegExp("^(?:" + ACCT + "\\s+)?(?:[A-Z]{3}\\s+)?" + DATE + "\\s+\\S");

  function parseFubon(read) {
    const lines = [];
    for (const pg of read.pages) for (const L of P.lines(pg.items)) lines.push(L);
    const flat = lines.map((L) => nows(L.text)).join("\n");
    const per = /對帳單期間[:：]?\d{4}\/\d{2}\/\d{2}[~～-](\d{4})\/(\d{2})\/(\d{2})/.exec(flat);
    const closing = per && ymd(per[1], per[2], per[3]);
    if (!closing) throw new Error("找不到對帳單期間（可能改版）");

    // one account = 帳號 + 幣別 (a foreign account number can carry several currencies)
    const accts = [], byKey = new Map();
    const key = (no, ccy) => no + "|" + ccy;
    const add = (a) => { accts.push(a); byKey.set(key(a.no, a.ccy), a); return a; };
    let mode = "", mid = 340, cur = null, prevBal = null, secCcy = "";
    for (const L of lines) {
      const t = nows(L.text);
      if (/^資產持有明細/.test(t)) { mode = "hold"; continue; }
      if (/^當月交易明細/.test(t)) { mode = "tx"; continue; }
      if (/^訊息公告/.test(t)) { mode = ""; continue; }
      if (mode === "hold") {
        const m = HOLD_RE.exec(L.text.replace(/\s+/g, " ").trim());
        if (!m || byKey.has(key(m[3], m[4]))) continue;
        const a = { no: m[3], kind: m[1], ccy: m[4], opening: null, closing: U.toNum(m[5]), rows: [] };
        if (m[6]) a.term = { start: ymd(m[6], m[7], m[8]), end: ymd(m[9], m[10], m[11]), rate: m[12] ? Number(m[12]) : null };
        add(a);
      } else if (mode === "tx") {
        if (/帳號/.test(t) && /支出/.test(t) && /收入/.test(t)) { // income amounts sit right of the midpoint of the 支出 and 收入 headers
          const e = L.segs.find((s) => /支出/.test(s.t)), i = L.segs.find((s) => /收入/.test(s.t));
          if (e && i) mid = (e.x1 + i.x0) / 2;
          continue;
        }
        if (/^台幣活存/.test(t)) { secCcy = CC.deposit.TWD; continue; }
        if (/^外幣活存/.test(t)) { secCcy = "FX"; continue; }
        if (/^[A-Z]{3}$/.test(t)) { secCcy = t; continue; } // a currency sub-heading
        if (!TX_RE.test(L.text.replace(/\s+/g, " ").trim())) continue;
        const di = L.segs.findIndex((s) => /^\d{4}\/\d{2}\/\d{2}$/.test(s.t));
        if (di < 0) continue;
        const no = di > 0 && new RegExp("^" + ACCT + "$").test(nows(L.segs[0].t)) ? nows(L.segs[0].t) : null;
        const d = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(L.segs[di].t), date = ymd(d[1], d[2], d[3]);
        const rowCcy = (L.segs.find((s) => /^[A-Z]{3}$/.test(s.t)) || {}).t;
        const rest = L.segs.slice(di + 1).filter((s) => s !== L.segs.find((x) => x.t === rowCcy));
        // 摘要 is the first text; any text after it (e.g. the 定存 an interest payment came from) is the 備註
        const amts = rest.filter((s) => AMT_RE.test(s.t)), texts = rest.filter((s) => !AMT_RE.test(s.t)).map((s) => s.t.trim());
        const desc = texts[0] || "", note = texts.slice(1).join(" ");
        if (no) {
          const ccy = rowCcy || (secCcy && secCcy !== "FX" ? secCcy : "");
          const same = accts.filter((a) => a.no === no);
          cur = (ccy && byKey.get(key(no, ccy))) || (!ccy && secCcy === "FX" && same.find((a) => a.ccy !== CC.deposit.TWD)) || (!ccy && same[0]) || null;
          if (!cur) cur = add({ no, kind: "活期存款", ccy: ccy || CC.deposit.TWD, opening: null, closing: null, rows: [] });
          prevBal = null;
        } else if (rowCcy && cur && rowCcy !== cur.ccy) { // same account, next currency block
          cur = byKey.get(key(cur.no, rowCcy)) || add({ no: cur.no, kind: cur.kind, ccy: rowCcy, opening: null, closing: null, rows: [] });
          prevBal = null;
        }
        if (!cur || !amts.length) continue;
        if (/承轉結餘/.test(desc)) { cur.opening = U.toNum(amts[amts.length - 1].t); prevBal = cur.opening; continue; }
        const bal = amts.length > 1 ? U.toNum(amts[amts.length - 1].t) : null;
        const v = U.toNum(amts[0].t);
        const income = ((amts[0].x0 + amts[0].x1) / 2) > mid;
        let amount = income ? v : -v;
        // the running balance is the printed truth: when it moves by exactly this amount, that direction wins over the column guess
        if (prevBal != null && bal != null) {
          const dl = round2(bal - prevBal);
          if (Math.abs(Math.abs(dl) - v) < 0.005) amount = dl;
        }
        cur.rows.push(note ? { date, desc, amount, balance: bal, note } : { date, desc, amount, balance: bal });
        if (bal != null) prevBal = bal; else if (prevBal != null) prevBal = round2(prevBal + amount);
      }
    }
    if (!accts.length) throw new Error("找不到存款帳戶（可能改版）");
    for (const a of accts) if (a.closing == null) a.closing = a.rows.length ? a.rows[a.rows.length - 1].balance : null;
    const st = { bank: "fubon", closing, accounts: accts };
    const rates = readRates(lines.map((L) => nows(L.text)));
    if (rates) st.rates = rates;
    return st;
  }

  /**
   * 外幣幣別參考匯率 (month-end buying rates, TWD per unit): "AUD 澳幣 n; …; JPY 日圓" wraps, the value continuing on the next line.
   * Only the table's own two lines are read, and every value must end at ';' or the line end, so the numbered note right after
   * ("4. …") is never glued onto the last rate.
   */
  function readRates(flat) {
    const i = flat.findIndex((s) => s.includes("外幣幣別參考匯率"));
    if (i < 0) return null;
    const text = flat.slice(i, i + 2).join("|").replace(/^.*?外幣幣別參考匯率[:：]/, "");
    const out = {};
    for (const m of text.matchAll(/([A-Z]{3})[^\d;|A-Z]*\|?(\d+(?:\.\d+)?)(?=;|\||$)/g)) out[m[1]] = +m[2];
    return Object.keys(out).length ? out : null;
  }

  CC.deposit.register({
    id: "fubon", name: "台北富邦",
    // 存款專有：信用卡帳單與其他銀行的存款對帳單都沒有這些字
    keys: ["資產持有明細", "承轉結餘", "存單號碼"],
    parse: parseFubon,
  });
})(globalThis);
