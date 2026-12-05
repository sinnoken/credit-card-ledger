/* dep_ctbc.js — 中國信託 存款（綜合）對帳單 → CC.deposit Statement.
 * 版面：標題、表頭、摘要欄的中文全是點陣圖（文字層沒有），文字層只剩數字、日期、帳號、符號。
 * 所以只靠座標與算術：帳號列（帳號＋上期餘額）→ 交易列（日期、[備註]、支出或存入、餘額）。
 * 支出／存入由金額的右緣落在哪一欄決定；摘要（desc）是圖片，交易列帶摘要欄的位置（ocr），交給 app 的文字辨識（同信用卡）；
 * 夾在日期與金額之間的文字（轉帳對方的銀行代碼與帳號，只剩數字）當備註（note）；
 * 幣別與帳戶種類印在圖裡，讀不到；改由版面判斷：台幣金額都印成整數（不帶小數點），帳戶內任何一個印出來的金額含小數點就是外幣帳戶，
 * 幣別標成「外幣」並警告（幣別是哪一種要對照原對帳單）；全是整數就是台幣，不警告。
 */
(function (g) {
  "use strict";
  const CC = g.CC, U = CC.util, P = CC.pdf;

  const DATE_RE = /^(\d{4})\/(\d{2})\/(\d{2})$/;
  const ACCT_RE = /^\d[\d*]{5,}$/;
  const BAL_X1 = 480;   // 餘額欄右緣約 536，帳號列的上期餘額也在這一欄
  const SPLIT_X1 = 406; // 支出欄右緣約 371、存入欄約 442：中線以左是支出
  const DESC_X0 = 150, DESC_X1 = 330; // 摘要欄（圖片，右緣約 286）：日期右緣約 146 到支出欄左緣之間；7 位數的支出金額左緣約 337，不能收進來
  const FX = "外幣";
  const isDate = (s) => DATE_RE.test(s);
  const toIso = (s) => { const m = DATE_RE.exec(s); return m && U.iso(+m[1], +m[2], +m[3]); };
  const isAmt = (s) => /^-?[\d,]+(\.\d+)?$/.test(s); // 透支的餘額帶負號

  function parseCtbcDeposit(read) {
    const accounts = [], summary = new Map(), printedDecimals = new Set(); // 帳號 → 印出來的金額含小數點（toNum 會把 1,000.00 變成 1000）
    const dec = (no, s) => { if (s.includes(".")) printedDecimals.add(no); };
    let cur = null, period = null, lastDate = null;
    const unparsed = [];
    for (const pg of read.pages) {
      for (const L of P.lines(pg.items)) {
        const t = L.segs.map((s) => s.t);
        const dates = t.filter(isDate);
        if (dates.length === 2 && t.length === 2) { period = toIso(dates[1]); continue; }       // 資料期間 起 迄
        if (t[0] === "F" && ACCT_RE.test(t[1] || "")) {                                          // 摘要列：帳號＋餘額
          const v = L.segs.slice(2).filter((s) => isAmt(s.t)).pop();
          if (v) { summary.set(t[1], U.toNum(v.t)); dec(t[1], v.t); }
          continue;
        }
        if (ACCT_RE.test(t[0]) && L.segs.length >= 2) {                                          // 帳號列：帳號＋上期餘額
          const bal = L.segs[L.segs.length - 1];
          if (isAmt(bal.t) && bal.x1 > BAL_X1) { cur = { no: t[0], kind: "存款", ccy: "TWD", opening: U.toNum(bal.t), closing: null, rows: [] }; accounts.push(cur); dec(t[0], bal.t); }
          continue;
        }
        if (isDate(t[0]) && L.segs.length > 1) {                                                 // 交易列：日期、[備註…]、金額、餘額（單獨一個日期，如結單日，不是交易）
          // 備註（例如轉帳對方的銀行代碼與帳號）夾在日期與金額之間，可能是純數字：金額與餘額取最後兩段
          const n = L.segs.length, amt = L.segs[n - 2], bal = L.segs[n - 1];
          if (!(cur && n >= 3 && isAmt(amt.t) && isAmt(bal.t) && bal.x1 > BAL_X1 && amt.x1 <= BAL_X1)) { unparsed.push(t[0]); continue; }
          const date = toIso(t[0]);
          if (!date) throw new Error("中信存款日期不合法：" + t[0]);
          const a = U.toNum(amt.t), out = amt.x1 < SPLIT_X1;
          dec(cur.no, amt.t); dec(cur.no, bal.t);
          const note = L.segs.slice(1, n - 2).map((s) => s.t.trim()).join(" ");
          const r = { date, desc: "", amount: out ? -a : a, balance: U.toNum(bal.t), ocr: { page: pg.num, y: L.y, x0: DESC_X0, x1: DESC_X1 } };
          cur.rows.push(note ? { ...r, note } : r);
          lastDate = date;
        }
      }
    }
    if (!accounts.length) throw new Error("找不到存款帳戶（可能改版）");
    for (const a of accounts) {
      // 月底餘額以摘要列為準：漏掉最後一筆明細時，核對才抓得到
      if (a.rows.length) a.closing = summary.has(a.no) ? summary.get(a.no) : a.rows[a.rows.length - 1].balance;
      else { a.closing = summary.has(a.no) ? summary.get(a.no) : a.opening; a.opening = null; }  // 無交易：只有餘額
    }
    const fx = accounts.filter((a) => printedDecimals.has(a.no));
    fx.forEach((a) => { a.ccy = FX; });
    const closing = period || lastDate;
    if (!closing) throw new Error("找不到資料期間（可能改版）");
    const warns = [];
    if (fx.length) warns.push("有 " + fx.length + " 個帳戶的金額帶小數，像外幣帳戶：幣別是圖片讀不出來，標成「" + FX + "」，請對照原對帳單");
    if (unparsed.length) warns.push("有 " + unparsed.length + " 列像交易但讀不出來（" + unparsed.slice(0, 3).join("、") + "），請核對");
    return { bank: "ctbc", closing, accounts, warn: warns.join("；") };
  }

  CC.deposit.register({ id: "ctbc", name: "中國信託", keys: ["ctbcbank.com/twrbo", "(02)2769-5000", "0800-024-365"], parse: parseCtbcDeposit });
})(globalThis);
