/* banks.js — credit-card statements: shared helpers, finish(), the registry and detect (owner: agent A)
 * Port of parse_* / BANKS / detect in convert_reference.py, re-derived for the pdf.js text layer
 * (CC.pdf.read / CC.pdf.lines). Classic script; attaches CC.banks. Needs core.js loaded first.
 *
 * Each bank's parser is card_<id>.js and registers itself (CC.banks.register); build.py loads them after this file.
 * CC.banks.list   [{id, name, card, keys, ocr, parse(read) -> Statement0}]
 * CC.banks.detect(read) -> bank | null
 * Statement0 = {closing, prev, cur, rows:[{date, post, desc, amount, last4, ocr}], warn?, due?}
 * due (繳款截止日) is informational: absent when not found, never fails a parse. Banks print 無需繳款
 * instead of a date when nothing is owed; callers derive that from cur (CC.exporter.dueOf).
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const U = CC.util, P = CC.pdf;

  /* ------------------------------ helpers ------------------------------ */
  const nows = (s) => U.nfkc(s).replace(/\s+/g, ""); // label matching: pdf.js often spaces out CJK labels
  const pageLines = (pg, opts) => P.lines(pg.items, opts);
  const segsIn = P.segsIn;
  const firstRoc = (segs) => { for (const s of segs) { const d = U.roc(s.t); if (d) return d; } return null; };
  const firstMd = (segs) => { for (const s of segs) if (U.MD_RE.test(s.t)) return s.t; return null; };
  const joinT = (segs) => segs.map((s) => s.t).join(" ");

  /** Python row(): date falls back to post date; desc trimmed. */
  const row = (date, post, desc, amount, last4 = "", ocr = null) =>
    ({ date: date || post || null, post: post || null, desc: String(desc || "").trim(), amount, last4: last4 || "", ocr });

  // 繳款截止日 must fall DUE_MIN..DUE_MAX days after closing (seen: 14-18). Several banks are found by
  // position only, so anything outside the window is dropped rather than shown.
  const DUE_MIN = 7, DUE_MAX = 35;
  const dueOk = (closing, due) => {
    const days = (Date.parse(due) - Date.parse(closing)) / 864e5;
    return days >= DUE_MIN && days <= DUE_MAX;
  };

  const finish = (r) => {
    if (r.prev == null || r.cur == null || !Number.isFinite(r.prev) || !Number.isFinite(r.cur))
      throw new Error("找不到上期／本期總額（可能改版）");
    if (!r.closing) throw new Error("找不到結帳日（可能改版）");
    const st = { closing: r.closing, prev: r.prev, cur: r.cur, rows: r.rows };
    if (r.warn) st.warn = r.warn;
    if (r.due && dueOk(r.closing, r.due)) st.due = r.due;
    return st;
  };

  /* ------------------------------ registry / detect ------------------------------ */
  const B = (CC.banks = {});
  // for the card_<id>.js parsers
  B.kit = { nows, pageLines, segsIn, firstRoc, firstMd, joinT, row, finish };
  // filled by card_<id>.js in load order (build.py ORDER): the order matters only for display, detection takes the unique best score
  B.list = [];
  B.register = (b) => {
    const i = B.list.findIndex((x) => x.id === b.id);
    if (i >= 0) B.list[i] = b; else B.list.push(b);
  };
  B.byId = (id) => B.list.find((b) => b.id === id) || null;
  /** Score = keys found in read.text (+ bank bonus); unique max wins; tie or 0 -> null. */
  B.scores = (read) => {
    // read.text joins every pdf.js item with a space, so a phone number split over items reads
    // '(02)2182 -1901'; also match against the whitespace-free text.
    const t = U.nfkc((read && read.text) || "").toLowerCase(), t2 = t.replace(/\s+/g, "");
    const has = (k) => t.includes(k) || t2.includes(k.replace(/\s+/g, ""));
    return B.list.map((b) => {
      const hits = b.keys.filter(has).length;
      return { bank: b, score: hits + (b.bonus ? b.bonus(read || {}, hits) : 0) };
    });
  };
  B.detect = (read) => {
    const sc = B.scores(read);
    const best = Math.max(...sc.map((x) => x.score));
    if (best <= 0) return null;
    const top = sc.filter((x) => x.score === best);
    return top.length === 1 ? top[0].bank : null;
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
