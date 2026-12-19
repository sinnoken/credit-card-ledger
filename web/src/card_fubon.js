/* card_fubon.js — 台北富邦 credit-card statement parser. Registers with CC.banks; needs core.js and banks.js
 * (shared helpers in CC.banks.kit, finish, detect) loaded first. */
(function (g) {
  "use strict";
  const CC = g.CC, U = CC.util, P = CC.pdf;
  const { nows, pageLines, segsIn, firstRoc, firstMd, joinT, row, finish } = CC.banks.kit;

  /* ------------------------------ 台北富邦 ------------------------------ */
  function parseFubon(read) {
    const r = { rows: [] };
    let last4 = "";
    // the value sits under its label; the next line holds the values of every label (帳單年月, 繳款截止日 ...)
    const under = (L, next, label) => {
      const lab = L.segs.find((s) => nows(s.t).includes(label));
      if (!lab) return null;
      const near = next.segs.slice().sort((a, b) => Math.abs(a.x0 - lab.x0) - Math.abs(b.x0 - lab.x0))[0];
      return near ? U.roc(near.t) : null; // 無需繳款 -> null
    };
    for (const pg of read.pages) {
      const lines = pageLines(pg);
      lines.forEach((L, i) => {
        const tc = nows(L.text);
        // first match only: later pages repeat 帳單結帳日 in notes (sometimes next to other dates)
        if (!r.closing && tc.includes("帳單結帳日") && lines[i + 1]) {
          const lab = L.segs.find((s) => nows(s.t).includes("帳單結帳日"));
          const ds = lines[i + 1].segs.filter((s) => U.roc(s.t));
          if (ds.length) {
            const lx = lab ? lab.x0 : ds[0].x0;
            ds.sort((a, b) => Math.abs(a.x0 - lx) - Math.abs(b.x0 - lx));
            r.closing = U.roc(ds[0].t);
          }
          r.due = under(L, lines[i + 1], "繳款截止日");
        }
        if (r.prev == null && tc.includes("繳(退)金額") && lines[i + 1]) {
          const nums = lines[i + 1].segs.filter((s) => U.isNum(s.t)).map((s) => U.toNum(s.t));
          if (nums.length >= 5) { r.prev = nums[0]; r.cur = nums[4]; }
        }
        const m = /末.碼\s*([0-9０-９]{4})/.exec(L.text);
        if (m) last4 = U.nfkc(m[1]);
        const segs = L.segs;
        if (!segs.length || !U.roc(segs[0].t) || segs[0].x0 > 60) return;
        const amt = segs[segs.length - 1];
        if (!U.isNum(amt.t) || amt.x0 < 480) return;
        const desc = joinT(segsIn(L, 70, 285));
        const post = firstRoc(segsIn(L, 285, 340));
        r.rows.push(row(U.roc(segs[0].t), post, desc, U.toNum(amt.t), last4));
      });
    }
    return finish(r);
  }

  CC.banks.register({ id: "fubon", name: "台北富邦", card: "台北富邦信用卡", keys: ["fubon.com", "8751-1313"], ocr: false, parse: parseFubon });
})(typeof globalThis !== "undefined" ? globalThis : this);
