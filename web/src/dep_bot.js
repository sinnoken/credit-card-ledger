/* dep_bot.js — 臺灣銀行存款對帳單（CC.deposit parser id 'bot'）
 * 三種文件註冊成同一個 parser，parse 依標題分流：
 *   無摺戶存款(含數存)對帳單：台幣活儲，有上月結餘與逐筆明細
 *   外匯數位存款對帳單：外匯活期明細（不印月初餘額）＋外匯定期存款清單
 *   存款電子對帳單：帳戶總覽，只有餘額
 * 版面有範本佔位符（@Name、@Actno、@PN@、$A1…），和信用卡帳單同一種雜訊，先剔除再解析。
 * 提取／存入是兩欄：用金額右緣離哪個欄標最近判斷方向（單欄只會有一個金額），餘額由 reconcile 核對。
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const U = CC.util;

  const nows = (s) => U.nfkc(s).replace(/\s+/g, "");
  const DATE_RE = /^(\d{4})\/(\d{2})\/(\d{2})$/;
  const D8_RE = /^(\d{4})(\d{2})(\d{2})$/;
  const AMT_RE = /^-?[\d,]+\.\d+$/;
  const ACCT_RE = /^\d{3,}\*+\d+$|^\d{9,}$/;

  const CCY = {
    新臺幣: "TWD", 新台幣: "TWD", 美金: "USD", 美元: "USD", 澳幣: "AUD", 澳元: "AUD", 南非幣: "ZAR", 南非鍰: "ZAR",
    日圓: "JPY", 日幣: "JPY", 歐元: "EUR", 港幣: "HKD", 人民幣: "CNY", 英鎊: "GBP", 加幣: "CAD", 加拿大幣: "CAD",
    紐幣: "NZD", 紐西蘭幣: "NZD", 新加坡幣: "SGD", 瑞士法郎: "CHF", 泰銖: "THB",
  };
  const ccyOf = (s) => CCY[nows(s)] || nows(s);

  /** 去掉佔位符：含 @ 的純英文片段，緊接其後的英文字（@ E day）與 $A1 / $B1 這種開頭標記。 */
  const clean = (items) => {
    const drop = new Set(items.filter((it) => /^[A-Za-z@]*@[A-Za-z@]*$/.test(it.s.trim())));
    const near = (a, b) => Math.abs(a.x1 - b.x) < 1.5 && Math.abs(a.y - b.y) < 2;
    for (let grew = true; grew;) {
      grew = false;
      for (const it of items)
        if (!drop.has(it) && /^[A-Za-z][A-Za-z0-9]*$/.test(it.s.trim()) && [...drop].some((d) => near(d, it))) { drop.add(it); grew = true; }
    }
    const dollars = items.filter((it) => it.s.trim() === "$");
    for (const d of dollars) {
      drop.add(d);
      let cur = d;
      for (let nxt; (nxt = items.find((it) => !drop.has(it) && /^[A-Za-z0-9]{1,2}$/.test(it.s.trim()) && near(cur, it))); cur = nxt) drop.add(nxt);
    }
    return items.filter((it) => !drop.has(it) && it.s.trim() !== "");
  };

  /** 以 y 分行，每行是依 x 排序的 items（保留 item 邊界，欄位判斷要用）。 */
  const rowsOf = (items) => {
    const rows = [];
    for (const it of items.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      const r = rows.find((r) => Math.abs(r.y - it.y) <= 2.5);
      if (r) r.its.push(it); else rows.push({ y: it.y, its: [it] });
    }
    rows.forEach((r) => { r.its.sort((a, b) => a.x - b.x); r.text = r.its.map((i) => i.s.trim()).join(" "); r.key = nows(r.text); });
    return rows.sort((a, b) => a.y - b.y);
  };
  const iso8 = (s) => { const m = D8_RE.exec(s); return m ? U.iso(+m[1], +m[2], +m[3]) : null; };
  const isoSl = (s) => { const m = DATE_RE.exec(s); return m ? U.iso(+m[1], +m[2], +m[3]) : null; };
  const num = (s) => U.toNum(s);

  /** 標題決定文件型態。 */
  const docType = (rows) => {
    const k = rows.map((r) => r.key).join("");
    if (k.includes("無摺戶存款")) return "plain";
    if (k.includes("外匯數位存款對帳單")) return "fx";
    if (k.includes("存款電子對帳單")) return "overview";
    return null;
  };

  /** 明細表之上的日期取最大者當對帳日（資料期間迄日、對帳時間、對帳基準日）。 */
  const headDate = (rows, stopRe) => {
    let best = null;
    for (const r of rows) {
      if (stopRe.test(r.key)) break;
      for (const it of r.its) { const d = isoSl(it.s.trim()); if (d && (!best || d > best)) best = d; }
    }
    return best;
  };

  const accountNo = (rows) => {
    for (const r of rows) {
      if (!r.key.includes("帳號")) continue;
      for (const it of r.its) if (ACCT_RE.test(it.s.trim())) return it.s.trim();
    }
    return null;
  };

  /** 提取／存入欄標（右緣）→ 金額落在哪一欄。 */
  const colSign = (cols, it) => {
    if (!cols) return null;
    return Math.abs(it.x1 - cols.out) <= Math.abs(it.x1 - cols.in) ? -1 : 1;
  };
  const findCols = (r) => {
    const o = r.its.find((i) => i.s.trim() === "提取"), n = r.its.find((i) => i.s.trim() === "存入");
    const b = r.its.find((i) => /^結餘/.test(i.s.trim()));
    return o && n ? { out: o.x1, in: n.x1, bal: b ? b.x : null } : null;
  };

  /* ------------------------------ 無摺戶存款對帳單 ------------------------------ */
  function parsePlain(rows, closing) {
    const no = accountNo(rows);
    const ccyRow = rows.find((r) => r.key.includes("幣別："));
    const cm = ccyRow && /幣別[:：]\s*(\S+)/.exec(ccyRow.text.replace(/\s+/g, " "));
    const a = { no, kind: "活期儲蓄存款", ccy: cm ? ccyOf(cm[1]) : "TWD", opening: null, closing: null, rows: [] };
    let cols = null, inTable = false;
    for (const r of rows) {
      if (r.key.includes("當月交易明細")) { inTable = true; continue; }
      if (!inTable) continue;
      const c = findCols(r);
      if (c) { cols = c; continue; }
      if (r.key.includes("上月結餘")) {
        const n = r.its.find((i) => AMT_RE.test(i.s.trim()));
        if (n) a.opening = num(n.s);
        continue;
      }
      const d = DATE_RE.exec((r.its[0] ? r.its[0].s.trim().split(/\s+/)[0] : ""));
      if (!d) continue;
      const nums = r.its.filter((i) => AMT_RE.test(i.s.trim()));
      if (nums.length < 2) continue;
      const amtIt = nums[0], bal = num(nums[nums.length - 1].s);
      const prev = a.rows.length ? a.rows[a.rows.length - 1].balance : a.opening;
      let sign = colSign(cols, amtIt);
      if (sign == null) sign = prev != null && bal < prev ? -1 : 1;
      const memo = r.its.filter((i) => !AMT_RE.test(i.s.trim()) && i !== r.its[0]).map((i) => i.s.trim()).join(" ");
      a.rows.push({
        date: U.iso(+d[1], +d[2], +d[3]), desc: memo || (sign < 0 ? "提取" : "存入"), amount: sign * Math.abs(num(amtIt.s)), balance: bal,
        note: r.its[0].s.trim().split(/\s+/).slice(1).join(" ") || undefined,
      });
    }
    if (!a.rows.length && a.opening == null) throw new Error("找不到存款帳戶（可能改版）");
    a.closing = a.rows.length ? a.rows[a.rows.length - 1].balance : a.opening;
    return { closing, accounts: [a] };
  }

  /* ------------------------------ 外匯數位存款對帳單 ------------------------------ */
  function parseFx(rows, closing) {
    const terms = [], balances = [], byCcy = new Map(); // balances: 本月活存餘額的幣別與餘額，依印出順序
    const no = accountNo(rows);
    let cols = null, inTable = false;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.key.includes("往來明細")) { inTable = true; continue; }
      const c = findCols(r);
      if (c) { cols = c; continue; }
      if (r.key.includes("本月活存餘額")) {
        const m = /餘額[:：]?(\S+)/.exec(r.text.replace(/\s+/g, ""));
        const n = r.its.find((x) => AMT_RE.test(x.s.trim()));
        if (n) balances.push([ccyOf((m ? m[1] : "").replace(/[\d,.]+$/, "")), num(n.s)]);
        // 其他幣別各佔一行：幣別名稱＋餘額
        for (const r2 of rows.slice(i + 1)) {
          if (!(r2.its.length === 2 && !AMT_RE.test(r2.its[0].s.trim()) && AMT_RE.test(r2.its[1].s.trim()))) break;
          balances.push([ccyOf(r2.its[0].s), num(r2.its[1].s)]);
        }
        continue;
      }
      const first = r.its[0] && r.its[0].s.trim();
      if (first && /^\d{9,}$/.test(first)) { // 外匯定期存款清單
        const t = fxTerm(r);
        if (t) terms.push(t);
        continue;
      }
      if (!inTable || !first || !iso8(first)) continue;
      const row = fxRow(r, cols);
      if (!row) continue;
      const ccy = row.ccy || (balances[0] && balances[0][0]) || "USD";
      if (!byCcy.has(ccy)) byCcy.set(ccy, []);
      byCcy.get(ccy).push(row.row);
    }
    // 明細有多個幣別：各幣別一個帳戶，月底餘額依幣別對應本月活存餘額（有印就以它為準，漏讀明細才抓得到）
    const accounts = [];
    for (const [ccy, bal] of balances) {
      const rs = byCcy.get(ccy) || [];
      accounts.push(fxAccount(no, ccy, rs, bal));
      byCcy.delete(ccy);
    }
    for (const [ccy, rs] of byCcy) accounts.push(fxAccount(no, ccy, rs, null));
    accounts.push(...terms);
    if (!accounts.length) throw new Error("找不到存款帳戶（可能改版）");
    return { closing, accounts };
  }

  function fxAccount(no, ccy, rs, bal) {
    const a = { no, kind: "外匯活期存款", ccy, opening: null, closing: bal != null ? bal : rs.length ? rs[rs.length - 1].balance : null, rows: rs };
    // 對帳單不印月初餘額：由第一筆反推（之後的逐筆與月底餘額仍會核對）
    if (rs.length) a.opening = Math.round((rs[0].balance - rs[0].amount) * 100) / 100;
    return a;
  }

  /** 帳務日 | 起息日 幣別 | 匯率 | 提取 | 存入 | 結餘 牌告匯率+摘要 | 備註 */
  function fxRow(r, cols) {
    const date = iso8(r.its[0].s.trim());
    const valIt = r.its.find((i, k) => k && /^\d{8}\s*\S+$/.test(i.s.trim()));
    const ccy = valIt ? ccyOf(valIt.s.trim().split(/\s+/)[1]) : null;
    const lo = cols ? cols.out - 30 : 0, balX = cols && cols.bal != null ? cols.bal - 30 : Infinity;
    const amtIt = r.its.find((i) => AMT_RE.test(i.s.trim()) && i.x1 > lo && i.x < balX);
    const balIdx = r.its.findIndex((i) => i !== amtIt && i.x >= balX && /^-?[\d,]+\.\d{2}(\s|$)/.test(i.s.trim()));
    if (!amtIt || balIdx < 0) return null;
    const bm = /^(-?[\d,]+\.\d{2})\s*(.*)$/.exec(r.its[balIdx].s.trim());
    const tail = [bm[2]].concat(r.its.slice(balIdx + 1).map((i) => i.s.trim())).join(" ").trim();
    const rm = /^(\d+\.\d+)\s*(.*)$/.exec(tail);
    const rest = rm ? rm[2] : tail;
    const dm = /^([^\d\sA-Za-z]*)\s*(.*)$/.exec(rest);
    const bal = num(bm[1]), sign = colSign(cols, amtIt) || 1;
    const out = { date, desc: dm[1] || (sign < 0 ? "提取" : "存入"), amount: sign * Math.abs(num(amtIt.s)), balance: bal };
    if (rm) out.rate = Number(rm[1]);
    if (dm[2]) out.note = dm[2];
    const vd = valIt && iso8(valIt.s.trim().split(/\s+/)[0]);
    if (vd && vd !== date) out.note = (out.note ? out.note + " " : "") + "起息日 " + vd;
    return { row: out, ccy };
  }

  /** 定存帳號 | 起息日期 | 到期日期 幣別 | 存款金額 | 利率% | … */
  function fxTerm(r) {
    const txt = r.its.map((i) => i.s.trim());
    const no = txt[0];
    const dates = [], ccyIt = [];
    for (const t of txt.slice(1)) {
      const m = /^(\d{8})(?:\s*(\S+))?$/.exec(t);
      if (m) { dates.push(iso8(m[1])); if (m[2]) ccyIt.push(m[2]); }
    }
    const amt = txt.slice(1).find((t) => /^[\d,]+\.\d{2}$/.test(t));
    const rate = txt.slice(1).find((t) => /^\d+\.\d{3,}$/.test(t));
    if (dates.length < 2 || !amt) return null;
    return {
      no, kind: "外匯定期存款", ccy: ccyOf(ccyIt[0] || "美金"), opening: null, closing: num(amt), rows: [],
      term: { start: dates[0], end: dates[1], rate: rate ? Number(rate) : null },
    };
  }

  /* ------------------------------ 存款電子對帳單（帳戶總覽） ------------------------------ */
  function parseOverview(rows, closing) {
    const accounts = [];
    for (const r of rows) {
      const txt = r.its.map((i) => i.s.trim());
      const k = txt.findIndex((t) => /^\d{3,}\*+\d+$/.test(t));
      if (k < 1 || !txt[k + 1] || AMT_RE.test(txt[k + 1]) || !AMT_RE.test(txt[k + 2] || "")) continue;
      const a = { no: txt[k], kind: txt[k - 1], ccy: ccyOf(txt[k + 1]), opening: null, closing: num(txt[k + 2]), rows: [] };
      const ds = txt.slice(k + 3).map(isoSl).filter(Boolean);
      if (ds.length >= 2) a.term = { start: ds[0], end: ds[1], rate: null };
      accounts.push(a);
    }
    return { closing, accounts };
  }

  function parse(read) {
    const rows = [];
    for (const pg of read.pages) rows.push(...rowsOf(clean(pg.items)));
    const type = docType(rows);
    if (!type) throw new Error("看不出是哪一種臺灣銀行存款對帳單（可能改版）");
    const res = type === "plain" ? parsePlain(rows, headDate(rows, /當月交易明細/))
      : type === "fx" ? parseFx(rows, headDate(rows, /往來明細/))
      : parseOverview(rows, headDate(rows, /^序號/));
    if (!res.accounts.length) throw new Error("找不到存款帳戶（可能改版）");
    if (!res.closing) throw new Error("找不到對帳日（可能改版）");
    return { bank: "bot", closing: res.closing, accounts: res.accounts };
  }

  CC.deposit.register({
    id: "bot", name: "臺灣銀行",
    // 每種型態至少命中 2 個：無摺戶（標題、櫃台機編號、上月結餘）、外匯數位（標題、往來明細、本月活存餘額）、總覽（標題、網址、對帳基準日）
    keys: ["無摺戶存款(含數存)對帳單", "櫃台機編號", "上月結餘", "外匯數位存款對帳單", "外匯活期存款往來明細", "本月活存餘額",
      "存款電子對帳單", "ebank.bot.com.tw", "對帳基準日"],
    parse,
  });
})(globalThis);
