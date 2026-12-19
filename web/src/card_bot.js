/* card_bot.js — 臺灣銀行 credit-card statement parser. Registers with CC.banks; needs core.js and banks.js
 * (shared helpers in CC.banks.kit, finish, detect) loaded first. */
(function (g) {
  "use strict";
  const CC = g.CC, U = CC.util, P = CC.pdf;
  const { nows, pageLines, segsIn, firstRoc, firstMd, joinT, row, finish } = CC.banks.kit;

  /* ------------------------------ 臺灣銀行 ------------------------------
   * The PDF carries white template placeholders ('@', 'CLOSEDTE', 'OPENBAL', ...) as separate items,
   * often touching real values. pdfplumber dropped them by colour; here: drop every '@' item and any
   * ASCII-word item that starts right where an '@' item ends.
   */
  const botClean = (items) => {
    const at = items.filter((it) => it.s.trim() === "@");
    const drop = new Set(at);
    for (const it of items)
      if (/^[A-Za-z][A-Za-z0-9]*$/.test(it.s.trim()) &&
          at.some((a) => Math.abs(a.x1 - it.x) < 1 && Math.abs(a.y - it.y) < 2)) drop.add(it);
    return items.filter((it) => !drop.has(it));
  };
  function parseBot(read) {
    const r = { rows: [] };
    const pending = [];
    for (const pg of read.pages) {
      const lines = P.lines(botClean(pg.items));
      lines.forEach((L, i) => {
        const m = /結\s*帳\s*日\s*(\d{3}\/\d{2}\/\d{2})/.exec(L.text);
        if (m && !r.closing) r.closing = U.roc(m[1]);
        // 繳款截止日 shares the line, after the phone number; 無須繳款 instead of a date when nothing is owed
        const dm = /繳\s*款\s*截\s*止\s*日.*?(\d{3}\/\d{2}\/\d{2})/.exec(L.text);
        if (dm && !r.due) r.due = U.roc(dm[1]);
        if (nows(L.text).includes("前期應繳總金額")) {
          for (const L2 of lines.slice(i + 1, i + 5)) {
            const nums = L2.segs.filter((s) => U.isNum(s.t)).map((s) => U.toNum(s.t));
            if (nums.length >= 6) { r.prev = nums[0]; r.cur = nums[nums.length - 1]; break; }
          }
        }
        const d1 = firstMd(segsIn(L, 40, 80));
        const d2 = firstMd(segsIn(L, 80, 125));
        const amt = segsIn(L, 320, 398).filter((s) => U.isNum(s.t));
        if ((d1 || d2) && amt.length) {
          const card = segsIn(L, 0, 40).filter((s) => /^\d{4}$/.test(s.t));
          pending.push([d1, d2, joinT(segsIn(L, 125, 320)), U.toNum(amt[0].t), card.length ? card[0].t : ""]);
        }
      });
    }
    for (const [d1, d2, desc, a, c] of pending)
      r.rows.push(row(d1 ? U.mdDate(d1, r.closing) : null, d2 ? U.mdDate(d2, r.closing) : null, desc, a, c));
    return finish(r);
  }

  CC.banks.register({ id: "bot", name: "臺灣銀行", card: "臺銀信用卡", keys: ["ecard.bot.com.tw", "2182-1901"], ocr: false, parse: parseBot });
})(typeof globalThis !== "undefined" ? globalThis : this);
