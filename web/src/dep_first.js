/* dep_first.js — 第一銀行 綜合業務對帳單／餘額核對單: 活期性存款餘額 only, no transactions.
 * pdf.js spaces every glyph ("2 3 8 - * * - * * 9 3 6 4", "N T D"), so every cell is compared without whitespace.
 * Registers with CC.deposit. Needs core.js and deposit.js loaded first.
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const U = CC.util, P = CC.pdf;
  const nows = (s) => U.nfkc(s).replace(/\s+/g, "");
  const ACCT_RE = /^\d{2,}(-[\d*]+)+$/;
  const AMT_RE = /^-?[\d,]+(\.\d+)?$/;
  const CCY = { NTD: "TWD" }; // 第一銀行 prints NTD for the New Taiwan dollar

  function parseFirst(read) {
    const lines = [];
    for (const pg of read.pages) for (const L of P.lines(pg.items)) lines.push(L);
    const flat = lines.map((L) => L.segs.map((s) => nows(s.t)).join("")).join("\n");
    const base = /資料基準日期(\d{3}\/\d{2}\/\d{2})/.exec(flat);
    const closing = base && U.roc(base[1]);
    if (!closing) throw new Error("找不到資料基準日期（可能改版）");

    const accts = [];
    for (const L of lines) {
      const c = L.segs.map((s) => nows(s.t));
      const i = c.findIndex((s) => ACCT_RE.test(s));
      if (i < 1 || c.length < i + 3 || !/^[A-Z]{3}$/.test(c[i + 1].toUpperCase()) || !AMT_RE.test(c[i + 2])) continue;
      const ccy = c[i + 1].toUpperCase();
      accts.push({ no: c[i], kind: c[i - 1], ccy: CCY[ccy] || ccy, opening: null, closing: U.toNum(c[i + 2]), rows: [] });
    }
    if (!accts.length) throw new Error("找不到存款帳戶（可能改版）");
    return { bank: "first", closing, accounts: accts };
  }

  CC.deposit.register({
    id: "first", name: "第一銀行",
    // 存款專有：第一銀行信用卡帳單沒有「綜合業務對帳單／餘額核對單」；text 已轉半形，所以斜線用 /
    keys: ["綜合業務對帳單/餘額核對單", "活期性存款餘額", "資料基準日期"],
    parse: parseFirst,
  });
})(globalThis);
