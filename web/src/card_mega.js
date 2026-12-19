/* card_mega.js — 兆豐 credit-card statement parser. Registers with CC.banks; needs core.js and banks.js
 * (shared helpers in CC.banks.kit, finish, detect) loaded first. */
(function (g) {
  "use strict";
  const CC = g.CC, U = CC.util, P = CC.pdf;
  const { nows, pageLines, segsIn, firstRoc, firstMd, joinT, row, finish } = CC.banks.kit;

  /* ------------------------------ 兆豐 ------------------------------ */
  function parseMega(read) {
    const r = { rows: [] };
    let last4 = "";
    const ROW = /^(\d{3}\/\d{2}\/\d{2})\s*(\d{3}\/\d{2}\/\d{2})?\s*(.*)$/;
    for (const pg of read.pages) {
      const lines = pageLines(pg);
      lines.forEach((L, i) => {
        const tc = nows(L.text);
        if (tc.includes("結帳日期") && lines[i + 1] && !r.closing) {
          const d = firstRoc(lines[i + 1].segs);
          if (d) r.closing = d;
        }
        if (tc.includes("上期待繳總額") && tc.includes("已繳金額") && lines[i + 1]) {
          const nums = lines[i + 1].segs.filter((s) => U.isNum(s.t)).map((s) => U.toNum(s.t));
          if (nums.length >= 5) { r.prev = nums[0]; r.cur = nums[4]; }
          // the same header ends with 繳款截止日; its value is the last cell below
          const ns = lines[i + 1].segs;
          if (tc.includes("繳款截止日") && ns.length) r.due = U.roc(ns[ns.length - 1].t);
        }
        let m = /\d{4}-\w{4}-\w{4}-(\d{4})/.exec(L.text);
        if (m) last4 = m[1];
        const segs = L.segs;
        m = segs.length ? ROW.exec(segs[0].t) : null;
        if (!m || segs[0].x0 > 160) return;
        const amt = segs[segs.length - 1].t;
        if (!U.isNum(amt)) return;
        const d1 = U.roc(m[1]), d2 = m[2] ? U.roc(m[2]) : null;
        const desc = [m[3], ...segs.slice(1).filter((s) => s.x0 < 295).map((s) => s.t)].join(" ").trim();
        r.rows.push(row(d1, d2 || d1, desc, U.toNum(amt), last4));
      });
    }
    return finish(r);
  }

  CC.banks.register({ id: "mega", name: "兆豐", card: "兆豐信用卡", keys: ["megabank.com.tw", "(02)89820000", "8982-0000"], ocr: false, parse: parseMega });
})(typeof globalThis !== "undefined" ? globalThis : this);
