/* dep_ktb.js — 京城銀行 綜合對帳單: 台幣／外幣存(放)款 往來帳戶摘要 (balances only, no transactions).
 * The statement carries the 永豐銀行 merger notice: after the merge the layout may change.
 * Registers with CC.deposit. Needs core.js and deposit.js loaded first.
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const U = CC.util, P = CC.pdf;
  const nows = (s) => U.nfkc(s).replace(/\s+/g, "");
  const ACCT_RE = /^[\dXx*]{6,}$/;
  const LOAN_RE = /貸|放款|透支|授信/;
  const AMT_RE = /^-?[\d,]+(\.\d+)?\*?$/; // a trailing * marks a 定存 pledged as collateral

  function parseKtb(read) {
    const lines = [];
    for (const pg of read.pages) for (const L of P.lines(pg.items)) lines.push(L);
    const m = /您於(\d{2,3})年(\d{1,2})月(\d{1,2})日止/.exec(lines.map((L) => nows(L.text)).join("\n"));
    const closing = m && U.iso(+m[1] + 1911, +m[2], +m[3]);
    if (!closing) throw new Error("找不到對帳日期（可能改版）");

    const accts = [];
    let sec = "";
    for (const L of lines) {
      const t = nows(L.text);
      if (/^台幣存\(放\)款/.test(t)) { sec = "twd"; continue; }
      if (/^外幣存\(放\)款/.test(t)) { sec = "fx"; continue; }
      if (/^【各項業務/.test(t)) { sec = ""; continue; }
      if (!sec || L.segs.length < 4) continue;
      const c = L.segs.map((s) => nows(s.t));
      const i = c.findIndex((s, k) => k > 0 && ACCT_RE.test(s) && /^[A-Z]{3}$/.test((c[k + 1] || "").toUpperCase()));
      const bal = c[c.length - 1];
      if (i < 0 || !AMT_RE.test(bal)) continue;
      if (LOAN_RE.test(c[i - 1])) continue; // 放款 are not deposits
      const a = { no: c[i], kind: c[i - 1], ccy: c[i + 1].toUpperCase(), opening: null, closing: U.toNum(bal.replace(/\*$/, "")), rows: [] };
      const dates = (c.slice(i + 2, -1).join(" ").match(/\d{3}\/\d{2}\/\d{2}/g) || []).map((d) => U.roc(d));
      if (dates.length >= 2 && dates[0] && dates[1]) a.term = { start: dates[0], end: dates[1], rate: null };
      accts.push(a);
    }
    if (!accts.length) throw new Error("找不到存款帳戶（可能改版）");
    return { bank: "ktb", closing, accounts: accts };
  }

  CC.deposit.register({
    id: "ktb", name: "京城銀行",
    // 存款專有：「往來帳戶摘要」「存單起迄日」是對帳單版面用字，信用卡帳單沒有
    keys: ["往來帳戶摘要", "存單起迄日", "存(放)款"],
    parse: parseKtb,
  });
})(globalThis);
