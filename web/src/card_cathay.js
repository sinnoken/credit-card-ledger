/* card_cathay.js — 國泰世華 credit-card statement parser. Registers with CC.banks; needs core.js and banks.js
 * (shared helpers in CC.banks.kit, finish, detect) loaded first. */
(function (g) {
  "use strict";
  const CC = g.CC, U = CC.util, P = CC.pdf;
  const { nows, pageLines, segsIn, firstRoc, firstMd, joinT, row, finish } = CC.banks.kit;

  /* ------------------------------ 國泰世華 ------------------------------
   * Page 1's labels are in an encoded font (unreadable): its first date is the 結帳日 (checked against the title
   * month, else none: a moved layout must not pass another date off as the 結帳日), the next one the 繳款截止日. 上期 and 本期應繳 come from the 新臺幣 totals line of 消費明細 (first and last number).
   * Rows: 消費日 | 入帳日 | 交易說明 | 新臺幣金額 (right edge ≈331) | 卡號後四碼 | … foreign columns.
   */
  function parseCathay(read) {
    const r = { rows: [] };
    const title = /信用卡帳單\s*(\d{3})年(\d{1,2})月/.exec(U.nfkc(read.text || ""));
    const month = title ? `${+title[1] + 1911}-${String(+title[2]).padStart(2, "0")}` : null;
    const dates = read.pages.length ? pageLines(read.pages[0]).flatMap((L) => L.segs).map((s) => U.roc(s.t)).filter(Boolean) : [];
    if (dates.length && dates[0].slice(0, 7) === month) { r.closing = dates[0]; r.due = dates[1]; }
    const pending = [];
    for (const pg of read.pages.slice(1)) {
      for (const L of pageLines(pg)) {
        const segs = L.segs;
        if (!segs.length) continue;
        if (r.prev == null && /^新臺幣TWD$/.test(nows(segs[0].t))) {
          const nums = segs.slice(1).filter((s) => U.isNum(s.t)).map((s) => U.toNum(s.t));
          if (nums.length >= 2) { r.prev = nums[0]; r.cur = nums[nums.length - 1]; }
          continue;
        }
        if (!U.MD_RE.test(segs[0].t) || segs[0].x0 > 60) continue;
        const amt = segsIn(L, 280, 336).filter((s) => U.isNum(s.t))[0];
        if (!amt) continue;
        const post = firstMd(segsIn(L, 75, 115));
        const card = segsIn(L, 336, 365).find((s) => /^\d{4}$/.test(s.t));
        pending.push([segs[0].t, post, joinT(segsIn(L, 115, 300)), U.toNum(amt.t), card ? card.t : ""]);
      }
    }
    for (const [d1, d2, desc, a, c] of pending)
      r.rows.push(row(U.mdDate(d1, r.closing), d2 ? U.mdDate(d2, r.closing) : null, desc, a, c));
    return finish(r);
  }

  CC.banks.register({ id: "cathay", name: "國泰世華", card: "國泰世華信用卡", keys: ["國泰世華信用卡費", "小樹點(信用卡)"], ocr: false, parse: parseCathay });
})(typeof globalThis !== "undefined" ? globalThis : this);
