/* dep_mega.js — 兆豐銀行「對帳單」（存款）解析器，註冊到 CC.deposit。
 * 版面：帳戶總覽（帳號、幣別、存款種類、存款餘額）＋「存摺存款／消費明細」。每個帳戶先有一列「月底餘額」
 * （＝月初餘額），之後每筆交易一列，無交易印「** 本月無交易明細 **」。金額欄靠右對齊，所以用右緣 x1 分欄。
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const U = CC.util, P = CC.pdf, D = CC.deposit;
  const nows = (s) => U.nfkc(s).replace(/\s+/g, "");
  // 摘要的中文常被拆成單字加空白（"利 息"）：只收掉中文字之間的空白
  const cjk = (s) => String(s || "").replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g, "").trim();
  const CCY = { 新台幣: "TWD", 新臺幣: "TWD", 美金: "USD", 美元: "USD", 日圓: "JPY", 日幣: "JPY", 歐元: "EUR", 港幣: "HKD", 人民幣: "CNY", 澳幣: "AUD", 英鎊: "GBP", 新加坡幣: "SGD", 加拿大幣: "CAD", 瑞士法郎: "CHF", 紐西蘭幣: "NZD", 南非幣: "ZAR" };
  const KIND = { 外幣活存: "外匯活期" };

  // 欄位右緣：支出 / 存入 / 餘額（實測：293 / 340 / 397）
  const COL_OUT = [250, 312], COL_IN = [312, 362], COL_BAL = [362, 415];
  const inCol = (s, c) => s.x1 >= c[0] && s.x1 < c[1];
  const rocCompact = (s) => (/^\d{7}$/.test(s) ? U.iso(+s.slice(0, 3) + 1911, +s.slice(3, 5), +s.slice(5, 7)) : null);

  const parse = (read) => {
    const lines = [];
    for (const pg of read.pages) for (const L of P.lines(pg.items)) lines.push(L);
    const summary = [], det = new Map(); // det: no -> {ccy, opening, balance, rows}
    let closing = null, closingAlt = null;
    // 同一帳號可有台幣與外幣：用「帳號|幣別」分組
    const acct = (no, ccy) => { const k = no + "|" + ccy; if (!det.has(k)) det.set(k, { no, ccy, opening: null, balance: null, rows: [] }); return det.get(k); };

    for (const L of lines) {
      const tc = nows(L.text), s = L.segs;
      let m = /交易期間[:：]?\d{3}\/\d{2}\/\d{2}至(\d{3}\/\d{2}\/\d{2})/.exec(tc);
      if (m) closing = U.roc(m[1]) || closing;
      if ((m = /截至(\d{3}\/\d{2}\/\d{2})為止/.exec(tc))) closingAlt = U.roc(m[1]);
      if (!s.length) continue;

      // 帳戶總覽：帳號 | 幣別 | 存款種類 | 存款餘額 | 往來分行
      if (/^\d{8,}$/.test(s[0].t) && s.length >= 4 && CCY[nows(s[1].t)] && U.isNum(s[3].t)) {
        summary.push({ no: s[0].t, ccy: CCY[nows(s[1].t)], kind: nows(s[2].t), closing: U.toNum(s[3].t) });
        continue;
      }
      // 明細：幣別 | 帳號 | …
      if (!CCY[nows(s[0].t)] || !s[1] || !/^\d{8,}$/.test(s[1].t)) continue;
      const a = acct(s[1].t, CCY[nows(s[0].t)]);
      const rest = s.slice(2), bal = rest.filter((x) => inCol(x, COL_BAL) && U.isNum(x.t))[0];
      if (rest.some((x) => /月底餘額/.test(nows(x.t)))) { if (bal) a.opening = U.toNum(bal.t); continue; }
      if (rest.some((x) => /本月無交易明細/.test(nows(x.t)))) { if (bal) a.balance = U.toNum(bal.t); continue; }
      const date = (rest.find((x) => x.x0 >= 105 && x.x0 < 155 && rocCompact(x.t)) || {}).t;
      if (!date) continue; // a row may print no balance (次日帳 *, e.g. an incoming 轉帳): the next row's balance still checks it
      const out = rest.find((x) => inCol(x, COL_OUT) && U.isNum(x.t)), inn = rest.find((x) => inCol(x, COL_IN) && U.isNum(x.t));
      if (!out === !inn) throw new Error("兆豐明細無法判斷支出或存入（可能改版）：" + L.text);
      const desc = cjk(rest.filter((x) => x.x0 >= 205 && x.x0 < 262).map((x) => x.t).join(" "));
      // 交易時間 (1151001 or 1151001(07:35:53)) may share a segment with the 備註: drop it as a whole word, never out of an account number
      const note = rest.filter((x) => x.x0 >= 415 && x.x0 < 545).map((x) => x.t).join(" ").replace(/(^|\s)\d{7}(\(\d\d:\d\d:\d\d\))?(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
      const r = { date: rocCompact(date), desc, amount: out ? -U.toNum(out.t) : U.toNum(inn.t), balance: bal ? U.toNum(bal.t) : null };
      if (note) r.note = note;
      a.rows.push(r);
    }

    const accounts = [];
    const build = (no, s, d) => {
      const rows = d ? d.rows : [];
      const last = rows.length ? rows[rows.length - 1].balance : null;
      const a = { no, kind: s ? KIND[s.kind] || s.kind : "活期儲蓄", ccy: s ? s.ccy : d.ccy, opening: d && rows.length ? d.opening : null,
        closing: s ? s.closing : last != null ? last : d.balance, rows };
      accounts.push(a);
    };
    for (const s of summary) build(s.no, s, det.get(s.no + "|" + s.ccy));
    for (const d of det.values()) if (!summary.some((s) => s.no === d.no && s.ccy === d.ccy)) build(d.no, null, d);
    if (!accounts.length) throw new Error("找不到存款帳戶（可能改版）");
    const cl = closing || closingAlt;
    if (!cl) throw new Error("找不到交易期間（可能改版）");
    return { bank: "mega", closing: cl, accounts };
  };

  D.register({ id: "mega", name: "兆豐", keys: ["兆豐銀行對帳單", "存摺存款/消費明細", "您於本行的帳戶總覽"], parse });
})(globalThis);
