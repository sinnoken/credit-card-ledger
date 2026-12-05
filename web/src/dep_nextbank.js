/* dep_nextbank.js — 將來銀行 綜合對帳單: 臺外幣帳戶總覽 (every currency of every account), 新臺幣／外幣帳戶明細
 * (上期餘額 + rows; income and expense in their own columns, expense printed negative), 活存口袋 and 定存口袋 (balances, named as printed: a.name).
 * Accounts come from the 明細 headers (帳號 ｜ 幣別 ｜ 餘額 on one line). In the 總覽 an account's number sits on the middle
 * row of its currencies, so which row belongs to which account cannot be read there: it only checks the 明細 (every
 * currency and amount once) and, with the pockets, the 臺外幣存款 total on the cover.
 * Registers with CC.deposit. Needs core.js and deposit.js loaded first.
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const U = CC.util, P = CC.pdf, D = CC.deposit;
  const nows = (s) => U.nfkc(s).replace(/\s+/g, "");
  const round2 = (n) => Math.round(n * 100) / 100;
  const ACCT_RE = /^\d[\d*]{5,}\d$/;
  const AMT_RE = /^-?[\d,]+(\.\d+)?$/;
  const MD_RE = /^\d{2}\/\d{2}$/;
  const money = (s) => U.toNum(String(s).replace(/^NT\$/i, ""));
  const after = (t, label) => { const m = new RegExp(label + "[:：](?:NT\\$)?(-?[\\d,]+(?:\\.\\d+)?)").exec(t); return m ? money(m[1]) : null; };

  function parseNextbank(read) {
    const lines = [];
    for (const pg of read.pages) for (const L of P.lines(pg.items)) lines.push(L);
    const flat = lines.map((L) => nows(L.text)).join("\n");
    const per = /帳單期間(\d{4})\/(\d{2})\/(\d{2})[~～](\d{4})\/(\d{2})\/(\d{2})/.exec(flat);
    const closing = per && U.iso(+per[4], +per[5], +per[6]);
    if (!closing) throw new Error("找不到帳單期間（可能改版）");

    const accts = [], byKey = new Map(), overview = [], warn = [], rates = {};
    const key = (no, ccy) => no + "|" + ccy;
    const get = (no, ccy) => {
      let a = byKey.get(key(no, ccy));
      if (!a) {
        a = { no, kind: ccy === D.TWD ? "活期存款" : "外幣活期存款", ccy, opening: null, closing: null, rows: [] };
        accts.push(a); byKey.set(a.no + "|" + ccy, a);
      }
      return a;
    };
    let sec = "", cur = null, cols = null, pocket = "", depo = null, twdSum = 0, pending = "";
    // a wrapped 備註 still waiting for its row when the account or section ends belongs to the last row read
    const flush = () => {
      const last = cur && cur.rows[cur.rows.length - 1];
      if (pending && last) last.note = (last.note || "") + pending;
      pending = "";
    };
    const open = (s) => (String(s || "").match(/\(/g) || []).length > (String(s || "").match(/\)/g) || []).length;
    for (const L of lines) {
      const t = nows(L.text), c = L.segs.map((s) => nows(s.t));
      if (/^臺外幣帳戶總覽/.test(t)) { flush(); sec = "overview"; continue; }
      if (/^(新臺幣|外幣)帳戶明細/.test(t)) { flush(); sec = "tx"; cur = null; continue; }
      if (/^活存口袋明細/.test(t)) { flush(); sec = "pocket"; cur = null; pocket = ""; continue; }
      if (/^定存口袋明細/.test(t)) { flush(); sec = "deposit"; cur = null; pocket = ""; continue; }
      if (/^(N點|注意事項)/.test(t)) { flush(); sec = ""; continue; }

      if (sec === "overview") {
        // [帳戶號碼] 幣別 原幣別金額 參考折新臺幣匯率 新臺幣參考金額
        const i = c.findIndex((s) => /^[A-Z]{3}$/.test(s));
        if (i < 0 || i > 1 || (i === 1 && !ACCT_RE.test(c[0])) || c.length - i !== 4 || !c.slice(i + 1).every((s) => AMT_RE.test(s))) continue;
        overview.push({ ccy: c[i], amount: money(c[i + 1]) });
        if (c[i] !== D.TWD) rates[c[i]] = money(c[i + 2]); // 參考折新臺幣匯率: the month-end closing rate, for 銀行彙整
        twdSum += money(c[i + 3]);
      } else if (sec === "tx") {
        const head = /^帳號[:：](\d[\d*]+\d)/.exec(c[0] || "");
        if (head) {
          flush();
          const ccy = c.find((s) => /^[A-Z]{3}$/.test(s));
          cur = ccy ? get(head[1], ccy) : null;
          const bal = cur && after(t, "餘額");
          if (cur && bal != null) cur.closing = bal;
          continue;
        }
        if (c.includes("收入") && c.includes("支出") && c.includes("餘額")) { // column edges: between the headers
          const x = (w) => L.segs[c.indexOf(w)];
          cols = { inOut: (x("收入").x1 + x("支出").x0) / 2, outBal: (x("支出").x1 + x("餘額").x0) / 2, note: x("餘額").x1 + 5 };
          continue;
        }
        if (!cur || !cols) continue;
        if (c[0] === "上期餘額") { const v = L.segs.find((s) => AMT_RE.test(nows(s.t))); if (v) cur.opening = money(nows(v.t)); continue; }
        if (!MD_RE.test(c[0])) {
          // a 備註 too long for its cell wraps around the row: the part above opens a bracket (轉出至(…), the part below closes it
          if (L.segs[0].x0 < cols.note) continue;
          const text = L.segs.map((s) => s.t.trim()).join(" "), last = cur.rows[cur.rows.length - 1];
          if (last && open(last.note)) last.note += text; else pending += text;
          continue;
        }
        const date = U.mdDate(c[0], closing);
        const words = L.segs.slice(1).filter((s) => !AMT_RE.test(nows(s.t)));
        const desc = words.filter((s) => s.x1 < cols.inOut).map((s) => s.t.trim()).join(" ");
        const note = pending + words.filter((s) => s.x1 >= cols.inOut).map((s) => s.t.trim()).join(" ");
        pending = "";
        let amount = null, balance = null;
        for (const s of L.segs.slice(1)) {
          const v = nows(s.t);
          if (!AMT_RE.test(v)) continue;
          if (s.x1 <= cols.inOut) amount = Math.abs(money(v));
          else if (s.x1 <= cols.outBal) amount = -Math.abs(money(v));
          else if (balance == null) balance = money(v);
        }
        cur.rows.push(note ? { date, desc, amount, balance, note } : { date, desc, amount, balance });
      } else if (sec === "pocket") {
        // pocket name on its own line, then 序號 ｜ 開立日期 ｜ 餘額; a pocket's own transactions are not read (balance only)
        const no = /^序號[:：](\d+)/.exec(c[0] || "");
        if (no) {
          const bal = after(t, "餘額");
          if (bal != null) { accts.push({ no: no[1], kind: "活存口袋", ...(pocket ? { name: pocket } : {}), ccy: D.TWD, opening: null, closing: bal, rows: [] }); pocket = ""; twdSum += bal; }
          continue;
        }
        if (L.segs.length === 1 && /口袋$/.test(t)) pocket = t;
      } else if (sec === "deposit") {
        const no = /^定存單號[:：](\d[\d*]+\d)/.exec(c[0] || "");
        if (no) {
          const ccy = (/幣別[:：]([A-Z]{3})/.exec(t) || [])[1] || D.TWD;
          depo = { no: no[1], kind: "定存口袋", ...(pocket ? { name: pocket } : {}), ccy, opening: null, closing: null, rows: [] }; pocket = "";
          accts.push(depo);
          continue;
        }
        const term = /^(\d{4})\/(\d{2})\/(\d{2})[~～](\d{4})\/(\d{2})\/(\d{2})/.exec(c[0] || "");
        if (term && depo) {
          const rate = /^([\d.]+)%/.exec(c[1] || ""), amt = c.slice(1).find((s) => AMT_RE.test(s));
          depo.term = { start: U.iso(+term[1], +term[2], +term[3]), end: U.iso(+term[4], +term[5], +term[6]), rate: rate ? Number(rate[1]) : null };
          if (amt) { depo.closing = money(amt); if (depo.ccy === D.TWD) twdSum += depo.closing; }
          depo = null;
          continue;
        }
        if (L.segs.length === 1 && /口袋$/.test(t)) pocket = t;
      }
    }
    flush(); // the transactions may be the last thing in the file
    if (!accts.length) throw new Error("找不到存款帳戶（可能改版）");
    // every 總覽 row is one 明細 account of the same currency and amount
    const left = overview.slice();
    for (const a of accts.filter((x) => byKey.get(key(x.no, x.ccy)) === x)) {
      const k = left.findIndex((o) => o.ccy === a.ccy && a.closing != null && Math.abs(o.amount - a.closing) < 0.005);
      if (k >= 0) left.splice(k, 1); else warn.push(`帳戶明細 ${a.ccy} ${a.closing} 在臺外幣帳戶總覽找不到`);
    }
    for (const o of left) warn.push(`臺外幣帳戶總覽 ${o.ccy} ${o.amount} 沒有對應的帳戶明細`);
    // 臺外幣存款 on the cover = every account at its 新臺幣參考金額: a gap means an account was missed or misread
    const total = /臺外幣存款NT\$([\d,]+)/.exec(flat);
    if (total && Math.abs(money(total[1]) - round2(twdSum)) >= 1) warn.push(`臺外幣存款 ${money(total[1])} 與各帳戶加總 ${round2(twdSum)} 不同`);
    const st = { bank: "nextbank", closing, accounts: accts };
    if (Object.keys(rates).length) st.rates = rates;
    if (warn.length) st.warn = "需核對：" + warn.join("；");
    return st;
  }

  D.register({
    id: "nextbank", name: "將來銀行",
    // 存款專有：「臺外幣帳戶總覽」「活存口袋明細」「定存口袋明細」是將來銀行綜合對帳單的版面用字
    keys: ["將來銀行", "臺外幣帳戶總覽", "活存口袋明細", "定存口袋明細"],
    parse: parseNextbank,
  });
})(globalThis);
