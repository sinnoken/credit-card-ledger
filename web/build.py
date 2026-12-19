#!/usr/bin/env python3
"""Build dist/: inline src/styles.css + src/*.js into src/template.html, copy published support files.
dist/index.html  -> what gets published (no doctype; Artifact wraps it)
dist/test.html   -> same page with doctype+charset for local Playwright tests
"""
import os, shutil
H = os.path.dirname(os.path.abspath(__file__))
ORDER = ["core.js", "banks.js", "card_tcb.js", "card_ctbc.js", "card_bot.js", "card_tsb.js", "card_first.js", "card_fubon.js", "card_mega.js", "card_cathay.js", "s2t.js", "ocr.js", "settings.js", "classify.js", "payslip.js", "export.js", "fold.js", "deposit.js", "dep_bot.js", "dep_ctbc.js", "dep_first.js", "dep_fubon.js", "dep_ktb.js", "dep_mega.js", "dep_tcb.js", "dep_tsb.js", "dep_nextbank.js", "dep_cathay.js"]
# The UI controller, split by screen area: joined in this order inside one function, so the parts share one scope
APP = ["app_state.js", "app_pipeline.js", "app_files.js", "app_review.js", "app_balances.js", "app_export.js", "app_settings.js", "app.js"]
APP_HEAD = '(function (g) {\n  "use strict";\n  const CC = g.CC, U = CC.util, doc = g.document;\n  if (!doc) return;\n'
APP_TAIL = '})(typeof globalThis !== "undefined" ? globalThis : this);\n'
tpl = open(os.path.join(H, "src/template.html"), encoding="utf-8").read()
css = open(os.path.join(H, "src/styles.css"), encoding="utf-8").read()
src = lambda m: f"/* ===== {m} ===== */\n" + open(os.path.join(H, "src", m), encoding="utf-8").read()
js = "\n".join(src(m) for m in ORDER) + "\n" + APP_HEAD + "\n".join(src(m) for m in APP) + APP_TAIL
assert "</script" not in js.lower(), "a module contains '</script' — would break inlining"
out = tpl.replace("/*__CSS__*/", css).replace("/*__JS__*/", js)
os.makedirs(os.path.join(H, "dist"), exist_ok=True)
open(os.path.join(H, "dist/index.html"), "w", encoding="utf-8").write(out)
open(os.path.join(H, "dist/test.html"), "w", encoding="utf-8").write('<!doctype html><meta charset="utf-8">\n' + out)
# Standalone page for an ordinary static host (GitHub Pages): full document instead of Artifact content.
SITE = os.path.join(H, "dist", "site")
os.makedirs(SITE, exist_ok=True)
open(os.path.join(SITE, "index.html"), "w", encoding="utf-8").write(
    '<!doctype html>\n<html lang="zh-Hant">\n<head>\n<meta charset="utf-8">\n'
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
    '<meta name="referrer" content="no-referrer">\n'
    '<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}'
    'body{margin:0}img{max-width:100%}[hidden]{display:none!important}</style>\n</head>\n<body>\n'
    + out + '\n</body>\n</html>\n')
open(os.path.join(SITE, ".nojekyll"), "w").close()
for f in ["pdf.worker.min.js", "ort-wasm-simd.wasm", "rec.onnx.b64.txt", "keys.txt"]:
    shutil.copy(os.path.join(H, "vendor", f), os.path.join(H, "dist", f))
    shutil.copy(os.path.join(H, "vendor", f), os.path.join(SITE, f))
print("built dist/index.html", len(out), "bytes")
