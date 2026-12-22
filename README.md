# 帳單轉帳本

把台灣信用卡的 PDF 電子帳單，轉成帳本「固定」「浮動」工作表格式的明細；銀行存款對帳單（含美金帳戶）則把每個帳戶的月初、存入、支出、月底彙整成「帳戶餘額」；它的明細用來核對，也可以在「依交易明細」查看，但不會進記帳的工作表（錢的進出已經由薪資單與信用卡帳單記過，再記一次會重複）。每份帳單都會核對金額，核對不過的不能直接匯出。薪資單電子郵件也能一起轉：收入項目進「收入」表，扣項記成固定支出，轉到其他帳戶的提存則記到「轉帳」表。

全部在你的瀏覽器裡處理：PDF、薪資單、密碼和明細都不會上傳到任何地方。

| 支援銀行 | 讀取方式 |
| --- | --- |
| 台北富邦、兆豐、台新、第一銀行、臺灣銀行、國泰世華 | PDF 文字層 |
| 中國信託、合作金庫 | 金額取自文字層；說明欄用瀏覽器內的文字辨識（OCR，PP-OCRv3） |

## 線上使用（GitHub Pages）

推到 GitHub 後，網頁會自動建置並發佈到 `https://<帳號>.github.io/<repo>/`（第一次要做一個設定，見 [docs/DEVELOP.md](docs/DEVELOP.md#部署)）。打開網頁就能使用，不用安裝任何東西；第一次使用需要下載約 25 MB 的 OCR 模型，之後瀏覽器會快取。

## 使用操作

每月使用的 3 個步驟、個人化與設定備份，見 [docs/USAGE.md](docs/USAGE.md)。

## 架設、部署與 Python 版

自己建置、部署到 GitHub Pages，以及最早的 Python 命令列版，見 [docs/DEVELOP.md](docs/DEVELOP.md)。

## 測試

指令、各測試驗收項目與私人測試資料的放法見 [docs/TESTING.md](docs/TESTING.md)。真實帳單不會放進版控；沒有私人資料時相關測試顯示 `SKIP` 並以成功結束。

## 文件

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)：架構、資料流、正確性設計
- [docs/BANKS.md](docs/BANKS.md)：各銀行帳單格式與解析要點
- [docs/SPEC.md](docs/SPEC.md)：各模組的介面約定
- [docs/TESTING.md](docs/TESTING.md)：測試與私人 fixtures
- [docs/USAGE.md](docs/USAGE.md)：每月使用、個人化與設定備份
- [docs/DEVELOP.md](docs/DEVELOP.md)：架設、部署與 Python 版

完整索引見 [docs/README.md](docs/README.md)。

## 授權與安全

- 本專案以 [MIT](LICENSE) 授權；第三方元件的授權見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 發現安全問題請依 [SECURITY.md](SECURITY.md) 私下回報。
