/* fold.js — CC.fold. Which step bodies fold away by themselves (pure; app.js applies it and keeps the user's
 * manual open/close until a step's automatic state changes). A step folds when it has nothing to ask of the
 * user: nothing to show yet, or finished without a problem. A problem or running work keeps it open.
 */
(function (g) {
  "use strict";
  const CC = (g.CC = g.CC || {});
  const F = (CC.fold = {});

  /**
   * s = { files, problems, running, rows, pending }
   *   files    number of files and pasted payslips
   *   problems files that failed or need a manual look (not OK, or with a warning)
   *   running  something is still being read
   *   rows     rows in the review table
   *   pending  rows the user still has to look at (guess, OCR, mismatch)
   * → [fold step 1, fold step 2, fold step 3]  (true = fold)
   */
  F.auto = (s) => [
    s.files > 0 && !s.running && s.problems === 0,
    s.rows === 0 || (!s.running && s.pending === 0),
    s.rows === 0,
  ];

  /**
   * Effective state per step. `manual` holds the user's choice (null = none) and `last` the automatic state it
   * was made against; a changed automatic state hands the step back to automatic.
   * → { fold: [bool×3], manual: [bool|null×3] }
   */
  F.resolve = (auto, manual, last) => {
    const m = manual.map((v, i) => (v !== null && last && last[i] === auto[i] ? v : null));
    return { fold: auto.map((a, i) => (m[i] === null ? a : m[i])), manual: m };
  };
})(globalThis);
