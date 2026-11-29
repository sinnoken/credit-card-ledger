/* dep_tsb.js — 台新銀行「綜合對帳單」（Richart 存款）解析器，註冊到 CC.deposit。
 * 版面：第 1–2 頁「帳戶概要」（帳號類別、帳戶號碼、帳戶餘額）＋「新臺幣帳戶的往來明細」
 * （帳號｜日期｜摘要｜支票號碼｜支出金額｜存入金額｜帳戶餘額｜備註，備註可折成多行）。
 * 帳單沒印月初餘額：用該帳戶第一筆的「餘額 − 金額」反推（之後每筆與月底餘額仍逐筆核對）。
 * 金額欄靠右對齊，所以用右緣 x1 分支出／存入（實測：支出右緣約 317，存入約 377）。
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const U = CC.util, P = CC.pdf, D = CC.deposit;
  const round2 = (n) => Math.round(n * 100) / 100;
  const nows = (s) => U.nfkc(s).replace(/\s+/g, "");
  const ACCT = /^\d{4,}\*+\d{3,4}$/;
  const OUT_MAX = 347;          // 金額右緣小於此值＝支出欄，否則存入欄
  const BAL = [395, 458];       // 帳戶餘額欄的左緣範圍；備註從 ~450 起
  const NOTE_X = 440;
  const isoDate = (s) => { const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(s); return m ? U.iso(+m[1], +m[2], +m[3]) : null; };

  const parse = (read) => {
    const lines = [];
    for (const pg of read.pages) for (const L of P.lines(pg.items)) lines.push(L);
    const summary = [], det = new Map();
    let closing = null, closingAlt = null, lastRow = null, lastY = -1e9;

    for (const L of lines) {
      const tc = nows(L.text), s = L.segs;
      let m = /資料期間[:：]?\d{4}\/\d{2}\/\d{2}~(\d{4})\/(\d{2})\/(\d{2})/.exec(tc);
      if (m) closing = U.iso(+m[1], +m[2], +m[3]);
      if ((m = /現值參考日[:：]?(\d{4})\/(\d{2})\/(\d{2})/.exec(tc))) closingAlt = U.iso(+m[1], +m[2], +m[3]);
      if (!s.length) continue;

      // 帳戶概要：帳號類別 | 帳戶號碼 | (定存起迄日 | 利率) | 帳戶餘額 | 備註
      if (/^新臺幣/.test(nows(s[0].t)) && s[1] && ACCT.test(s[1].t)) {
        const bal = s.slice(2).find((x) => /^-?\$/.test(x.t) && U.isNum(x.t));
        if (bal) {
          const type = nows(s[0].t), t = /(\d{4}\/\d{2}\/\d{2})~(\d{4}\/\d{2}\/\d{2})/.exec(tc);
          const e = { no: s[1].t, kind: /定存|定期/.test(type) ? "定期存款" : "活期儲蓄", closing: U.toNum(bal.t) };
          if (e.kind === "定期存款" && t) e.term = { start: isoDate(t[1]), end: isoDate(t[2]), rate: null };
          summary.push(e);
        }
        continue;
      }
      // 明細：帳號 | 日期 | 摘要 | 金額 | 餘額（+備註）
      const date = s[1] && isoDate(s[1].t);
      if (ACCT.test(s[0].t) && date) {
        const cells = s.slice(2);
        const desc = cells.filter((x) => x.x0 < 222 && !/^-?\$/.test(x.t)).map((x) => x.t).join(" ");
        const amt = cells.find((x) => x.x0 >= 222 && x.x0 < BAL[0] && /^-?\$[\d,]+(\.\d+)?$/.test(x.t));
        const bm = cells.find((x) => x.x0 >= BAL[0] && x.x0 < BAL[1] && /^-?\$[\d,]+(\.\d+)?/.test(x.t));
        if (!amt || !bm) throw new Error("台新明細找不到金額或餘額（可能改版）：" + L.text);
        const bs = /^(-?\$[\d,]+(?:\.\d+)?)\s*(.*)$/.exec(bm.t); // 餘額後面緊接的備註會併進同一段
        const noteParts = [bs[2], ...cells.filter((x) => x.x0 >= bm.x1 + 1 && x !== bm).map((x) => x.t)].filter(Boolean);
        const v = U.toNum(amt.t);
        const r = { date, desc, amount: amt.x1 < OUT_MAX ? -v : v, balance: U.toNum(bs[1]) };
        if (noteParts.length) r.note = noteParts.join(" ");
        if (!det.has(s[0].t)) det.set(s[0].t, []);
        det.get(s[0].t).push(r);
        lastRow = r; lastY = L.y;
        continue;
      }
      // 備註折行：只有備註欄有字，且緊接在明細列之後
      if (lastRow && L.y - lastY < 30 && s.every((x) => x.x0 >= NOTE_X)) {
        lastRow.note = (lastRow.note ? lastRow.note + " " : "") + s.map((x) => x.t).join(" ");
        lastY = L.y;
      } else if (lastRow && !s.every((x) => x.x0 >= NOTE_X)) lastRow = null;
    }

    const accounts = [];
    const build = (no, s, rows) => {
      const f = rows[0];
      accounts.push({
        no, kind: s ? s.kind : "活期儲蓄", ccy: "TWD",
        opening: f ? round2(f.balance - f.amount) : null,
        closing: s ? s.closing : rows.length ? rows[rows.length - 1].balance : null,
        rows, ...(s && s.term ? { term: s.term } : {}),
      });
    };
    for (const s of summary) build(s.no, s, det.get(s.no) || []);
    for (const no of det.keys()) if (!summary.some((s) => s.no === no)) throw new Error("台新明細的帳號不在帳戶概要（可能是外幣帳戶，尚未支援）：" + no);
    if (!accounts.length) throw new Error("找不到存款帳戶（可能改版）");
    const cl = closing || closingAlt;
    if (!cl) throw new Error("找不到資料期間（可能改版）");
    return { bank: "tsb", closing: cl, accounts };
  };

  D.register({ id: "tsb", name: "台新", keys: ["台新銀行綜合對帳單", "新臺幣帳戶的往來明細", "Richart帳戶總覽"], parse });
})(globalThis);
