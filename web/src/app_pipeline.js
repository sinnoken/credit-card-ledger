/* app_pipeline.js — file queue: decrypt, read, detect, parse, OCR, build rows
 * Part of the UI controller: build.py joins src/app_*.js inside one function (see APP there), so these
 * declarations share one scope with g, CC, U and doc. Needs the DOM; not loaded in Node tests. */
  /* ------------------------------ pipeline ------------------------------ */
  function addFiles(list) {
    let added = 0;
    for (const file of list) {
      const eml = /\.eml$/i.test(file.name) || file.type === "message/rfc822";
      if (!eml && !/\.pdf$/i.test(file.name) && file.type !== "application/pdf") continue;
      const dup = S.files.find((f) => f.name === file.name && f.size === file.size);
      if (dup && !FAILED.has(dup.status)) continue;
      if (dup) {
        // a failed entry: start it over with the fresh bytes instead of ignoring the drop
        freeDoc(dup);
        S.rows = S.rows.filter((r) => r.fid !== dup.id);
        // fresh id: the old entry's ack keys (e.g. f2|error) must not carry over to the new bytes
        const wasOpen = S.openFiles.delete(dup.id);
        Object.assign(dup, { id: "f" + ++seq, status: "queued", kind: eml ? "payslip" : "statement", buf: null, file, ocrInfo: {}, bank: null, st: null, rec: null, count: null, error: null, ocrNote: null, ocrDone: false, edits: null });
        if (wasOpen) S.openFiles.add(dup.id);
        added++; continue;
      }
      const f = { id: "f" + ++seq, name: file.name, size: file.size, status: "queued", buf: null, file, ocrInfo: {}, kind: eml ? "payslip" : "statement" };
      S.files.push(f); added++;
    }
    if (added) { renderAll(); pump(); }
  }
  /** Pasted payslip text: kept in memory only, like the statements themselves. */
  function addSlipText(text) {
    text = String(text || "").trim(); if (!text) return false;
    if (S.files.some((f) => f.text === text)) return false;
    const n = S.files.filter((f) => f.kind === "payslip" && f.text != null).length + 1;
    S.files.push({ id: "f" + ++seq, name: `貼上的薪資單 ${n}`, size: text.length, status: "queued", buf: null, file: null, text, ocrInfo: {}, kind: "payslip" });
    renderAll(); pump();
    return true;
  }

  /** Bank deposit statement (several accounts): same decrypt/read steps as a card statement, own parser and check per account. */
  function depPhase(f, read, dep) {
    f.kind = "deposit"; f.bank = { id: dep.id, name: dep.name };
    f.st = dep.parse(read);
    f.st.rows = f.st.accounts.flatMap((a) => a.rows || []); // the generic row bookkeeping (build) reads st.rows
    f.rec = CC.deposit.reconcile(f.st);
    f.buf = null; f.file = null;
    // 摘要 printed as a picture (中信): read it like a card statement's (for 依交易明細) before the file counts as read
    if (f.st.rows.some((r) => r.ocr)) { f.read = read; f.status = "ocr"; f.ocrDone = false; return; }
    freeDoc(f);
    build(f);
  }

  /** Payslip (.eml bytes or pasted text) → statement; same ok/bad/warn handling as a bank statement. */
  async function slipPhase(f) {
    f.status = "read"; renderFiles();
    let meta = { subject: "", from: "", date: null, text: f.text };
    if (f.text == null) { if (!f.buf) f.buf = await f.file.arrayBuffer(); meta = CC.payslip.fromEml(f.buf); }
    f.bank = CC.payslip.detect(meta.text, meta, S.settings);
    f.st = CC.payslip.parse(meta.text, meta);
    f.rec = CC.reconcile(f.st);
    f.buf = null; f.file = null;
    build(f);
  }

  async function pump() {
    if (S.busy) return;
    S.busy = true; renderBusy();
    try {
      for (;;) {
        const f = S.files.find((x) => x.status === "queued");
        if (f) { await textPhase(f); renderAll(); continue; }
        const o = S.files.find((x) => x.status === "ocr" && !x.ocrDone);
        if (o) { await ocrPhase(o); renderAll(); continue; }
        break;
      }
    } finally { S.busy = false; renderAll(); renderBusy(); }
  }

  function freeDoc(f) {
    try { f.doc && f.doc.destroy && f.doc.destroy(); } catch (e) { /* ignore */ }
    f.doc = null; f.read = null;
  }

  async function textPhase(f) {
    f.error = null; f.ocrNote = null;
    try {
      if (f.kind === "payslip") return await slipPhase(f);
      if (!f.buf) f.buf = await f.file.arrayBuffer();
      f.status = "decrypt"; renderFiles();
      try { f.doc = (await CC.pdf.open(f.buf, S.passwords)).doc; }
      catch (e) {
        if (e && e.code === "password") { f.status = "pw"; f.error = S.passwords.length ? "密碼都不對，請再輸入一組" : "這份帳單有密碼"; return; }
        throw e;
      }
      f.status = "read"; renderFiles();
      const read = await CC.pdf.read(f.doc);
      const dep = CC.deposit.detect(read);
      if (dep) return depPhase(f, read, dep);
      const bank = CC.banks.detect(read);
      if (!bank) { f.status = "unknown"; f.error = "不是支援的銀行，或帳單改版了"; freeDoc(f); return; }
      f.bank = bank;
      f.st = bank.parse(read);
      f.rec = CC.reconcile(f.st);
      f.buf = null; f.file = null;
      if (f.st.rows.some((r) => r.ocr)) { f.read = read; f.status = "ocr"; f.ocrDone = false; return; }
      freeDoc(f);
      build(f);
    } catch (e) {
      f.status = "error"; f.error = errMsg(e); freeDoc(f);
    }
  }

  function ensureModel() {
    if (!S.modelP) {
      S.ocrMsg = "載入文字辨識模型…（第一次約 10 MB，之後會記住）"; renderOcrMsg();
      S.modelP = CC.ocr.ensure((p) => {
        let pct = null;
        if (typeof p === "number") pct = p <= 1 ? p * 100 : p;
        else if (p && p.total) pct = (p.loaded / p.total) * 100;
        else if (p && typeof p.progress === "number") pct = p.progress <= 1 ? p.progress * 100 : p.progress;
        S.ocrMsg = "載入文字辨識模型…" + (pct != null ? " " + Math.round(pct) + "%" : (typeof p === "string" ? " " + p : ""));
        renderOcrMsg();
      }).catch((e) => { S.modelP = null; throw e; });
    }
    return S.modelP;
  }

  async function ocrPhase(f) {
    const rows = f.st.rows, idx = [];
    rows.forEach((r, i) => { if (r.ocr) idx.push(i); });
    try {
      await ensureModel();
      S.ocrMsg = `辨識 ${f.name} 的摘要（${idx.length} 筆）…`; renderOcrMsg();
      const byPage = new Map();
      for (const i of idx) { const p = rows[i].ocr.page; if (!byPage.has(p)) byPage.set(p, []); byPage.get(p).push(i); }
      for (const [pn, list] of byPage) {
        const pg = f.read.pages.find((p) => p.num === pn);
        if (!pg) throw new Error("找不到第 " + pn + " 頁");
        const res = await CC.ocr.recognize(pg.page, list.map((i) => ({ y: rows[i].ocr.y, x0: rows[i].ocr.x0, x1: rows[i].ocr.x1 })));
        list.forEach((i, k) => {
          const r = res[k] || { text: "", crop: null };
          const clean = CC.ocr.cleanup(r.text || "", S.settings.ocrFix);
          f.ocrInfo[i] = { text: r.text || "", clean, crop: r.crop || null, conf: r.conf };
          rows[i].desc = (f.kind === "deposit" ? CC.deposit.ocrDesc(clean, rows[i]) : clean) || MANUAL;
        });
      }
    } catch (e) {
      for (const i of idx) if (!f.ocrInfo[i]) rows[i].desc = MANUAL;
      // a deposit row is not in the review table, so there is nowhere to type its 摘要
      f.ocrNote = "文字辨識失敗（" + errMsg(e) + "），" + (f.kind === "deposit" ? "摘要請看原對帳單" : "摘要請手動填寫") + "；金額不受影響。";
    }
    f.ocrDone = true;
    S.ocrMsg = "";
    freeDoc(f);
    build(f);
  }

  /** (Re)build a statement's output rows; user edits carry over by row id (kept on the file entry so a failed rebuild does not lose them). */
  function build(f) {
    const edits = f.edits || (f.edits = {});
    for (const o of S.rows) if (o.fid === f.id) edits[o.id] = { confirmed: o.confirmed, excluded: o.excluded, user: o.user };
    let out;
    // a deposit statement gives balances only (帳戶餘額): its transactions would count twice next to the payslips and card bills
    try { out = f.kind === "deposit" ? [] : (f.kind === "payslip" ? CC.payslip : CC.classify).process(f.st, f.bank, S.settings, f.name) || []; }
    catch (e) { f.status = "error"; f.error = "分類失敗：" + errMsg(e); out = []; }
    const kept = [];
    f.st.rows.forEach((r, i) => { if (!CC.classify.isPayment(r.desc, r.amount)) kept.push(i); });
    out.forEach((r, k) => {
      const m = /#(\d+)$/.exec(r.id || "");
      const si = m ? +m[1] : kept.length === out.length ? kept[k] : -1;
      r.fid = f.id; r.id = f.id + ":" + k;
      const info = si >= 0 ? f.ocrInfo[si] : null;
      if (info) { r.crop = info.crop; r.ocrText = info.text; r.ocrClean = info.clean; }
      const o = edits[r.id];
      if (o) {
        r.confirmed = o.confirmed; r.excluded = o.excluded; r.user = o.user;
        if (o.user && o.user.desc != null) r.desc = o.user.desc;
        if (o.user && o.user.type != null) { r.type = o.user.type; r.guess = false; r.sheet = sheetFor(r, r.type); }
      }
    });
    f.count = out.length;
    if (f.status !== "error") f.status = f.rec && f.rec.ok ? "ok" : "bad";
    // keep rows grouped in file order
    const order = new Map(S.files.map((x, i) => [x.id, i]));
    S.rows = S.rows.filter((r) => r.fid !== f.id).concat(out).sort((a, b) => order.get(a.fid) - order.get(b.fid) || +a.id.split(":")[1] - +b.id.split(":")[1]);
  }

  function rebuildAll() {
    for (const f of S.files) if (f.st && (f.status === "ok" || f.status === "bad")) build(f);
    renderAll();
  }

  function retry(f, pw) {
    if (pw && !S.passwords.includes(pw)) { S.passwords.push(pw); renderPw(); }
    if (f.status === "error" && f.st && f.bank && !f.file && !f.buf) {
      // parsed fine, failed later (reconcile/classify): rebuild from the parsed statement
      f.error = null; f.status = "read";
      try { if (!f.rec) f.rec = CC.reconcile(f.st); build(f); }
      catch (e) { f.status = "error"; f.error = errMsg(e); }
      renderAll(); return;
    }
    if (FAILED.has(f.status)) {
      if (!f.file && !f.buf && f.text == null) { f.error = "請重新放入這份檔案"; renderFiles(); return; }
      f.status = "queued";
    }
    renderAll(); pump();
  }
