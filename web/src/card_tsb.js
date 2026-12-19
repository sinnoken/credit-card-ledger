/* card_tsb.js — 台新 credit-card statement parser. Registers with CC.banks; needs core.js and banks.js
 * (shared helpers in CC.banks.kit, finish, detect) loaded first. */
(function (g) {
  "use strict";
  const CC = g.CC, U = CC.util, P = CC.pdf;
  const { nows, pageLines, segsIn, firstRoc, firstMd, joinT, row, finish } = CC.banks.kit;

  /* ------------------------------ 台新 ------------------------------ */
  function parseTaishin(read) {
    const r = { rows: [] };
    let last4 = "";
    for (const pg of read.pages) {
      const rowlines = [], orphans = [];
      for (const L of pageLines(pg)) {
        const tc = nows(L.text), segs = L.segs;
        const lastT = segs.length ? segs[segs.length - 1].t : "";
        if (tc.startsWith("帳單結帳日")) r.closing = U.roc(lastT) || r.closing;
        if (tc.startsWith("繳款截止日")) r.due = U.roc(lastT) || r.due;
        if (tc.startsWith("上期應繳總額") && U.isNum(lastT)) r.prev = U.toNum(lastT);
        if (tc.startsWith("=本期累計應繳金額") && U.isNum(lastT)) r.cur = U.toNum(lastT);
        const m = /卡號末四碼[:：]\s*(\d{4})/.exec(U.nfkc(L.text));
        if (m) { last4 = m[1]; continue; }
        const d1 = firstRoc(segsIn(L, 60, 110));
        const d2 = firstRoc(segsIn(L, 110, 155));
        const amt = segsIn(L, 320, 368).filter((s) => U.isNum(s.t));
        if (d1 && amt.length)
          rowlines.push({ y: L.y, d1, d2, desc: joinT(segsIn(L, 155, 320)), a: U.toNum(amt[0].t), l4: last4 });
        else if (segs.length === 1 && segs[0].x0 >= 150 && segs[0].x0 < 170)
          orphans.push({ y: L.y, t: segs[0].t });
      }
      for (const o of orphans) { // 跨行的說明：併入最近的一筆
        let near = null;
        for (const rl of rowlines) if (!near || Math.abs(rl.y - o.y) < Math.abs(near.y - o.y)) near = rl;
        if (near && Math.abs(near.y - o.y) <= 7) near.desc = o.y < near.y ? o.t + near.desc : near.desc + o.t;
      }
      for (const rl of rowlines) r.rows.push(row(rl.d1, rl.d2, rl.desc, rl.a, rl.l4));
    }
    return finish(r);
  }

  CC.banks.register({ id: "tsb", name: "台新", card: "台新信用卡", keys: ["taishinbank.com.tw", "2655-3355"], ocr: false, parse: parseTaishin });
})(typeof globalThis !== "undefined" ? globalThis : this);
