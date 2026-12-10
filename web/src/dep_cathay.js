/* dep_cathay.js — 國泰世華 綜合月對帳單: 持有明細 (台幣／外幣 活期, 定期存款 with term) + 交易明細 (rows per 帳號).
 * 交易明細 prints no 月初: it is worked back from the first row (balance − amount), like 台新. 提出 / 存入 / 餘額 are told
 * apart by the header positions. A 外幣 account that holds nothing (幣別 and 餘額 printed as -) is left out.
 * The 台幣存款 total of 持有明細 must equal its TWD accounts: a gap is a warning.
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
  const DATE_RE = /^(\d{4})\/(\d{2})\/(\d{2})$/;
  const date = (s) => { const m = DATE_RE.exec(s); return m ? U.iso(+m[1], +m[2], +m[3]) : null; };

  function parseCathay(read) {
    const lines = [];
    for (const pg of read.pages) for (const L of P.lines(pg.items)) lines.push(L);
    const flat = lines.map((L) => nows(L.text)).join("\n");
    const per = /綜合月對帳單\d{4}\/\d{2}\/\d{2}[~～](\d{4})\/(\d{2})\/(\d{2})/.exec(flat);
    const closing = per && U.iso(+per[1], +per[2], +per[3]);
    if (!closing) throw new Error("找不到帳單期間（可能改版）");

    const accts = [], warn = [];
    let sec = "", ccySec = "", twdTotal = null, cur = null, cols = null;
    for (const L of lines) {
      const t = nows(L.text), c = L.segs.map((s) => nows(s.t));
      if (/^持有明細/.test(t)) { sec = "hold"; continue; }
      if (/^交易明細/.test(t)) { sec = "tx"; continue; }
      if (/^本行重要訊息/.test(t)) { sec = ""; continue; }
      if (sec === "hold") {
        if (c[0] === "台幣存款") { ccySec = D.TWD; const m = /餘額([\d,]+)/.exec(t); if (m) twdTotal = U.toNum(m[1]); continue; }
        if (c[0] === "外幣存款") { ccySec = "FX"; continue; }
        // 帳戶類別 | 帳戶號碼 | 分行 | [幣別] | 帳戶餘額 | [定存開戶日 | 定存到期日 | 利率]
        if (!ACCT_RE.test(c[1] || "")) continue;
        const dates = c.map(date).filter(Boolean);
        let ccy = D.TWD;
        if (ccySec === "FX") {
          const cc = c.slice(3).find((s) => /^[A-Z]{3}$/.test(s));
          if (!cc) continue; // 幣別 -: the account holds no currency this month
          ccy = cc;
        }
        const amt = c.slice(3).find((s) => AMT_RE.test(s));
        if (!amt) continue;
        const a = { no: c[1], kind: c[0], ccy, opening: null, closing: U.toNum(amt), rows: [] };
        if (dates.length >= 2) {
          const rate = /([\d.]+)%/.exec(t);
          a.term = { start: dates[0], end: dates[1], rate: rate ? Number(rate[1]) : null };
        }
        accts.push(a);
      } else if (sec === "tx") {
        const head = /帳號(\d[\d*]+\d)$/.exec(t);
        if (head) {
          cur = accts.find((a) => a.no === head[1] && a.ccy === D.TWD) || null;
          // only TWD rows are read so far (no foreign sample): say so rather than drop them unseen
          if (!cur) warn.push(`交易明細的帳號 ${head[1]} 對不到持有明細的台幣帳戶，這段明細沒有讀`);
          continue;
        }
        if (c.includes("提出") && c.includes("存入") && c.includes("餘額")) { // column edges: between the headers
          const x = (w) => L.segs[c.indexOf(w)];
          cols = { outIn: (x("提出").x1 + x("存入").x0) / 2, inBal: (x("存入").x1 + x("餘額").x0) / 2 };
          continue;
        }
        if (!cur || !cols || !date(c[0])) continue;
        const desc = L.segs.slice(1).filter((s) => !AMT_RE.test(nows(s.t)) && !/^[A-Z]{3}$/.test(nows(s.t))).map((s) => s.t.trim()).join(" ");
        let amount = null, balance = null;
        for (const s of L.segs.slice(1)) {
          const v = nows(s.t);
          if (!AMT_RE.test(v)) continue;
          if (s.x1 <= cols.outIn) amount = -Math.abs(U.toNum(v));
          else if (s.x1 <= cols.inBal) amount = Math.abs(U.toNum(v));
          else balance = U.toNum(v);
        }
        cur.rows.push({ date: date(c[0]), desc, amount, balance });
      }
    }
    if (!accts.length) throw new Error("找不到存款帳戶（可能改版）");
    // no 月初 printed: work it back from the first row
    for (const a of accts) { const f = a.rows[0]; if (f && f.balance != null && f.amount != null) a.opening = round2(f.balance - f.amount); }
    const twd = round2(accts.filter((a) => a.ccy === D.TWD).reduce((s, a) => s + (a.closing || 0), 0));
    if (twdTotal != null && Math.abs(twdTotal - twd) >= 0.5) warn.push(`台幣存款 ${twdTotal} 與各帳戶加總 ${twd} 不同`);
    const st = { bank: "cathay", closing, accounts: accts };
    if (warn.length) st.warn = "需核對：" + warn.join("；");
    return st;
  }

  D.register({
    id: "cathay", name: "國泰世華",
    // 存款專有：「綜合月對帳單」「定存開戶日」是存款對帳單的版面用字，信用卡帳單沒有
    keys: ["國泰世華銀行綜合月對帳單", "定存開戶日", "持有明細"],
    parse: parseCathay,
  });
})(globalThis);
