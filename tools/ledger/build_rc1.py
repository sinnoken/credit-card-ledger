"""Build rc1: category cells of MonthlyReport skip their heavy installment SUMPRODUCT when no row can contribute.

Only MonthlyReport (xl/worksheets/sheet2.xml) changes:
  IF(Parameter!$R$7=0,0,SUMPRODUCT(...))  ->  IF(Parameter!$R$7=0,0,IF($BU<row>=0,0,SUMPRODUCT(...)))
for cells whose heavy part is the per-category form; BU<row> is a hidden helper (column 73+ is already hidden).
Usage: python -I build_rc1.py <src.xlsm> <dst.xlsm> [--force-zero | --no-year]
  --force-zero: test variant, helper = 0.  --no-year: test variant, helper without the YEAR(spd1A)>0 term.
  Both variants are broken on purpose; the verification must report them as DIFFERENT.
"""
import re, sys, zipfile

src, dst = sys.argv[1], sys.argv[2]
force_zero = "--force-zero" in sys.argv
no_year = "--no-year" in sys.argv
SHEET = "xl/worksheets/sheet2.xml"
GUARD = "IF(Parameter!$R$7=0,0,"
HELPER = ("SUMPRODUCT(IF(ISNUMBER(spd1A),IFERROR((spd1B=List!$C{n})*(IF(ISNUMBER(spd1E),IF(spd1E&gt;=1,spd1E,1),1)&gt;1)"
          "*(YEAR(spd1A)&gt;0),1),0))")

zin = zipfile.ZipFile(src)
xml = zin.read(SHEET).decode("utf-8")


def match_paren(s, open_idx):
    """Index of the ')' matching the '(' at open_idx; ignores parentheses inside "..." strings."""
    depth, i, in_str = 0, open_idx, False
    while i < len(s):
        ch = s[i]
        if ch == '"':
            in_str = not in_str
        elif not in_str:
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0:
                    return i
        i += 1
    raise ValueError("unbalanced")


CELL = re.compile(r'(<c r="([A-Z]+)(\d+)"[^>]*>\s*<f t="array" ref="[A-Z]+\d+">)(.*?)(</f>)', re.S)
cat_by_row = {}
patched = 0


def patch(m):
    global patched
    head, col, row, body, tail = m.groups()
    if GUARD not in body:
        return m.group(0)
    n = re.search(r'spd1B,List!\$C(\d+)\)', body)
    # category form: the heavy part starts with IF(ISNUMBER(spd1A),IF((spd1B=List!$C<n>)*
    if not n or ("SUMPRODUCT(IF(ISNUMBER(spd1A),IF((spd1B=List!$C%s)*" % n.group(1)) not in body:
        return m.group(0)
    n = n.group(1)
    g = body.index(GUARD)
    inner_open = g + len("IF")                       # the '(' of IF(Parameter!...
    close = match_paren(body, inner_open)            # its ')'
    tag = "IF($BU%s=0,0," % row
    new = body[: g + len(GUARD)] + tag + body[g + len(GUARD): close] + ")" + body[close:]
    # round-trip check: removing what we added must give back the original
    assert (new[: g + len(GUARD)] + new[g + len(GUARD) + len(tag): close + len(tag)] + new[close + len(tag) + 1:]) == body
    assert cat_by_row.setdefault(row, n) == n, "row %s mixes categories" % row
    patched += 1
    return head + new + tail


xml2 = CELL.sub(patch, xml)
rows = sorted(cat_by_row, key=int)
assert patched == 31 * 25 and len(rows) == 25, (patched, rows)

# helper cells at the end of each affected row (column BU is inside the already-hidden cols 73..16384)
for r in rows:
    f = "0" if force_zero else HELPER.format(n=cat_by_row[r])
    if no_year:
        f = f.replace("*(YEAR(spd1A)&gt;0)", "")
        assert "YEAR(" not in f
    cell = '<c r="BU%s"><f t="array" ref="BU%s">%s</f></c>' % (r, r, f) if not force_zero else '<c r="BU%s"><v>0</v></c>' % r
    pat = re.compile(r'(<row r="%s"[^>]*?)spans="1:72"([^>]*>.*?)(</row>)' % r, re.S)
    assert pat.search(xml2), "row %s has no spans 1:72" % r
    xml2 = pat.sub(lambda m: m.group(1) + 'spans="1:73"' + m.group(2) + cell + m.group(3), xml2, count=1)
xml2 = xml2.replace('<dimension ref="A1:BT50"/>', '<dimension ref="A1:BU50"/>', 1)
assert 'ref="A1:BU50"' in xml2

with zipfile.ZipFile(dst, "w") as zout:
    for item in zin.infolist():
        data = xml2.encode("utf-8") if item.filename == SHEET else zin.read(item.filename)
        zout.writestr(item, data, compress_type=item.compress_type)
print("patched cells:", patched, "helper rows:", rows[0], "-", rows[-1], "force_zero:", force_zero, "no_year:", no_year)
