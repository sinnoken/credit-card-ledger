/* card_first.js — 第一銀行 credit-card statement parser. Registers with CC.banks; needs core.js and banks.js
 * (shared helpers in CC.banks.kit, finish, detect) loaded first. */
(function (g) {
  "use strict";
  const CC = g.CC, U = CC.util, P = CC.pdf;
  const { nows, pageLines, segsIn, firstRoc, firstMd, joinT, row, finish } = CC.banks.kit;

  /* ------------------------------ 第一銀行 ------------------------------ */
  function parseFirst(read) {
    const r = { rows: [] };
    const pending = [];
    for (const pg of read.pages) {
      for (const L of pageLines(pg)) {
        const segs = L.segs;
        if (segs.length >= 7 && segs[0].t === "新臺幣" && r.prev == null) {
          const nums = segs.filter((s) => U.isNum(s.t)).map((s) => U.toNum(s.t));
          if (nums.length >= 5) { r.prev = nums[0]; r.cur = nums[4]; }
          r.closing = U.roc(segs[segs.length - 1].t);
          continue;
        }
        const d1 = firstMd(segsIn(L, 30, 65));
        const d2 = firstMd(segsIn(L, 65, 100));
        const amt = segsIn(L, 330, 378).filter((s) => U.isNum(s.t));
        if ((d1 || d2) && amt.length) {
          const card = segsIn(L, 378, 405).filter((s) => /^\d{4}$/.test(s.t));
          pending.push([d1, d2, joinT(segsIn(L, 100, 330)), U.toNum(amt[0].t), card.length ? card[0].t : ""]);
        }
      }
    }
    for (const [d1, d2, desc, a, c] of pending)
      r.rows.push(row(d1 ? U.mdDate(d1, r.closing) : null, d2 ? U.mdDate(d2, r.closing) : null, desc, a, c));
    // 繳款截止日：第 1 頁右欄沒有標籤文字，結帳日下方 40pt 內的下一個日期
    if (r.closing) {
      const col = pageLines(read.pages[0]).map((L) => ({ y: L.y, d: firstRoc(segsIn(L, 500, 600)) })).filter((x) => x.d);
      const at = col.findIndex((x) => x.d === r.closing);
      if (at >= 0 && col[at + 1] && col[at + 1].y - col[at].y <= 40) r.due = col[at + 1].d;
    }
    return finish(r);
  }

  CC.banks.register({ id: "first", name: "第一銀行", card: "第一銀行信用卡", keys: ["firstbank.com.tw", "2173-2999"], ocr: false, parse: parseFirst });
})(typeof globalThis !== "undefined" ? globalThis : this);
