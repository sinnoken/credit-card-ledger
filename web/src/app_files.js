/* app_files.js — step 1: drop zone, passwords, file list
 * Part of the UI controller: build.py joins src/app_*.js inside one function (see APP there), so these
 * declarations share one scope with g, CC, U and doc. Needs the DOM; not loaded in Node tests. */
  /* ------------------------------ render: step 1 ------------------------------ */
  function renderBusy() { $("#app").dataset.busy = S.busy ? "1" : "0"; }
  function renderOcrMsg() {
    const el = $("#ocr-msg"); el.hidden = !S.ocrMsg; el.textContent = S.ocrMsg;
  }
  function renderPw() {
    $("#pw-chips").innerHTML = S.passwords.map((p, i) =>
      `<li class="chip"><span>${esc("•".repeat(Math.min(p.length, 12)))}</span><button type="button" data-pw="${i}" aria-label="移除第 ${i + 1} 組密碼">×</button></li>`).join("");
  }
  /** One line per account of a deposit statement: opening, money in and out, closing, and whether it adds up. */
  function acctTable(f) {
    const rows = f.st.accounts.map((a) => {
      const r = CC.deposit.reconcileAccount(a), rs = a.rows || [];
      const inn = rs.filter((x) => x.amount > 0).reduce((t, x) => t + x.amount, 0), out = rs.filter((x) => x.amount < 0).reduce((t, x) => t - x.amount, 0);
      return `<tr${r.ok ? "" : ' class="bad"'}><td>${esc(CC.deposit.accountName(f.bank.id, f.bank.name, a, S.settings))}</td><td>${esc(a.ccy || "TWD")}</td>
        <td class="n">${moneyFx(a.opening)}</td><td class="n">${rs.length ? moneyFx(inn) : "—"}</td><td class="n">${rs.length ? moneyFx(out) : "—"}</td><td class="n">${moneyFx(a.closing)}</td>
        <td>${!r.ok ? "不符" : r.checked ? "OK" : "只有餘額"}</td></tr>`;
    }).join("");
    return `<table class="accts"><thead><tr><th>帳戶</th><th>幣別</th><th>月初</th><th>存入</th><th>支出</th><th>月底</th><th>核對</th></tr></thead><tbody>${rows}</tbody></table>`;
  }
  function renderFiles() {
    const list = $("#file-list");
    $("#files-empty").hidden = S.files.length > 0;
    const keepFocus = doc.activeElement && doc.activeElement.closest && doc.activeElement.closest("#file-list") && doc.activeElement.id;
    const typed = {}; // half-typed per-file passwords survive the re-render
    list.querySelectorAll("[data-retry-pw]").forEach((i) => { if (i.value) typed[i.id] = [i.value, i.selectionStart, i.selectionEnd]; });
    list.innerHTML = S.files.map((f) => {
      const warn = warnOf(f);
      const [lbl, cls] = f.status === "ok" && warn ? ["需核對", "pw"] : STATUS[f.status] || ["?", "run"];
      const open = S.openFiles.has(f.id) || f.status === "pw";
      const bank = f.bank ? f.bank.name : "";
      const date = f.st ? ymd(f.st.closing) : "—";
      // a deposit statement has no rows of its own: count its accounts
      const cnt = f.kind === "deposit" && f.st ? f.st.accounts.length + " 個帳戶" : f.count != null ? f.count + " 筆" : "—";
      let more = "";
      if (open) {
        if (f.st && f.kind === "payslip") {
          const st = f.st, rc = f.rec || {};
          more += `<dl class="recon">
            <dt>發薪日</dt><dd>${date}</dd><dt>實發金額</dt><dd>${money(st.net)}</dd>
            <dt>收入項目合計</dt><dd>${money(st.earn)}</dd><dt>薪資單應發</dt><dd>${money(st.gross)}</dd>
            <dt>扣項合計</dt><dd>${money(st.ded)}</dd><dt>薪資單應扣</dt><dd>${money(st.deduct)}</dd>
            <dt>原始項目</dt><dd>${st.rows.length} 筆</dd><dt>輸出</dt><dd>${f.count != null ? f.count + " 筆" : "—"}</dd></dl>`;
          if (f.status === "bad") more += `<p class="file-err">收入 − 扣項 = ${money(rc.total)}，和實發 ${money(rc.expect)} 不符，這份的項目會標紅，請對照薪資單。</p>`;
        } else if (f.st && f.kind === "deposit") {
          more += acctTable(f);
          for (const a of f.st.accounts) {
            const r = CC.deposit.reconcileAccount(a);
            if (!r.ok) more += `<p class="file-err">${esc(CC.deposit.accountName(f.bank.id, f.bank.name, a, S.settings))}：${esc(r.issue || "核對不符")}，帳戶餘額會標不符，請對照對帳單。</p>`;
          }
        } else if (f.st) {
          const rc = f.rec || {};
          const due = CC.exporter.dueOf(f.st.cur, f.st.due);
          more += `<dl class="recon">
            <dt>結帳日</dt><dd>${date}</dd><dt>繳款截止日</dt><dd>${due === CC.exporter.NO_PAY ? due : ymd(due)}</dd>
            <dt>上期應繳</dt><dd>${money(f.st.prev)}</dd><dt>本期應繳</dt><dd>${money(f.st.cur)}</dd>
            <dt>明細合計（含繳款）</dt><dd>${money(rc.total)}</dd><dt>應為（本期−上期）</dt><dd>${money(rc.expect)}</dd>
            <dt>原始明細</dt><dd>${f.st.rows.length} 筆</dd><dt>輸出</dt><dd>${f.count != null ? f.count + " 筆" : "—"}</dd></dl>`;
          if (f.status === "bad") more += `<p class="file-err">合計和帳單總額差 ${money((rc.total || 0) - (rc.expect || 0))} 元，這份的明細會標紅，請對照紙本帳單。</p>`;
        }
        if (warn && !FAILED.has(f.status)) more += `<p class="file-err file-warn">需核對：${esc(warn)}</p>`;
        if (f.error) more += `<p class="file-err">${esc(f.error)}</p>`;
        if (f.ocrNote) more += `<p class="file-err">${esc(f.ocrNote)}</p>`;
        if (f.status === "pw") more += `<div class="retry"><input type="password" id="pw-${f.id}" data-retry-pw="${f.id}" placeholder="這份的密碼" aria-label="${esc(f.name)} 的密碼" autocomplete="off"><button type="button" class="btn sm" data-retry="${f.id}">用這組密碼重試</button></div>`;
        else if (f.status === "error" || f.status === "unknown") more += `<div class="retry"><button type="button" class="btn sm" data-retry="${f.id}">重試</button></div>`;
        // pasted text has no file to drop again: let a wrong or failed paste be removed and pasted anew
        if (f.text != null) more += `<div class="retry"><button type="button" class="btn sm ghost" data-remove="${f.id}">移除這份</button></div>`;
      }
      return `<li class="file" data-status="${f.status}" data-open="${open ? 1 : 0}">
        <button type="button" class="file-row" data-file="${f.id}" aria-expanded="${open}">
          <span class="caret" aria-hidden="true">▶</span>
          <span class="fname" title="${esc(f.name)}">${esc(f.name)}</span>
          <span class="fbank">${esc(bank) || '<span class="hint">—</span>'}</span>
          <span class="fdate">${date}</span><span class="fcount">${cnt}</span>
          <span class="st ${cls}">${lbl}</span>
          <span class="fmeta mono hint">${date} · ${cnt}</span>
        </button>${open ? `<div class="file-more">${more}</div>` : ""}</li>`;
    }).join("");
    for (const id in typed) { const el = doc.getElementById(id); if (el) el.value = typed[id][0]; }
    if (keepFocus) {
      const el = doc.getElementById(keepFocus);
      if (el) { el.focus(); const t = typed[keepFocus]; if (t && t[1] != null) try { el.setSelectionRange(t[1], t[2]); } catch (e) { /* not a text input */ } }
    }
    const n = S.files.length, ok = S.files.filter(fileOk).length, run = S.files.filter((f) => !DONE.has(f.status)).length;
    $("#file-summary").innerHTML = !n ? "尚未放入" :
      `<b>${n}</b> 份 · 通過 <b id="ok-count">${ok}</b>` + (n - ok - run ? ` · 要處理 <b>${n - ok - run}</b>` : "") + (run ? ` · 處理中 <b>${run}</b>` : "");
  }


  function bindFiles() {
    const drop = $("#drop"), fin = $("#file-input");
    fin.addEventListener("change", () => { addFiles([...fin.files]); fin.value = ""; });
    ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, () => drop.classList.remove("over")));
    drop.addEventListener("drop", (e) => { e.preventDefault(); addFiles([...(e.dataTransfer && e.dataTransfer.files || [])]); });
    doc.addEventListener("dragover", (e) => e.preventDefault());
    doc.addEventListener("drop", (e) => { e.preventDefault(); if (!drop.contains(e.target)) addFiles([...(e.dataTransfer && e.dataTransfer.files || [])]); });

    const pin = $("#pw-input");
    const addPw = () => {
      const v = pin.value.trim(); if (!v) return;
      for (const p of v.split(/[,\s]+/)) if (p && !S.passwords.includes(p)) S.passwords.push(p);
      pin.value = ""; renderPw();
      S.files.filter((f) => f.status === "pw").forEach((f) => (f.status = "queued"));
      renderAll(); pump();
    };
    pin.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addPw(); }
      else if (e.key === "Backspace" && !pin.value && S.passwords.length) { S.passwords.pop(); renderPw(); }
    });
    pin.addEventListener("blur", addPw);
    $("#pw-box").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pw]");
      if (b) { S.passwords.splice(+b.dataset.pw, 1); renderPw(); pin.focus(); } else if (e.target === e.currentTarget) pin.focus();
    });

    $("#file-list").addEventListener("click", (e) => {
      const rm = e.target.closest("[data-remove]");
      if (rm) {
        S.files = S.files.filter((x) => x.id !== rm.dataset.remove); S.rows = S.rows.filter((r) => r.fid !== rm.dataset.remove);
        S.openFiles.delete(rm.dataset.remove); renderAll(); return;
      }
      const rb = e.target.closest("[data-retry]");
      if (rb) { const f = S.files.find((x) => x.id === rb.dataset.retry); const i = doc.getElementById("pw-" + f.id); retry(f, i && i.value.trim()); return; }
      const fb = e.target.closest("[data-file]");
      if (fb) { const id = fb.dataset.file; S.openFiles.has(id) ? S.openFiles.delete(id) : S.openFiles.add(id); renderFiles(); doc.querySelector(`[data-file="${id}"]`).focus(); }
    });
    $("#file-list").addEventListener("keydown", (e) => {
      const i = e.target.closest("[data-retry-pw]");
      if (i && e.key === "Enter") { e.preventDefault(); retry(S.files.find((x) => x.id === i.dataset.retryPw), i.value.trim()); }
    });
    $("#slip-add").addEventListener("click", () => {
      const ta = $("#slip-text");
      if (addSlipText(ta.value)) ta.value = ""; // the pasted payslip is not left on screen
    });
    $("#btn-add").addEventListener("click", () => $("#file-input").click());
  }
