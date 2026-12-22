# 測試

在 `web/` 底下執行。

```bash
node test/banks.test.cjs        # 7 家銀行解析
node test/banks_edge.test.cjs   # 合作金庫補 0、缺結帳日、繳款截止日等邊界情況（合成資料）
node test/bank_cathay.test.cjs  # 國泰世華信用卡（沒有 Python 版，合成版面）
node test/card_<銀行>.test.cjs  # 各家信用卡的主要讀法（bot ctbc first fubon mega tcb tsb，合成版面；合庫的補 0 仍由 banks_edge 測）
node test/card_golden.test.cjs  # 信用卡黃金範本（私有資料）
node test/classify.test.cjs     # 分類、和 Python 版比對、核對與共用小工具
node test/settings.test.cjs     # 設定的載入儲存、匯入帳本、設定 JSON 匯出入與合併
node test/export.test.cjs       # xlsx／TSV 匯出、存檔、複製欄位對帳本表頭
node test/fold.test.cjs         # 步驟自動收合
node test/payslip.test.cjs      # 薪資單 .eml／貼上內文 → 收入、固定與轉帳
node test/deposit.test.cjs      # 銀行存款對帳單：逐戶核對、轉成轉帳列、帳戶餘額彙整（合成資料）
node test/dep_<銀行>.test.cjs   # 各家存款解析器（bot cathay ctbc first fubon ktb mega nextbank tcb tsb，合成版面）
node test/ocr.test.cjs          # 瀏覽器 OCR（Playwright + Chromium）
bash scripts/py.sh build.py && node test/e2e.test.cjs   # 整頁流程（Playwright）
node test/pages.test.cjs        # dist/site 以一般網站方式執行（無 claude.ai 功能、瀏覽器下載）
```

CI（`.github/workflows/pages.yml`）自動跑 `test/*.test.cjs` 裡所有合成資料的測試：排除用 Playwright 開瀏覽器的（`e2e`、`pages`、`ocr`）和黃金範本（`*_golden`，要私人資料）。新增的合成測試不用改 CI。

`ocr`、`e2e`、`pages` 需要 Playwright 與 Chromium（`npm i -g playwright`、`npx playwright install chromium`）。套件裝在全域時，先設 `NODE_PATH="$(npm root -g)"`，測試裡的 `require('playwright')` 才找得到。

## 各測試驗什麼

| 測試 | 驗收 |
| --- | --- |
| `banks` | 7 家都偵測得到；結帳日、上期、本期金額與每列的日期、入帳日、金額、末四碼和 Python 版一致；非 OCR 銀行的摘要也一致；OCR 銀行標記的 OCR 列與 Python 版一致 |
| `banks_edge` | 合成資料的邊界情況；真實帳單的繳款截止日對照 `expected_due.json` |
| `classify` | 用 `expected.json` 的原始列（加上從 `分類參考.xlsx` 學到的分類）跑 `process()`，輸出與 `expected.json` 的 `output` 逐筆一致；合成帳單的分類；核對與共用小工具 |
| `settings` | 設定的載入儲存、從帳本學分類的錯誤處理與衝突、設定 JSON 的匯出入、合併與防污染 |
| `export` | xlsx 可用 ExcelJS 讀回、TSV 欄位與公式字元防護、存檔；有 `帳本.xlsx` 時，複製固定／浮動／收入／轉帳的欄位與帳本表頭（第 1 列）逐欄相同（共用準備在 `logic_common.cjs`） |
| `fold` | 步驟何時自動收合、手動選擇何時保留 |
| `payslip` | 合成的代碼式、HTML、一般格式薪資單與 MIME 解碼；合成帳本的「轉帳」學習；真實 `.eml` 核對不出警告，搭配 `帳本.xlsx` 時分類與工作表正確 |
| `deposit` | 合成帳戶：月初＋存入−支出＝月底與逐筆餘額、只有餘額的帳戶不核對、轉成轉帳列與帳戶餘額、匯出欄位 |
| `dep_<銀行>` | 各家存款對帳單解析器的合成版面 |
| `card_golden` | 信用卡黃金範本：`pdf/` 的每份帳單重新解析，偵測到的銀行、結帳日、上期、本期、繳款截止日、警告與每一列（OCR 銀行只記哪幾列要 OCR）都和 `expected_card.json` 一致，而且核對通過；輸出只能有 SPEC 的 `Statement0` 列出的欄位；不依賴 Python 版 |
| `dep_golden` | 黃金範本：`dep/` 的每份真實對帳單重新解析，偵測到的銀行、期末、警告、每個帳戶與每筆明細都和 `expected_dep.json` 一致，而且核對通過；輸出只能有 SPEC 的 `Statement`／`Account` 列出的欄位；不一致時只指出哪一份、哪個帳戶第幾筆的哪個欄位，不印出金額與帳號 |
| `ocr` | 中信、合庫的說明欄辨識後，與 Python 版相同或相似度 ≥ 0.8 |
| `e2e` | 放入 `pdf/` 的所有帳單：每份讀到的列數與 `expected_card.json` 相同、核對通過；審核表的筆數等於各帳單的列扣掉繳款列（不漏不重複），頁面上的總數、固定、浮動與列一致；鍵盤操作、修改與匯出 xlsx（模擬 `downloads`）。需要 `pdf/`、`expected_card.json`、`分類參考.xlsx` |
| `pages` | 建置出的網站在一般瀏覽器可用；設定頁的外幣匯率會儲存、清空回到預設；有 `dep/` 時，存款對帳單只出帳戶餘額（審核表沒有明細列），帳戶餘額預設開「依銀行彙整」、可排序，依銀行彙整的總計等於各帳戶最新月底餘額依富邦匯率換算後的合計（測試自己算），依交易明細的筆數等於各帳戶明細的合計（含兩個月份、備註；中信的摘要由 OCR 讀出，不是空的或「需人工確認」） |

## 私人 fixtures

真實帳單與個人資料不進版控。沒有這些檔案時，相關測試印出 `SKIP (private fixtures not present: …)` 並以成功結束，合成資料的檢查照常執行（判斷在 `web/test/private.cjs`）。要跑完整測試，自己建立 `web/test/fixtures/`（整個資料夾都在 `.gitignore`，連 `.gitkeep` 也不進版控）並放入：

| 檔案 | 內容 |
| --- | --- |
| `pdf/*.pdf` | 解密後的信用卡帳單，每家銀行一份（BOT、CATHAY、CTBC、FIRST、FUBON、MEGA、TCB、TSB）；`banks`、`classify` 只讀 `expected.json` 列出的那 7 份，`card_golden`、`e2e` 讀全部、對照 `expected_card.json` |
| `expected_card.json` | `pdf/` 驗證過的解析結果；`node test/card_golden.test.cjs --update` 產生（每份都要認得出銀行、核對通過才會寫入），繳款截止日與 `expected_due.json` 一致 |
| `expected.json` | Python 版的參考結果（每份檔案的原始列與最終輸出）；用 `bash scripts/py.sh scripts/make_expected.py [convert.py 路徑]` 產生，JS 版必須逐筆一致 |
| `分類參考.xlsx` | 你的帳本（「固定」「浮動」或「Spend2」「Spend1」），用來學「摘要 → 類型」；可以是 `帳本.xlsx` 的複本。學到的筆數（47 筆、0 個衝突）只在搭配產生 `expected.json` 的那份帳本時檢查 |
| `personal-settings.json` | 在網頁「設定 → 匯出設定 JSON」存下的個人設定，比對 `expected.json` 前先匯入（選用） |
| `convert_reference.py` | 套用你個人卡名與規則的 Python 版（選用） |
| `薪給/*.eml` | 你的薪資單信件（選用；搭配 `帳本.xlsx` 會再檢查分類） |
| `帳本.xlsx` | 含「收入」「轉帳」工作表的帳本，給薪資單測試用（選用） |
| `2026 SavingBook v3.5a 優化版空白 v8.xlsm` | 實際使用的帳本格式（空白版），工作表 `Spend1`／`Spend2`／`Incomes`／`Bank` 對應程式的浮動／固定／收入／轉帳；欄位依它定義，目前沒有測試讀它；改動與效能紀錄見 [LEDGER.md](LEDGER.md)，改過的版本放旁邊（檔名加 `-rc1`） |
| `expected_due.json` | 各帳單的繳款截止日，照紙本手填，例如 `{"TSB.pdf": "2026-11-02", "FUBON.pdf": null}`（`null` 是無需繳款；選用） |
| `銀行對帳單/*.pdf` | 你平常放解密後存款對帳單的資料夾，測試不讀它（選用） |
| `dep/*.pdf` | 存款對帳單的黃金範本：從 `銀行對帳單/` 複製一份後就不再改動，換月份不影響測試；`dep_golden` 與 `pages` 讀它。檔名是 `<銀行代號>[_<文件>]_<期末年月>.pdf`（例如 `BOT_外匯數位_202610.pdf`、`MEGA_202610.pdf`），同一家有幾種文件才加文件名（選用） |
| `expected_dep.json` | `dep/` 驗證過的解析結果；`node test/dep_golden.test.cjs --update` 產生（每份都要認得出銀行、核對通過才會寫入）。解析器刻意改變輸出時，確認新結果正確後再更新 |

`web/test/out/` 是 e2e 的截圖，內容含帳單明細，同樣不進版控。

## 進版控的範本

`web/test/samples/薪資單範例.txt` 是虛構的薪資單文字：`payslip.test` 用它當輸入，也可以貼進網頁的「貼上薪資單內文」試用。範本只放虛構資料。
