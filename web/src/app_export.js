/* app_export.js — step 3: export gate, Excel, copy, steps and folding
 * Part of the UI controller: build.py joins src/app_*.js inside one function (see APP there), so these
 * declarations share one scope with g, CC, U and doc. Needs the DOM; not loaded in Node tests. */
  /* ------------------------------ render: step 3 ------------------------------ */
  /** Export-gate problems: [{key, text}]. File problems are keyed by the file entry's id (unique per drop). */
  function problems() {
    const out = [];
    for (const f of S.files) {
      if (!DONE.has(f.status)) continue;
      const warn = warnOf(f);
      if (warn && !FAILED.has(f.status)) out.push({ key: f.id + "|warn", text: `${f.name}：需核對，${warn}` });
      if (f.status === "ok") continue;
      const lbl = STATUS[f.status][0];
      if (f.status === "bad" && f.kind === "deposit") out.push({ key: f.id + "|bad", text: `${f.name}：${lbl}（${(f.rec.accounts.find((a) => !a.ok) || {}).issue || "有帳戶對不上"}）` });
      else if (f.status === "bad") out.push({ key: f.id + "|bad", text: `${f.name}：${lbl}（合計 ${money(f.rec.total)}，應為 ${money(f.rec.expect)}）` });
      else out.push({ key: f.id + "|" + f.status, text: `${f.name}：${lbl}${f.error ? "，" + f.error : ""}，沒有匯出這份` });
    }
    const man = manualCount();
    if (man) out.push({ key: "manual", text: `${man} 筆摘要是「${MANUAL}」` });
    return out;
  }
  const manualCount = () => S.rows.filter((r) => !r.excluded && r.desc === MANUAL).length;
  function ackNow() { S.ack = true; S.ackSig = { keys: new Set(problems().map((p) => p.key)), man: manualCount() }; }
  /** Deposit statements that were read (also those that did not add up: their accounts are marked). */
  function renderExport() {
    renderBalances();
    const rows = S.rows.filter((r) => !r.excluded), probs = problems(), running = S.busy || S.files.some((f) => !DONE.has(f.status));
    // a problem the ack did not cover (new file failed, more manual rows, etc.): ask again.
    // Fewer manual rows keep the ack (and lower the acknowledged count, so a later increase asks again).
    if (S.ack) {
      const sig = S.ackSig, man = manualCount();
      if (!sig || man > sig.man || !probs.every((p) => p.key === "manual" || sig.keys.has(p.key))) { S.ack = false; S.ackSig = null; }
      else sig.man = man;
    }
    const gated = probs.length > 0 && !S.ack;
    $("#gate").hidden = !probs.length;
    $("#gate-list").innerHTML = probs.map((p) => `<li>${esc(p.text)}</li>`).join("");
    $("#gate-ack").checked = S.ack;
    const fixed = rows.filter((r) => r.sheet === "固定").length, flo = rows.filter((r) => r.sheet === "浮動").length;
    const inc = rows.filter((r) => r.sheet === CC.exporter.INCOME_SHEET).length;
    const bank = rows.filter((r) => r.sheet === CC.exporter.BANK_SHEET).length;
    const bals = balanceLines().length, dis = !(rows.length || bals) || gated || running;
    $("#btn-bal").disabled = !bals || gated || running; // like the other copy buttons: not while reading or before the warning is acknowledged
    const pay = CC.exporter.payRows(checks()).length;
    $("#btn-xlsx").disabled = dis; $("#btn-fixed").disabled = dis || !fixed; $("#btn-float").disabled = dis || !flo;
    $("#btn-pay").disabled = dis || !pay; $("#btn-income").disabled = dis || !inc; $("#btn-income").hidden = !inc;
    $("#btn-bank").disabled = dis || !bank; $("#btn-bank").hidden = !bank;
    $("#btn-xlsx").hidden = S.dl === null;
    $("#btn-fixed").textContent = `複製固定（${fixed}）`; $("#btn-float").textContent = `複製浮動（${flo}）`;
    $("#btn-pay").textContent = `複製繳費（${pay}）`; $("#btn-income").textContent = `複製收入（${inc}）`;
    $("#btn-bank").textContent = `複製轉帳（${bank}）`;
    const txn = bals ? CC.deposit.txRows(balanceLines()).length : 0;
    const extra = (inc ? [CC.exporter.INCOME_SHEET] : []).concat(bank ? [CC.exporter.BANK_SHEET] : [], bals ? [CC.exporter.BAL_SHEET, CC.exporter.SUM_SHEET] : [], txn ? [CC.exporter.TX_SHEET] : []);
    const pend = S.rows.filter(isPending).length;
    $("#export-summary").textContent = !rows.length && !bals ? "等明細出來" : running ? "還在處理帳單…" :
      pend ? `還有 ${pend} 筆待確認，也可以先匯出` : "可以匯出了";
    $("#export-hint").textContent = S.dl === null
      ? "這個環境不能存檔，請用「複製固定」「複製浮動」「複製繳費」" + (inc ? "「複製收入」" : "") + (bank ? "「複製轉帳」" : "") + "，貼到活頁簿對應的工作表。複製的內容含標題列。"
      : "Excel 檔含「固定」「浮動」「核對結果」「繳費」" + extra.map((x) => `「${x}」`).join("") + "四五六七八九"[extra.length] + "張工作表。複製的內容含標題列，可直接貼到活頁簿。";
  }
  function exportRows(sheet) {
    return S.rows.filter((r) => !r.excluded && (!sheet || r.sheet === sheet))
      .map((r) => Object.assign({}, r, r.confirmed ? { guess: false, ocr: false } : {}))
      .sort((a, b) => (a.card < b.card ? -1 : a.card > b.card ? 1 : 0) || String(a.date || "").localeCompare(String(b.date || "")));
  }
  function checks() {
    return S.files.map((f) => ({
      file: f.name, bank: f.bank ? f.bank.name : "", closing: f.st ? f.st.closing : null,
      prev: f.st ? f.st.prev : null, cur: f.st ? f.st.cur : null, due: f.st ? f.st.due : null,
      card: f.kind === "deposit" ? "" : f.kind === "payslip" ? ((S.rows.find((r) => r.fid === f.id) || {}).card || "") // account as rebuilt from settings
        : f.bank ? ((S.settings.cards || {})[f.bank.id] || {}).name || f.bank.card : "",
      total: f.rec ? f.rec.total : null, expect: f.rec ? f.rec.expect : null,
      ok: fileOk(f), count: f.count || 0, // a statement warn (st.warn) is not "OK" in 核對結果
      kind: f.kind, // a payslip's 實發 and a deposit account are not bills: kept out of 繳費
      error: f.status === "ok" ? (warnOf(f) ? "需核對：" + warnOf(f) : undefined)
        : f.status === "bad" ? (warnOf(f) ? "不符，請檢查；需核對：" + warnOf(f) : undefined)
        : (STATUS[f.status][0] + (f.error ? "：" + f.error : "")),
    }));
  }
  function msg(sel, text, kind) { const el = $(sel); el.hidden = !text; el.textContent = text || ""; el.className = "note" + (kind ? " " + kind : ""); }
  const saveErr = (e) => ({ declined: "已取消儲存。", unavailable: "這裡不能存檔，請改用複製。", rate_limited: "存檔太頻繁，請稍等再試。" })[e && e.code] || ("存檔失敗：" + errMsg(e));

  async function doXlsx() {
    const btn = $("#btn-xlsx"); btn.disabled = true; msg("#export-msg", "產生 Excel 中…");
    try {
      const buf = await CC.exporter.toXlsx(exportRows(), checks(), balanceLines(), bankSums(), CC.deposit.txRows(balanceLines()));
      const close = S.files.map((f) => f.st && f.st.closing).filter(Boolean).sort().pop() || new Date().toISOString().slice(0, 10);
      const name = `信用卡明細_${close.slice(0, 4)}${close.slice(5, 7)}.xlsx`;
      await CC.exporter.save(name, buf);
      S.exported = true; msg("#export-msg", `已存成 ${name}`, "ok");
    } catch (e) { msg("#export-msg", saveErr(e), "bad"); }
    renderExport(); renderSteps();
  }
  function doCopy(sheet) {
    const X = CC.exporter, pay = sheet === "繳費", bal = sheet === X.BAL_SHEET, sum = sheet === X.SUM_SHEET, txs = sheet === X.TX_SHEET, box = $("#tsv-box"), ta = $("#tsv-text");
    const sums = sum ? bankSums() : null;
    const rows = pay ? X.payRows(checks()) : bal ? balanceLines() : sum ? sums.rows : txs ? CC.deposit.txRows(balanceLines()) : exportRows(sheet);
    const tsv = pay ? X.payTSV(checks()) : bal ? X.balanceTSV(rows) : sum ? X.bankSumTSV(sums) : txs ? X.txTSV(rows) : sheet === X.INCOME_SHEET ? X.incomeTSV(rows) : sheet === X.BANK_SHEET ? X.bankTSV(rows) : X.toTSV(rows);
    const fallback = () => {
      box.hidden = false; ta.value = tsv; ta.focus(); ta.select();
      msg("#export-msg", `瀏覽器不讓程式寫入剪貼簿，${sheet} ${rows.length} 筆已選取在下面，請自行複製。`, "bad");
    };
    try {
      const p = g.navigator.clipboard && g.navigator.clipboard.writeText(tsv);
      if (!p) return fallback();
      p.then(() => {
        box.hidden = true; S.exported = true;
        msg("#export-msg", bal || sum || txs ? `已複製${sheet} ${rows.length} 筆（含標題列），貼到任一空白工作表對照；帳本本身沒有這張表。`
          : `已複製${sheet} ${rows.length} 筆（含標題列），貼到活頁簿「${CC.settings.sheetLabel(sheet)}」工作表。`, "ok");
        renderSteps();
      }, fallback);
    } catch (e) { fallback(); }
  }

  function renderSteps() {
    const ran = S.files.length > 0 && S.files.every((f) => DONE.has(f.status)) && !S.busy;
    // balances alone (deposit statements) have nothing to confirm: step 2 is done once they are read
    const reviewed = ran && (S.rows.length > 0 || balanceLines().length > 0) && !S.rows.some(isPending);
    const st = [ran, reviewed, S.exported];
    const cur = !ran ? 1 : !reviewed && !S.exported ? 2 : 3;
    doc.querySelectorAll("#steps li").forEach((li, i) => {
      li.classList.toggle("done", st[i]); li.classList.toggle("current", cur === i + 1);
      li.querySelector("button").setAttribute("aria-current", cur === i + 1 ? "step" : "false");
    });
    applyFold();
  }

  /** A step with nothing to ask of the user folds to its header line (CC.fold); the user can still open or close it. */
  function applyFold() {
    const running = S.busy || S.files.some((f) => !DONE.has(f.status));
    const auto = CC.fold.auto({
      files: S.files.length, running, rows: S.rows.length + balanceLines().length, // balance lines also give step 3 something to export
      problems: S.files.filter((f) => DONE.has(f.status) && !fileOk(f)).length,
      pending: S.rows.filter(isPending).length,
    });
    const r = CC.fold.resolve(auto, S.fold, S.foldAuto);
    S.fold = r.manual; S.foldAuto = auto;
    r.fold.forEach((folded, i) => {
      const n = i + 1, sec = doc.getElementById("s" + n), btn = sec.querySelector(".fold"), body = doc.getElementById("s" + n + "-body");
      // a step that folds while the keyboard is inside it (the last row confirmed with Enter, a password accepted) would
      // drop the focus to the page: hand it to the step's own button first
      if (folded && !body.hidden && body.contains(doc.activeElement)) btn.focus();
      sec.dataset.folded = folded ? "1" : "0"; body.hidden = folded;
      btn.textContent = folded ? "展開" : "收合"; // the label names the action; no aria-expanded, it would contradict it
    });
    $("#btn-add").hidden = !r.fold[0];
  }
  function toggleFold(n, open) {
    const body = doc.getElementById("s" + n + "-body");
    S.fold[n - 1] = open === undefined ? !body.hidden : !open; // body.hidden = folded now; toggling folds an open step
    applyFold();
  }


  function bindExport() {
    $("#gate-ack").addEventListener("change", (e) => { if (e.target.checked) ackNow(); else { S.ack = false; S.ackSig = null; } renderExport(); });
    $("#btn-xlsx").addEventListener("click", doXlsx);
    $("#btn-fixed").addEventListener("click", () => doCopy("固定"));
    $("#btn-float").addEventListener("click", () => doCopy("浮動"));
    $("#btn-pay").addEventListener("click", () => doCopy("繳費"));
    $("#btn-income").addEventListener("click", () => doCopy(CC.exporter.INCOME_SHEET));
    $("#btn-bank").addEventListener("click", () => doCopy(CC.exporter.BANK_SHEET));
    $("#btn-bal").addEventListener("click", () => doCopy({ bank: CC.exporter.SUM_SHEET, tx: CC.exporter.TX_SHEET }[S.balView] || CC.exporter.BAL_SHEET));
  }
