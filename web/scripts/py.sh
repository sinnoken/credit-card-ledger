#!/usr/bin/env bash
# 先試 python3，不行再用 python（Windows 沒有可用的 python3）。用法：bash scripts/py.sh build.py
if command -v python3 >/dev/null 2>&1 && python3 -c '' >/dev/null 2>&1; then
  exec python3 "$@"
fi
exec python "$@"
