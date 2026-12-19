/* card_tcb.js — 合作金庫 credit-card statement parser. Registers with CC.banks; needs core.js and banks.js
 * (shared helpers in CC.banks.kit, finish, detect) loaded first. */
(function (g) {
  "use strict";
  const CC = g.CC, U = CC.util, P = CC.pdf;
  const { nows, pageLines, segsIn, firstRoc, firstMd, joinT, row, finish } = CC.banks.kit;

  /* ------------------------------ 合作金庫 (OCR) ------------------------------
   * Text layer: CJK decodes as '?', only digits / punctuation are reliable. Python kept only chars
   * [0-9?/,.\-%] from pdfium (where CJK was real text, so effectively digits); here we keep items made
   * only of [0-9/,.\-%]. The font is byte-swapped and its '0' is invisible to pdf.js's text layer;
   * core.read restores every zero from the glyphs actually drawn (CC.pdf.zeroGlyphs), so dates and
   * amounts are taken straight from the text — no geometry-based guessing, nothing is ever rescaled.
   * Sanity check that can only flag: amounts are right-aligned, so after reconstruction every amount in
   * the column must end at the same x. If they disagree by more than TCB_TOL (a zero still missing, or
   * the layout changed) the statement carries `warn`; if the zero glyphs could not be read (core used
   * the narrow-blank fallback) it carries TCB_WARN0.
   */
  const TCB_TOL = 1;
  const TCB_WARN = "合庫金額位置不一致，請人工核對";
  const TCB_WARN0 = "合庫的 0 無法辨識，請人工核對"; // zero glyphs unreadable: core fell back to the blank rule
  const tcbKeep = (it) => /^[0-9\/,.\-%]+$/.test(it.s);
  function parseTcb(read) {
    const r = { rows: [] };
    const opts = { ytol: 4.5, gap: 4, filter: tcbKeep };
    // 結帳日：第 1 頁第一個日期
    for (const L of pageLines(read.pages[0], opts)) {
      const d = firstRoc(L.segs);
      if (d) {
        r.closing = d;
        // 繳款截止日：同一行右邊印成 '115?10?15?'（年月日是 '?'），tcbKeep 會濾掉，所以看原始 items
        const x1 = L.segs.find((s) => U.roc(s.t) === d).x1;
        const it = read.pages[0].items.find((it) => Math.abs(it.y - L.y) <= opts.ytol && it.x >= x1 && U.roc(it.s.replace(/\?$/, "")));
        if (it) r.due = U.roc(it.s.replace(/\?$/, ""));
        break;
      }
    }
    let detail = false, lone = null, glyphs = true;
    const edges = [];
    for (const pg of read.pages.slice(1)) {
      if (read.swapped && !pg.glyphZeros) glyphs = false;
      // Python stops at the first '-----' line (the END rule); find it on the unfiltered items.
      const end = pg.items.find((it) => /^-{5}/.test(it.s));
      const endY = end ? end.y - 2 : Infinity;
      const lines = pageLines(pg, opts).filter((L) => L.y < endY);
      const cand = [], totals = [], pgEdges = [];
      for (const L of lines) {
        let d1 = null, d2 = null;
        for (const s of segsIn(L, 25, 85)) if ((d1 = U.roc(s.t))) break;
        for (const s of segsIn(L, 85, 140)) if ((d2 = U.roc(s.t))) break;
        const amt = segsIn(L, 290, 350).filter((s) => U.isNum(s.t));
        if (d1 && amt.length) {
          const card = segsIn(L, 350, 400).filter((s) => /^\d{4}$/.test(s.t));
          cand.push(row(d1, d2, "", U.toNum(amt[0].t), card.length ? "J" + card[0].t : "",
            { page: pg.num, y: L.y, x0: 140, x1: 300 }));
          pgEdges.push(amt[0].x1);
        } else if (amt.length && !d1 && !d2 && L.segs.filter((s) => s.x0 >= 290).length === 1) {
          // a total line: nothing but the amount right of the 說明 column. Stray digits that the filter keeps
          // from the 說明 text (left of x=290) must not turn it into a non-total line.
          totals.push(U.toNum(amt[0].t)); pgEdges.push(amt[0].x1);
        }
      }
      if (cand.length && totals.length) {
        r.prev = totals[0]; r.cur = totals[totals.length - 1];
        detail = true;
      }
      r.rows.push(...cand);
      if (cand.length) edges.push(...pgEdges);
      // a month without transactions: the detail table (END rule) is there but holds only totals
      if (!cand.length && end && totals.length && !lone) { lone = totals; if (!detail) edges.push(...pgEdges); }
    }
    if (!detail && !r.rows.length && lone) { r.prev = lone[0]; r.cur = lone[lone.length - 1]; }
    if (!glyphs) r.warn = TCB_WARN0;
    else if (edges.length && Math.max(...edges) - Math.min(...edges) > TCB_TOL) r.warn = TCB_WARN;
    return finish(r);
  }

  CC.banks.register({ id: "tcb", name: "合作金庫", card: "合庫信用卡", keys: ["tcb-bank.com.tw", "2227-3131"], ocr: true, parse: parseTcb,
      // byte-swapped font is characteristic of 合庫 statements; counts as one extra key
      // (only on top of a real key match, else any unknown bank with such a font would be 合庫)
      bonus: (read, keyHits) => (read.swapped && keyHits > 0 ? 1 : 0) });
})(typeof globalThis !== "undefined" ? globalThis : this);
