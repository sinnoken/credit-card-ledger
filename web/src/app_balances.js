/* app_balances.js — 帳戶餘額: 依交易明細 / 依帳戶 / 依銀行彙整
 * Part of the UI controller: build.py joins src/app_*.js inside one function (see APP there), so these
 * declarations share one scope with g, CC, U and doc. Needs the DOM; not loaded in Node tests. */
  const depFiles = () => S.files.filter((f) => f.kind === "deposit" && f.st && (f.status === "ok" || f.status === "bad"));
  /** 帳戶餘額 lines, one per account. */
  const balanceLines = () => CC.deposit.balanceRows(depFiles(), S.settings);
  /** 銀行彙整: one line per bank (foreign currencies in TWD at the 富邦 / 將來銀行 / settings / default rate) and the 總計. */
  function bankSums() {
    const lines = balanceLines(), rows = CC.deposit.bankRows(lines, CC.deposit.rates(lines.map((l) => l.ccy), depFiles(), S.settings));
    return { rows, total: CC.deposit.bankTotal(rows) };
  }
  const markSort = (head, attr, s) => doc.querySelectorAll(`${head} [${attr}]`).forEach((h) => {
    if (s && s.key === h.getAttribute(attr)) h.parentElement.setAttribute("aria-sort", s.dir === 1 ? "ascending" : "descending");
    else h.parentElement.removeAttribute("aria-sort");
  });
  function renderBalances() {
    const b = balanceLines(), box = $("#bal-box");
    box.hidden = !b.length; $("#btn-bal").hidden = !b.length;
    if (!b.length) return;
    const bad = b.filter((x) => x.status === "bad").length;
    $("#bal-title").textContent = `帳戶餘額（${b.length} 個帳戶${bad ? "，" + bad + " 個不符" : ""}）`;
    const v = S.balView, sums = bankSums(), tx = CC.deposit.txRows(b);
    doc.querySelectorAll("#bal-view [data-balview]").forEach((el) => el.setAttribute("aria-pressed", String(el.dataset.balview === v)));
    $("#bal-tx").hidden = v !== "tx"; $("#bal-acct").hidden = v !== "acct"; $("#bal-bank").hidden = v !== "bank";
    $("#btn-bal").textContent = v === "bank" ? `複製彙整（${sums.rows.length} 家）` : v === "tx" ? `複製明細（${tx.length} 筆）` : `複製餘額（${b.length}）`;
    renderSums(sums);
    renderTx(tx, b.filter((x) => !x.count).length);
    markSort("#bal-head", "data-bsort", S.balSort);
    $("#bal-body").innerHTML = sortLines(b, S.balSort, BAL_KEYS).map((x) => `<tr${x.status === "bad" ? ' class="bad"' : ""} title="${esc(x.issue)}"><td>${esc(x.bank)}</td><td>${esc(x.account)}</td><td>${esc(x.ccy)}</td><td>${ymd(x.asOf)}</td>
      <td class="n">${moneyFx(x.opening)}</td><td class="n">${x.count ? moneyFx(x.inAmt) : "—"}</td><td class="n">${x.count ? moneyFx(x.outAmt) : "—"}</td><td class="n">${moneyFx(x.closing)}</td>
      <td>${x.status === "bad" ? "不符" : x.status === "ok" ? "OK" : "只有餘額"}</td></tr>`).join("");
  }
  /** 依交易明細: every transaction of the accounts above; a mismatching account's rows are marked. */
  function renderTx(tx, balanceOnly) {
    markSort("#tx-head", "data-tsort", S.txSort);
    $("#tx-body").innerHTML = sortLines(tx, S.txSort, TX_KEYS).map((x) => `<tr${x.status === "bad" ? ' class="bad" title="這個帳戶核對不符"' : ""}>
      <td>${esc(x.bank)}</td><td>${esc(x.account)}</td><td>${esc(x.ccy)}</td><td>${ymd(x.date)}</td><td>${esc(x.desc) || "—"}</td>
      <td class="n">${x.inAmt == null ? "" : moneyFx(x.inAmt)}</td><td class="n">${x.outAmt == null ? "" : moneyFx(x.outAmt)}</td><td class="n">${moneyFx(x.balance)}</td><td>${esc(x.note)}</td></tr>`).join("");
    $("#tx-note").textContent = (tx.length ? "" : "這些對帳單沒有交易明細。") + (balanceOnly ? `另有 ${balanceOnly} 個帳戶只有餘額，沒有明細。` : "");
  }
  function renderSums(sums) {
    const fx = (x) => x.fx.map((y) => `${esc(y.ccy)} ${moneyFx(y.amount)}`).join("<br>") || "—";
    const twd = (n) => moneyFx(Math.round(n));
    const state = (x) => (x.bad ? x.bad + " 個不符" : x.missing.length ? "缺匯率" : "OK");
    markSort("#sum-head", "data-ssort", S.sumSort);
    $("#sum-body").innerHTML = sortLines(sums.rows, S.sumSort, SUM_KEYS).map((x) => `<tr${x.bad || x.missing.length ? ' class="bad"' : ""}>
      <td>${esc(x.bank)}</td><td>${CC.deposit.asOfText(x, ymd) || "—"}</td><td class="n">${x.accounts}</td><td class="n">${twd(x.twd)}</td><td class="n">${fx(x)}</td>
      <td class="n">${x.fx.length ? twd(x.fxTwd) : "—"}</td><td class="n">${twd(x.total)}</td><td>${state(x)}</td></tr>`).join("");
    const t = sums.total;
    $("#sum-foot").innerHTML = `<tr><td>總計</td><td>${CC.deposit.asOfText(t, ymd) || "—"}</td><td class="n">${t.accounts}</td><td class="n">${twd(t.twd)}</td><td></td>
      <td class="n">${twd(t.fxTwd)}</td><td class="n">${twd(t.total)}</td><td>${state(t)}</td></tr>`;
    const used = new Map();
    for (const r of sums.rows) for (const y of r.fx) if (!used.has(y.ccy)) used.set(y.ccy, y);
    const have = [...used.values()].filter((y) => y.rate != null), miss = [...used.values()].filter((y) => y.rate == null);
    $("#sum-rates").textContent = !used.size ? "沒有外幣帳戶。" : "匯率（每 1 單位折合新臺幣）："
      + (have.map((y) => `${y.ccy} ${y.rate}（${CC.deposit.rateSrc(y)}）`).join("、") || "無")
      + (miss.length ? `；${miss.map((y) => y.ccy).join("、")} 缺匯率，沒算進合計` + (miss.some((y) => y.ccy === "外幣") ? "（中國信託讀不出幣別）" : "") : "")
      + "。可在設定的「外幣匯率」填。";
  }

  function bindBalances() {
    $("#bal-head").addEventListener("click", (e) => {
      const h = e.target.closest("[data-bsort]"); if (!h) return;
      const s = S.balSort, key = h.dataset.bsort;
      S.balSort = !s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null;
      renderBalances();
    });
    $("#bal-view").addEventListener("click", (e) => {
      const v = e.target.closest("[data-balview]"); if (!v) return;
      S.balView = v.dataset.balview; renderBalances();
    });
    $("#tx-head").addEventListener("click", (e) => {
      const h = e.target.closest("[data-tsort]"); if (!h) return;
      const s = S.txSort, key = h.dataset.tsort;
      S.txSort = !s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null;
      renderBalances();
    });
    $("#sum-head").addEventListener("click", (e) => {
      const h = e.target.closest("[data-ssort]"); if (!h) return;
      const s = S.sumSort, key = h.dataset.ssort;
      S.sumSort = !s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null;
      renderBalances();
    });
  }
