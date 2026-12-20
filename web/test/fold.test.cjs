// node test/fold.test.cjs — 步驟自動收合（原 logic.test 的一部分；共用的準備在 logic_common.cjs）
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const L = require('./logic_common.cjs');
const { CC, S, C, FIX, need, HAVE_EXP, HAVE_WB, PERSONAL, expected, BANK_ID, BANK_NAME, KEYS, toAB } = L;
const { t, done } = L.runner();

(async () => {
  console.log('fold.test');

  await t('fold: a step folds only when it has nothing to ask of the user', () => {
    const F = CC.fold;
    assert.deepStrictEqual(F.auto({ files: 0, problems: 0, running: false, rows: 0, pending: 0 }), [false, true, true]); // empty page: only the drop zone is open
    const ok = { files: 7, problems: 0, running: false, rows: 80, pending: 0 };
    assert.deepStrictEqual(F.auto(ok), [true, true, false]);                                   // all passed and confirmed: only export stays open
    assert.deepStrictEqual(F.auto({ ...ok, pending: 3 }), [true, false, false]);               // rows to confirm keep step 2 open
    assert.deepStrictEqual(F.auto({ ...ok, problems: 1, pending: 3 }), [false, false, false]); // a failed or doubtful file keeps step 1 open
    assert.deepStrictEqual(F.auto({ ...ok, running: true }), [false, false, false]);           // still reading: nothing folds
    assert.deepStrictEqual(F.auto({ files: 2, problems: 0, running: true, rows: 0, pending: 0 }), [false, true, true]); // reading, no rows yet
  });
  await t('fold: a manual choice holds until the automatic state of that step changes', () => {
    const F = CC.fold;
    let r = F.resolve([true, true, false], [false, null, null], [true, true, false]);          // the user opened step 1
    assert.deepStrictEqual(r.fold, [false, true, false]); assert.deepStrictEqual(r.manual, [false, null, null]);
    r = F.resolve([true, true, false], r.manual, [true, true, false]);                         // nothing changed: the choice stays
    assert.deepStrictEqual(r.fold, [false, true, false]);
    r = F.resolve([false, true, false], r.manual, [true, true, false]);                        // step 1 got a problem: back to automatic
    assert.deepStrictEqual(r.fold, [false, true, false]); assert.deepStrictEqual(r.manual, [null, null, null]);
    r = F.resolve([true, true, false], [true, null, null], null);                              // no history: a stored choice is not trusted
    assert.deepStrictEqual(r.fold, [true, true, false]); assert.deepStrictEqual(r.manual, [null, null, null]);
  });


  done();
})();
