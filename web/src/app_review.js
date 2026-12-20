/* app_review.js — step 2: the review table, its editors and keyboard
 * Part of the UI controller: build.py joins src/app_*.js inside one function (see APP there), so these
 * declarations share one scope with g, CC, U and doc. Needs the DOM; not loaded in Node tests. */
  /* ------------------------------ actions ------------------------------ */
  function nextPendingAfter(id) {
    const rows = sorted(S.rows), i = rows.findIndex((r) => r.id === id); // follow the order on screen
    for (let k = 1; k <= rows.length; k++) { const r = rows[(i + k) % rows.length]; if (r && r.id !== id && isPending(r)) return r.id; }
    return null;
  }
  function neighbourInView(id) {
    const v = visibleRows(), i = v.findIndex((r) => r.id === id);
    return i < 0 ? null : (v[i + 1] || v[i - 1] || {}).id || null;
  }
  function afterChange(id, jumpPending) {
    const r = S.rows.find((x) => x.id === id);
    const stillVisible = r && visibleRows().includes(r);
    if (jumpPending) S.cursor = nextPendingAfter(id) || (stillVisible ? id : null);
    else if (!stillVisible) S.cursor = S._next || null;
    S.open.delete(id);
  }
  function confirmRow(id) {
    const r = S.rows.find((x) => x.id === id); if (!r) return;
    const was = r.confirmed;
    r.confirmed = !was;
    if (!was) afterChange(id, true);
    renderReview(); focusTable();
  }
  function setType(id, type) {
    const r = S.rows.find((x) => x.id === id); if (!r || !type) return;
    S._next = neighbourInView(id);
    r.type = type; r.guess = false; r.sheet = sheetFor(r, type);
    r.user = Object.assign({}, r.user, { type }); r.confirmed = true;
    afterChange(id, false);
  }
  function setDesc(id, desc) {
    const r = S.rows.find((x) => x.id === id); if (!r) return;
    desc = desc.trim(); if (!desc || desc === r.desc) return;
    S._next = neighbourInView(id);
    r.desc = desc; r.user = Object.assign({}, r.user, { desc }); r.confirmed = true;
    afterChange(id, false);
  }
  function applySame(id) {
    const r = S.rows.find((x) => x.id === id); if (!r) return;
    const key = U.norm(r.desc); let n = 0;
    for (const x of S.rows) {
      if (U.norm(x.desc) !== key) continue;
      if ((x.kind === "income") !== (r.kind === "income")) continue; // an income type never lands on an expense row
      if (r.sheet === CC.exporter.BANK_SHEET && x.kind !== "deduct") continue; // a 轉入銀行 only fits payslip deductions
      x.type = r.type; x.guess = false; x.sheet = sheetFor(x, r.type);
      x.user = Object.assign({}, x.user, { type: r.type });
      if (!x.ocr || x === r) x.confirmed = true;
      n++;
    }
    try { S.settings = CC.settings.learn(S.settings, r.desc, r.type) || S.settings; } catch (e) { /* ignore */ }
    saveSettings();
    S.flash = `已套用「${r.type}」到 ${n} 筆，之後同樣的摘要也會這樣分。`;
    renderReview(); renderSettings(); focusTable();
  }


  /* ------------------------------ render: step 2 ------------------------------ */
  function renderFilter() {
    const cards = [...new Set(S.rows.map((r) => r.card))];
    const opts = [["pending", "待確認", S.rows.filter(isPending).length], ["all", "全部", S.rows.length]]
      .concat(cards.map((c) => [c, c, S.rows.filter((r) => r.card === c).length]));
    if (!opts.some((o) => o[0] === S.filter)) S.filter = "pending";
    $("#filter").innerHTML = opts.map(([v, l, n]) =>
      `<button type="button" data-filter="${esc(v)}" aria-pressed="${S.filter === v}" ${v === "pending" ? 'id="filter-pending"' : ""}>${esc(l)}<span class="ct">${n}</span></button>`).join("");
  }

  function rowHtml(r) {
    const f = fileOf(r), bad = !fileOk(f) && !r.confirmed;
    const cur = S.cursor === r.id, open = S.open.has(r.id), ed = S.edit && S.edit.id === r.id ? S.edit.field : null;
    const cls = ["row", cur && "cur", bad && "bad", r.excluded && "excl", r.confirmed && "confirmed"].filter(Boolean).join(" ");
    const typeCell = ed === "type"
      ? `<input class="edit" id="edit-type" value="" placeholder="${esc(r.type)}" aria-label="搜尋類型" aria-controls="type-pop" aria-autocomplete="list" autocomplete="off">`
      : `<button type="button" class="cell" data-act="type" title="改類型（T）">${esc(r.type)}</button>`;
    const descCell = ed === "desc"
      ? `<input class="edit" id="edit-desc" value="${esc(r.desc)}" aria-label="摘要" autocomplete="off">`
      : `<button type="button" class="cell" data-act="desc" title="改摘要（E）">${esc(r.desc)}</button>`;
    const amt = Math.round(r.amount);
    let h = `<tr class="${cls}" data-id="${r.id}" aria-selected="${cur}">
      <td class="c-x"><button type="button" class="xbtn" data-act="expand" aria-expanded="${open}" aria-label="展開">▶</button></td>
      <td class="c-date">${ymd(r.date)}</td>
      <td class="c-type${r.guess && !r.confirmed ? " guess" : ""}">${typeCell}</td>
      <td class="c-desc${r.ocr && !r.confirmed ? " ocr" : ""}">${descCell}</td>
      <td class="c-card">${esc(r.card)}</td>
      <td class="c-inst">${esc(r.inst || "")}</td>
      <td class="c-amt${amt < 0 ? " neg" : ""}">${money(amt)}</td>
      <td class="c-sheet">${esc(r.sheet)}</td>
      <td class="c-src" title="${esc(r.file)}">${esc(f && f.bank ? f.bank.name : r.file)}</td>
      <td class="c-ok"><button type="button" class="okbtn${r.confirmed ? " on" : ""}" data-act="confirm">${r.confirmed ? "已確認" : "確認"}</button></td></tr>`;
    if (open) {
      const same = S.rows.filter((x) => U.norm(x.desc) === U.norm(r.desc)).length;
      h += `<tr class="detail" data-for="${r.id}"><td colspan="10"><div class="det">
        <div class="det-crop">${r.crop ? `<img src="${esc(r.crop)}" alt="帳單上的摘要原圖">` : `<p class="none">${r.ocr ? "沒有原圖（辨識失敗）" : "這筆摘要直接取自 PDF 文字，沒有經過文字辨識。"}</p>`}</div>
        <dl>
          ${r.ocr ? `<dt>辨識原文</dt><dd>${esc(r.ocrText || "—")}</dd><dt>清理後</dt><dd>${esc(r.ocrClean || "—")}</dd>` : ""}
          <dt>帳單原文</dt><dd>${esc(r.descRaw || r.desc)}</dd>
          <dt>目前摘要</dt><dd>${esc(r.desc)}</dd>
          <dt>消費日 / 檔案</dt><dd>${ymd(r.date)} · ${esc(r.file)}</dd>
          ${bad ? `<dt>核對</dt>${checkNote(f)}` : ""}
        </dl>
        <div class="det-act">
          <button type="button" class="btn sm" data-act="apply">套用到同摘要（${same} 筆）</button>
          <button type="button" class="btn sm ghost" data-act="exclude">${r.excluded ? "恢復這筆" : "這筆不要匯出"}</button>
        </div></div></td></tr>`;
    }
    return h;
  }

  function checkNote(f) {
    const warn = warnOf(f), out = [];
    if (f && f.status === "bad") out.push(`<dd>不符：這份帳單的合計不符，請對照紙本</dd>`);
    if (warn) out.push(`<dd>需核對：${esc(warn)}</dd>`);
    if (!out.length) out.push(`<dd>${f ? esc((STATUS[f.status] || ["需核對"])[0]) : "需核對"}：請對照紙本</dd>`);
    return out.join("");
  }

  function renderReview() {
    if (S.edit) { S.dirtyTable = true; return; }
    S.dirtyTable = false;
    const has = S.rows.length > 0, v = visibleRows();
    const fixed = S.rows.filter((r) => !r.excluded && r.sheet === "固定").length;
    const flo = S.rows.filter((r) => !r.excluded && r.sheet === "浮動").length;
    const inc = S.rows.filter((r) => !r.excluded && r.sheet === CC.exporter.INCOME_SHEET).length;
    const bank = S.rows.filter((r) => !r.excluded && r.sheet === CC.exporter.BANK_SHEET).length;
    $("#count-total").textContent = fixed + flo + inc + bank; $("#count-fixed").textContent = fixed; $("#count-float").textContent = flo;
    $("#count-income").textContent = inc; $("#count-income-wrap").hidden = !inc;
    $("#count-bank").textContent = bank; $("#count-bank-wrap").hidden = !bank;
    const pend = S.rows.filter(isPending).length;
    $("#review-flag").textContent = !has ? "" : pend ? ` · 待確認 ${pend}` : " · 已全部確認";
    $("#review-empty").hidden = has || S.files.some((f) => f.status === "ok" || f.status === "bad");
    $("#review-bar").hidden = !has;
    const doneEmpty = has && S.filter === "pending" && v.length === 0;
    $("#review-done").hidden = !doneEmpty || S.busy;
    $("#review-wrap").hidden = !has || v.length === 0;
    if (!v.some((r) => r.id === S.cursor)) S.cursor = v.length ? v[0].id : null;
    renderFilter(); renderFlash();
    doc.querySelectorAll("#review thead [data-sort]").forEach((b) => {
      const on = S.sort && S.sort.key === b.dataset.sort;
      // only the sorted column carries aria-sort (a "none" on every header is read out as "not sorted" each time)
      if (on) b.parentElement.setAttribute("aria-sort", S.sort.dir === 1 ? "ascending" : "descending");
      else b.parentElement.removeAttribute("aria-sort");
    });
    $("#review-body").innerHTML = v.map(rowHtml).join("");
    renderExport(); renderSteps();
  }

  function renderFlash() {
    let el = $("#review-flash");
    if (!el) {
      el = doc.createElement("p"); el.id = "review-flash"; el.className = "hint"; el.setAttribute("role", "status");
      el.style.flexBasis = "100%"; el.style.margin = "0";
      $("#review-bar").appendChild(el);
    }
    el.hidden = !S.flash; el.textContent = S.flash || "";
  }
  /** Any new review action dismisses the previous 「套用」 confirmation. */
  function clearFlash() { if (S.flash) { S.flash = null; renderFlash(); } }

  function focusTable() {
    if (S.edit) return;
    const w = $("#review-wrap"); if (w.hidden) return;
    w.focus({ preventScroll: true });
    const tr = w.querySelector("tr.row.cur");
    tr && tr.scrollIntoView({ block: "nearest" });
  }

  /* ---- inline editors ---- */
  function startEdit(id, field) {
    if (!S.rows.some((r) => r.id === id)) return;
    S.cursor = id; S.edit = null; renderReview();
    S.edit = { id, field };
    const tr = $(`tr.row[data-id="${CSS.escape(id)}"]`); if (!tr) { S.edit = null; return; }
    const r = S.rows.find((x) => x.id === id);
    tr.outerHTML = rowHtml(r);
    const inp = $(field === "type" ? "#edit-type" : "#edit-desc");
    inp.focus(); if (field === "desc") inp.select();
    if (field === "type") openPop(inp, r);
  }
  function endEdit(refocus = true) {
    S.edit = null; closePop(); renderReview(); if (refocus) focusTable();
  }

  let pop = { items: [], active: 0, input: null };
  function openPop(inp, r) {
    pop = { items: [], active: 0, input: inp, row: r };
    const filterPop = () => {
      const q = U.norm(inp.value);
      pop.items = typesFor(r).filter(([t]) => !q || U.norm(t).includes(q));
      const cur = pop.items.findIndex(([t]) => t === r.type);
      pop.active = q ? 0 : Math.max(0, cur);
      drawPop();
    };
    inp.addEventListener("input", filterPop);
    inp.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); const n = pop.items.length; if (!n) return;
        pop.active = (pop.active + (e.key === "ArrowDown" ? 1 : n - 1)) % n; drawPop();
      } else if (e.key === "Enter") {
        e.preventDefault(); const it = pop.items[pop.active];
        if (it) { setType(r.id, it[0]); endEdit(); }
      } else if (e.key === "Escape") { e.preventDefault(); endEdit(); }
      else if (e.key === "Tab") { endEdit(false); }
    });
    inp.addEventListener("blur", () => setTimeout(() => { if (S.edit && S.edit.field === "type" && doc.activeElement !== inp) endEdit(false); }, 120));
    filterPop();
    g.addEventListener("resize", placePop); $("#review-wrap").addEventListener("scroll", placePop, { passive: true });
  }
  function drawPop() {
    const el = $("#type-pop");
    el.innerHTML = pop.items.length ? pop.items.map(([t, sh], i) =>
      `<div class="opt" role="option" id="opt-${i}" data-type="${esc(t)}" aria-selected="${i === pop.active}"><span>${esc(t)}</span><small>${sh}</small></div>`).join("")
      : `<p class="nores">沒有這個類型</p>`;
    pop.input && pop.input.setAttribute("aria-activedescendant", pop.items.length ? "opt-" + pop.active : "");
    el.hidden = false; placePop();
    const a = el.querySelector('[aria-selected="true"]'); a && a.scrollIntoView({ block: "nearest" });
  }
  function placePop() {
    const el = $("#type-pop"); if (el.hidden || !pop.input || !pop.input.isConnected) return;
    const b = pop.input.getBoundingClientRect(), vh = g.innerHeight, vw = g.innerWidth;
    const w = Math.min(Math.max(b.width, 240), vw - 16);
    el.style.width = w + "px"; el.style.left = Math.max(8, Math.min(b.left, vw - w - 8)) + "px";
    const below = vh - b.bottom;
    if (below < 220 && b.top > below) { el.style.top = ""; el.style.bottom = (vh - b.top + 2) + "px"; el.style.maxHeight = Math.min(300, b.top - 12) + "px"; }
    else { el.style.bottom = ""; el.style.top = (b.bottom + 2) + "px"; el.style.maxHeight = Math.min(300, below - 12) + "px"; }
  }
  function closePop() {
    $("#type-pop").hidden = true; pop.input = null;
    g.removeEventListener("resize", placePop); $("#review-wrap").removeEventListener("scroll", placePop);
  }


  function bindReview() {
    $("#review").querySelector("thead").addEventListener("click", (e) => {
      const b = e.target.closest("[data-sort]"); if (!b) return;
      // the type picker only closes 120 ms after blur: close it now (an unpicked type changes nothing)
      if (S.edit && S.edit.field === "type") endEdit(false);
      if (S.edit) return;
      clearFlash(); setSort(b.dataset.sort);
      if (e.detail) focusTable(); // a mouse click: keep the arrow keys / T / E on the rows (keyboard users stay on the header)
    });
    $("#filter").addEventListener("click", (e) => {
      const b = e.target.closest("[data-filter]"); if (!b) return;
      S.flash = null;
      S.filter = b.dataset.filter; S.cursor = null; renderReview();
    });
    const body = $("#review-body");
    body.addEventListener("click", (e) => {
      const tr = e.target.closest("tr.row, tr.detail"); if (!tr) return;
      const id = tr.dataset.id || tr.dataset.for, act = e.target.closest("[data-act]");
      if (S.edit) return;
      const a = act && act.dataset.act;
      clearFlash();
      if (a === "type" || a === "desc") return startEdit(id, a);
      if (a === "confirm") { S.cursor = id; return confirmRow(id); }
      if (a === "expand") { S.cursor = id; S.open.has(id) ? S.open.delete(id) : S.open.add(id); renderReview(); return focusTable(); }
      if (a === "apply") return applySame(id);
      if (a === "exclude") { const r = S.rows.find((x) => x.id === id); r.excluded = !r.excluded; renderReview(); return focusTable(); }
      if (tr.classList.contains("row") && S.cursor !== id) { S.cursor = id; renderReview(); focusTable(); }
    });
    body.addEventListener("keydown", (e) => {
      if (e.target.id !== "edit-desc") return;
      if (e.key === "Enter") { e.preventDefault(); setDesc(S.edit.id, e.target.value); endEdit(); }
      else if (e.key === "Escape") { e.preventDefault(); endEdit(); }
    });
    body.addEventListener("focusout", (e) => {
      if (e.target.id === "edit-desc" && S.edit) { const id = S.edit.id, v = e.target.value; setTimeout(() => { if (S.edit && S.edit.id === id && S.edit.field === "desc") { setDesc(id, v); endEdit(false); } }, 0); }
    });
    $("#type-pop").addEventListener("mousedown", (e) => {
      e.preventDefault();
      const o = e.target.closest("[data-type]"); if (!o || !S.edit) return;
      setType(S.edit.id, o.dataset.type); endEdit();
    });

    $("#review-wrap").addEventListener("keydown", (e) => {
      if (S.edit || e.target.closest("input,textarea,select,thead")) return; // Enter on a sort header only sorts
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const v = visibleRows(); if (!v.length) return;
      const i = Math.max(0, v.findIndex((r) => r.id === S.cursor)), k = e.key;
      if (k !== "Shift" && k !== "Tab") clearFlash();
      if (k === "ArrowDown" || k === "ArrowUp") {
        e.preventDefault();
        const next = v[Math.min(v.length - 1, Math.max(0, i + (k === "ArrowDown" ? 1 : -1)))].id;
        if (next === S.cursor) return;
        const body = $("#review-body"), old = body.querySelector("tr.row.cur"), tr = body.querySelector(`tr.row[data-id="${CSS.escape(next)}"]`);
        S.cursor = next;
        if (!tr) { renderReview(); return focusTable(); }
        if (old) { old.classList.remove("cur"); old.setAttribute("aria-selected", "false"); }
        tr.classList.add("cur"); tr.setAttribute("aria-selected", "true");
        tr.scrollIntoView({ block: "nearest" });
      } else if (k === "Enter") {
        if (e.target.closest("button")) return; // let buttons act
        e.preventDefault(); const r = v[i]; if (!r.confirmed) confirmRow(r.id); else { S.cursor = nextPendingAfter(r.id) || r.id; renderReview(); focusTable(); }
      } else if (k === "t" || k === "T") { e.preventDefault(); startEdit(v[i].id, "type"); }
      else if (k === "e" || k === "E") { e.preventDefault(); startEdit(v[i].id, "desc"); }
      else if (k === " ") {
        if (e.target.closest("button")) return;
        e.preventDefault(); const id = v[i].id; S.open.has(id) ? S.open.delete(id) : S.open.add(id); renderReview(); focusTable();
      }
    });
  }
