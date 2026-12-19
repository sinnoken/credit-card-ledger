# 架設、部署與 Python 版

## 自己架設或開發

需要 Node 18+、Python 3.10+。

```bash
cd web
bash scripts/fetch_vendor.sh      # 下載 pdf.js、onnxruntime-web、ExcelJS 與 OCR 模型到 vendor/（不進版控）
bash scripts/py.sh build.py        # 產生 dist/index.html 與要一起發佈的檔案
```

`scripts/py.sh` 會先試 `python3`、不行再用 `python`（Windows 沒有可用的 `python3`）。`build.py` 產生兩種版本：

| 輸出 | 用途 |
| --- | --- |
| `dist/site/` | 一般靜態網站（GitHub Pages 或任何主機）：完整的 `index.html` 加上 `pdf.worker.min.js`、`ort-wasm-simd.wasm`、`rec.onnx.b64.txt`、`keys.txt` |
| `dist/index.html` | 發佈成 claude.ai Artifact 用的頁面內容（不含 `<!doctype>`），本機測試開 `dist/test.html` |

「存成 Excel」在一般網頁上直接用瀏覽器下載；在 claude.ai Artifact 裡則透過它的 `downloads` 功能。

## 部署

`.github/workflows/pages.yml` 會在每次推送到 `main` 時下載第三方檔案、建置、跑合成資料的測試，然後發佈 `web/dist/site` 到 GitHub Pages。第一次只要設定一次：

1. repo 的 **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**
2. 到 **Actions** 分頁，等「Deploy to GitHub Pages」跑完（約 2 分鐘），網址會顯示在該次執行的 deploy 步驟

若是 Private repo，GitHub Pages 需要付費方案；免費帳號請把 repo 設為 Public。

## Python 版

`python/` 是最早的命令列版本（Windows），與網頁版結果一致，也是網頁版的參考實作。差別是 Python 版不讀繳款截止日，「核對結果」少最後一欄，也沒有「繳費」表，不處理薪資單：

- `decrypt_pdf.ps1`：用 qpdf 批次解密，執行時才輸入密碼，不會存檔
- `convert.py`：轉換並輸出 Excel
- 用法見 [`python/使用說明.txt`](../python/使用說明.txt)
