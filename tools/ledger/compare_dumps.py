"""Compare the cell dumps written by verify.ps1 for a baseline workbook and a candidate.

Usage: python -I compare_dumps.py <dump dir> <baseline name> <candidate name> [--expect-diff [--same=A,B]]
Each dump line is  state|sheet|row,col|value  (doubles as raw IEEE bits, so -0.0 and 1-bit differences show).
Default: every scenario must be IDENTICAL (exit 0).
--expect-diff: every scenario must DIFFER, except those named in --same (they must be IDENTICAL). It proves the
scenarios really reach the code path under test, using a candidate that was broken on purpose.
A missing candidate dump, or no baseline dump at all, is always a failure.
"""
import glob
import os
import sys

args = [a for a in sys.argv[1:] if not a.startswith("--")]
expect_diff = "--expect-diff" in sys.argv
same_ok = set()
for a in sys.argv[1:]:
    if a.startswith("--same="):
        same_ok = set(a[len("--same="):].split(","))
folder, base, cand = args
paths = sorted(glob.glob(os.path.join(folder, base + "__*.txt")))
if not paths:
    print("RESULT: FAIL (no baseline dumps matching %s__*.txt in %s)" % (base, folder))
    sys.exit(1)
bad = 0
for bp in paths:
    scenario = os.path.basename(bp)[len(base) + 2:-4]
    cp = os.path.join(folder, "%s__%s.txt" % (cand, scenario))
    if not os.path.exists(cp):
        print("%-16s MISSING candidate dump" % scenario)
        bad += 1
        continue
    a = open(bp, encoding="utf-8").read().splitlines()
    b = open(cp, encoding="utf-8").read().splitlines()
    if not a or not b:
        print("%-16s EMPTY dump" % scenario)
        bad += 1
        continue
    diff = [(i, x, y) for i, (x, y) in enumerate(zip(a, b)) if x != y]
    same = len(a) == len(b) and not diff
    print("%-16s lines=%d/%d  differing=%d  %s" % (scenario, len(a), len(b), len(diff) + abs(len(a) - len(b)), "IDENTICAL" if same else "DIFFERENT"))
    for _, x, y in diff[:3]:
        print("    base:", x[:100])
        print("    cand:", y[:100])
    want_same = (not expect_diff) or scenario in same_ok
    if same != want_same:
        bad += 1
print("RESULT:", "OK" if not bad else "FAIL (%d scenario(s))" % bad)
sys.exit(1 if bad else 0)
