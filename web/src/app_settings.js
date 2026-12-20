/* app_settings.js — the settings drawer
 * Part of the UI controller: build.py joins src/app_*.js inside one function (see APP there), so these
 * declarations share one scope with g, CC, U and doc. Needs the DOM; not loaded in Node tests. */
  /* ------------------------------ settings drawer ------------------------------ */
  function renderSettings() {
    const s = S.settings;
    doc.querySelectorAll('input[name="dateMode"]').forEach((i) => (i.checked = i.value === s.dateMode));
    const types = allTypes();
    $("#card-body").innerHTML = (CC.banks.list || []).map((b) => {
      const c = (s.cards && s.cards[b.id]) || { name: b.card, defaultType: "日用其他" };
      return `<tr><td>${esc(b.name)}</td>
        <td><input id="card-name-${b.id}" data-card="${b.id}" data-k="name" value="${c.name === b.card ? "" : esc(c.name)}" placeholder="${esc(b.card)}" aria-label="${esc(b.name)} 卡片名稱（空白用 ${esc(b.card)}）"></td>
        <td><select id="card-type-${b.id}" data-card="${b.id}" data-k="defaultType" aria-label="${esc(b.name)} 預設類型">${types.map(([t]) => `<option${t === c.defaultType ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></td></tr>`;
    }).join("");
    $("#slip-account").value = (s.payslip && s.payslip.account) || "";
    renderAccountNames();
    $("#rate-grid").innerHTML = Object.entries(CC.deposit.DEFAULT_RATES).map(([c, d]) =>
      `<label><span>${c}</span><input type="number" inputmode="decimal" min="0" step="any" data-rate="${c}" value="${s.rates && s.rates[c] ? s.rates[c] : ""}" placeholder="${d}" aria-label="${c} 匯率（空白用預設 ${d}）"></label>`).join("");
    const L = Object.values(s.learned || {}), conf = L.filter((x) => x && x.conflict).length;
    $("#learned-count").textContent = L.length
      ? `已學會 ${L.length} 種摘要的分類` + (conf ? `，其中 ${conf} 種在舊紀錄有兩種分法（會標黃）` : "") + "。"
      : "還沒有學到分類。匯入帳本，或在確認時按「套用到同摘要」。";
    $("#set-export").hidden = S.dl === null;
  }
  /** 存款帳戶名稱: one row per account read (its own name or the grey default), then names saved for accounts not read now. */
  function renderAccountNames() {
    const names = S.settings.accounts || {}, rows = [], seen = new Set();
    const done = [];
    for (const l of balanceLines()) {
      // one account printed masked one month and in full another: one row (they share a name once one is given)
      if (seen.has(l.nameKey) || (!names[l.nameKey] && done.some((d) => d.bankId === l.bankId && d.ccy === l.ccy && CC.deposit.sameNo(d.no, l.no)))) continue;
      seen.add(l.nameKey); done.push(l);
      rows.push({ key: l.nameKey, bank: l.bank, no: l.no + (l.ccy !== CC.deposit.TWD ? " " + l.ccy : ""), value: names[l.nameKey] || "", def: l.defaultName });
    }
    for (const [key, v] of Object.entries(names)) {
      if (seen.has(key)) continue;
      const m = /^([^:]*):([^|]*)(?:\|(.*))?$/.exec(key) || [];
      const d = CC.deposit.byId && CC.deposit.byId(m[1]);
      rows.push({ key, bank: d ? d.name : m[1] || "", no: (m[2] || key) + (m[3] ? " " + m[3] : ""), value: v, def: "" });
    }
    $("#acct-body").innerHTML = rows.map((r) => `<tr><td>${esc(r.bank)}</td><td class="no">${esc(r.no)}</td>
      <td><input data-acct="${esc(r.key)}" value="${esc(r.value)}" placeholder="${esc(r.def)}" aria-label="${esc(r.bank)} ${esc(r.no)} 帳戶名稱"></td></tr>`).join("");
    $("#acct-wrap").hidden = !rows.length; $("#acct-empty").hidden = rows.length > 0;
  }
  function renderBanks() {
    const card = (CC.banks.list || []).map((b) => b.name), dep = (CC.deposit.list || []).map((p) => p.name);
    $("#drop-banks").innerHTML = (card.length ? "信用卡：" + esc(card.join("、")) : "") + (dep.length ? "<br>存款對帳單：" + esc([...new Set(dep)].join("、")) : "");
  }

  function bindSettings() {
    $("#rate-grid").addEventListener("change", (e) => {
      const i = e.target.closest("[data-rate]"); if (!i) return;
      const v = Number(i.value), rates = Object.assign({}, S.settings.rates);
      if (i.value.trim() !== "" && v > 0 && Number.isFinite(v)) rates[i.dataset.rate] = v;
      else { delete rates[i.dataset.rate]; i.value = ""; }   // empty or not a positive number: back to the default
      S.settings.rates = rates; saveSettings(); renderExport();
    });
    $("#acct-body").addEventListener("change", (e) => {
      const i = e.target.closest("[data-acct]"); if (!i) return;
      const v = i.value.trim(), accounts = Object.assign({}, S.settings.accounts);
      if (v && v !== i.placeholder) accounts[i.dataset.acct] = v; else { delete accounts[i.dataset.acct]; i.value = ""; } // empty or the default: no own name
      S.settings.accounts = accounts; saveSettings(); renderExport(); renderFiles(); // the file list's account tables name them too
    });
    $("#slip-account").addEventListener("change", (e) => {
      S.settings.payslip = Object.assign({ companies: [] }, S.settings.payslip, { account: e.target.value.trim() });
      saveSettings(); rebuildAll();
    });
    // settings drawer
    const dlg = $("#settings");
    $("#btn-settings").addEventListener("click", () => { renderSettings(); dlg.showModal ? dlg.showModal() : dlg.setAttribute("open", ""); });
    $("#set-close").addEventListener("click", () => dlg.close ? dlg.close() : dlg.removeAttribute("open"));
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    $("#set-date").addEventListener("change", (e) => {
      if (e.target.name !== "dateMode") return;
      S.settings.dateMode = e.target.value; saveSettings(); rebuildAll();
    });
    $("#card-body").addEventListener("change", (e) => {
      const el = e.target.closest("[data-card]"); if (!el) return;
      const id = el.dataset.card, b = (CC.banks.list || []).find((x) => x.id === id);
      S.settings.cards = S.settings.cards || {};
      const c = (S.settings.cards[id] = Object.assign({ name: b ? b.card : id, defaultType: "日用其他" }, S.settings.cards[id]));
      // an emptied card name goes back to the bank's default (shown grey); an emptied type keeps the last one
      c[el.dataset.k] = el.value.trim() || (el.dataset.k === "name" && b ? b.card : c[el.dataset.k]);
      saveSettings(); rebuildAll();
    });
    $("#set-workbook").addEventListener("change", async (e) => {
      const file = e.target.files[0]; if (!file) return;
      msg("#set-wb-msg", "讀取 " + file.name + "…");
      try {
        const res = await CC.settings.importWorkbook(await file.arrayBuffer());
        if (CC.settings.applyWorkbook) S.settings = CC.settings.applyWorkbook(S.settings, res) || S.settings;
        else if (res && res.learned) S.settings.learned = Object.assign({}, S.settings.learned, res.learned);
        saveSettings();
        msg("#set-wb-msg", `已從「${file.name}」學到 ${res ? res.count : 0} 種摘要` + (res && res.conflicts ? `（${res.conflicts} 種有兩種分法）` : "") + "。", "ok");
        rebuildAll();
      } catch (err) { msg("#set-wb-msg", "讀不了這個帳本：" + errMsg(err), "bad"); }
      e.target.value = ""; renderSettings();
    });
    $("#set-export").addEventListener("click", async () => {
      try {
        const buf = new TextEncoder().encode(CC.settings.exportJSON(S.settings)).buffer;
        await CC.exporter.save("cc-settings.json", buf, "application/json");
        msg("#set-msg", "已存成 cc-settings.json", "ok");
      } catch (e) { msg("#set-msg", saveErr(e), "bad"); }
    });
    $("#set-import").addEventListener("change", async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        S.settings = CC.settings.importJSON(await file.text(), S.settings); saveSettings();
        msg("#set-msg", "已匯入設定。", "ok"); renderSettings(); rebuildAll();
      } catch (err) { msg("#set-msg", errMsg(err), "bad"); }
      e.target.value = "";
    });
  }
