/* app.js — UI controller entry: wires the parts (app_*.js, joined by build.py into one scope) and boots.
 * Needs the DOM; not loaded in Node tests. */

  function renderAll() { renderFiles(); renderOcrMsg(); renderReview(); renderExport(); renderSteps(); }

  /* ------------------------------ events ------------------------------ */
  function bind() {
    bindFiles(); bindReview(); bindBalances(); bindExport(); bindSettings();
    doc.querySelectorAll("[data-fold]").forEach((b) => b.addEventListener("click", () => toggleFold(+b.dataset.fold)));

    doc.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => {
      const sec = doc.getElementById(b.dataset.goto);
      toggleFold(+b.dataset.goto.slice(1), true); // going to a step that folded itself opens it
      const reduce = g.matchMedia && g.matchMedia("(prefers-reduced-motion: reduce)").matches;
      sec.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }));
  }

  /* ------------------------------ boot ------------------------------ */
  function boot() {
    bind(); renderBanks(); renderPw(); renderAll(); renderSettings();
    // inside a claude.ai Artifact saving goes through the downloads capability; on an ordinary web host
    // (e.g. GitHub Pages) there is no window.claude and the browser's own download is used instead
    Promise.resolve().then(() => g.claude && g.claude.use ? g.claude.use("downloads") : "browser")
      .then((d) => d || null, () => null)
      .then((d) => { S.dl = d; renderExport(); renderSettings(); });
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot); else boot();
