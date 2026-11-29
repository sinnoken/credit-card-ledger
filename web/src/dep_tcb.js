/* dep_tcb.js — 合作金庫 電子綜合對帳單: 帳戶總覽 (【台幣類】【外幣類】), balances only, no transactions.
 * Registers with CC.deposit. Needs core.js and deposit.js loaded first.
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const U = CC.util, P = CC.pdf;
  const nows = (s) => U.nfkc(s).replace(/\s+/g, "");
  const ACCT_RE = /^\d[\d*＊]{5,}\d$/;
  const LOAN_RE = /貸|放款|透支|授信/;
  const AMT_RE = /^-?[\d,]+(\.\d+)?$/;

  function parseTcb(read) {
    const lines = [];
    for (const pg of read.pages) for (const L of P.lines(pg.items)) lines.push(L);
    const base = /對帳單基準日[:：]?(\d{3}\/\d{2}\/\d{2})/.exec(lines.map((L) => nows(L.text)).join("\n"));
    const closing = base && U.roc(base[1]);
    if (!closing) throw new Error("找不到對帳單基準日（可能改版）");

    const accts = [];
    let sec = ""; // 'twd' | 'fx' once the 【台幣類】/【外幣類】 heading is seen
    for (const L of lines) {
      const t = nows(L.text);
      if (/^【台幣類】/.test(t)) { sec = "twd"; continue; }
      if (/^【外幣類】/.test(t)) { sec = "fx"; continue; }
      if (!sec || L.segs.length < 3) continue;
      if (LOAN_RE.test(L.segs[0].t)) continue; // 放款 are not deposits
      const no = nows(L.segs[1].t);
      if (!ACCT_RE.test(no) || !AMT_RE.test(nows(L.segs[2].t))) continue;
      const a = { no, kind: L.segs[0].t, ccy: CC.deposit.TWD, opening: null, closing: U.toNum(L.segs[2].t), rows: [] };
      const dates = L.segs.slice(3).map((s) => U.roc(nows(s.t))).filter(Boolean);
      if (dates.length >= 2) a.term = { start: dates[0], end: dates[1], rate: null };
      if (sec === "fx") {
        const c = L.segs.map((s) => nows(s.t).toUpperCase()).find((s) => /^[A-Z]{3}$/.test(s));
        if (c) a.ccy = c;
      }
      accts.push(a);
    }
    if (!accts.length) throw new Error("找不到存款帳戶（可能改版）");
    return { bank: "tcb", closing, accounts: accts };
  }

  CC.deposit.register({
    id: "tcb", name: "合作金庫",
    // 存款專有：合庫信用卡帳單沒有「電子綜合對帳單」「對帳單回單」
    keys: ["電子綜合對帳單", "對帳單回單", "對帳單基準日"],
    parse: parseTcb,
  });
})(globalThis);
