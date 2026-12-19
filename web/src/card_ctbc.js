/* card_ctbc.js — 中國信託 credit-card statement parser. Registers with CC.banks; needs core.js and banks.js
 * (shared helpers in CC.banks.kit, finish, detect) loaded first. */
(function (g) {
  "use strict";
  const CC = g.CC, U = CC.util, P = CC.pdf;
  const { nows, pageLines, segsIn, firstRoc, firstMd, joinT, row, finish } = CC.banks.kit;

  /* ------------------------------ 中國信託 (OCR) ------------------------------ */
  function parseCtbc(read) {
    const r = { rows: [] };
    // 繳款截止日：第 1 頁 x 180–300 的完整日期（標籤是讀不到的中文字型）
    for (const L of pageLines(read.pages[0])) {
      const d = firstRoc(segsIn(L, 180, 300));
      if (d) { r.due = d; break; }
    }
    for (const pg of read.pages) {
      for (const L of pageLines(pg)) {
        const segs = L.segs;
        const nums = segs.filter((s) => U.isNum(s.t));
        if (segs.length && U.roc(segs[0].t) && nums.length >= 5 && r.prev == null) {
          const v = nums.map((s) => U.toNum(s.t));
          r.closing = U.roc(segs[0].t); r.prev = v[0]; r.cur = v[v.length - 1];
          continue;
        }
        const d1 = firstRoc(segsIn(L, 0, 45));
        const d2 = firstRoc(segsIn(L, 45, 110));
        const amt = segsIn(L, 230, 310).filter((s) => U.isNum(s.t));
        if ((d1 || d2) && amt.length) {
          const card = segsIn(L, 310, 360).filter((s) => /^\d{4}$/.test(s.t));
          r.rows.push(row(d1, d2, "", U.toNum(amt[amt.length - 1].t), card.length ? card[0].t : "",
            { page: pg.num, y: L.y, x0: 100, x1: 230 }));
        }
      }
    }
    return finish(r);
  }

  CC.banks.register({ id: "ctbc", name: "中國信託", card: "中國信託信用卡", keys: ["ctbc.tw", "2745-8080"], ocr: true, parse: parseCtbc });
})(typeof globalThis !== "undefined" ? globalThis : this);
